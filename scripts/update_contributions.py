#!/usr/bin/env python3
"""Update the rolling last-12-month contribution badge in README.md."""

import json
import re
import urllib.request
from pathlib import Path

USERNAME = "SamRepository25"
API_URL = f"https://github-contributions-api.jogruber.de/v4/{USERNAME}?y=last"
README = Path("README.md")
BADGE_PATTERN = re.compile(
    r"!\[Last year contributions\]\(https://img\.shields\.io/badge/"
    r"Last%20year%20contributions-[^)]*\)"
)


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

    badge = (
        f"![Last year contributions](https://img.shields.io/badge/"
        f"Last%20year%20contributions-{short_number(total)}-0078D4?logo=github)"
    )
    content = README.read_text(encoding="utf-8")
    updated, count = BADGE_PATTERN.subn(badge, content, count=1)
    if count != 1:
        raise ValueError("Could not find exactly one contribution badge in README.md")

    README.write_text(updated, encoding="utf-8")
    print(f"Updated README contribution badge: {total} ({short_number(total)})")


if __name__ == "__main__":
    main()
