
export default async function handler(req, res) {
  const token = process.env.GH_STATS_TOKEN;

  if (!token) {
    return res.status(500).send("GitHub token is missing");
  }

  async function github(query, variables = {}) {
    const response = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "GitHub-Live-Profile-Stats"
      },
      body: JSON.stringify({ query, variables })
    });

    const result = await response.json();

    if (!response.ok || result.errors) {
      console.error("GitHub GraphQL error:", JSON.stringify(result));
      throw new Error(
        result.errors?.map(e => e.message).join("; ") ||
        `GitHub HTTP ${response.status}`
      );
    }

    return result.data;
  }

  try {
    const now = new Date();
    const yearAgo = new Date(now);
    yearAgo.setUTCDate(yearAgo.getUTCDate() - 365);

    const from = yearAgo.toISOString();
    const to = now.toISOString();

    // Get account creation date.
    const accountData = await github(`
      query {
        viewer {
          createdAt
        }
      }
    `);

    const firstYear = new Date(
      accountData.viewer.createdAt
    ).getUTCFullYear();

    // Last 365 days: total commits and commit repositories.
    const commitQuery = `
      query($from: DateTime!, $to: DateTime!) {
        viewer {
          contributionsCollection(from: $from, to: $to) {
            totalCommitContributions
            commitContributionsByRepository(maxRepositories: 100) {
              repository {
                nameWithOwner
              }
            }
          }
        }
      }
    `;

    const commitData = await github(commitQuery, { from, to });
    const collection = commitData.viewer.contributionsCollection;

    const commits = collection.totalCommitContributions;
    const repositories = new Set();

    collection.commitContributionsByRepository.forEach(item => {
      if (item.repository?.nameWithOwner) {
        repositories.add(item.repository.nameWithOwner);
      }
    });

    // Collect repositories from each contribution type.
    async function collectRepositories(field, repositorySelection, getName) {
      let after = null;
      let hasNextPage = true;

      while (hasNextPage) {
        const query = `
          query($from: DateTime!, $to: DateTime!, $after: String) {
            viewer {
              contributionsCollection(from: $from, to: $to) {
                ${field}(first: 100, after: $after) {
                  nodes {
                    ${repositorySelection}
                  }
                  pageInfo {
                    hasNextPage
                    endCursor
                  }
                }
              }
            }
          }
        `;

        const data = await github(query, { from, to, after });

        const connection =
          data.viewer.contributionsCollection[field];

        connection.nodes.forEach(item => {
          const name = getName(item);

          if (name) {
            repositories.add(name);
          }
        });

        hasNextPage = connection.pageInfo.hasNextPage;
        after = connection.pageInfo.endCursor;
      }
    }

    // Pull requests use pullRequest.repository.
    await collectRepositories(
      "pullRequestContributions",
      `
        pullRequest {
          repository {
            nameWithOwner
          }
        }
      `,
      item => item.pullRequest?.repository?.nameWithOwner
    );

    // Issues use issue.repository.
    await collectRepositories(
      "issueContributions",
      `
        issue {
          repository {
            nameWithOwner
          }
        }
      `,
      item => item.issue?.repository?.nameWithOwner
    );

    // Reviews expose repository directly.
    await collectRepositories(
      "pullRequestReviewContributions",
      `
        repository {
          nameWithOwner
        }
      `,
      item => item.repository?.nameWithOwner
    );

    // Created repositories expose repository directly.
    await collectRepositories(
      "repositoryContributions",
      `
        repository {
          nameWithOwner
        }
      `,
      item => item.repository?.nameWithOwner
    );

    const contributedTo = repositories.size;

    // All-time contributions, summed year by year.
    let allTimeContributions = 0;

    const yearlyQuery = `
      query($from: DateTime!, $to: DateTime!) {
        viewer {
          contributionsCollection(from: $from, to: $to) {
            contributionCalendar {
              totalContributions
            }
          }
        }
      }
    `;

    for (
      let year = firstYear;
      year <= now.getUTCFullYear();
      year++
    ) {
      const start = new Date(Date.UTC(year, 0, 1));

      const end = new Date(
        Math.min(
          Date.UTC(year + 1, 0, 1) - 1000,
          now.getTime()
        )
      );

      const yearlyData = await github(yearlyQuery, {
        from: start.toISOString(),
        to: end.toISOString()
      });

      allTimeContributions +=
        yearlyData.viewer.contributionsCollection
          .contributionCalendar.totalContributions;
    }

    const format = value => value.toLocaleString("en-US");

    // Tokyo Night design.
    const svg = `
    <svg xmlns="http://www.w3.org/2000/svg"
         width="495" height="195" viewBox="0 0 495 195">

      <rect x="0.5" y="0.5" width="494" height="194"
            rx="5" fill="#0d1117" stroke="#30363d"/>

      <text x="25" y="35" fill="#70a5fd"
            font-family="Arial,sans-serif"
            font-size="18" font-weight="600">
        GitHub Stats
      </text>

      <g font-family="Arial,sans-serif" fill="#c9d1d9">
        <text x="25" y="75" font-size="13">
          Total Commits (last year)
        </text>
        <text x="465" y="75" text-anchor="end"
              font-size="14" font-weight="600" fill="#70a5fd">
          ${format(commits)}
        </text>

        <text x="25" y="115" font-size="13">
          Contributed to (last year)
        </text>
        <text x="465" y="115" text-anchor="end"
              font-size="14" font-weight="600" fill="#70a5fd">
          ${format(contributedTo)}
        </text>

        <text x="25" y="155" font-size="13">
          Total Contributions (all time)
        </text>
        <text x="465" y="155" text-anchor="end"
              font-size="14" font-weight="600" fill="#70a5fd">
          ${format(allTimeContributions)}
        </text>
      </g>
    </svg>`;

    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");

    return res.status(200).send(svg);

  } catch (error) {
    console.error("GitHub Stats Error:", error);
    return res.status(500).send("Unable to load GitHub statistics");
  }
}
