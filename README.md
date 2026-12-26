# Znertia website — static edition

Fully static frontend: plain HTML/CSS/JS, no build step, no backend
serving files. Open `index.html` in a browser, or serve the folder with
any static host (e.g. GitHub Pages from this repo's `main` branch).

## Layout

```
index.html  install.html  download.html  about.html   <- pages
assets/     style.css / main.js / config.js / ascii.js, fonts/, img/, favicons, og-image.jpg
worker.js   Cloudflare Worker source (POST-only country logger, deployed separately)
sitemap.xml / robots.txt                               <- search engine discovery
wrangler.jsonc                                         <- Cloudflare static-site deploy config
```

## Search engine discovery

The site is indexed under the canonical origin
`https://znertia.zerodisplacement-co.workers.dev/`. Pages are linked and
canonicalised with clean URLs (`/`, `/install`, `/download`, `/about`);
`thankyou` is intentionally `noindex`.

- `/sitemap.xml` lists the four indexable pages.
- `/robots.txt` allows crawling and points to the sitemap.
- `index.html` keeps the Google Search Console verification meta tag, so
  do not remove it.
- To ask Google to (re)crawl, submit
  `https://znertia.zerodisplacement-co.workers.dev/sitemap.xml` in
  Google Search Console → Indexing → Sitemaps, then use URL Inspection →
  Request indexing for the main pages.

## How downloading works

The download button is a completely normal download link:

```
https://archive.org/download/znertia-1.0/Znertia-1.0.iso
```

- Clicking it downloads the ISO straight from the Internet Archive.
  The browser handles progress/resume natively (Archive.org supports
  HTTP Range), and it works with JavaScript disabled too.
- On click, the page also sends a fire-and-forget `POST` to the
  Cloudflare Worker (`logEndpoint` in `assets/config.js`). The Worker
  serves **no file content** — its only job is inserting the visitor's
  two-letter country code into a D1 table, then replying `204`.
  Logging never blocks or affects the download; a failed POST is
  silently ignored. Only the country code is stored — no IPs.

To change the download source, edit `releases[0].path` in
`assets/config.js` (and the fallback `href` in `download.html`).

## Worker (`worker.js`)

Deployed as `znertia-download` on Cloudflare Workers (free tier):

| Request | Behaviour |
|---|---|
| `POST /` | inserts `request.cf.country` into D1 table `downloads(country)`; replies `204` with CORS headers |
| `OPTIONS /` | CORS preflight, `204` |
| anything else | `405` |

Requires a D1 binding named `DB` with a table
`downloads (id INTEGER PRIMARY KEY AUTOINCREMENT, country TEXT)`.
Without the binding it still replies `204` (logging skipped).

Redeploy with:

```bash
npx wrangler deploy worker.js --name znertia-download --compatibility-date 2026-12-24
```

## Deploying the static site

The live site is the `znertia` Cloudflare Worker with static assets
(see `wrangler.jsonc`). Files listed in `.assetsignore` are not uploaded.

```bash
npx wrangler deploy
```

`worker.js` is the separate country-logging Worker and is not part of
this static-site deploy.

## Hosting on GitHub Pages

Push this folder's **contents** to the repo root (`index.html` at the
root), then enable Pages from the `main` branch in repo settings.
If you move to a new origin, update the canonical URLs, Open Graph URLs,
JSON-LD URLs, `sitemap.xml`, and `robots.txt` to the new domain.

## Editing

- Contact links (email / Discord / X) and download URL:
  `assets/config.js` — one place.
- Page copy: the HTML files (look for `PLACEHOLDER` comments).
- Theme/fonts: `assets/style.css` + `assets/fonts/` (embedded woff2).
- The ASCII banner is generated into `assets/ascii.js` from `ZAscii` art
  (54 columns; keep every row padded to 54 chars).
