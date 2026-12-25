# Znertia website — static edition

Fully static frontend: plain HTML/CSS/JS, **no build step**.
Open `index.html` in a browser, or serve the folder with any static host.

## Layout

```
index.html  install.html  download.html  thankyou.html  about.html  <- pages
assets/     style.css / main.js / config.js / ascii.js, fonts/, img/
worker.js   Cloudflare range pass-through for the split ISO release
```

## The download button

The ISO is 2,628,939,776 bytes, larger than GitHub's 2 GiB per-asset limit,
so it lives in the `latest` GitHub Release as two equal parts. The website
downloads those parts **without streaming the whole file through a Worker**:

1. `download.html` (and the button on `thankyou.html`) calls the range
   downloader in `assets/main.js`. On Chromium browsers it asks where to save
   the ISO (`showSaveFilePicker`) and writes the finished file directly.
2. The browser fetches 16 MiB chunks from the Cloudflare Worker at
   `https://znertia-download.zerodisplacement-co.workers.dev/`. Each request
   maps to one part and one byte range; the Worker returns GitHub's upstream
   `206` body untouched (native streaming), so it spends almost no CPU and
   never hits the Free-plan CPU limit.
3. Chunks are written at their absolute positions in the saved file with up
   to four in flight, progress/ETA shown in the page, automatic retries with
   resume from the last written byte, and cancellation.
4. Browsers without File System Access (Firefox/Safari/mobile) get a direct
   two-part fallback: download `part1` and `part2` and combine them with
   `cat` or `copy /b`, then verify the SHA-256.

There are no download statistics. `assets/config.js` is the single place for
release metadata (`filename`, `size_bytes`, `sha256`, `chunk_size`,
`endpoint`, `parts[]`). To add a version, add an entry to `releases`; the
version list and button update automatically.

## Worker API

`worker.js` is deployed as `znertia-download`:

| Route | Behaviour |
| --- | --- |
| `GET /` | `302` to the website `download.html` (old links stop hitting a CPU-heavy stitch) |
| `GET /info` | JSON release metadata |
| `GET /part/1?start=N&end=N` | `206` byte range of part 1 (inclusive offsets, max 64 MiB per request) |
| `GET /part/2?start=N&end=N` | `206` byte range of part 2 |
| `GET /part/1` + `Range: bytes=a-b` | same as query form (explicit range only) |

The Worker adds CORS headers and validates that upstream returned exactly the
requested `Content-Range` before passing the body through. It never reads or
transforms the bytes in JavaScript.

Redeploy the Worker from this folder with:

```sh
npx wrangler deploy worker.js --name znertia-download --compatibility-date 2026-12-24
```

## ISO release parts

The installable ISO is stored in this repository's GitHub Release (tag
`latest`) as two equal parts because GitHub release assets must stay under
2 GiB each:

| Asset | Size (bytes) |
| --- | --- |
| `znertia-1.0.iso.part1` | 1,314,469,888 |
| `znertia-1.0.iso.part2` | 1,314,469,888 |
| Combined `znertia-1.0.iso` | 2,628,939,776 |

Concatenated SHA-256:

```text
efa8bb02e59ef887fec98956ee267c713c21fdfd4d64716798e37088d14dfd5d  znertia-1.0.iso
```

## Hosting on GitHub Pages

1. Create a GitHub repo, upload the **contents of this folder** to the
   repo root (`index.html` must be at the root — not inside a subfolder).
2. Repo → Settings → Pages → deploy from the `main` branch.
3. Your site is live at `https://<user>.github.io/<repo>/`.

⚠️ The ISO itself is **not** in this folder or repo: GitHub repos reject
single files over 100 MB. It lives split into parts as GitHub *Release*
assets, and the range downloader reassembles it in the browser.

## Editing

- Contact links (email / Discord / X): `assets/config.js` — one place.
- Release metadata / download endpoint: `assets/config.js`.
- Page copy: the HTML files (look for `PLACEHOLDER` comments).
- Theme/fonts: `assets/style.css` + `assets/fonts/` (embedded woff2).
- The ASCII banner is generated into `assets/ascii.js` from `ZAscii` art.
