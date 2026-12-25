// Znertia frontend behaviour (fully static): ASCII banners,
// version selector with direct download, config-driven links,
// radial noise backdrop, and a fire-and-forget country log POST
// to the Worker when a download starts. No file bytes pass through JS.
(function () {
  "use strict";
  var cfg = window.ZNERTIA_CONFIG || {};

  /* ---------------------------------------------------------- ASCII art */
  /* On narrow screens the embedded latin-subset mono font lacks the
     block/box glyphs, so each device's fallback font renders them with
     a different advance width and the columns drift apart (glitchy).
     There, render the same art as SVG shapes on a fixed grid instead.
     Wider screens keep the original text rendering unchanged. */
  var asciiMq = window.matchMedia("(max-width: 700px)");
  function asciiSvg(art) {
    var lines = art.split("\n");
    var rows = lines.length;
    var cols = 0;
    lines.forEach(function (l) { if (l.length > cols) cols = l.length; });
    var cw = 6, ch = 11, sw = 1.7;
    var blocks = "", strokes = "";
    lines.forEach(function (line, r) {
      var y = r * ch, ym = y + ch / 2, yb = y + ch;
      for (var c = 0; c < line.length; c++) {
        var x = c * cw, xm = x + cw / 2, xr = x + cw;
        var d = "";
        switch (line[c]) {
          case "█": blocks += "M" + x + " " + y + "h" + cw + "v" + ch + "h-" + cw + "Z"; break;
          case "═": d = "M" + x + " " + ym + "H" + xr; break;
          case "║": d = "M" + xm + " " + y + "V" + yb; break;
          case "╔": d = "M" + xm + " " + yb + "V" + ym + "H" + xr; break;
          case "╗": d = "M" + x + " " + ym + "H" + xm + "V" + yb; break;
          case "╚": d = "M" + xm + " " + y + "V" + ym + "H" + xr; break;
          case "╝": d = "M" + x + " " + ym + "H" + xm + "V" + y; break;
        }
        if (d) strokes += d;
      }
    });
    return (
      '<svg class="ascii-art-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
      cols * cw + " " + rows * ch +
      '" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">' +
      '<path d="' + blocks + '" fill="currentColor"/>' +
      '<path d="' + strokes + '" fill="none" stroke="currentColor" stroke-width="' + sw + '"/>' +
      "</svg>"
    );
  }
  function renderAscii() {
    if (!window.ZNERTIA_ASCII) return;
    var useSvg = asciiMq.matches;
    document.querySelectorAll("[data-ascii]").forEach(function (el) {
      if (useSvg) el.innerHTML = asciiSvg(window.ZNERTIA_ASCII);
      else el.textContent = window.ZNERTIA_ASCII;
    });
  }
  renderAscii();
  if (asciiMq.addEventListener) asciiMq.addEventListener("change", renderAscii);

  /* ------------------------------------------------- config-driven links */
  document.querySelectorAll("[data-config]").forEach(function (el) {
    var key = el.getAttribute("data-config");
    if (key === "email") {
      // Icon-only links contain an SVG: never overwrite it with text.
      if (!el.querySelector("svg")) el.textContent = cfg.email || el.textContent;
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
      // Redirect to the thank-you page, which auto-starts the download.
      // No `download` attribute here or the browser would save the
      // thank-you page itself instead of navigating to it.
      downloadBtn.removeAttribute("download");
      downloadBtn.href =
        "thankyou.html?f=" + encodeURIComponent(rel.filename) +
        "&v=" + encodeURIComponent(rel.version);
      downloadBtn.textContent = "Download Znertia " + rel.version + "  ↓";
    }
    if (announce) {
      var s = document.getElementById("selected-version");
      if (s) s.textContent = "Selected: Znertia " + rel.version + " (" + rel.filename + ")";
    }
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
    renderReleases(cfg.releases || []);
  }

  // Fire-and-forget country log on click. The click itself navigates
  // to thankyou.html, which auto-starts the download (see below).
  if (downloadBtn && cfg.logEndpoint) {
    downloadBtn.addEventListener("click", function () {
      try {
        fetch(cfg.logEndpoint, { method: "POST", mode: "no-cors", keepalive: true }).catch(function () {});
      } catch (e) { /* logging must never interfere with the download */ }
    });
  }

  /* ------------------------------------------------- thank-you page */
  // Auto-start the ISO download shortly after arrival; the manual
  // button on the page is the fallback if this attempt is blocked.
  var manual = document.getElementById("manual-link");
  if (manual) {
    var q = new URLSearchParams(location.search);
    var file = (q.get("f") || "").split(/[\\/]/).pop();
    var rel = null;
    (cfg.releases || []).forEach(function (r) {
      if (r.filename === file) rel = r;
    });
    if (!rel) rel = (cfg.releases && cfg.releases[0]) || { filename: "znertia-1.0.iso", path: "https://archive.org/download/znertia-1.0/znertia-1.0.iso" };
    manual.setAttribute("href", rel.path);
    var fn = document.getElementById("thanks-filename");
    if (fn) fn.textContent = rel.filename;
    setTimeout(function () {
      var a = document.createElement("a");
      a.href = rel.path;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }, 600);
  }
})();
