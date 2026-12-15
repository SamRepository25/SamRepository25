
export default async function handler(req, res) {
  const token = process.env.GH_STATS_TOKEN;

  if (!token) {
    return res.status(500).send("GitHub token is missing");
  }

  const endpoint = "https://api.github.com/graphql";

  async function github(query, variables = {}) {
    const response = await fetch(endpoint, {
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
      console.error(
        "GitHub GraphQL error:",
        JSON.stringify(result)
      );
      throw new Error(
        result.errors?.map(e => e.message).join("; ") ||
        `GitHub API HTTP ${response.status}`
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

    // 1. Commits in the last 365 days.
    const commitsQuery = `
      query($from: DateTime!, $to: DateTime!) {
        viewer {
          contributionsCollection(from: $from, to: $to) {
            totalCommitContributions
          }
        }
      }
    `;

    const commitData = await github(commitsQuery, { from, to });

    const commits =
      commitData.viewer.contributionsCollection
        .totalCommitContributions;

    // 2. Distinct repositories across contribution categories.
    const repositoryFields = [
      "commitContributionsByRepository",
      "pullRequestContributionsByRepository",
      "issueContributionsByRepository",
      "pullRequestReviewContributionsByRepository"
    ];

    const repositories = new Set();

    for (const field of repositoryFields) {
      const query = `
        query($from: DateTime!, $to: DateTime!) {
          viewer {
            contributionsCollection(from: $from, to: $to) {
              ${field}(maxRepositories: 100) {
                repository {
                  nameWithOwner
                }
              }
            }
          }
        }
      `;

      const data = await github(query, { from, to });

      const items =
        data.viewer.contributionsCollection[field];

      items.forEach(item => {
        repositories.add(item.repository.nameWithOwner);
      });
    }

    // Include repositories created during the last 365 days.
    const createdReposQuery = `
      query($from: DateTime!, $to: DateTime!) {
        viewer {
          contributionsCollection(from: $from, to: $to) {
            repositoryContributions(first: 100) {
              nodes {
                repository {
                  nameWithOwner
                }
              }
            }
          }
        }
      }
    `;

    const createdData = await github(createdReposQuery, { from, to });

    createdData.viewer.contributionsCollection
      .repositoryContributions.nodes.forEach(item => {
        repositories.add(item.repository.nameWithOwner);
      });

    const contributedTo = repositories.size;

    // 3. All-time contributions: sum every contribution year.
    const yearsQuery = `
      query {
        viewer {
          contributionYears
        }
      }
    `;

    const yearsData = await github(yearsQuery);
    const years = yearsData.viewer.contributionYears;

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

    for (const year of years) {
      const start = `${year}-01-01T00:00:00Z`;
      const end = year === now.getUTCFullYear()
        ? now.toISOString()
        : `${year}-12-31T23:59:59Z`;

      const yearlyData = await github(yearlyQuery, {
        from: start,
        to: end
      });

      allTimeContributions +=
        yearlyData.viewer.contributionsCollection
          .contributionCalendar.totalContributions;
    }

    const format = value =>
      value.toLocaleString("en-US");

    // 4. Tokyo Night SVG card.
    const svg = `
    <svg xmlns="http://www.w3.org/2000/svg"
         width="495" height="195" viewBox="0 0 495 195">

      <rect x="0.5" y="0.5" width="494" height="194"
            rx="5" fill="#0d1117" stroke="#30363d"/>

      <text x="25" y="35"
            fill="#70a5fd"
            font-family="Arial,sans-serif"
            font-size="18"
            font-weight="600">
        GitHub Stats
      </text>

      <g font-family="Arial,sans-serif" fill="#c9d1d9">

        <text x="25" y="75" font-size="13">
          Total Commits (last year)
        </text>
        <text x="465" y="75"
              text-anchor="end"
              font-size="14"
              font-weight="600"
              fill="#70a5fd">
          ${format(commits)}
        </text>

        <text x="25" y="115" font-size="13">
          Contributed to (last year)
        </text>
        <text x="465" y="115"
              text-anchor="end"
              font-size="14"
              font-weight="600"
              fill="#70a5fd">
          ${format(contributedTo)}
        </text>

        <text x="25" y="155" font-size="13">
          Total Contributions (all time)
        </text>
        <text x="465" y="155"
              text-anchor="end"
              font-size="14"
              font-weight="600"
              fill="#70a5fd">
          ${format(allTimeContributions)}
        </text>

      </g>
    </svg>`;

    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(svg);

  } catch (error) {
    console.error("Stats endpoint failed:", error);
    return res.status(500).send("Unable to load GitHub statistics");
  }
}
