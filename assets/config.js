// =====================================================================
//  Znertia site configuration — contact links + release list.
//  Fully static frontend: no build step. Downloads use the Cloudflare
//  Worker below as a byte-range pass-through to the split GitHub Release
//  parts; the browser writes the ranges into one local ISO file.
//  To add a version: add an entry to `releases` (first is preselected).
// =====================================================================
window.ZNERTIA_CONFIG = {
  // Contact / community links (about page + footer)
  email: "zerodisplacement.co@gmail.com",
  emailHref: "mailto:zerodisplacement.co@gmail.com",
  discordUrl: "https://discord.gg/Ss6n2ygJsM",
  xUrl: "https://x.com/zerodisplace",

  // Release metadata + download endpoints.
  // `endpoint` is the range pass-through Worker; `/part/{1|2}?start=..&end=..`
  // returns raw bytes for one part. `parts[].url` are the direct GitHub mirrors
  // used by the two-part fallback (and for reference).
  releases: [
    {
      version: "1.0",
      filename: "znertia-1.0.iso",
      size_bytes: 2628939776,
      sha256: "efa8bb02e59ef887fec98956ee267c713c21fdfd4d64716798e37088d14dfd5d",
      // Primary one-click single-file download hosted by Internet Archive.
      download_url: "https://archive.org/download/znertia-1.0/znertia-1.0.iso",
      archive_url: "https://archive.org/details/znertia-1.0",
      // Alternate browser-stitched download (Cloudflare Worker -> GitHub parts).
      chunk_size: 16777216,
      endpoint: "https://znertia-download.zerodisplacement-co.workers.dev/",
      parts: [
        {
          filename: "znertia-1.0.iso.part1",
          url: "https://github.com/zerodisplacement/znertia-website/releases/download/latest/znertia-1.0.iso.part1",
          size_bytes: 1314469888,
        },
        {
          filename: "znertia-1.0.iso.part2",
          url: "https://github.com/zerodisplacement/znertia-website/releases/download/latest/znertia-1.0.iso.part2",
          size_bytes: 1314469888,
        },
      ],
    },
  ],
};
