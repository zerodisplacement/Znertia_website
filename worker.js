export default {
  async fetch(request, env, ctx) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }
    const PART_URLS = [
      "https://github.com/zerodisplacement/znertia-website/releases/download/latest/znertia-1.0.iso.part1",
      "https://github.com/zerodisplacement/znertia-website/releases/download/latest/znertia-1.0.iso.part2",
    ];
    const FILENAME = "znertia-1.0.iso";
    const headResponses = await Promise.all(
      PART_URLS.map((url) => fetch(url, { method: "HEAD", redirect: "follow" }))
    );
    let totalSize = 0;
    for (const res of headResponses) {
      if (!res.ok) return new Response(`Upstream file error: ${res.status}`, { status: 502 });
      totalSize += Number(res.headers.get("content-length") || 0);
    }
    const headers = new Headers({
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${FILENAME}"`,
      "Cache-Control": "no-store",
    });
    if (totalSize > 0) headers.set("Content-Length", String(totalSize));
    if (request.method === "HEAD") return new Response(null, { status: 200, headers });

    let partIndex = 0;
    let offset = 0;
    let reader = null;
    let response = null;

    async function openNext() {
      if (partIndex >= PART_URLS.length) return false;
      const url = PART_URLS[partIndex];
      const reqHeaders = offset > 0 ? { Range: `bytes=${offset}-` } : {};
      console.log("fetching", partIndex, offset, reqHeaders);
      response = await fetch(url, { redirect: "follow", headers: reqHeaders });
      console.log("fetched", partIndex, response.status, response.headers.get("content-length"), response.headers.get("content-range"));
      if (!response.ok && response.status !== 206) throw new Error(`part ${partIndex + 1} HTTP ${response.status}`);
      reader = response.body.getReader();
      return true;
    }

    const stream = new ReadableStream({
      async pull(controller) {
        try {
          if (!reader && !(await openNext())) { controller.close(); return; }
          for (;;) {
            const { done, value } = await reader.read();
            if (!done) {
              offset += value.byteLength;
              controller.enqueue(value);
              return;
            }
            console.log("part done", partIndex, "bytes", offset);
            partIndex += 1;
            offset = 0;
            reader = null;
            response = null;
            if (partIndex >= PART_URLS.length) { controller.close(); return; }
            if (!(await openNext())) { controller.close(); return; }
          }
        } catch (err) {
          console.error("WORKER_ERR", partIndex, offset, err && (err.stack || err.message) || String(err));
          controller.error(err);
        }
      },
      async cancel(reason) {
        console.log("client cancel", reason);
        try { if (reader) await reader.cancel(reason); } catch (e) {}
      }
    });
    return new Response(stream, { status: 200, headers });
  }
};
