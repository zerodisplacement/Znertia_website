// =====================================================================
//  Znertia site configuration — contact links + release list.
//  Fully static frontend. The download button links directly to the
//  Internet Archive ISO file; the Cloudflare Worker (logEndpoint) only
//  receives a POST on click to log the visitor's country code — it
//  serves no file content.
// =====================================================================
window.ZNERTIA_CONFIG = {
  // Contact / community links (about page + footer)
  email: "zerodisplacement.co@gmail.com",
  emailHref: "mailto:zerodisplacement.co@gmail.com",
  discordUrl: "https://discord.gg/Ss6n2ygJsM",
  xUrl: "https://x.com/zerodisplace",

  // Country-logging endpoint (POST only, no file served)
  logEndpoint: "https://znertia-download.zerodisplacement-co.workers.dev/",

  // Releases: `path` is the direct download URL for the ISO.
  releases: [
    {
      version: "1.0",
      filename: "znertia-1.0.iso",
      path: "https://archive.org/download/znertia-1.0/znertia-1.0.iso",
      size_bytes: 2628939776,
    },
  ],
};
