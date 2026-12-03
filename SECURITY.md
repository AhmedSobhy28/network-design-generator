# Security

## What this app is
A static site (GitHub Pages). It has no server, no accounts and no database. Everything runs in your browser.

## What it stores and sends
- It keeps your design (names, models, counts, cables, positions) in your browser's localStorage so you can come back to it. It never stores passwords or keys. Generated configs use `CHANGE_ME` placeholders that you must replace.
- It makes no requests to other sites. Fonts and Packet Tracer data are served from the same site.
- The page has a Content-Security-Policy meta tag that only allows its own scripts, styles, fonts and images. Hosting on GitHub Pages cannot set HTTP security headers, so a meta tag is the strongest option there. `frame-ancestors` cannot be set from a meta tag.

## Known limits
- Styles allow `unsafe-inline` because the drawing library sets inline styles.
- Generated configs and the PKT export are templates and are not tested in real Packet Tracer. Check them before real use.

## Reporting a problem
Open a private security advisory on GitHub (Security tab, "Report a vulnerability") or open an issue that does not include sensitive details. Please give steps to reproduce. This is a student project, so replies may take a few days.

## Supply chain
- `package-lock.json` is committed and CI and deploy use `npm ci`.
- Dependabot opens update pull requests for npm packages and GitHub Actions each week.
