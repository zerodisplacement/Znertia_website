# Znertia website — static edition

Fully static frontend: plain HTML/CSS/JS, **no build step**, developed on
GitHub and served behind Cloudflare.

## Architecture

| Piece | Role |
| --- | --- |
| GitHub `zerodisplacement/znertia-website` | Website source + fallback ISO release parts |
| Cloudflare static Worker `znertia` | Serves the static site with Cloudflare DDoS/WAF protection |
| Internet Archive item `znertia-1.0` | Hosts the complete ISO as **one single file** — primary download |
| Cloudflare Worker `znertia-download` | Zero-CPU redirect to Internet Archive; range pass-through fallback to GitHub parts |

The primary Download button is a normal link to:

```
https://archive.org/download/znertia-1.0/znertia-1.0.iso
```

One click downloads one complete `znertia-1.0.iso` in every browser — no
JavaScript, save picker, or terminal required. Archive.org supports HTTP
range/resume requests, so browser download managers can resume it.

Item page: `https://archive.org/details/znertia-1.0`

## Layout

```
index.html  install.html  download.html  thankyou.html  about.html  <- pages
assets/     style.css / main.js / config.js / ascii.js, fonts/, img/
worker.js   Cloudflare redirect + range pass-through fallback
```

## The download button

- `assets/config.js` holds all release metadata in one place:
  `download_url` (Internet Archive single file), `archive_url`, `filename`,
  `size_bytes`, `sha256`, `chunk_size`, `endpoint` (fallback Worker),
  and `parts[]` (GitHub fallback parts).
- Clicking **Download Znertia** follows `download_url` directly to Internet
  Archive. The static HTML has the same URL as a no-JS fallback.
- **Try the alternate browser download** starts the legacy range downloader:
  the browser fetches 16 MiB chunks from the Cloudflare Worker, which returns
  GitHub's `206` upstream body untouched (native streaming, almost no CPU),
  and writes them into one local ISO. This still works as a backup mirror.
- Browsers without File System Access (Firefox/Safari/mobile) get the direct
  two-part GitHub fallback from the alternate path.

## Internet Archive item (1.0)

| Field | Value |
| --- | --- |
| Identifier | `znertia-1.0` |
| File | `znertia-1.0.iso` |
| Size | 2,628,939,776 bytes |
| Direct URL | `https://archive.org/download/znertia-1.0/znertia-1.0.iso` |
| Details | `https://archive.org/details/znertia-1.0` |
| SHA-256 | `efa8bb02e59ef887fec98956ee267c713c21fdfd4d64716798e37088d14dfd5d` |
| SHA-1 | `37c67c4280843d548a6b8623959249c878c39523` |
| MD5 | `3c28c8a0cdf65840108af52373997990` |
| Sidecar | `znertia-1.0.iso.sha256` |

The ISO is uploaded to the existing item with a parallel multipart S3 upload
(`s3.us.archive.org/znertia-1.0/znertia-1.0.iso`) with `x-archive-size-hint`,
`Content-MD5` per part, retries, and `--no-derive` equivalent
(`x-archive-queue-derive: 0`). Always use the canonical `archive.org/download`
URL — never hardcode the `ia*.us.archive.org` storage-node URL, since items
move between nodes.

## Worker API (`worker.js`, deployed as `znertia-download`)

| Route | Behaviour |
| --- | --- |
| `GET /`, `/iso`, `/download/iso` | `302` straight to the Internet Archive ISO |
| `GET /page`, `/site` | `302` to the website download page |
| `GET /info` | JSON release metadata (including `download_url` / `archive_url`) |
| `GET /part/1?start=N&end=N` | `206` byte range of fallback part 1 (max 64 MiB per request) |
| `GET /part/2?start=N&end=N` | `206` byte range of fallback part 2 |
| `GET /part/1` + `Range: bytes=a-b` | same as query form (explicit range only) |

The Worker adds CORS headers, validates that upstream returned exactly the
requested `Content-Range`, and passes the body through untouched. It never
reads or transforms the bytes in JavaScript.

Redeploy the Worker from this folder with:

```sh
npx wrangler deploy worker.js --name znertia-download --compatibility-date 2026-12-24
```

## Deploying the static site

The site is served by the Cloudflare Worker `znertia` as static assets. Deploy
only the public site files (never `.git` / `.wrangler`):

```sh
rm -rf /tmp/znertia-site-deploy && mkdir -p /tmp/znertia-site-deploy
cp index.html install.html download.html thankyou.html about.html /tmp/znertia-site-deploy/
cp -r assets /tmp/znertia-site-deploy/
npx wrangler deploy --assets /tmp/znertia-site-deploy --name znertia --compatibility-date 2026-12-17
```

## Fallback ISO release parts (GitHub)

The ISO is also stored in the GitHub Release (tag `latest`) as two equal parts
because GitHub release assets must stay under 2 GiB each:

| Asset | Size (bytes) |
| --- | --- |
| `znertia-1.0.iso.part1` | 1,314,469,888 |
| `znertia-1.0.iso.part2` | 1,314,469,888 |
| Combined `znertia-1.0.iso` | 2,628,939,776 |

## Editing

- Contact links: `assets/config.js`.
- Release metadata / download URLs: `assets/config.js`.
- Page copy: the HTML files (look for `PLACEHOLDER` comments).
- Theme/fonts: `assets/style.css` + `assets/fonts/` (embedded woff2).
- The ASCII banner is generated into `assets/ascii.js` from `ZAscii` art.
