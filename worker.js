export default {
  async fetch(request) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }

    const PART_URLS = [
      "https://github.com/zerodisplacement/znertia-website/releases/download/latest/znertia-1.0.iso.part1",
      "https://github.com/zerodisplacement/znertia-website/releases/download/latest/znertia-1.0.iso.part2",
    ];
    const FILENAME = "znertia-1.0.iso";
    const PART_SIZE = 1314469888;
    const TOTAL_SIZE = 2628939776;

    const headers = new Headers({
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${FILENAME}"`,
      "Cache-Control": "no-store",
    });

    if (request.method === "HEAD") {
      headers.set("Content-Length", String(TOTAL_SIZE));
      return new Response(null, { status: 200, headers });
    }

    let partIndex = 0;
    let offset = 0;
    let reader = null;
    let failures = 0;

    async function openPart() {
      const url = PART_URLS[partIndex];
      const partHeaders = offset > 0 ? { Range: `bytes=${offset}-` } : {};
      const response = await fetch(url, { redirect: "follow", headers: partHeaders });

      if (response.status === 416 && offset >= PART_SIZE) {
        partIndex += 1;
        offset = 0;
        return false;
      }
      if (!response.ok && response.status !== 206) {
        throw new Error(`part ${partIndex + 1} HTTP ${response.status}`);
      }
      if (!response.body) {
        throw new Error(`part ${partIndex + 1} has no body`);
      }
      reader = response.body.getReader();
      return true;
    }

    const stream = new ReadableStream({
      async pull(controller) {
        for (;;) {
          try {
            if (!reader) {
              if (!(await openPart())) {
                if (partIndex >= PART_URLS.length) {
                  controller.close();
                  return;
                }
                continue;
              }
            }

            const { done, value } = await reader.read();
            if (!done) {
              offset += value.byteLength;
              failures = 0;
              controller.enqueue(value);
              return;
            }

            // This part finished; move to the next one (or close at the end).
            try { await reader.cancel(); } catch (_) {}
            reader = null;
            partIndex += 1;
            offset = 0;
            failures = 0;
            if (partIndex >= PART_URLS.length) {
              controller.close();
              return;
            }
          } catch (err) {
            failures += 1;
            console.error("WORKER_ERR", partIndex, offset, failures, err && (err.stack || err.message) || String(err));
            try { if (reader) await reader.cancel(); } catch (_) {}
            reader = null;
            if (failures > 12) {
              controller.error(err);
              return;
            }
            await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * failures, 5000)));
          }
        }
      },
      async cancel(reason) {
        try { if (reader) await reader.cancel(reason); } catch (_) {}
      },
    });

    headers.set("Content-Length", String(TOTAL_SIZE));
    return new Response(stream, { status: 200, headers });
  },
};
