export default async function handler(req, res) {
  const token = process.env.GH_STATS_TOKEN;
  if (!token) return res.status(500).send("GitHub token is missing");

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
      throw new Error(result.errors?.map(error => error.message).join("; ") || `GitHub HTTP ${response.status}`);
    }
    return result.data;
  }

  try {
    const now = new Date();
    const yearAgo = new Date(now);
    yearAgo.setUTCDate(yearAgo.getUTCDate() - 365);
    const from = yearAgo.toISOString();
    const to = now.toISOString();

    const profileQuery = `
      query($from: DateTime!, $to: DateTime!) {
        viewer {
          login
          createdAt
          contributionsCollection(from: $from, to: $to) {
            totalCommitContributions
            contributionCalendar {
              totalContributions
            }
            commitContributionsByRepository(maxRepositories: 100) {
              repository { nameWithOwner }
            }
          }
        }
      }`;
    const profileData = await github(profileQuery, { from, to });
    const viewer = profileData.viewer;
    const recentCollection = viewer.contributionsCollection;
    const commits = recentCollection.totalCommitContributions;
    const contributions = recentCollection.contributionCalendar.totalContributions;
    const repositories = new Set();

    recentCollection.commitContributionsByRepository.forEach(item => {
      if (item.repository?.nameWithOwner) repositories.add(item.repository.nameWithOwner);
    });

    async function collectRepositories(field, selection, getName) {
      let after = null;
      let hasNextPage = true;
      while (hasNextPage) {
        const query = `
          query($from: DateTime!, $to: DateTime!, $after: String) {
            viewer {
              contributionsCollection(from: $from, to: $to) {
                ${field}(first: 100, after: $after) {
                  nodes { ${selection} }
                  pageInfo { hasNextPage endCursor }
                }
              }
            }
          }`;
        const data = await github(query, { from, to, after });
        const connection = data.viewer.contributionsCollection[field];
        connection.nodes.forEach(item => {
          const name = getName(item);
          if (name) repositories.add(name);
        });
        hasNextPage = connection.pageInfo.hasNextPage;
        after = connection.pageInfo.endCursor;
      }
    }

    await collectRepositories("pullRequestContributions",
      "pullRequest { repository { nameWithOwner } }",
      item => item.pullRequest?.repository?.nameWithOwner);
    await collectRepositories("issueContributions",
      "issue { repository { nameWithOwner } }",
      item => item.issue?.repository?.nameWithOwner);
    await collectRepositories("pullRequestReviewContributions",
      "repository { nameWithOwner }",
      item => item.repository?.nameWithOwner);
    await collectRepositories("repositoryContributions",
      "repository { nameWithOwner }",
      item => item.repository?.nameWithOwner);

    const contributedTo = repositories.size;

    // Lifetime totals: use the viewer's authored PR and issue connections.
    // This avoids requesting a contributionsCollection spanning the account's full age.
    const lifetimeQuery = `
      query {
        viewer {
          pullRequests(first: 1, states: [OPEN, CLOSED, MERGED]) {
            totalCount
          }
          issues(first: 1, states: [OPEN, CLOSED]) {
            totalCount
          }
        }
      }`;
    const lifetimeData = await github(lifetimeQuery);
    const totalPRs = lifetimeData.viewer.pullRequests.totalCount;
    const totalIssues = lifetimeData.viewer.issues.totalCount;

    let totalStars = 0;
    let repoAfter = null;
    let hasMoreRepos = true;
    while (hasMoreRepos) {
      const starsQuery = `
        query($after: String) {
          viewer {
            repositories(first: 100, after: $after, ownerAffiliations: [OWNER], isFork: false) {
              nodes { stargazerCount }
              pageInfo { hasNextPage endCursor }
            }
          }
        }`;
      const starsData = await github(starsQuery, { after: repoAfter });
      const connection = starsData.viewer.repositories;
      connection.nodes.forEach(repo => { totalStars += repo.stargazerCount; });
      hasMoreRepos = connection.pageInfo.hasNextPage;
      repoAfter = connection.pageInfo.endCursor;
    }

    const format = value => Number(value || 0).toLocaleString("en-US");
    const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="563" height="273" viewBox="0 0 563 273"
         role="img" aria-label="B SIMAK AHMED's live GitHub statistics">
      <rect x="0.75" y="0.75" width="561.5" height="271.5" rx="5"
            fill="#0d1117" stroke="#0d1117" stroke-width="1.5"/>
      <g font-family="Arial, Helvetica, sans-serif">
        <text x="31" y="42" font-size="21" font-weight="700" fill="#70a5fd">B SIMAK AHMED&#39;s GitHub Stats</text>
        <g fill="#a9b1d6" font-size="16" font-weight="700">
          <text x="31" y="78">Total Stars Earned:</text>
          <text x="31" y="110">Total Commits (last year):</text>
          <text x="31" y="142">Total PRs:</text>
          <text x="31" y="174">Total Issues:</text>
          <text x="31" y="206">Contributed to (last year):</text>
          <text x="31" y="238">Total Contributions (last year):</text>
          <text x="280" y="78">${format(totalStars)}</text>
          <text x="280" y="110">${format(commits)}</text>
          <text x="280" y="142">${format(totalPRs)}</text>
          <text x="280" y="174">${format(totalIssues)}</text>
          <text x="280" y="206">${format(contributedTo)}</text>
          <text x="280" y="238">${format(contributions)}</text>
        </g>
        <circle cx="444" cy="153" r="51" fill="none" stroke="#292e42" stroke-width="7"/>
        <circle cx="444" cy="153" r="51" fill="none" stroke="#7aa2f7" stroke-width="7"
                stroke-linecap="round" stroke-dasharray="160 321"
                transform="rotate(-90 444 153)"/>
        <text x="444" y="164" text-anchor="middle" font-size="29" font-weight="700" fill="#c0caf5">B</text>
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
