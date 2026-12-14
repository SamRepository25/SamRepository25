#!/usr/bin/env python3
"""Generate a compact SVG showing the rolling last-12-month GitHub contribution total."""

import json
import urllib.request
from pathlib import Path
from xml.sax.saxutils import escape

USERNAME = "SamRepository25"
API_URL = f"https://github-contributions-api.jogruber.de/v4/{USERNAME}?y=last"
OUTPUT = Path("assets/github-contributions.svg")


def short_number(value: int) -> str:
    if value >= 1_000_000:
        return f"{value / 1_000_000:.1f}m"
    if value >= 1_000:
        return f"{value / 1_000:.1f}k"
    return str(value)


def main() -> None:
    request = urllib.request.Request(
        API_URL,
        headers={"User-Agent": "SamRepository25-GitHub-Profile-Stats"},
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        data = json.load(response)

    total = data.get("total", {}).get("lastYear")
    if not isinstance(total, int) or total < 0:
        raise ValueError("API response did not contain a valid total.lastYear value")

    label = escape("CONTRIBUTIONS (LAST YEAR)")
    value = escape(short_number(total))
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="495" height="112" viewBox="0 0 495 112" role="img" aria-labelledby="title desc">
  <title id="title">GitHub contributions in the last year</title>
  <desc id="desc">{total} contributions in the last twelve months</desc>
  <rect x="0.5" y="0.5" width="494" height="111" rx="8" fill="#0d1117" stroke="#30363d"/>
  <text x="24" y="38" fill="#8b949e" font-family="Arial, Helvetica, sans-serif" font-size="12" font-weight="600" letter-spacing="1.2">{label}</text>
  <text x="24" y="82" fill="#70a5fd" font-family="Arial, Helvetica, sans-serif" font-size="34" font-weight="700">{value}</text>
  <text x="112" y="81" fill="#8b949e" font-family="Arial, Helvetica, sans-serif" font-size="13">updated automatically</text>
</svg>
'''
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(svg, encoding="utf-8")
    print(f"Updated contribution badge: {total} ({value})")


if __name__ == "__main__":
    main()
