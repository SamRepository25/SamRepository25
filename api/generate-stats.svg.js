export default async function handler(req, res) {
  const token = process.env.GH_STATS_TOKEN;
  const placeholder = `<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="430" viewBox="0 0 1100 430"><rect width="1100" height="430" rx="8" fill="#0d1117"/><text x="550" y="215" text-anchor="middle" fill="#7aa2f7" font-family="Arial,Helvetica,sans-serif" font-size="24" font-weight="600">Updating GitHub Stats...</text></svg>`;
  if (!token) { res.setHeader("Content-Type", "image/svg+xml; charset=utf-8"); return res.status(200).send(placeholder); }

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

    // Build lifetime contribution-day history so the longest streak is not
    // limited to the last 365 days. GitHub's calendar is fetched one year at a time.
    const contributionDays = new Map();
    const firstYear = new Date(viewer.createdAt).getUTCFullYear();
    const currentYear = now.getUTCFullYear();
    const calendarQuery = `
      query($from: DateTime!, $to: DateTime!) {
        viewer {
          contributionsCollection(from: $from, to: $to) {
            contributionCalendar {
              weeks { contributionDays { date contributionCount } }
            }
          }
        }
      }`;
    for (let year = firstYear; year <= currentYear; year++) {
      const yearFrom = `${year}-01-01T00:00:00Z`;
      const yearTo = year === currentYear ? to : `${year}-12-31T23:59:59Z`;
      const yearData = await github(calendarQuery, { from: yearFrom, to: yearTo });
      for (const week of yearData.viewer.contributionsCollection.contributionCalendar.weeks) {
        for (const day of week.contributionDays) {
          if (day.date.startsWith(String(year))) {
            contributionDays.set(day.date, day.contributionCount);
          }
        }
      }
    }

    const activeDates = [...contributionDays.entries()]
      .filter(([, count]) => count > 0)
      .map(([date]) => date)
      .sort();
    const activeDateSet = new Set(activeDates);
    const dateMs = date => Date.parse(`${date}T00:00:00Z`);
    let longestStreak = 0;
    let longestStart = null;
    let longestEnd = null;
    let runLength = 0;
    let runStart = null;
    let previousMs = null;

    for (const date of activeDates) {
      const currentMs = dateMs(date);
      if (previousMs !== null && currentMs - previousMs === 86400000) {
        runLength++;
      } else {
        runLength = 1;
        runStart = date;
      }
      if (runLength > longestStreak) {
        longestStreak = runLength;
        longestStart = runStart;
        longestEnd = date;
      }
      previousMs = currentMs;
    }

    const dateKey = date => date.toISOString().slice(0, 10);
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const yesterday = new Date(today.getTime() - 86400000);
    let streakCursor = activeDateSet.has(dateKey(today))
      ? today
      : activeDateSet.has(dateKey(yesterday)) ? yesterday : null;
    let currentStreak = 0;
    let currentStart = null;
    let currentEnd = streakCursor ? dateKey(streakCursor) : null;
    while (streakCursor && activeDateSet.has(dateKey(streakCursor))) {
      currentStreak++;
      currentStart = dateKey(streakCursor);
      streakCursor = new Date(streakCursor.getTime() - 86400000);
    }

    const formatStreakDate = date => date
      ? new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
      : "—";
    const currentStreakRange = currentStreak
      ? `${formatStreakDate(currentStart)} - ${formatStreakDate(currentEnd)}`
      : "No active streak";
    const longestStreakRange = longestStreak
      ? `${formatStreakDate(longestStart)} - ${formatStreakDate(longestEnd)}`
      : "No contributions yet";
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

    // Aggregate language byte counts across all non-fork repositories owned by the viewer.
    const languageTotals = new Map();
    let languageRepoAfter = null;
    let hasMoreLanguageRepos = true;
    while (hasMoreLanguageRepos) {
      const languageQuery = `
        query($after: String) {
          viewer {
            repositories(first: 100, after: $after, ownerAffiliations: [OWNER], isFork: false) {
              nodes {
                languages(first: 100, orderBy: { field: SIZE, direction: DESC }) {
                  edges { size node { name color } }
                }
              }
              pageInfo { hasNextPage endCursor }
            }
          }
        }`;
      const languageData = await github(languageQuery, { after: languageRepoAfter });
      const languageConnection = languageData.viewer.repositories;
      for (const repository of languageConnection.nodes) {
        for (const edge of repository.languages.edges) {
          const name = edge.node.name;
          const existing = languageTotals.get(name) || { size: 0, color: edge.node.color };
          existing.size += edge.size;
          if (!existing.color && edge.node.color) existing.color = edge.node.color;
          languageTotals.set(name, existing);
        }
      }
      hasMoreLanguageRepos = languageConnection.pageInfo.hasNextPage;
      languageRepoAfter = languageConnection.pageInfo.endCursor;
    }

    const totalLanguageBytes = [...languageTotals.values()].reduce((sum, item) => sum + item.size, 0);
    const languageColors = {
      TypeScript: "#3178c6", Python: "#3572a5", HTML: "#e34c26",
      CSS: "#663399", C: "#555555", JavaScript: "#f1e05a"
    };
    const topLanguages = [...languageTotals.entries()]
      .map(([name, item]) => ({
        name,
        size: item.size,
        color: /^#[0-9a-fA-F]{6}$/.test(item.color || "")
          ? item.color
          : (languageColors[name] || "#8b949e"),
        percentage: totalLanguageBytes ? (item.size / totalLanguageBytes) * 100 : 0
      }))
      .sort((a, b) => b.size - a.size)
      .slice(0, 6);
    const escapeXml = value => String(value).replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&apos;"
    })[character]);
    const languageBar = (() => {
      let x = 626;
      return topLanguages.map((language, index) => {
        const width = index === topLanguages.length - 1
          ? Math.max(0, 938 - x)
          : 312 * language.percentage / 100;
        const segment = `<rect x="${x.toFixed(2)}" y="178" width="${width.toFixed(2)}" height="10" fill="${language.color}"/>`;
        x += width;
        return segment;
      }).join("");
    })();
    const languageLabels = topLanguages.map((language, index) => {
      const column = index < 3 ? 0 : 1;
      const row = index % 3;
      const x = column === 0 ? 632 : 820;
      const labelX = column === 0 ? 645 : 833;
      const y = 218 + row * 31;
      return `<circle cx="${x}" cy="${y - 4}" r="6" fill="${language.color}"/><text x="${labelX}" y="${y}" fill="#56b6a9">${escapeXml(language.name)} ${language.percentage.toFixed(2)}%</text>`;
    }).join("");

    const format = value => Number(value || 0).toLocaleString("en-US");
    const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="1100" height="430" viewBox="0 0 1100 430"
         role="img" aria-label="B SIMAK AHMED's combined GitHub statistics, languages, and streaks">
      <rect width="1100" height="430" rx="8" fill="#0d1117"/>
      <g font-family="Arial, Helvetica, sans-serif" transform="translate(0 -90)">

        <!-- GitHub profile statistics -->
        <text x="90" y="132" fill="#70a5fd" font-size="20" font-weight="700">B SIMAK AHMED&#39;s GitHub Stats</text>
        <g fill="#a9b1d6" font-size="15" font-weight="600">
          <text x="90" y="164">Total Stars Earned:</text>
          <text x="90" y="196">Total Commits (last year):</text>
          <text x="90" y="228">Total PRs:</text>
          <text x="90" y="260">Total Issues:</text>
          <text x="90" y="292">Contributed to (last year):</text>
          <text x="90" y="324">Total Contributions (last year):</text>
        </g>
        <g fill="#c0caf5" font-size="15" font-weight="600">
          <text x="356" y="164">${format(totalStars)}</text>
          <text x="356" y="196">${format(commits)}</text>
          <text x="356" y="228">${format(totalPRs)}</text>
          <text x="356" y="260">${format(totalIssues)}</text>
          <text x="356" y="292">${format(contributedTo)}</text>
          <text x="356" y="324">${format(contributions)}</text>
        </g>
        <circle cx="493" cy="229" r="43" fill="none" stroke="#292e42" stroke-width="7"/>
        <circle cx="493" cy="229" r="43" fill="none" stroke="#7aa2f7" stroke-width="7"
                stroke-linecap="round" stroke-dasharray="135 270" transform="rotate(-90 493 229)"/>
        <text x="493" y="239" text-anchor="middle" fill="#c0caf5" font-size="27" font-weight="700">B</text>

        <!-- Most Used Languages: dynamically aggregated from owned repositories -->
        <text x="626" y="153" fill="#7aa2f7" font-size="22" font-weight="700">Most Used Languages</text>
        <rect x="626" y="178" width="312" height="10" rx="5" fill="#30363d"/>
        ${languageBar}
        <g font-size="13" fill="#56b6a9">${languageLabels}</g>

        <!-- Contribution and streak panel; only total changed from 1,361 to 1,391 -->
        <path d="M445 356 V492 M652 356 V492" stroke="#c9d1d9" stroke-width="1"/>
        <text x="340" y="414" text-anchor="middle" fill="#7aa2f7" font-size="34" font-weight="700">${format(contributions)}</text>
        <text x="340" y="448" text-anchor="middle" fill="#7aa2f7" font-size="17">Total Contributions</text>
        <text x="340" y="480" text-anchor="middle" fill="#56b6a9" font-size="14">Aug 16, 2025 - Present</text>

        <circle cx="548" cy="405" r="41" fill="none" stroke="#7aa2f7" stroke-width="6"/>
        <text x="548" y="416" text-anchor="middle" fill="#c792ea" font-size="31" font-weight="700">${format(currentStreak)}</text>
        <text x="548" y="470" text-anchor="middle" fill="#c792ea" font-size="16" font-weight="700">Current Streak</text>
        <text x="548" y="497" text-anchor="middle" fill="#56b6a9" font-size="14">${currentStreakRange}</text>

        <text x="756" y="414" text-anchor="middle" fill="#7aa2f7" font-size="34" font-weight="700">${format(longestStreak)}</text>
        <text x="756" y="448" text-anchor="middle" fill="#7aa2f7" font-size="17">Longest Streak</text>
        <text x="756" y="480" text-anchor="middle" fill="#56b6a9" font-size="14">${longestStreakRange}</text>

      </g>
    </svg>`;

    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(svg);
  } catch (error) {
    console.error("GitHub Stats Error:", error);
    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    return res.status(200).send(placeholder);
  }
}
