#!/usr/bin/env python3
"""Build the ATLAS directory dataset.

Two modes are supported:

``--source PATH``
    Parse the upstream research repository (one Markdown file per resource)
    and rebuild the dataset from scratch.

``--reuse``
    Keep the rows already in ``docs/data/links.json`` and only merge newly
    approved submissions. This is what CI uses, so publishing a submission
    does not require cloning the 36 MiB upstream repository.

Both modes merge ``data/approved.json`` and add ATLAS's own listings, then
write a compact ``docs/data/links.json`` for the static site.

    python3 scripts/build_data.py --source /path/to/upstream
    python3 scripts/build_data.py --reuse
"""

from __future__ import annotations

import argparse
import datetime as dt
import ipaddress
import json
import os
import re
import subprocess
import sys
from typing import Dict, List, Optional, Tuple
from urllib.parse import parse_qsl, urlencode, urlsplit

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
OUT = os.path.join(ROOT, "docs", "data", "links.json")
APPROVED = os.path.join(ROOT, "data", "approved.json")

CATEGORIES = [
    ("cryptocurrency-financial-intelligence", "Cryptocurrency & Financial Intelligence"),
    ("dark-web-monitoring-leak-intelligence", "Dark Web Monitoring & Leak Intelligence"),
    ("identity-breach-intelligence", "Identity & Breach Intelligence"),
    ("onion-search-discovery", "Onion Search & Discovery"),
    ("osint-reconnaissance", "OSINT & Reconnaissance"),
    ("phishing-fraud-intelligence", "Phishing & Fraud Intelligence"),
    ("privacy-anonymity", "Privacy & Anonymity"),
    ("ransomware-threat-actor-tracking", "Ransomware & Threat Actor Tracking"),
    ("resource-lists-directories", "Resource Lists & Directories"),
    ("threat-intelligence-platforms", "Threat Intelligence Platforms"),
]
CATEGORY_LABELS = dict(CATEGORIES)

TYPES = [
    "api-service",
    "awesome-list",
    "browser-extension",
    "cli-tool",
    "container",
    "dashboard",
    "dataset",
    "desktop-app",
    "directory",
    "framework",
    "library",
    "mobile-app",
    "plugin",
    "research-project",
    "tool",
    "web-platform",
]

RE_URL = re.compile(r"- \*\*URL:\*\* <([^>]+)>")
RE_TYPE = re.compile(r"- \*\*Type:\*\* \[([^\]]+)\]")
RE_STATUS = re.compile(r"- \*\*Status:\*\* `([^`]+)`")
RE_REVIEWED = re.compile(r"- \*\*Reviewed:\*\* ([0-9-]+)")
RE_TITLE = re.compile(r"^#\s+(.+)$", re.MULTILINE)

# Tracking parameters never matter for the identity of a listed URL.
TRACKING = {
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "utm_id", "fbclid", "gclid", "dclid", "msclkid", "mc_cid", "mc_eid",
    "ref", "ref_src", "igshid", "yclid", "srsltid",
}

SOURCE_REPO = "https://github.com/ovulndeveloper/darkweb-monitor-research"
SITE_URL = "https://apt-6.github.io/atlas/"
REPO_URL = "https://github.com/apt-6/atlas"
ORG_URL = "https://github.com/apt-6"


def clean_text(value: str, limit: int = 400) -> str:
    value = re.sub(r"\s+", " ", value or "").strip()
    if len(value) > limit:
        value = value[: limit - 1].rstrip() + "…"
    return value


def slugify(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:80]


def is_private_host(host: str) -> bool:
    host = (host or "").strip("[]").lower()
    if not host:
        return True
    if host == "localhost" or host.endswith((".localhost", ".local", ".internal", ".home.arpa")):
        return True
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return "." not in host
    return (
        address.is_private
        or address.is_loopback
        or address.is_link_local
        or address.is_reserved
        or address.is_unspecified
    )


def normalise_url(url: str) -> Tuple[str, str]:
    """Return (canonical url, dedupe key). Raises ValueError for bad input."""
    url = (url or "").strip()
    if not url or any(character.isspace() for character in url):
        raise ValueError("empty or contains whitespace")
    parts = urlsplit(url)
    scheme = parts.scheme.lower()
    if scheme not in ("http", "https"):
        raise ValueError("scheme must be http or https")
    if not parts.hostname:
        raise ValueError("missing host")
    if parts.username or parts.password:
        raise ValueError("credentials are not allowed")
    if ":" in parts.netloc.rsplit("@", 1)[-1]:
        raise ValueError("ports are not allowed")

    host = parts.hostname.lower()
    if is_private_host(host):
        raise ValueError("private or local hosts are not allowed")

    path = parts.path or "/"
    if path != "/":
        path = path.rstrip("/")

    query_pairs = [
        (name, value)
        for name, value in parse_qsl(parts.query, keep_blank_values=True)
        if name.lower() not in TRACKING
    ]
    query = urlencode(sorted(query_pairs), doseq=True)

    canonical = f"{scheme}://{host}{path}" + (f"?{query}" if query else "")
    # Dedupe ignores the scheme so http/https variants collapse.
    key = f"{host}{path}" + (f"?{query}" if query else "")
    return canonical, key


def parse_entry(path: str, category: str) -> Optional[Dict[str, str]]:
    with open(path, encoding="utf-8", errors="replace") as handle:
        text = handle.read()

    url_match = RE_URL.search(text)
    title_match = RE_TITLE.search(text)
    if not url_match or not title_match:
        return None

    try:
        url, _key = normalise_url(url_match.group(1))
    except ValueError:
        return None

    type_match = RE_TYPE.search(text)
    status_match = RE_STATUS.search(text)
    reviewed_match = RE_REVIEWED.search(text)

    body = text.split("- **Reviewed:**", 1)[-1]
    body = body.split("\n", 1)[-1]
    body = body.split("[←", 1)[0]
    description = clean_text(body)

    return {
        "id": os.path.basename(os.path.dirname(path)),
        "title": clean_text(title_match.group(1), 200),
        "url": url,
        "category": category,
        "type": type_match.group(1).strip() if type_match else "tool",
        "description": description,
        "reviewed": reviewed_match.group(1) if reviewed_match else "",
        "status": status_match.group(1) if status_match else "indexed",
    }


def git_commit(path: str) -> str:
    try:
        return subprocess.check_output(
            ["git", "-C", path, "rev-parse", "HEAD"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
    except (OSError, subprocess.CalledProcessError):
        return ""


def load_upstream(source: str) -> Tuple[List[Dict[str, str]], int, int]:
    tools_root = os.path.join(source, "apps", "tools")
    if not os.path.isdir(tools_root):
        raise FileNotFoundError(f"{tools_root} not found")

    entries: List[Dict[str, str]] = []
    duplicates = 0
    skipped = 0
    seen: Dict[str, str] = {}

    for category, _label in CATEGORIES:
        category_dir = os.path.join(tools_root, category)
        if not os.path.isdir(category_dir):
            continue
        for name in sorted(os.listdir(category_dir)):
            readme = os.path.join(category_dir, name, "README.md")
            if not os.path.isfile(readme):
                continue
            entry = parse_entry(readme, category)
            if entry is None:
                skipped += 1
                continue
            try:
                _canonical, key = normalise_url(entry["url"])
            except ValueError:
                skipped += 1
                continue
            if key in seen:
                duplicates += 1
                continue
            seen[key] = entry["id"]
            entries.append(entry)

    return entries, duplicates, skipped


def load_existing() -> Tuple[List[Dict[str, str]], str, str]:
    """Rehydrate entries from the previously generated dataset."""
    with open(OUT, encoding="utf-8") as handle:
        payload = json.load(handle)

    entries: List[Dict[str, str]] = []
    for row in payload.get("rows", []):
        entries.append(
            {
                "id": row[0],
                "title": row[1],
                "url": row[2],
                "category": row[3],
                "type": row[4],
                "description": row[5],
                "reviewed": row[6],
                "status": "indexed",
            }
        )
    upstream = payload.get("upstream") or {}
    return entries, upstream.get("commit", ""), upstream.get("built", "")


def load_approved() -> List[Dict[str, str]]:
    if not os.path.isfile(APPROVED):
        return []
    with open(APPROVED, encoding="utf-8") as handle:
        payload = json.load(handle)
    if isinstance(payload, dict):
        payload = payload.get("entries", [])
    return [entry for entry in payload if isinstance(entry, dict)]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", default="", help="upstream checkout to parse")
    parser.add_argument("--reuse", action="store_true", help="reuse the existing dataset")
    parser.add_argument("--check", action="store_true", help="verify, do not write")
    args = parser.parse_args()

    source = os.path.abspath(os.path.expanduser(args.source)) if args.source else ""
    duplicates = 0
    skipped = 0
    upstream_commit = ""

    if source:
        entries, duplicates, skipped = load_upstream(source)
        upstream_commit = git_commit(source)
        built = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    elif args.reuse:
        if not os.path.isfile(OUT):
            print(f"error: {OUT} does not exist; pass --source once", file=sys.stderr)
            return 1
        entries, upstream_commit, built = load_existing()
        built = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    else:
        print("error: pass --source PATH or --reuse", file=sys.stderr)
        return 1

    seen: Dict[str, str] = {}
    unique: List[Dict[str, str]] = []
    for entry in entries:
        try:
            entry["url"], key = normalise_url(entry["url"])
        except ValueError:
            skipped += 1
            continue
        if key in seen:
            duplicates += 1
            continue
        seen[key] = entry["id"]
        unique.append(entry)
    entries = unique

    # Community submissions that a maintainer accepted.
    for entry in load_approved():
        try:
            entry["url"], key = normalise_url(entry["url"])
        except ValueError:
            skipped += 1
            continue
        if key in seen or entry.get("category") not in CATEGORY_LABELS:
            duplicates += 1
            continue
        entry["id"] = entry.get("id") or "community-" + slugify(entry.get("title", "link"))
        entry["title"] = clean_text(entry.get("title", ""), 200)
        entry["description"] = clean_text(entry.get("description", ""), 400)
        entry["type"] = entry.get("type") if entry.get("type") in TYPES else "tool"
        entry["reviewed"] = entry.get("reviewed") or dt.date.today().isoformat()
        entry["status"] = "community"
        seen[key] = entry["id"]
        entries.append(entry)

    # The directory lists itself, its repository and its data source.
    curated = [
        {
            "id": "atlas-directory",
            "title": "ATLAS — this directory",
            "url": SITE_URL,
            "category": "resource-lists-directories",
            "type": "directory",
            "description": "Searchable, categorised index of every resource below. Submit new links from the site.",
            "reviewed": dt.date.today().isoformat(),
            "status": "indexed",
        },
        {
            "id": "atlas-repository",
            "title": "apt-6/atlas — source code",
            "url": REPO_URL,
            "category": "resource-lists-directories",
            "type": "directory",
            "description": "Static directory site, dataset pipeline and submission automation. No build step required to read the data.",
            "reviewed": dt.date.today().isoformat(),
            "status": "indexed",
        },
        {
            "id": "apt-6-organisation",
            "title": "apt-6 — organisation profile",
            "url": ORG_URL,
            "category": "resource-lists-directories",
            "type": "directory",
            "description": "Organisation behind ATLAS and its browser-based security tooling.",
            "reviewed": dt.date.today().isoformat(),
            "status": "indexed",
        },
        {
            "id": "atlas-upstream-source",
            "title": "darkweb-monitor-research — data source",
            "url": SOURCE_REPO,
            "category": "resource-lists-directories",
            "type": "directory",
            "description": "Original URL and directory listing from which the bulk of this atlas is generated.",
            "reviewed": dt.date.today().isoformat(),
            "status": "indexed",
        },
    ]
    for entry in curated:
        try:
            entry["url"], key = normalise_url(entry["url"])
        except ValueError:
            continue
        if key not in seen:
            seen[key] = entry["id"]
            entries.append(entry)

    order = {slug: index for index, (slug, _label) in enumerate(CATEGORIES)}
    entries.sort(
        key=lambda item: (
            order.get(item["category"], 99),
            item["title"].casefold(),
            item["url"],
        )
    )

    rows = [
        [
            entry["id"],
            entry["title"],
            entry["url"],
            entry["category"],
            entry["type"],
            entry["description"],
            entry["reviewed"],
        ]
        for entry in entries
    ]

    counts: Dict[str, int] = {slug: 0 for slug, _label in CATEGORIES}
    type_counts: Dict[str, int] = {name: 0 for name in TYPES}
    for entry in entries:
        counts[entry["category"]] = counts.get(entry["category"], 0) + 1
        type_counts[entry["type"]] = type_counts.get(entry["type"], 0) + 1

    payload = {
        "version": 2,
        "generated": built or dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "upstream": {
            "repo": SOURCE_REPO,
            "commit": upstream_commit,
            "built": built,
        },
        "categories": [
            {"slug": slug, "label": label, "count": counts.get(slug, 0)}
            for slug, label in CATEGORIES
        ],
        "types": [
            {"name": name, "count": type_counts[name]}
            for name in TYPES
            if type_counts.get(name)
        ],
        "rows": rows,
    }

    if args.check:
        print(
            f"checked {len(rows)} entries "
            f"({duplicates} duplicates dropped, {skipped} skipped)"
        )
        return 0

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write("\n")

    size = os.path.getsize(OUT)
    print(
        f"wrote {len(rows)} entries ({duplicates} duplicates dropped, {skipped} skipped) "
        f"to {OUT} ({size / 1024 / 1024:.2f} MiB)"
    )
    for slug, label in CATEGORIES:
        print(f"  {counts.get(slug, 0):>5}  {label}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
