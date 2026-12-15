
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
      },
      body: JSON.stringify({ query, variables }),
    });

    const result = await response.json();

    if (!response.ok || result.errors) {
      throw new Error("GitHub API request failed");
    }

    return result.data;
  }

  try {
    const now = new Date();
    const yearAgo = new Date(now);
    yearAgo.setUTCDate(yearAgo.getUTCDate() - 365);

    const baseQuery = `
      query {
        viewer {
          createdAt
          contributionsCollection(from: "${yearAgo.toISOString()}", to: "${now.toISOString()}") {
            totalCommitContributions
            commitContributionsByRepository(maxRepositories: 100) {
              repository { nameWithOwner }
            }
          }
        }
      }
    `;

    const base = await github(baseQuery);
    const viewer = base.viewer;
    const commits =
      viewer.contributionsCollection.totalCommitContributions;

    const repos = new Set(
      viewer.contributionsCollection.commitContributionsByRepository
        .map(item => item.repository.nameWithOwner)
    );

    // Collect repositories from PRs, issues and reviews.
    const contributionQuery = `
      query($from: DateTime!, $to: DateTime!, $after: String) {
        viewer {
          contributionsCollection(from: $from, to: $to) {
            pullRequestContributions(first: 100, after: $after) {
              nodes { repository { nameWithOwner } }
              pageInfo { hasNextPage endCursor }
            }
            issueContributions(first: 100, after: $after) {
              nodes { repository { nameWithOwner } }
              pageInfo { hasNextPage endCursor }
            }
            pullRequestReviewContributions(first: 100, after: $after) {
              nodes { repository { nameWithOwner } }
              pageInfo { hasNextPage endCursor }
            }
          }
        }
      }
    `;

    for (const field of [
      "pullRequestContributions",
      "issueContributions",
      "pullRequestReviewContributions"
    ]) {
      let after = null;
      let hasNextPage = true;

      while (hasNextPage) {
        const data = await github(contributionQuery, {
          from: yearAgo.toISOString(),
          to: now.toISOString(),
          after
        });

        const connection =
          data.viewer.contributionsCollection[field];

        connection.nodes.forEach(item => {
          repos.add(item.repository.nameWithOwner);
        });

        hasNextPage = connection.pageInfo.hasNextPage;
        after = connection.pageInfo.endCursor;
      }
    }

    // Sum contribution totals for every calendar year since account creation.
    let allTimeContributions = 0;
    const firstYear = new Date(viewer.createdAt).getUTCFullYear();

    for (let year = firstYear; year <= now.getUTCFullYear(); year++) {
      const from = new Date(Date.UTC(year, 0, 1));
      const to = new Date(Date.UTC(year, 11, 31, 23, 59, 59));

      const start = new Date(
        Math.max(from.getTime(), new Date(viewer.createdAt).getTime())
      );

      const end = new Date(Math.min(to.getTime(), now.getTime()));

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

      const data = await github(yearlyQuery, {
        from: start.toISOString(),
        to: end.toISOString()
      });

      allTimeContributions +=
        data.viewer.contributionsCollection.contributionCalendar
          .totalContributions;
    }

    const contributedTo = repos.size;

    const number = value =>
      value.toLocaleString("en-US");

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
          ${number(commits)}
        </text>

        <text x="25" y="115" font-size="13">
          Contributed to (last year)
        </text>
        <text x="465" y="115" text-anchor="end"
              font-size="14" font-weight="600" fill="#70a5fd">
          ${number(contributedTo)}
        </text>

        <text x="25" y="155" font-size="13">
          Total Contributions (all time)
        </text>
        <text x="465" y="155" text-anchor="end"
              font-size="14" font-weight="600" fill="#70a5fd">
          ${number(allTimeContributions)}
        </text>
      </g>
    </svg>`;

    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(svg);

  } catch (error) {
    return res.status(500).send("Unable to load GitHub statistics");
  }
}
