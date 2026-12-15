export default async function handler(req, res) {
  const token = process.env.GH_STATS_TOKEN;

  if (!token) {
    return res.status(500).send("GitHub token is missing");
  }

  const query = `
    query {
      viewer {
        createdAt
        contributionsCollection {
          totalCommitContributions
          totalPullRequestContributions
          totalIssueContributions
          totalRepositoryContributions
          contributionCalendar {
            totalContributions
          }
        }
      }
    }
  `;

  try {
    const response = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query }),
    });

    const result = await response.json();

    if (!response.ok || result.errors) {
      throw new Error("GitHub API request failed");
    }

    const viewer = result.data.viewer;
    const contributions = viewer.contributionsCollection;

    const commits = contributions.totalCommitContributions;
    const total =
      contributions.contributionCalendar.totalContributions;

    const repositories =
      contributions.totalRepositoryContributions;

    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="700" height="180">
        <rect width="100%" height="100%" rx="12" fill="#0d1117"/>
        <text x="30" y="38" fill="#58a6ff" font-size="20" font-weight="bold">
          GitHub Contributions
        </text>
        <g fill="#ffffff" font-family="Arial" text-anchor="middle">
          <text x="120" y="100" font-size="30">${commits}</text>
          <text x="120" y="130" font-size="13">Commits</text>
          <text x="350" y="100" font-size="30">${repositories}</text>
          <text x="350" y="130" font-size="13">Repositories</text>
          <text x="580" y="100" font-size="30">${total}</text>
          <text x="580" y="130" font-size="13">Contributions</text>
        </g>
      </svg>
    `;

    res.setHeader("Content-Type", "image/svg+xml");
    res.setHeader("Cache-Control", "no-cache, no-store");
    return res.status(200).send(svg);
  } catch {
    return res.status(500).send("Unable to load GitHub statistics");
  }
}
