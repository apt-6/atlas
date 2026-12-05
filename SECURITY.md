# Security policy

## Reporting a vulnerability

Please report security issues privately through GitHub's
[private vulnerability reporting](https://github.com/apt-6/atlas/security/advisories/new)
rather than a public issue.

Include the affected page or script, a reproduction, and the impact. We aim to
acknowledge reports within 72 hours.

## Scope

The site is static: HTML, CSS and two JavaScript files served from GitHub Pages.
There is no backend, no account system and no server-side data collection.

In scope:

- cross-site scripting through imported dataset fields or the submission form;
- bypasses of URL validation or duplicate detection;
- links to malware, phishing kits, leaked credentials or illegal material;
- dependency or workflow compromise.

Out of scope:

- the content, availability or safety of third-party sites listed in the
  directory — report a bad listing with the `report` issue label instead;
- missing security headers that GitHub Pages does not allow configuring;
- social engineering against maintainers.

## Design guarantees

- All user-supplied text is rendered with `textContent`, never `innerHTML`.
- The submission form only builds a GitHub issue URL; nothing is sent to a
  third-party server by this site.
- External links use `rel="noopener noreferrer nofollow"`.
- A strict Content-Security-Policy limits scripts, styles and connections to
  the site's own origin.
- Dataset URLs must be public `http(s)` URLs; private hosts, credentials,
  ports and non-HTTP schemes are rejected by both the browser and CI.
