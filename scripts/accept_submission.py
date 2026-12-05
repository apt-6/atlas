#!/usr/bin/env python3
"""Validate a directory submission and, when asked, stage it for publishing.

The website opens a prefilled GitHub issue. This script turns that issue body
into a checked entry:

* parses ``### URL``, ``### Title``, ``### Category``, ``### Type`` and
  ``### Description`` sections (the format used by the issue form and by the
  site's "Submit a link" dialog);
* normalises the URL with the same rules as :mod:`build_data`;
* rejects private hosts, credentials, non-http schemes and duplicates;
* writes the entry to ``data/approved.json`` with ``--write``.

    python3 scripts/accept_submission.py --body issue.md
    python3 scripts/accept_submission.py --body issue.md --write --id 42
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
from typing import Dict, List, Optional

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
sys.path.insert(0, HERE)

from build_data import (  # noqa: E402
    APPROVED,
    CATEGORIES,
    CATEGORY_LABELS,
    OUT,
    TYPES,
    clean_text,
    normalise_url,
    slugify,
)

RE_SECTION = re.compile(r"^###\s+(.+?)\s*$", re.MULTILINE)


def parse_sections(body: str) -> Dict[str, str]:
    body = (body or "").replace("\r\n", "\n")
    matches = list(RE_SECTION.finditer(body))
    sections: Dict[str, str] = {}
    for index, match in enumerate(matches):
        start = match.end()
        end = matches[index + 1].start() if index + 1 < len(matches) else len(body)
        value = body[start:end].strip()
        value = value.split("<!--", 1)[0].strip()
        sections[match.group(1).strip().lower()] = value
    return sections


def first_line(value: str) -> str:
    return value.strip().split("\n", 1)[0].strip()


def resolve_category(value: str) -> str:
    wanted = (value or "").strip()
    if not wanted:
        return ""
    lowered = wanted.casefold()
    for slug, label in CATEGORIES:
        if lowered == slug.casefold() or lowered == label.casefold():
            return slug
    for slug, label in CATEGORIES:
        if lowered in slug.casefold() or lowered in label.casefold():
            return slug
    return ""


def existing_keys() -> Dict[str, str]:
    keys: Dict[str, str] = {}
    if os.path.isfile(OUT):
        with open(OUT, encoding="utf-8") as handle:
            payload = json.load(handle)
        for row in payload.get("rows", []):
            try:
                _canonical, key = normalise_url(row[2])
            except (ValueError, IndexError):
                continue
            keys.setdefault(key, row[1])
    if os.path.isfile(APPROVED):
        with open(APPROVED, encoding="utf-8") as handle:
            payload = json.load(handle)
        for entry in payload.get("entries", []) if isinstance(payload, dict) else payload:
            try:
                _canonical, key = normalise_url(entry.get("url", ""))
            except ValueError:
                continue
            keys.setdefault(key, entry.get("title", "an approved entry"))
    return keys


def validate(body: str) -> Dict[str, object]:
    sections = parse_sections(body)
    title = clean_text(first_line(sections.get("title", "")), 200)
    raw_url = first_line(sections.get("url", "")).strip().strip("`")
    category = resolve_category(sections.get("category", ""))
    type_value = first_line(sections.get("type", "")).strip().lower()
    description = clean_text(
        sections.get("description", "").replace("—", ""), 300
    )
    if description in ("-", "_No response_"):
        description = ""

    errors: List[str] = []

    if len(title) < 2:
        errors.append("Title must be at least 2 characters.")
    elif len(title) > 120:
        errors.append("Title must be under 120 characters.")

    canonical = ""
    key = ""
    if not raw_url:
        errors.append("A URL is required.")
    else:
        try:
            canonical, key = normalise_url(raw_url)
        except ValueError as error:
            errors.append(f"URL rejected: {error}.")

    if not category:
        errors.append("Category is not one of the listed values.")
    if type_value and type_value not in TYPES:
        errors.append(f"Type must be one of: {', '.join(TYPES)}.")
    if len(description) > 300:
        errors.append("Description must be under 300 characters.")

    duplicate_title = existing_keys().get(key) if key else None
    if duplicate_title:
        errors.append(f"Already listed as “{duplicate_title}”.")

    if errors:
        status = "duplicate" if duplicate_title and len(errors) == 1 else "invalid"
        return {"status": status, "errors": errors, "entry": None}

    entry = {
        "title": title,
        "url": canonical,
        "category": category,
        "type": type_value or "tool",
        "description": description,
        "reviewed": dt.date.today().isoformat(),
        "status": "community",
    }
    return {"status": "valid", "errors": [], "entry": entry}


def write_entry(entry: Dict[str, str], issue: Optional[int]) -> str:
    if issue:
        entry["id"] = f"submission-{issue}"
    else:
        entry["id"] = "community-" + slugify(entry["title"])

    os.makedirs(os.path.dirname(APPROVED), exist_ok=True)
    payload = {"version": 1, "entries": []}
    if os.path.isfile(APPROVED):
        with open(APPROVED, encoding="utf-8") as handle:
            payload = json.load(handle)
        if not isinstance(payload, dict):
            payload = {"version": 1, "entries": payload}

    payload["entries"] = [
        item for item in payload.get("entries", [])
        if item.get("id") != entry["id"]
    ]
    payload["entries"].append(entry)

    with open(APPROVED, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
        handle.write("\n")

    return APPROVED


def github_escape(value: str) -> str:
    return value.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--body", default="", help="file containing the issue body")
    parser.add_argument("--text", default="", help="issue body as a string")
    parser.add_argument("--write", action="store_true", help="stage the entry")
    parser.add_argument("--id", type=int, default=0, help="issue number")
    parser.add_argument("--json", default="", help="write the result as JSON here")
    parser.add_argument("--github-output", action="store_true")
    args = parser.parse_args()

    if args.body:
        with open(args.body, encoding="utf-8") as handle:
            body = handle.read()
    else:
        body = args.text

    result = validate(body)
    if result["status"] == "valid" and args.write:
        result["path"] = write_entry(result["entry"], args.id or None)

    text = json.dumps(result, ensure_ascii=False)
    if args.json:
        with open(args.json, "w", encoding="utf-8") as handle:
            handle.write(text + "\n")

    if args.github_output:
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as handle:
            handle.write(f"status={result['status']}\n")
            handle.write(f"entry={github_escape(json.dumps(result.get('entry') or {}))}\n")
            handle.write(
                "errors=" + github_escape("\n".join(result.get("errors") or [])) + "\n"
            )

    print(text)
    return 0 if result["status"] == "valid" else 2


if __name__ == "__main__":
    raise SystemExit(main())
