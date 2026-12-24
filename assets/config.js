// =====================================================================
//  Znertia site configuration — contact links + release list.
//  Fully static frontend: no backend. Downloads go to the Cloudflare
//  Worker below, which streams the split GitHub Release parts
//  stitched together as one ISO file.
//  To add a version: add an entry to `releases` (first is preselected).
// =====================================================================
window.ZNERTIA_CONFIG = {
  // Contact / community links (about page + footer)
  email: "zerodisplacement.co@gmail.com",
  emailHref: "mailto:zerodisplacement.co@gmail.com",
  discordUrl: "https://discord.gg/Ss6n2ygJsM",
  xUrl: "https://x.com/zerodisplace",

  // Download URLs (Cloudflare Worker stitching the GitHub Release parts)
  releases: [
    { version: "1.0", filename: "znertia-1.0.iso", path: "https://znertia-download.zerodisplacement-co.workers.dev/", size_bytes: 2628939776 }
  ]
};
