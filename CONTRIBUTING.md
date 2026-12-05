# Contributing

## Suggest a link

Use the **Submit a link** button at <https://apt-6.github.io/atlas/> or open the
[issue form](https://github.com/apt-6/atlas/issues/new?template=submit-link.yml).
The form checks the URL and duplicate status before you submit.

Requirements:

- Public `http` or `https` URL. No credentials, ports, private hosts or
  `javascript:`/`data:` URLs.
- A real title (2–120 characters) and the closest category.
- One sentence of description (optional, max 300 characters).
- The link must not already be listed. The check ignores `http`/`https`,
  trailing slashes and tracking parameters.

## Report a listing

Open an issue with the `report` label and include the entry URL and the reason
(dead, duplicate, unsafe, wrong category).

## Code

- Keep browser logic in `docs/assets/core.js` free of DOM and network access.
- Add a test to `tests/core.test.js` for every behaviour change.
- Run `node tests/core.test.js` and `python3 scripts/check_site.py` before a PR.
- No frameworks, bundlers, trackers, external fonts or CDN assets.

## Review process

CI validates every submission. A maintainer applies the `accepted` label to
publish it; the publish workflow rebuilds the dataset and deploys the site.
Submissions that are duplicates, private, illegal or promotional spam are
closed.
