const CACHED_SVG_URL = "https://raw.githubusercontent.com/SamRepository25/SamRepository25/main/assets/github-live-profile-stats.svg";

const PLACEHOLDER = `<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="430" viewBox="0 0 1100 430" role="img" aria-label="GitHub statistics are updating"><rect width="1100" height="430" rx="8" fill="#0d1117"/><g font-family="Arial,Helvetica,sans-serif" text-anchor="middle"><circle cx="550" cy="184" r="19" fill="none" stroke="#30363d" stroke-width="4"/><path d="M550 165a19 19 0 0 1 19 19" fill="none" stroke="#7aa2f7" stroke-width="4" stroke-linecap="round"/><text x="550" y="235" fill="#c0caf5" font-size="24" font-weight="600">Updating GitHub Stats...</text><text x="550" y="265" fill="#8b949e" font-size="14">Your latest statistics will appear here shortly.</text></g></svg>`;

export default async function handler(req, res) {
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=300, stale-while-revalidate=600");
  res.setHeader("X-Content-Type-Options", "nosniff");

  try {
    const response = await fetch(CACHED_SVG_URL, { cache: "no-store" });
    if (!response.ok) throw new Error(`Cached stats fetch failed: HTTP ${response.status}`);
    const svg = await response.text();
    if (!svg.includes("<svg") || !svg.includes("</svg>")) throw new Error("Cached stats file is not a valid SVG");
    return res.status(200).send(svg);
  } catch (error) {
    console.error("GitHub Stats cache error:", error);
    return res.status(200).send(PLACEHOLDER);
  }
}
