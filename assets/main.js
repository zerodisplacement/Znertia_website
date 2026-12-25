// Znertia frontend behaviour (fully static — no backend, no network beyond
// the configured download endpoints):
// ASCII banners, version selector, config-driven links, the range-based ISO
// downloader (browser stitches chunks into one file), and direct-part fallback.
(function () {
  "use strict";
  var cfg = window.ZNERTIA_CONFIG || {};

  /* ---------------------------------------------------------- ASCII art */
  document.querySelectorAll("[data-ascii]").forEach(function (el) {
    if (window.ZNERTIA_ASCII) el.textContent = window.ZNERTIA_ASCII;
  });

  /* ------------------------------------------------- config-driven links */
  document.querySelectorAll("[data-config]").forEach(function (el) {
    var key = el.getAttribute("data-config");
    if (key === "email") {
      el.textContent = cfg.email || el.textContent;
      if (cfg.emailHref) el.setAttribute("href", cfg.emailHref);
    } else if (key === "discord") {
      if (cfg.discordUrl) el.setAttribute("href", cfg.discordUrl);
    } else if (key === "x") {
      if (cfg.xUrl) el.setAttribute("href", cfg.xUrl);
    }
  });

  var yearEl = document.getElementById("year");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  /* ------------------------------------------- radial grey-noise backdrop
     Grey noise on black. Density is normalized by distance from the
     centre of the screen: 0.95 at the centre, fading smoothly to 0.1 at
     the farthest corner — never reaching 0:
        p(d) = 0.1 + 0.85 * (1 - d)^1.15,   d in [0, 1]
     Particle brightness also scales toward the centre, so the middle
     carries visibly more grain while the edges stay faint.
     Rendered at 1/2 resolution and upscaled (pixelated) for fine grain.
     Particle brightness is kept low (grey 10..38, canvas opacity .4 in
     style.css) so text sitting directly on the background stays readable.
     Regenerated on resize (debounced). */
  function makeNoiseBg() {
    var canvas = document.getElementById("noise-bg");
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.id = "noise-bg";
      canvas.setAttribute("aria-hidden", "true");
      document.body.insertBefore(canvas, document.body.firstChild);
    }
    var SCALE = 2; // finer particles: each noise pixel is ~2 CSS px
    var w = Math.max(1, Math.ceil(window.innerWidth / SCALE));
    var h = Math.max(1, Math.ceil(window.innerHeight / SCALE));
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext("2d");
    var img = ctx.createImageData(w, h);
    var data = img.data;
    var cx = (w - 1) / 2, cy = (h - 1) / 2;
    var maxD = Math.sqrt(cx * cx + cy * cy) || 1;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var dx = (x - cx) / maxD, dy = (y - cy) / maxD;
        var d = Math.sqrt(dx * dx + dy * dy);
        var p = 0.1 + 0.85 * Math.pow(1 - d, 1.15);
        var i = (y * w + x) * 4;
        if (Math.random() < p) {
          // brighter toward the centre, dimmer at the edges (max still 38)
          var spread = Math.round(29 * (0.45 + 0.55 * (1 - d)));
          var g = 10 + Math.floor(Math.random() * (spread + 1));
          data[i] = data[i + 1] = data[i + 2] = g;
        } else {
          data[i] = data[i + 1] = data[i + 2] = 10;
        }
        data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  makeNoiseBg();
  var noiseTimer = null;
  window.addEventListener("resize", function () {
    clearTimeout(noiseTimer);
    noiseTimer = setTimeout(makeNoiseBg, 200);
  });

  /* ------------------------------------------------------------ helpers */
  function formatBytes(b) {
    if (b == null || b < 0 || !isFinite(b)) return "size n/a";
    if (b === 0) return "0 B";
    var units = ["B", "KB", "MB", "GB", "TB"];
    var i = Math.floor(Math.log(b) / Math.log(1024));
    if (i >= units.length) i = units.length - 1;
    return (b / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1) + " " + units[i];
  }

  function formatDuration(seconds) {
    if (seconds == null || !isFinite(seconds) || seconds < 0) return "";
    if (seconds < 60) return Math.round(seconds) + "s";
    var m = Math.floor(seconds / 60);
    var s = Math.round(seconds % 60);
    if (m < 60) return m + "m " + (s < 10 ? "0" : "") + s + "s";
    var h = Math.floor(m / 60);
    m = m % 60;
    return h + "h " + (m < 10 ? "0" : "") + m + "m";
  }

  function makeEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  }

  function abortError() {
    var err = new Error("Download canceled");
    err.name = "AbortError";
    return err;
  }

  function sleep(ms, signal) {
    return new Promise(function (resolve, reject) {
      if (signal && signal.aborted) { reject(abortError()); return; }
      var timer = setTimeout(done, ms);
      function done() {
        if (signal) signal.removeEventListener("abort", onAbort);
        resolve();
      }
      function onAbort() {
        clearTimeout(timer);
        reject(abortError());
      }
      if (signal) signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  /* ------------------------------------------------ release list helpers */
  function getReleases() {
    return (cfg && Array.isArray(cfg.releases)) ? cfg.releases : [];
  }

  function buildChunks(rel) {
    if (!rel || !Array.isArray(rel.parts) || !rel.parts.length) {
      throw new Error("This release has no download parts configured.");
    }
    if (typeof rel.endpoint !== "string" || !rel.endpoint) {
      throw new Error("This release has no download endpoint configured.");
    }
    var total = Number(rel.size_bytes);
    if (!isFinite(total) || total <= 0) throw new Error("This release has no valid size.");
    var chunkSize = Number(rel.chunk_size) || 16777216;
    if (!isFinite(chunkSize) || chunkSize <= 0) throw new Error("Invalid chunk size.");

    var chunks = [];
    var offset = 0;
    for (var i = 0; i < rel.parts.length; i++) {
      var partSize = Number(rel.parts[i] && rel.parts[i].size_bytes);
      if (!isFinite(partSize) || partSize <= 0) {
        throw new Error("Part " + (i + 1) + " has no valid size.");
      }
      for (var start = 0; start < partSize; start += chunkSize) {
        var end = Math.min(start + chunkSize - 1, partSize - 1);
        var length = end - start + 1;
        chunks.push({ part: i + 1, start: start, end: end, length: length, offset: offset });
        offset += length;
      }
    }
    if (offset !== total) {
      throw new Error("Release size (" + total + ") does not match its parts (" + offset + ").");
    }
    return chunks;
  }

  /* ------------------------------------------------------ direct fallback */
  function renderFallback(container, rel, opts) {
    opts = opts || {};
    if (!container) return;
    container.innerHTML = "";

    var panel = makeEl("section", "panel download-panel download-fallback");
    panel.appendChild(makeEl("h3", "", opts.title || "Download the two parts directly"));

    if (opts.message) {
      panel.appendChild(makeEl("p", "download-error", opts.message));
    }

    var noteText = opts.note ||
      "Your browser can't save the whole ISO as one stitched file here. Download both parts, then combine them with one command. (Chrome or Edge can save a single file automatically from this page.)";
    panel.appendChild(makeEl("p", "muted", noteText));

    if (typeof opts.onRetry === "function") {
      var retryWrap = makeEl("p", "");
      var retryBtn = makeEl("button", "btn", "Try again");
      retryBtn.type = "button";
      retryBtn.addEventListener("click", opts.onRetry);
      retryWrap.appendChild(retryBtn);
      panel.appendChild(retryWrap);
    }

    var partLinks = makeEl("div", "part-links");
    (rel.parts || []).forEach(function (part, i) {
      if (!part || !part.url) return;
      var link = makeEl("a", "btn ghost",
        "Download " + (part.filename || ("part " + (i + 1))) +
        " (" + formatBytes(part.size_bytes) + ")");
      link.href = part.url;
      link.rel = "noopener";
      partLinks.appendChild(link);
    });
    panel.appendChild(partLinks);

    var p1 = (rel.parts && rel.parts[0] && rel.parts[0].filename) || (rel.filename + ".part1");
    var p2 = (rel.parts && rel.parts[1] && rel.parts[1].filename) || (rel.filename + ".part2");
    var fn = rel.filename || "znertia-1.0.iso";

    panel.appendChild(makeEl("p", "small", "Then combine the two parts:"));
    var commands = makeEl("pre", "plaintext");
    commands.textContent =
      "Linux / macOS:\n" +
      "  cat " + p1 + " " + p2 + " > " + fn + "\n\n" +
      "Windows (Command Prompt):\n" +
      "  copy /b " + p1 + "+" + p2 + " " + fn;
    panel.appendChild(commands);

    if (rel.sha256) {
      panel.appendChild(makeEl("p", "small", "Verify the finished ISO (SHA-256):"));
      var verify = makeEl("pre", "plaintext");
      verify.textContent =
        "Linux / macOS:  sha256sum " + fn + "\n" +
        "Windows:        certutil -hashfile " + fn + " SHA256\n" +
        "Expected:       " + rel.sha256;
      panel.appendChild(verify);
    }

    container.appendChild(panel);
  }

  /* ------------------------------------------------------ progress panel */
  function createProgressUi(container, rel, onCancel) {
    container.innerHTML = "";
    var total = Number(rel.size_bytes) || 0;
    var doneBytes = 0;
    var startTime = performance.now();
    var lastPaint = 0;
    var status = "Starting download…";
    var started = false;
    var retrying = false;
    var active = true;

    var panel = makeEl("section", "panel download-panel download-progress");
    panel.appendChild(makeEl("h3", "", "Downloading " + (rel.filename || "ISO")));

    var head = makeEl("div", "progress-head");
    var percentEl = makeEl("span", "progress-percent mono", "0.0%");
    var bytesEl = makeEl("span", "progress-bytes mono", "0 B / " + formatBytes(total));
    head.appendChild(percentEl);
    head.appendChild(bytesEl);
    panel.appendChild(head);

    var track = makeEl("div", "progress-track");
    track.setAttribute("role", "progressbar");
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
    track.setAttribute("aria-valuenow", "0");
    track.setAttribute("aria-label", "ISO download progress");
    var fill = makeEl("div", "progress-fill");
    track.appendChild(fill);
    panel.appendChild(track);

    var stats = makeEl("div", "progress-stats muted small");
    var statusEl = makeEl("span", "progress-status", status);
    var speedEl = makeEl("span", "progress-speed", "");
    stats.appendChild(statusEl);
    stats.appendChild(speedEl);
    panel.appendChild(stats);

    var actions = makeEl("p", "download-actions");
    var cancelBtn = makeEl("button", "btn ghost download-cancel", "Cancel download");
    cancelBtn.type = "button";
    cancelBtn.addEventListener("click", function () {
      if (onCancel) onCancel();
    });
    actions.appendChild(cancelBtn);
    panel.appendChild(actions);

    container.appendChild(panel);

    function paint(force) {
      var now = performance.now();
      if (!force && now - lastPaint < 100) return;
      lastPaint = now;
      var clamped = Math.max(0, Math.min(doneBytes, total));
      var pct = total > 0 ? (clamped / total) * 100 : 0;
      fill.style.width = pct.toFixed(2) + "%";
      track.setAttribute("aria-valuenow", String(Math.round(pct)));
      percentEl.textContent = pct.toFixed(1) + "%";
      bytesEl.textContent = formatBytes(clamped) + " / " + formatBytes(total);

      if (doneBytes > 0 && active) {
        var elapsed = Math.max((now - startTime) / 1000, 0.001);
        var speed = doneBytes / elapsed;
        var eta = speed > 0 ? Math.max(0, total - doneBytes) / speed : 0;
        speedEl.textContent = formatBytes(speed) + "/s · " + formatDuration(eta) + " left";
      } else {
        speedEl.textContent = "";
      }
      statusEl.textContent = status;
    }

    paint(true);

    return {
      addBytes: function (n) {
        if (n <= 0) return;
        doneBytes += n;
        if (!started || retrying) {
          started = true;
          retrying = false;
          status = "Downloading…";
          paint(true);
          return;
        }
        paint(false);
      },
      retry: function (attempt) {
        retrying = true;
        status = "Connection interrupted — retrying (attempt " + attempt + ")…";
        paint(true);
      },
      setStatus: function (text) {
        status = text;
        paint(true);
      },
      success: function () {
        active = false;
        doneBytes = total;
        status = "Download complete.";
        paint(true);
        actions.innerHTML = "";
        var done = makeEl("p", "small download-success-text",
          "Saved as " + (rel.filename || "the ISO") +
          (rel.sha256 ? ". Verify it with the SHA-256 below." : "."));
        panel.appendChild(done);
        if (rel.sha256) {
          var verify = makeEl("pre", "plaintext download-checksum");
          verify.textContent =
            "sha256sum " + (rel.filename || "znertia-1.0.iso") + "\n" +
            "# expected: " + rel.sha256;
          panel.appendChild(verify);
        }
      },
      canceled: function () {
        active = false;
        status = "Download canceled. Press the Download button again to restart.";
        paint(true);
        actions.innerHTML = "";
      },
      fail: function (message, onRetry, onFallback) {
        active = false;
        status = "Download failed — " + message;
        paint(true);
        actions.innerHTML = "";
        if (typeof onRetry === "function") {
          var again = makeEl("button", "btn", "Try again");
          again.type = "button";
          again.addEventListener("click", onRetry);
          actions.appendChild(again);
        }
        if (typeof onFallback === "function") {
          var fb = makeEl("button", "btn ghost", "Direct part downloads");
          fb.type = "button";
          fb.addEventListener("click", onFallback);
          actions.appendChild(fb);
        }
      },
      getDoneBytes: function () { return doneBytes; },
    };
  }

  /* --------------------------------------------------- chunked downloader */
  async function streamChunk(rel, chunk, writable, signal, ui) {
    var endpoint = rel.endpoint.replace(/\/+$/, "") + "/";
    var partSize = Number(rel.parts[chunk.part - 1].size_bytes);
    var maxAttempts = 6;
    var received = 0;
    var attempt = 0;
    var lastError = null;

    while (received < chunk.length) {
      if (signal.aborted) throw abortError();
      attempt += 1;
      if (attempt > maxAttempts) {
        throw lastError || new Error("Download failed after repeated attempts.");
      }

      var start = chunk.start + received;
      var end = chunk.end;
      var reader = null;

      try {
        var url = endpoint + "part/" + chunk.part + "?start=" + start + "&end=" + end;
        var res = await fetch(url, { signal: signal, cache: "no-store" });

        if (res.status !== 206) {
          if (res.body) { try { await res.body.cancel(); } catch (_) {} }
          var httpErr = new Error("Server returned HTTP " + res.status + ".");
          if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
            httpErr.fatal = true;
          }
          throw httpErr;
        }

        var contentRange = (res.headers.get("Content-Range") || "").trim();
        var m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(contentRange);
        if (!m || Number(m[1]) !== start || Number(m[2]) !== end || Number(m[3]) !== partSize || !res.body) {
          if (res.body) { try { await res.body.cancel(); } catch (_) {} }
          var rangeErr = new Error("Unexpected Content-Range: " + contentRange);
          rangeErr.fatal = true;
          throw rangeErr;
        }

        reader = res.body.getReader();
        while (true) {
          var step = await reader.read();
          if (step.done) break;
          var value = step.value;
          if (!value || !value.byteLength) continue;
          if (received + value.byteLength > chunk.length) {
            var overflowErr = new Error("Server sent more data than requested.");
            overflowErr.fatal = true;
            throw overflowErr;
          }
          try {
            await writable.write({
              type: "write",
              position: chunk.offset + received,
              data: value,
            });
          } catch (writeErr) {
            var diskErr = new Error("Could not write the file: " +
              (writeErr && writeErr.message ? writeErr.message : String(writeErr)));
            diskErr.fatal = true;
            throw diskErr;
          }
          received += value.byteLength;
          attempt = 0; // progress made: reset the consecutive-failure budget
          ui.addBytes(value.byteLength);
        }

        if (received < chunk.length) {
          throw new Error("Connection ended early.");
        }
      } catch (err) {
        if (signal.aborted || (err && err.name === "AbortError")) throw abortError();
        if (err && err.fatal) throw err;

        lastError = err;
        if (reader) { try { await reader.cancel(); } catch (_) {} }

        if (attempt >= maxAttempts) {
          throw new Error((err && err.message) ? err.message : String(err));
        }
        var delay = Math.min(500 * Math.pow(2, attempt - 1), 8000);
        ui.retry(attempt, delay);
        await sleep(delay, signal);
      }
    }
  }

  async function downloadToWritable(rel, writable, signal, ui) {
    var chunks = buildChunks(rel);
    var next = 0;
    var concurrency = Math.min(4, chunks.length);

    async function worker() {
      while (true) {
        if (signal.aborted) throw abortError();
        var index = next;
        next += 1;
        if (index >= chunks.length) return;
        await streamChunk(rel, chunks[index], writable, signal, ui);
      }
    }

    var workers = [];
    for (var i = 0; i < concurrency; i++) workers.push(worker());
    await Promise.all(workers);

    if (ui.getDoneBytes() !== Number(rel.size_bytes)) {
      throw new Error("Downloaded size does not match the expected ISO size.");
    }
  }

  var activeDownload = null;
  var pickerBusy = false;

  async function startDownload(rel, container) {
    container = container || document.getElementById("download-area");
    if (!container) return;
    if (activeDownload || pickerBusy) {
      if (container.scrollIntoView) container.scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }

    if (!rel) rel = getReleases()[0];
    if (!rel) {
      renderFallback(container, { filename: "znertia-1.0.iso", parts: [] }, {
        title: "Download unavailable",
        message: "No release is configured on this page.",
      });
      return;
    }

    var chunks;
    try {
      chunks = buildChunks(rel);
    } catch (err) {
      renderFallback(container, rel, {
        title: "Download configuration error",
        message: err && err.message ? err.message : String(err),
      });
      return;
    }

    if (typeof window.showSaveFilePicker !== "function") {
      renderFallback(container, rel, {
        note: "This browser can't save the stitched ISO as a single file directly. Download the two parts below and combine them, or open this page in Chrome or Edge to save one file automatically.",
      });
      return;
    }

    var fileHandle;
    pickerBusy = true;
    try {
      fileHandle = await window.showSaveFilePicker({
        suggestedName: rel.filename || "znertia-1.0.iso",
        types: [{
          description: "Znertia disk image",
          accept: { "application/octet-stream": [".iso"] },
        }],
      });
    } catch (err) {
      if (err && err.name === "AbortError") return; // user closed the save dialog
      renderFallback(container, rel, {
        title: "Couldn't open the save dialog",
        message: (err && err.message) ? err.message : String(err),
      });
      return;
    } finally {
      pickerBusy = false;
    }

    var abortController = new AbortController();
    var ui = createProgressUi(container, rel, function () {
      abortController.abort();
    });
    activeDownload = { abort: abortController };

    var writable = null;
    try {
      writable = await fileHandle.createWritable();
      await downloadToWritable(rel, writable, abortController.signal, ui);
      await writable.close();
      ui.success();
    } catch (err) {
      var aborted = abortController.signal.aborted || (err && err.name === "AbortError");
      if (!aborted) abortController.abort();
      if (writable) {
        try { await writable.abort(); } catch (_) {}
      }
      if (aborted) {
        ui.canceled();
      } else {
        var message = (err && err.message) ? err.message : String(err);
        ui.fail(
          message,
          function () { startDownload(rel, container); },
          function () {
            renderFallback(container, rel, {
              title: "Direct download",
              onRetry: function () { startDownload(rel, container); },
            });
          },
        );
      }
    } finally {
      activeDownload = null;
    }
  }

  /* ------------------------------------------------ downloads page */
  var versionList = document.getElementById("version-list");
  var downloadBtn = document.getElementById("download-btn");
  var selected = null;

  function selectRelease(rel, announce) {
    selected = rel;
    if (versionList) {
      versionList.querySelectorAll(".version-option").forEach(function (b) {
        var on = b.getAttribute("data-filename") === rel.filename;
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
    }
    if (downloadBtn) {
      downloadBtn.removeAttribute("disabled");
      // Primary path: a normal single-file download link (Internet Archive).
      // If a release has no direct URL, fall back to the thankyou/range page.
      downloadBtn.removeAttribute("download");
      downloadBtn.href = rel.download_url ||
        ("thankyou.html?f=" + encodeURIComponent(rel.filename) +
         "&v=" + encodeURIComponent(rel.version));
      downloadBtn.textContent = "Download Znertia " + rel.version + "  ↓";
    }
    if (announce) {
      var s = document.getElementById("selected-version");
      if (s) s.textContent = "Selected: Znertia " + rel.version + " (" + rel.filename + ")";
    }
    var shaEl = document.getElementById("expected-sha");
    if (shaEl && rel.sha256) shaEl.textContent = rel.sha256;
  }

  function renderReleases(list) {
    if (!versionList || !list || !list.length) return;
    versionList.innerHTML = "";
    list.forEach(function (rel) {
      var li = document.createElement("li");
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "version-option";
      btn.setAttribute("aria-pressed", "false");
      btn.setAttribute("data-filename", rel.filename);
      btn.innerHTML =
        '<span class="ver">Znertia ' + rel.version + "</span>" +
        '<span class="mono">' + rel.filename + "</span>" +
        '<span class="meta">' + formatBytes(rel.size_bytes) + "</span>";
      btn.addEventListener("click", function () { selectRelease(rel, true); });
      li.appendChild(btn);
      versionList.appendChild(li);
    });
    selectRelease(list[0], false); // newest/first is pre-selected
  }

  if (versionList) {
    renderReleases(getReleases());
  }

  if (downloadBtn) {
    downloadBtn.addEventListener("click", function (ev) {
      if (!selected) return;
      // Fire-and-forget country log (Worker POSTs only; no file served).
      // Never blocks the download — errors are ignored.
      if (selected.endpoint) {
        try { fetch(selected.endpoint, { method: "POST", mode: "no-cors", keepalive: true }).catch(function () {}); } catch (e) {}
      }
      // Direct single-file download (Internet Archive): let the browser handle
      // it normally. Only intercept when the release has no direct URL.
      if (selected.download_url) return;
      ev.preventDefault();
      startDownload(selected, document.getElementById("download-area"));
    });
  }

  var mirrorBtn = document.getElementById("mirror-download-btn");
  if (mirrorBtn) {
    mirrorBtn.addEventListener("click", function (ev) {
      ev.preventDefault();
      if (!selected) return;
      startDownload(selected, document.getElementById("download-area"));
    });
  }

  /* ------------------------------------------------- thank-you page */
  // Main button is the direct single-file download when configured;
  // the mirror button starts the browser-stitched range downloader.
  var manual = document.getElementById("manual-link");
  if (manual) {
    var q = new URLSearchParams(location.search);
    var file = (q.get("f") || "").split(/[\\/]/).pop();
    var rel = null;
    getReleases().forEach(function (r) {
      if (r.filename === file) rel = r;
    });
    if (!rel) rel = getReleases()[0] || null;

    var fn = document.getElementById("thanks-filename");
    if (fn && rel) fn.textContent = rel.filename;

    var area = document.getElementById("download-area");
    if (rel && rel.download_url) {
      manual.setAttribute("href", rel.download_url);
      manual.removeAttribute("download");
    } else {
      manual.setAttribute("href", "download.html");
      manual.addEventListener("click", function (ev) {
        if (!rel) return;
        ev.preventDefault();
        startDownload(rel, area);
      });
    }

    var thanksMirror = document.getElementById("mirror-download-btn");
    if (thanksMirror) {
      thanksMirror.addEventListener("click", function (ev) {
        ev.preventDefault();
        if (!rel) return;
        startDownload(rel, area);
      });
    }
  }
})();
