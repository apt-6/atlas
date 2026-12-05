#!/usr/bin/env python3
"""Static checks for the ATLAS site.

Fails if an asset is missing, the manifest is inconsistent, a page references
an external resource, a DOM id used by app.js is absent, or the dataset
contains duplicates / invalid URLs.

    python3 scripts/check_site.py
"""

from __future__ import annotations

import json
import os
import re
import struct
import sys
from typing import Dict, List, Set

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
DOCS = os.path.join(ROOT, "docs")
sys.path.insert(0, HERE)

from build_data import CATEGORY_LABELS, TYPES, normalise_url  # noqa: E402

problems: List[str] = []


def fail(message: str) -> None:
    problems.append(message)


def read(path: str) -> str:
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def png_size(path: str) -> tuple:
    with open(path, "rb") as handle:
        header = handle.read(24)
    if header[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    return struct.unpack(">II", header[16:24])


def check_required() -> None:
    required = [
        "docs/index.html",
        "docs/404.html",
        "docs/manifest.webmanifest",
        "docs/assets/core.js",
        "docs/assets/app.js",
        "docs/assets/style.css",
        "docs/assets/logo.svg",
        "docs/assets/favicon.svg",
        "docs/assets/favicon-32.png",
        "docs/assets/icon-192.png",
        "docs/assets/icon-512.png",
        "docs/assets/apple-touch-icon.png",
        "docs/assets/og.png",
        "docs/data/links.json",
        "data/approved.json",
        "scripts/build_data.py",
        "scripts/accept_submission.py",
        "scripts/make_brand.py",
        ".github/ISSUE_TEMPLATE/submit-link.yml",
        "README.md",
        "LICENSE",
    ]
    for relative in required:
        if not os.path.isfile(os.path.join(ROOT, relative)):
            fail(f"missing file: {relative}")


def check_html() -> None:
    html = read(os.path.join(DOCS, "index.html"))

    for needle, label in (
        ('name="viewport"', "viewport meta"),
        ('name="description"', "description meta"),
        ('rel="canonical"', "canonical link"),
        ('property="og:image"', "og:image"),
        ('name="twitter:card"', "twitter card"),
        ('http-equiv="Content-Security-Policy"', "content security policy"),
        ('rel="manifest"', "manifest link"),
        ('id="submit-form"', "submission form"),
        ('id="entries"', "entry list"),
        ('id="cat-list"', "category list"),
    ):
        if needle not in html:
            fail(f"index.html missing {label}")

    if "http://" in html.replace("http://www.w3.org", ""):
        fail("index.html contains an insecure http:// reference")

    for match in re.finditer(r'(?:src|href)="(assets/[^"]+)"', html):
        target = os.path.join(DOCS, match.group(1))
        if not os.path.isfile(target):
            fail(f"index.html references missing asset: {match.group(1)}")

    for match in re.finditer(r'(?:src|href)="(https?://[^"]+)"', html):
        url = match.group(1)
        allowed = (
            "https://apt-6.github.io/atlas/",
            "https://github.com/apt-6",
            "https://github.com/apt-6/atlas",
            "https://github.com/ovulndeveloper/darkweb-monitor-research",
        )
        if not url.startswith(allowed):
            fail(f"unexpected external reference in index.html: {url}")


def check_offline() -> None:
    for name in ("core.js", "app.js"):
        source = read(os.path.join(DOCS, "assets", name))
        for banned in (
            "localStorage", "sessionStorage", "document.cookie",
            "sendBeacon", "WebSocket", "eval(", "new Function(",
        ):
            if banned in source:
                fail(f"{name} uses banned API: {banned}")
        for match in re.finditer(r"""(?:fetch|importScripts)\(\s*["'](https?://[^"']+)""", source):
            fail(f"{name} calls external URL: {match.group(1)}")

    css = read(os.path.join(DOCS, "assets", "style.css"))
    if "@import" in css:
        fail("style.css uses @import")
    if re.search(r"url\(\s*['\"]?https?://", css):
        fail("style.css loads an external resource")


def check_ids() -> None:
    html = read(os.path.join(DOCS, "index.html"))
    app = read(os.path.join(DOCS, "assets", "app.js"))

    present: Set[str] = set(re.findall(r'\bid="([^"]+)"', html))
    used: Set[str] = set(re.findall(r'els\["([^"]+)"\]', app))
    used.update(re.findall(r'getElementById\("([^"]+)"\)', app))

    missing = sorted(used - present)
    if missing:
        fail("app.js references missing DOM ids: " + ", ".join(missing))

    if len(present) < 40:
        fail(f"expected at least 40 DOM ids, found {len(present)}")

    if "cacheElements" not in app or "bindEvents" not in app:
        fail("app.js is missing its bootstrap functions")


def check_manifest() -> None:
    try:
        manifest = json.loads(read(os.path.join(DOCS, "manifest.webmanifest")))
    except ValueError as error:
        fail(f"manifest is not valid JSON: {error}")
        return

    for key in ("name", "short_name", "start_url", "display", "theme_color", "icons"):
        if key not in manifest:
            fail(f"manifest missing {key}")

    if manifest.get("display") != "standalone":
        fail("manifest display should be standalone")

    for icon in manifest.get("icons", []):
        relative = icon.get("src", "")
        path = os.path.join(DOCS, relative)
        if not os.path.isfile(path):
            fail(f"manifest icon missing: {relative}")
            continue
        width, height = png_size(path)
        expected = icon.get("sizes", "")
        if expected and expected != f"{width}x{height}":
            fail(f"manifest icon {relative} declares {expected} but is {width}x{height}")


def check_data() -> None:
    try:
        payload = json.loads(read(os.path.join(DOCS, "data", "links.json")))
    except ValueError as error:
        fail(f"links.json is not valid JSON: {error}")
        return

    rows = payload.get("rows") or []
    if len(rows) < 1000:
        fail(f"dataset unexpectedly small: {len(rows)} rows")

    categories = {item["slug"]: item for item in payload.get("categories", [])}
    if set(categories) != set(CATEGORY_LABELS):
        fail("dataset categories do not match build_data.CATEGORIES")

    types = {item["name"] for item in payload.get("types", [])}
    if not types.issubset(set(TYPES)):
        fail("dataset contains unknown types: " + ", ".join(sorted(types - set(TYPES))))

    seen: Dict[str, str] = {}
    counts: Dict[str, int] = {}
    for row in rows:
        if len(row) != 7:
            fail(f"row has {len(row)} fields, expected 7: {row[:2]}")
            continue
        identifier, title, url, category, type_name, _description, _reviewed = row
        try:
            canonical, key = normalise_url(url)
        except ValueError as error:
            fail(f"invalid URL in {identifier}: {error}")
            continue
        if canonical != url:
            fail(f"non-canonical URL in {identifier}: {url}")
        if key in seen:
            fail(f"duplicate URL: {identifier} and {seen[key]}")
        seen[key] = identifier
        if category not in categories:
            fail(f"unknown category in {identifier}: {category}")
        if type_name not in TYPES:
            fail(f"unknown type in {identifier}: {type_name}")
        if not title.strip():
            fail(f"empty title in {identifier}")
        counts[category] = counts.get(category, 0) + 1

    for slug, item in categories.items():
        if item.get("count") != counts.get(slug, 0):
            fail(
                f"category count mismatch for {slug}: "
                f"{item.get('count')} declared, {counts.get(slug, 0)} actual"
            )


def check_core() -> None:
    core = read(os.path.join(DOCS, "assets", "core.js"))
    for name in (
        "normalizeUrl", "parseData", "buildIndex", "queryEntries",
        "validateSubmission", "issueUrl", "formatNumber",
    ):
        if name not in core:
            fail(f"core.js missing export: {name}")
    if "module.exports" not in core:
        fail("core.js cannot be required from Node")


def main() -> int:
    check_required()
    check_html()
    check_offline()
    check_ids()
    check_manifest()
    check_data()
    check_core()

    if problems:
        print(f"{len(problems)} problem(s) found:")
        for problem in problems:
            print("  - " + problem)
        return 1

    payload = json.loads(read(os.path.join(DOCS, "data", "links.json")))
    print(
        f"site ok: {len(payload['rows'])} entries, "
        f"{len(payload['categories'])} categories, "
        f"{len(payload['types'])} types"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
