# Znertia website — static edition

Fully static frontend: plain HTML/CSS/JS, **no backend, no build step**.
Open `index.html` in a browser, or serve the folder with any static host.

## Layout

```
index.html  install.html  download.html  thankyou.html  about.html  <- pages
assets/     style.css / main.js / config.js / ascii.js, fonts/, img/
```

## The download button

Downloads go to the Cloudflare Worker at
`https://znertia-download.zerodisplacement-co.workers.dev/`, which
streams the ISO's split GitHub Release parts stitched together as one
file. Clicking Download goes to `thankyou.html`, which auto-starts the
Worker download (with a manual "click here" fallback); without JS the
button hits the Worker directly. There are no download statistics.

The Worker URL lives in `assets/config.js` (`releases[].path`) — that is
the one place to change it. To offer multiple versions, add entries to
`releases`; the version list and button update automatically.

## Hosting on GitHub Pages

1. Create a GitHub repo, upload the **contents of this folder** to the
   repo root (`index.html` must be at the root — not inside a subfolder).
2. Repo → Settings → Pages → deploy from the `main` branch.
3. Your site is live at `https://<user>.github.io/<repo>/`.

⚠️ The ISO itself is **not** in this folder or repo: GitHub repos reject
single files over 100 MB. It lives split into parts as GitHub *Release*
assets, and the Cloudflare Worker serves them stitched. A copy of the
Worker script is kept next to this folder as `worker.js` for reference.

## Editing

- Contact links (email / Discord / X): `assets/config.js` — one place.
- Page copy: the HTML files (look for `PLACEHOLDER` comments).
- Theme/fonts: `assets/style.css` + `assets/fonts/` (embedded woff2).
- The ASCII banner is generated into `assets/ascii.js` from `ZAscii` art.
