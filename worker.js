// Znertia ISO range pass-through Worker.
//
// The ISO is stored in GitHub Releases as two 1,314,469,888-byte parts.
// Streaming/re-stitching the whole 2.63 GB file through a Worker's JS
// ReadableStream burns the Workers Free CPU budget and breaks Range/resume.
// Instead this Worker only resolves one bounded byte range per request and
// returns GitHub's response body untouched (native streaming). The website
// fetches those ranges directly and writes them into one local ISO file.
//
// The single-file ISO now lives on Internet Archive:
//   https://archive.org/download/znertia-1.0/znertia-1.0.iso
// The routes below keep the old download endpoint useful as a zero-CPU
// redirect and as the browser-stitched fallback path.
//
// Routes:
//   GET /, /iso, /download/iso             -> 302 to the Internet Archive ISO
//   GET /page, /site                       -> 302 to the website download page
//   GET /info                              -> release metadata (JSON)
//   GET /part/{1|2}?start=N&end=N          -> 206 byte range of that part
//   GET /part/{1|2} with Range: bytes=a-b  -> same as above (explicit range)
//
// start/end are inclusive offsets relative to the part, and a single
// request is capped at MAX_RANGE_BYTES so every invocation stays tiny.

const PART_URLS = [
  "https://github.com/zerodisplacement/znertia-website/releases/download/latest/znertia-1.0.iso.part1",
  "https://github.com/zerodisplacement/znertia-website/releases/download/latest/znertia-1.0.iso.part2",
];
const FILENAME = "znertia-1.0.iso";
const PART_SIZE = 1314469888;
const TOTAL_SIZE = 2628939776;
const SHA256 = "efa8bb02e59ef887fec98956ee267c713c21fdfd4d64716798e37088d14dfd5d";
const MAX_RANGE_BYTES = 64 * 1024 * 1024;
const ARCHIVE_ISO_URL = "https://archive.org/download/znertia-1.0/znertia-1.0.iso";
const ARCHIVE_DETAILS_URL = "https://archive.org/details/znertia-1.0";
const SITE_DOWNLOAD_URL = "https://znertia.zerodisplacement-co.workers.dev/download";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Range",
  "Access-Control-Expose-Headers":
    "Content-Range, Content-Length, Accept-Ranges, ETag, Last-Modified",
  "Access-Control-Max-Age": "86400",
};

function makeHeaders(extra) {
  const headers = new Headers(CORS_HEADERS);
  if (extra) {
    for (const [key, value] of Object.entries(extra)) headers.set(key, value);
  }
  return headers;
}

function jsonResponse(body, status = 200, extra) {
  const headers = makeHeaders(extra);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(body), { status, headers });
}

function parseOffset(value) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function parseRequestedRange(url, request) {
  const queryStart = url.searchParams.get("start");
  const queryEnd = url.searchParams.get("end");

  if (queryStart !== null || queryEnd !== null) {
    const start = parseOffset(queryStart);
    const end = parseOffset(queryEnd);
    if (start === null || end === null) return { error: "start and end must both be non-negative integers", status: 400 };
    return { start, end };
  }

  const rangeHeader = request.headers.get("Range");
  if (rangeHeader) {
    const match = /^bytes=(\d+)-(\d+)$/.exec(rangeHeader.trim());
    if (!match) return { error: "Range header must be of the form bytes=start-end", status: 400 };
    return { start: Number(match[1]), end: Number(match[2]) };
  }

  return { error: "Range required: use ?start=..&end=.. or a Range: bytes=start-end header", status: 400 };
}

async function handlePart(request, url, partNumber) {
  const partIndex = partNumber - 1;
  const parsed = parseRequestedRange(url, request);
  if (parsed.error) {
    return jsonResponse({ error: parsed.error }, parsed.status);
  }

  const { start, end } = parsed;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end >= PART_SIZE) {
    const headers = makeHeaders({ "Content-Range": `bytes */${PART_SIZE}` });
    headers.set("Content-Type", "application/json; charset=utf-8");
    headers.set("Cache-Control", "no-store");
    return new Response(
      JSON.stringify({ error: `Range must satisfy 0 <= start <= end < ${PART_SIZE}` }),
      { status: 416, headers },
    );
  }

  const length = end - start + 1;
  if (length > MAX_RANGE_BYTES) {
    return jsonResponse(
      { error: `Requested range is too large; maximum is ${MAX_RANGE_BYTES} bytes` },
      400,
    );
  }

  let upstream;
  try {
    upstream = await fetch(PART_URLS[partIndex], {
      method: "GET",
      redirect: "follow",
      headers: { Range: `bytes=${start}-${end}` },
    });
  } catch (err) {
    console.error("ZNERTIA_UPSTREAM_FETCH_ERROR", partNumber, start, end, err && (err.stack || err.message) || String(err));
    return jsonResponse({ error: "Upstream fetch failed" }, 502);
  }

  if (upstream.status !== 206 || !upstream.body) {
    const status = upstream.status;
    try {
      if (upstream.body) await upstream.body.cancel();
    } catch (_) {}
    console.error("ZNERTIA_UPSTREAM_BAD_STATUS", partNumber, start, end, status);
    return jsonResponse(
      { error: `Upstream returned HTTP ${status} instead of 206 Partial Content` },
      502,
    );
  }

  const expectedContentRange = `bytes ${start}-${end}/${PART_SIZE}`;
  const contentRange = (upstream.headers.get("Content-Range") || "").trim();
  if (contentRange !== expectedContentRange) {
    try {
      await upstream.body.cancel();
    } catch (_) {}
    console.error("ZNERTIA_UPSTREAM_BAD_RANGE", partNumber, expectedContentRange, contentRange);
    return jsonResponse(
      { error: "Upstream did not return the exact requested byte range" },
      502,
    );
  }

  const headers = new Headers(upstream.headers);
  for (const [key, value] of Object.entries(CORS_HEADERS)) headers.set(key, value);
  headers.set("Content-Type", "application/octet-stream");
  headers.set("Cache-Control", "no-store");

  if (request.method === "HEAD") {
    try {
      await upstream.body.cancel();
    } catch (_) {}
    return new Response(null, { status: 206, headers });
  }

  // Return the upstream body directly: no JS read loop, no per-byte CPU work.
  return new Response(upstream.body, { status: 206, headers });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: makeHeaders() });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return jsonResponse(
        { error: "Method not allowed" },
        405,
        { "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS" },
      );
    }

    if (url.pathname === "/" || url.pathname === "/index.html" ||
        url.pathname === "/iso" || url.pathname === "/download/iso") {
      // Legacy download links now go straight to the single-file Internet Archive copy.
      const headers = makeHeaders({ Location: ARCHIVE_ISO_URL });
      headers.set("Cache-Control", "no-store");
      return new Response(null, { status: 302, headers });
    }

    if (url.pathname === "/page" || url.pathname === "/site") {
      const headers = makeHeaders({ Location: SITE_DOWNLOAD_URL });
      headers.set("Cache-Control", "no-store");
      return new Response(null, { status: 302, headers });
    }

    if (url.pathname === "/info") {
      const info = {
        filename: FILENAME,
        total_size: TOTAL_SIZE,
        sha256: SHA256,
        download_url: ARCHIVE_ISO_URL,
        archive_url: ARCHIVE_DETAILS_URL,
        site_url: SITE_DOWNLOAD_URL,
        part_size: PART_SIZE,
        max_range_bytes: MAX_RANGE_BYTES,
        parts: PART_URLS.map((url, i) => ({
          part: i + 1,
          size_bytes: PART_SIZE,
          url,
        })),
      };
      const response = jsonResponse(info);
      if (request.method === "HEAD") {
        return new Response(null, { status: response.status, headers: response.headers });
      }
      return response;
    }

    const match = /^\/part\/([12])\/?$/.exec(url.pathname);
    if (match) {
      return handlePart(request, url, Number(match[1]));
    }

    return jsonResponse({ error: "Not found" }, 404);
  },
};
