const API = "https://api.github.com/graphql";
const login = process.env.GITHUB_USERNAME || "SamRepository25";
const token = process.env.GH_STATS_TOKEN;

if (!token) throw new Error("Missing GH_STATS_TOKEN. Add a token with read:user access as a repository Actions secret.");

async function graphql(query, variables = {}) {
  const response = await fetch(API, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "SamRepository25-contribution-stats"
    },
    body: JSON.stringify({ query, variables })
  });
  const payload = await response.json();
  if (!response.ok || payload.errors?.length) {
    throw new Error(JSON.stringify(payload.errors || payload, null, 2));
  }
  return payload.data;
}

const yearsQuery = `
  query($login: String!) {
    user(login: $login) {
      contributionsCollection { contributionYears }
    }
  }
`;
const yearData = await graphql(yearsQuery, { login });
if (!yearData.user) throw new Error(`GitHub user not found: ${login}`);
const years = yearData.user.contributionsCollection.contributionYears;

const repositories = new Set();
const contributionsQuery = `
  query($login: String!, $from: DateTime!, $to: DateTime!, $after: String) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) {
        commitContributionsByRepository(maxRepositories: 1000) {
          repository { nameWithOwner }
        }
        issueContributionsByRepository(maxRepositories: 1000) {
          repository { nameWithOwner }
        }
        pullRequestContributionsByRepository(maxRepositories: 1000) {
          repository { nameWithOwner }
        }
        pullRequestReviewContributionsByRepository(maxRepositories: 1000) {
          repository { nameWithOwner }
        }
        repositoryContributions(first: 100, after: $after) {
          nodes { repository { nameWithOwner } }
          pageInfo { hasNextPage endCursor }
        }
      }
    }
  }
`;

for (const year of years) {
  let after = null;
  let hasNextPage = true;
  while (hasNextPage) {
    const data = await graphql(contributionsQuery, {
      login,
      from: `${year}-01-01T00:00:00Z`,
      to: `${year + 1}-01-01T00:00:00Z`,
      after
    });
    const collection = data.user?.contributionsCollection;
    if (!collection) throw new Error(`No contribution data returned for ${year}`);

    for (const key of [
      "commitContributionsByRepository",
      "issueContributionsByRepository",
      "pullRequestContributionsByRepository",
      "pullRequestReviewContributionsByRepository"
    ]) {
      for (const item of collection[key] || []) {
        const name = item.repository?.nameWithOwner;
        if (name) repositories.add(name.toLowerCase());
      }
    }

    for (const item of collection.repositoryContributions.nodes || []) {
      const name = item.repository?.nameWithOwner;
      if (name) repositories.add(name.toLowerCase());
    }

    hasNextPage = collection.repositoryContributions.pageInfo.hasNextPage;
    after = collection.repositoryContributions.pageInfo.endCursor;
  }
}

const count = repositories.size;
const label = "ALL-TIME CONTRIBUTED TO";
const value = count.toLocaleString("en-US");
const width = 430;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="120" viewBox="0 0 ${width} 120" role="img" aria-label="${label}: ${value} repositories">
  <rect width="100%" height="100%" rx="12" fill="#0d1117" stroke="#30363d"/>
  <text x="24" y="38" fill="#7d8590" font-family="Segoe UI, Arial, sans-serif" font-size="13" font-weight="600" letter-spacing="1.1">${label}</text>
  <text x="24" y="91" fill="#70a5fd" font-family="Segoe UI, Arial, sans-serif" font-size="43" font-weight="700">${value}</text>
  <text x="126" y="88" fill="#c9d1d9" font-family="Segoe UI, Arial, sans-serif" font-size="16">repositories</text>
  <text x="406" y="104" text-anchor="end" fill="#8b949e" font-family="Segoe UI, Arial, sans-serif" font-size="10">Updated daily</text>
</svg>
`;

await (await import("node:fs/promises")).mkdir("assets", { recursive: true });
await (await import("node:fs/promises")).writeFile("assets/contributed-to.svg", svg, "utf8");
console.log(`Generated all-time contributed-to card: ${count} unique repositories across ${years.length} contribution years.`);
