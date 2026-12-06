# ATLAS

**A curated, searchable index of security research.**
OSINT, threat intelligence, dark-web monitoring and privacy resources — ten
categories, no duplicates.

**Browse: https://apt-6.github.io/atlas/**

[![validate](https://github.com/apt-6/atlas/actions/workflows/validate.yml/badge.svg)](https://github.com/apt-6/atlas/actions/workflows/validate.yml)
[![site: live](https://img.shields.io/badge/site-live-54e3a1)](https://apt-6.github.io/atlas/)
[![license: MIT](https://img.shields.io/badge/license-MIT-d9a441)](#license)
[![release](https://img.shields.io/github/v/release/apt-6/atlas?color=d9a441)](https://github.com/apt-6/atlas/releases)

![ATLAS](docs/assets/og.png)

## What it is

A static directory site. Every entry is a public URL with a title, category,
type and one-line description. It is built for analysts, defenders and
independent researchers who need to find a tool without wading through
link farms.

- **Search** across title, host, description, category and type. Multi-word
  queries require every token to match.
- **Filter** by the ten categories, sixteen resource types, or `.onion` hosts.
- **Sort** by curated order, relevance, title, newest review date or host.
- **Deep links** — filters are stored in the query string, so a filtered view
  can be shared: `?cat=osint-reconnaissance&sort=az`.
- **Copy** any URL with one click; every outbound link is `rel="nofollow
  noopener noreferrer"`.
- **Submit** a link from the site. The form validates the URL, checks for
  duplicates against the full index, and opens a prefilled GitHub issue.
- **Mobile-first** layout: one column, 2×2 controls, 44 px targets, no
  horizontal scrolling.
- **Offline-capable** after first load; installs as a PWA.

## How submissions work

```
site form ──► GitHub issue (validated in browser) ──► CI re-validates
                                                        │
                              duplicate / invalid ──────┤ comment + label
                                                        │
                              maintainer adds "accepted"┘
                                        │
                                        ▼
                     data/approved.json ──► rebuild dataset ──► commit ──► Pages
```

- `scripts/accept_submission.py` parses the issue, normalises the URL with the
  same rules as the build, and rejects private hosts, credentials, non-HTTP
  schemes and duplicates.
- `.github/workflows/validate-submission.yml` comments the result and applies
  `validated`, `duplicate` or `invalid`.
- `.github/workflows/publish-submission.yml` runs only when a maintainer adds
  the `accepted` label. It appends to `data/approved.json`, rebuilds
  `docs/data/links.json`, regenerates the social card, commits and closes the
  issue. Nothing is published without that label.

Duplicate detection is canonical: scheme is ignored, trailing slashes are
removed, tracking parameters (`utm_*`, `fbclid`, `gclid`, …) are stripped and
query parameters are sorted. `http://Example.com/x/` and
`https://example.com/x?utm_source=news` are the same entry.

## Data

`docs/data/links.json` is a compact JSON file:

```json
{
  "version": 2,
  "generated": "2026-12-06T00:00:00+00:00",
  "upstream": { "repo": "…", "commit": "…" },
  "categories": [{ "slug": "osint-reconnaissance", "label": "OSINT & Reconnaissance", "count": 3318 }],
  "types": [{ "name": "tool", "count": 4201 }],
  "rows": [
    ["id", "Title", "https://example.org/", "osint-reconnaissance", "tool", "Description", "2026-11-23"]
  ]
}
```

Rows are arrays rather than objects to keep the payload small (about 1.6 MiB
for roughly 6,800 entries). The bulk is generated from the
[darkweb-monitor-research](https://github.com/ovulndeveloper/darkweb-monitor-research)
index; accepted community submissions live in `data/approved.json` and are
merged on every build.

### Rebuild from the upstream checkout

```bash
git clone --depth 1 https://github.com/ovulndeveloper/darkweb-monitor-research /tmp/atlas-upstream
python3 scripts/build_data.py --source /tmp/atlas-upstream
```

### Rebuild after approving a submission (what CI runs)

```bash
python3 scripts/build_data.py --reuse
python3 scripts/make_brand.py     # refresh the OG card entry count
```

## Development

No framework, no bundler, no runtime dependencies.

```bash
# logic tests (Node 18+)
node tests/core.test.js

# browser end-to-end checks (needs a server and Playwright)
python3 -m http.server 8080 --directory docs &
npm install --no-save playwright && npx playwright install chromium
BASE=http://127.0.0.1:8080/ node tests/e2e-check.js

# static checks: assets, manifest, CSP, DOM wiring, dataset integrity
python3 scripts/check_site.py

# serve the site exactly as Pages does
python3 -m http.server 8080 --directory docs
# → http://localhost:8080/
```

- `docs/assets/core.js` — pure logic: URL canonicalisation, search, filters,
  submission validation. No DOM, no network; unit tested.
- `docs/assets/app.js` — DOM wiring, rendering, hash/query routing.
- `docs/assets/style.css` — hand-written stylesheet.
- `scripts/build_data.py` — dataset builder.
- `scripts/accept_submission.py` — submission validator.
- `scripts/make_brand.py` — draws the compass-rose logo, favicons and OG card
  from code (Pillow). No generative or stock artwork.

## Branding

The mark is a compass rose drawn with explicit coordinates in
`scripts/make_brand.py`; the SVG and PNGs come from the same geometry. Palette:
ink `#08090b`, amber `#d9a441`, parchment `#e9e5dc`. Typography uses the
system serif/sans/mono stacks, so the site renders identically offline.

## Safety and scope

This is an index of **public URLs**. It contains no exploit code, no leaked
data, no credentials and no downloadable payloads. Some listed projects are
dual-use; inclusion is not endorsement. Use them lawfully and at your own
risk. Report a broken or unsafe listing with the
[report issue](https://github.com/apt-6/atlas/issues/new?labels=report&title=%5BReport%5D+).

## Related

Part of [apt-6](https://github.com/apt-6), local-first tools for people who handle
sensitive data:

| Project | Reach for it when |
| --- | --- |
| [phishlens](https://github.com/apt-6/phishlens) | you need to know whether a URL is a phishing attempt |
| [masklog](https://github.com/apt-6/masklog) | you need to share a log without the secrets in it |
| [linkclean](https://github.com/apt-6/linkclean) | you need to share a link without the tracking in it |
| [tools](https://github.com/apt-6/tools) | you want all four utilities in one browser page |

### Keeping it current

A listing gets stale the day the site behind it moves. Report one from the site
or with the `report` label, and the de-duplication rules mean you will not be
told to search first. If the index saved you an afternoon:
**[
★
 star apt-6/atlas](https://github.com/apt-6/atlas)**.

## License

Code and site: MIT, see [LICENSE](LICENSE). The dataset (`docs/data/links.json`,
`data/approved.json`) is a factual index of public URLs; the descriptions are
short summaries. It is provided under the same terms, without warranty of
accuracy, availability or fitness for any purpose.

If you cite the index in research, use [CITATION.cff](CITATION.cff).
