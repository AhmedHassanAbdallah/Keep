/* VectorPDF — turns a laid-out HTML document into a true vector PDF.
 *
 * The browser does the layout (CSS, line wrapping, bidi ordering of words);
 * we read back the geometry and draw it into PDF operators ourselves:
 *   - text is shaped with HarfBuzz (correct Arabic joining & marks) and every
 *     glyph is drawn as vector outlines (one reusable Form XObject per glyph),
 *     so it stays sharp at any zoom level;
 *   - backgrounds, rounded corners and borders become vector paths;
 *   - images are embedded at their stored resolution (JPEG passed through).
 * Pages are split only between "atoms" (elements marked data-keep and every
 * word box), so no row or line of text is ever cut in half.
 */
(() => {
  "use strict";

  const PX = 0.75;                     // PDF points per CSS pixel
  const PAGE_W = 595.28, PAGE_H = 841.89; // A4 in points
  const DOC_WIDTH_PX = 700;            // width the document is laid out at
  const SIDE = (PAGE_W - DOC_WIDTH_PX * PX) / 2;
  const TOP = 38, BOTTOM = 58;         // page margins (pt); footer lives in the bottom margin
  const PAGE_CONTENT_PX = (PAGE_H - TOP - BOTTOM) / PX;
  const WEIGHTS = { 400: "Cairo-Regular.ttf", 600: "Cairo-SemiBold.ttf", 700: "Cairo-Bold.ttf", 800: "Cairo-ExtraBold.ttf" };

  // ---------------------------------------------------------------- shaping
  let hb = null;
  const fonts = {}; // weight -> { font, upem, glyphs: Map(gid -> commands), baseline }
  let initPromise = null;

  function init() {
    if (!initPromise) {
      initPromise = (async () => {
        hb = await import(new URL("vendor/harfbuzz/index.mjs", document.baseURI).href);
        await Promise.all(Object.entries(WEIGHTS).map(async ([w, file]) => {
          const buf = await (await fetch(new URL("fonts/" + file, document.baseURI))).arrayBuffer();
          const face = new hb.Face(new hb.Blob(buf), 0);
          fonts[w] = { font: new hb.Font(face), upem: face.upem, glyphs: new Map() };
        }));
        await Promise.all(Object.keys(WEIGHTS).map((w) => document.fonts.load(`${w} 20px Cairo`, "عربي abc 123")));
        measureBaselines();
      })().catch((e) => { initPromise = null; throw e; });
    }
    return initPromise;
  }

  // Where the browser puts the baseline inside an inline box, per weight (ratio of font-size).
  function measureBaselines() {
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;left:-9999px;top:0;font-size:100px;line-height:normal;white-space:nowrap;font-family:Cairo";
    document.body.appendChild(probe);
    for (const w of Object.keys(WEIGHTS)) {
      probe.innerHTML = `<span style="font-weight:${w}">عربي Ab</span><span style="display:inline-block;width:1px;height:0;vertical-align:baseline"></span>`;
      const t = probe.firstChild.getBoundingClientRect();
      const m = probe.lastChild.getBoundingClientRect();
      fonts[w].baseline = (m.bottom - t.top) / 100;
    }
    probe.remove();
  }

  function weightKey(w) {
    w = parseInt(w, 10) || 400;
    return Object.keys(WEIGHTS).reduce((best, k) => (Math.abs(k - w) < Math.abs(best - w) ? k : best), "400");
  }

  const shapeCache = new Map();
  function shape(text, wk, rtl) {
    const key = wk + (rtl ? "R" : "L") + text;
    let r = shapeCache.get(key);
    if (r) return r;
    const f = fonts[wk];
    const buf = new hb.Buffer();
    buf.addText(text);
    buf.setDirection(rtl ? hb.Direction.RTL : hb.Direction.LTR);
    buf.guessSegmentProperties();
    hb.shape(f.font, buf);
    const infos = buf.getGlyphInfos();
    const pos = buf.getGlyphPositions();
    let advance = 0;
    const glyphs = infos.map((g, i) => {
      const p = pos[i];
      const out = { gid: g.codepoint, x: advance + p.xOffset, y: p.yOffset };
      advance += p.xAdvance;
      return out;
    });
    r = { glyphs, advance }; // font units, visual (left-to-right) order
    shapeCache.set(key, r);
    return r;
  }

  function glyphCommands(wk, gid) {
    const f = fonts[wk];
    let c = f.glyphs.get(gid);
    if (!c) {
      c = f.font.glyphToJson(gid);
      f.glyphs.set(gid, c);
    }
    return c;
  }

  // ------------------------------------------------- text → directional runs
  const AR = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
  const LETTER_OR_DIGIT = /[A-Za-z0-9À-ɏ]/;
  const LATIN_LETTER = /[A-Za-zÀ-ɏ]/;

  function charClass(ch) {
    if (/\s/.test(ch)) return "W";
    if (AR.test(ch)) return "A";
    if (LETTER_OR_DIGIT.test(ch)) return "L";
    return "N";
  }

  // Split a string into runs that each have a single visual direction.
  function splitRuns(text, baseRtl) {
    const raw = [];
    for (const ch of text) {
      const c = charClass(ch);
      const last = raw[raw.length - 1];
      // Neutrals sandwiched inside a Latin/number token stay with it (2.5, a@b.com, REQ-01).
      if (last && (last.c === c || (last.c === "L" && c === "N") || (last.c === "N" && c === "L" && last.mixed))) {
        last.t += ch;
        if (c === "L") last.mixed = true;
        if (last.c === "N" && c === "L") last.c = "L";
      } else raw.push({ t: ch, c, mixed: c === "L" });
    }
    // Peel neutral characters off the ends of Latin tokens: "(Jotun)." -> "(", "Jotun", ")."
    const runs = [];
    for (const r of raw) {
      if (r.c !== "L") { runs.push(r); continue; }
      const m = r.t.match(/^([^A-Za-z0-9À-ɏ]*)(.*?)([^A-Za-z0-9À-ɏ]*)$/s);
      if (m[1]) runs.push({ t: m[1], c: "N" });
      if (m[2]) runs.push({ t: m[2], c: "L" });
      if (m[3]) runs.push({ t: m[3], c: "N" });
    }
    // Resolve direction (a simplified Unicode bidi rule set, enough for this use).
    const strongDir = (r) => (r.c === "A" ? "R" : LATIN_LETTER.test(r.t) ? "L" : "R");
    runs.forEach((r, i) => {
      if (r.c === "A") r.rtl = true;
      else if (r.c === "L") r.rtl = false;
      else if (r.c === "N") {
        let prev = null, next = null;
        for (let j = i - 1; j >= 0; j--) if (runs[j].c === "A" || runs[j].c === "L") { prev = strongDir(runs[j]); break; }
        for (let j = i + 1; j < runs.length; j++) if (runs[j].c === "A" || runs[j].c === "L") { next = strongDir(runs[j]); break; }
        r.rtl = prev && prev === next ? prev === "R" : baseRtl;
      }
    });
    return runs;
  }

  // Wrap every run of every text node in its own span so we can measure it.
  function wrapRuns(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) if (walker.currentNode.nodeValue.trim()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const baseRtl = getComputedStyle(node.parentElement).direction === "rtl";
      const frag = document.createDocumentFragment();
      for (const r of splitRuns(node.nodeValue, baseRtl)) {
        if (r.c === "W") { frag.appendChild(document.createTextNode(r.t)); continue; }
        const s = document.createElement("span");
        s.className = "vr";
        s.dataset.rtl = r.rtl ? "1" : "0";
        s.textContent = r.t;
        frag.appendChild(s);
      }
      node.parentNode.replaceChild(frag, node);
    }
  }

  // ------------------------------------------------------------- CSS helpers
  function parseColor(str) {
    if (!str || str === "transparent") return null;
    let m = str.match(/rgba?\(([^)]+)\)/);
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
      const a = p.length > 3 ? p[3] : 1;
      return a <= 0 ? null : { r: p[0] / 255, g: p[1] / 255, b: p[2] / 255, a };
    }
    m = str.match(/color\(srgb ([^)]+)\)/);
    if (m) {
      const p = m[1].split(/[\s/]+/).filter(Boolean).map(parseFloat);
      const a = p.length > 3 ? p[3] : 1;
      return a <= 0 ? null : { r: p[0], g: p[1], b: p[2], a };
    }
    return null;
  }
  function radius(v, w, h) {
    const n = parseFloat(v) || 0;
    return String(v).trim().endsWith("%") ? (n / 100) * Math.min(w, h) : n;
  }

  // ------------------------------------------------- DOM → display list (px)
  function collect(root) {
    const origin = root.getBoundingClientRect();
    const ops = [];
    const atoms = [];
    const rel = (r) => ({ x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height });

    (function walk(el) {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return;
      const r = rel(el.getBoundingClientRect());

      if (el.classList.contains("vr")) {
        const rect = el.getClientRects()[0];
        if (!rect || !rect.width) return;
        const b = rel(rect);
        const wk = weightKey(cs.fontWeight);
        ops.push({ type: "text", ...b, text: el.textContent, rtl: el.dataset.rtl === "1", size: parseFloat(cs.fontSize), wk, color: parseColor(cs.color) });
        atoms.push({ top: b.y, bottom: b.y + b.h });
        return;
      }
      if (el.hasAttribute("data-keep")) atoms.push({ top: r.y, bottom: r.y + r.h, el });
      if (el.hasAttribute("data-keep-next")) atoms.push({ top: r.y, bottom: r.y + r.h, el, next: true });

      const radii = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map((v) => radius(v, r.w, r.h));
      const bg = parseColor(cs.backgroundColor);
      if (bg && r.w && r.h) ops.push({ type: "box", ...r, radii, fill: bg });

      const sides = ["Top", "Right", "Bottom", "Left"].map((s) => ({
        w: parseFloat(cs[`border${s}Width`]) || 0,
        color: parseColor(cs[`border${s}Color`]),
        style: cs[`border${s}Style`],
      })).map((s) => (s.style === "none" || s.style === "hidden" || !s.color ? { ...s, w: 0 } : s));
      if (sides.some((s) => s.w > 0)) ops.push({ type: "border", ...r, radii, sides });

      if (el.tagName === "IMG" && el.naturalWidth) {
        ops.push({ type: "img", ...r, radii, src: el.currentSrc || el.src, nw: el.naturalWidth, nh: el.naturalHeight, fit: cs.objectFit, el });
      }
      for (const child of el.children) walk(child);
    })(root);

    // data-keep-next: keep the element together with the first atom that follows it.
    for (const a of atoms.filter((x) => x.next)) {
      const follower = atoms.filter((x) => x.el && !x.next && x.top >= a.bottom - 1).sort((p, q) => p.top - q.top)[0];
      if (follower) a.bottom = follower.bottom;
    }
    return { ops, atoms, height: root.getBoundingClientRect().height };
  }

  function paginate(height, atoms, pageH) {
    const pages = [];
    let top = 0;
    while (top < height - 0.5) {
      const limit = top + pageH;
      if (limit >= height) { pages.push({ top, bottom: height }); break; }
      const fits = (a) => a.bottom - a.top <= pageH;
      const cands = new Set([limit]);
      for (const a of atoms) {
        if (a.top > top + 1 && a.top <= limit) cands.add(a.top);
        if (a.bottom > top + 1 && a.bottom <= limit) cands.add(a.bottom);
      }
      let best = null;
      for (const y of [...cands].sort((p, q) => q - p)) {
        if (!atoms.some((a) => fits(a) && a.top < y - 0.5 && a.bottom > y + 0.5)) { best = y; break; }
      }
      if (best == null || best <= top + 1) best = limit;
      pages.push({ top, bottom: best });
      // Start the next page at the next piece of content, skipping blank space.
      const nextTop = Math.min(...atoms.filter((a) => a.top >= best - 0.5).map((a) => a.top), height);
      top = nextTop > best && nextTop - best < pageH / 3 ? nextTop : best;
    }
    return pages;
  }

  // ------------------------------------------------------------- PDF writer
  const enc = new TextEncoder();
  const f2 = (n) => {
    const s = (Math.round(n * 100) / 100).toString();
    return s === "-0" ? "0" : s;
  };
  const f6 = (n) => (Math.round(n * 1e6) / 1e6).toString(); // glyph scale factors are tiny (~0.01)

  async function deflate(bytes) {
    if (typeof CompressionStream === "undefined") return null;
    const cs = new CompressionStream("deflate");
    const out = new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer();
    return new Uint8Array(await out);
  }

  class Writer {
    constructor() { this.objs = []; }
    alloc() { this.objs.push(null); return this.objs.length; }
    set(n, dict, stream) { this.objs[n - 1] = { dict, stream }; }
    add(dict, stream) { const n = this.alloc(); this.set(n, dict, stream); return n; }
    async stream(dictParts, data, compress = true) {
      let bytes = typeof data === "string" ? enc.encode(data) : data;
      let filter = "";
      if (compress) {
        const z = await deflate(bytes);
        if (z && z.length < bytes.length) { bytes = z; filter = "/Filter /FlateDecode "; }
      }
      return this.add(`<< ${dictParts} ${filter}/Length ${bytes.length} >>`, bytes);
    }
    build(rootRef, infoRef) {
      const parts = [];
      let offset = 0;
      const push = (b) => { const u = typeof b === "string" ? enc.encode(b) : b; parts.push(u); offset += u.length; };
      push("%PDF-1.5\n");
      push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // binary marker comment
      const offsets = [];
      this.objs.forEach((o, i) => {
        offsets.push(offset);
        push(`${i + 1} 0 obj\n${o.dict}\n`);
        if (o.stream) { push("stream\n"); push(o.stream); push("\nendstream\n"); }
        push("endobj\n");
      });
      const xref = offset;
      push(`xref\n0 ${this.objs.length + 1}\n0000000000 65535 f \n`);
      push(offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join(""));
      push(`trailer\n<< /Size ${this.objs.length + 1} /Root ${rootRef} 0 R /Info ${infoRef} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
      return new Blob(parts, { type: "application/pdf" });
    }
  }

  function pdfTextString(s) {
    let hex = "FEFF";
    for (const ch of String(s)) {
      const cp = ch.codePointAt(0);
      if (cp > 0xffff) {
        const v = cp - 0x10000;
        hex += (0xd800 + (v >> 10)).toString(16).padStart(4, "0") + (0xdc00 + (v & 0x3ff)).toString(16).padStart(4, "0");
      } else hex += cp.toString(16).padStart(4, "0");
    }
    return `<${hex.toUpperCase()}>`;
  }

  // Rounded rectangle path in PDF space (y up). x,y = top-left corner.
  function rrectPath(x, y, w, h, radii) {
    const max = Math.min(w, h) / 2;
    const [tl, tr, br, bl] = radii.map((r) => Math.max(0, Math.min(r, max)));
    const k = 0.5523, y1 = y - h;
    if (!tl && !tr && !br && !bl) return `${f2(x)} ${f2(y1)} ${f2(w)} ${f2(h)} re`;
    return [
      `${f2(x + tl)} ${f2(y)} m`,
      `${f2(x + w - tr)} ${f2(y)} l`,
      tr ? `${f2(x + w - tr + k * tr)} ${f2(y)} ${f2(x + w)} ${f2(y - tr + k * tr)} ${f2(x + w)} ${f2(y - tr)} c` : "",
      `${f2(x + w)} ${f2(y1 + br)} l`,
      br ? `${f2(x + w)} ${f2(y1 + br - k * br)} ${f2(x + w - br + k * br)} ${f2(y1)} ${f2(x + w - br)} ${f2(y1)} c` : "",
      `${f2(x + bl)} ${f2(y1)} l`,
      bl ? `${f2(x + bl - k * bl)} ${f2(y1)} ${f2(x)} ${f2(y1 + bl - k * bl)} ${f2(x)} ${f2(y1 + bl)} c` : "",
      `${f2(x)} ${f2(y - tl)} l`,
      tl ? `${f2(x)} ${f2(y - tl + k * tl)} ${f2(x + tl - k * tl)} ${f2(y)} ${f2(x + tl)} ${f2(y)} c` : "",
      "h",
    ].filter(Boolean).join(" ");
  }

  function glyphStream(cmds) {
    const out = [];
    let cx = 0, cy = 0;
    for (const c of cmds) {
      const v = c.values;
      if (c.type === "M") { out.push(`${v[0]} ${v[1]} m`); cx = v[0]; cy = v[1]; }
      else if (c.type === "L") { out.push(`${v[0]} ${v[1]} l`); cx = v[0]; cy = v[1]; }
      else if (c.type === "Q") {
        const [qx, qy, x, y] = v;
        out.push(`${f2(cx + (2 / 3) * (qx - cx))} ${f2(cy + (2 / 3) * (qy - cy))} ${f2(x + (2 / 3) * (qx - x))} ${f2(y + (2 / 3) * (qy - y))} ${x} ${y} c`);
        cx = x; cy = y;
      } else if (c.type === "C") { out.push(`${v.join(" ")} c`); cx = v[4]; cy = v[5]; }
      else if (c.type === "Z") out.push("h");
    }
    out.push("f");
    return out.join("\n");
  }

  // Decode any image to something we can embed: JPEG passthrough or RGB(+alpha) raw.
  async function loadImage(src) {
    const img = new Image();
    img.src = src;
    await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight;
    if (/^data:image\/jpe?g/i.test(src)) {
      const bin = atob(src.split(",")[1]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      // Only baseline 3-component JPEGs are passed straight through; others are re-encoded below.
      if (jpegComponents(bytes) === 3) return { w, h, jpeg: bytes };
    }
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, w, h).data;
    const rgb = new Uint8Array(w * h * 3), alpha = new Uint8Array(w * h);
    let hasAlpha = false;
    for (let i = 0, j = 0, k = 0; i < data.length; i += 4) {
      rgb[j++] = data[i]; rgb[j++] = data[i + 1]; rgb[j++] = data[i + 2];
      alpha[k++] = data[i + 3];
      if (data[i + 3] < 255) hasAlpha = true;
    }
    return { w, h, rgb, alpha: hasAlpha ? alpha : null };
  }
  function jpegComponents(b) {
    for (let i = 2; i < b.length - 9;) {
      if (b[i] !== 0xff) return 0;
      const marker = b[i + 1];
      const len = (b[i + 2] << 8) | b[i + 3];
      if (marker >= 0xc0 && marker <= 0xc3) return b[i + 9];
      i += 2 + len;
    }
    return 0;
  }

  // ------------------------------------------------------------- renderer
  function hexColor(h) {
    const m = /^#?([0-9a-f]{6})$/i.exec(h || "");
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return { r: (n >> 16) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255, a: 1 };
  }

  // decor: { band, line } — full-width colour band (+ thin line under it) at the top of every page.
  async function render({ html, footerHtml, title, decor }) {
    await init();

    const host = document.createElement("div");
    host.style.cssText = `position:fixed;left:-20000px;top:0;width:${DOC_WIDTH_PX}px;`;
    host.innerHTML = `<div class="pdf-body">${html}</div><div class="pdf-foot">${footerHtml || ""}</div>`;
    document.body.appendChild(host);
    try {
      const body = host.firstElementChild, foot = host.lastElementChild;
      await Promise.all([...host.querySelectorAll("img")].map((i) => i.decode().catch(() => {})));
      wrapRuns(body);
      wrapRuns(foot);
      const main = collect(body.firstElementChild || body);
      const footer = foot.firstElementChild ? collect(foot.firstElementChild) : { ops: [], height: 0 };
      const pages = paginate(main.height, main.atoms, PAGE_CONTENT_PX);

      const W = new Writer();
      const catalog = W.alloc(), pagesRef = W.alloc(), resources = W.alloc(), info = W.alloc();
      const xobjects = new Map();   // name -> ref
      const glyphNames = new Map(); // "wk:gid" -> name
      const imageNames = new Map(); // src -> name
      const gstates = new Map();    // alpha -> name

      async function glyphName(wk, gid) {
        const key = wk + ":" + gid;
        if (glyphNames.has(key)) return glyphNames.get(key);
        const cmds = glyphCommands(wk, gid);
        const name = cmds.length ? "G" + glyphNames.size : null;
        if (name) {
          const u = fonts[wk].upem;
          xobjects.set(name, await W.stream(`/Type /XObject /Subtype /Form /BBox [${-u} ${-u} ${3 * u} ${3 * u}]`, glyphStream(cmds)));
        }
        glyphNames.set(key, name);
        return name;
      }
      async function imageName(src) {
        if (imageNames.has(src)) return imageNames.get(src);
        const im = await loadImage(src);
        const name = "I" + imageNames.size;
        let ref;
        if (im.jpeg) {
          ref = W.add(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>`, im.jpeg);
        } else {
          let smask = "";
          if (im.alpha) {
            const s = await W.stream(`/Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceGray /BitsPerComponent 8`, im.alpha);
            smask = `/SMask ${s} 0 R`;
          }
          ref = await W.stream(`/Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 ${smask}`, im.rgb);
        }
        xobjects.set(name, ref);
        imageNames.set(src, name);
        return name;
      }
      function alphaState(a) {
        const k = Math.round(a * 100) / 100;
        if (!gstates.has(k)) gstates.set(k, { name: "A" + gstates.size, ref: W.add(`<< /Type /ExtGState /ca ${k} /CA ${k} >>`) });
        return gstates.get(k).name;
      }
      const fillOp = (c) => `${f2(c.r)} ${f2(c.g)} ${f2(c.b)} rg` + (c.a < 1 ? ` /${alphaState(c.a)} gs` : "");

      // Draw a display list; (ox, oy) is the PDF position of the list's origin (top-left).
      async function draw(ops, ox, oy, filter) {
        const out = [];
        const X = (px) => ox + px * PX;
        const Y = (px) => oy - px * PX;
        for (const op of ops) {
          if (filter && !filter(op)) continue;
          if (op.type === "box") {
            out.push("q", fillOp(op.fill), rrectPath(X(op.x), Y(op.y), op.w * PX, op.h * PX, op.radii.map((r) => r * PX)), "f", "Q");
          } else if (op.type === "border") {
            const s = op.sides;
            const uniform = s.every((v) => v.w === s[0].w && v.color && s[0].color && v.color.r === s[0].color.r && v.color.g === s[0].color.g && v.color.b === s[0].color.b && v.style === s[0].style);
            if (uniform) {
              const bw = s[0].w * PX, c = s[0].color;
              out.push("q", `${f2(c.r)} ${f2(c.g)} ${f2(c.b)} RG`, `${f2(bw)} w`);
              if (s[0].style === "dashed") out.push(`[${f2(bw * 3)} ${f2(bw * 2.5)}] 0 d`);
              if (c.a < 1) out.push(`/${alphaState(c.a)} gs`);
              out.push(rrectPath(X(op.x) + bw / 2, Y(op.y) - bw / 2, op.w * PX - bw, op.h * PX - bw, op.radii.map((r) => Math.max(0, r * PX - bw / 2))), "S", "Q");
            } else {
              const x = X(op.x), y = Y(op.y), w = op.w * PX, h = op.h * PX;
              const rects = [
                [x, y - s[0].w * PX, w, s[0].w * PX],               // top
                [x + w - s[1].w * PX, y - h, s[1].w * PX, h],        // right
                [x, y - h, w, s[2].w * PX],                          // bottom
                [x, y - h, s[3].w * PX, h],                          // left
              ];
              s.forEach((side, i) => {
                if (side.w > 0 && side.color) {
                  const [rx, ry, rw, rh] = rects[i];
                  if (side.style === "dashed") {
                    const horiz = i % 2 === 0, lw = side.w * PX, mid = horiz ? ry + rh / 2 : rx + rw / 2;
                    out.push("q", `${f2(side.color.r)} ${f2(side.color.g)} ${f2(side.color.b)} RG`, `${f2(lw)} w`, `[${f2(lw * 3)} ${f2(lw * 2.5)}] 0 d`,
                      horiz ? `${f2(rx)} ${f2(mid)} m ${f2(rx + rw)} ${f2(mid)} l S` : `${f2(mid)} ${f2(ry)} m ${f2(mid)} ${f2(ry + rh)} l S`, "Q");
                  } else {
                    out.push("q", fillOp(side.color), `${f2(rx)} ${f2(ry)} ${f2(rw)} ${f2(rh)} re f`, "Q");
                  }
                }
              });
            }
          } else if (op.type === "img") {
            const name = await imageName(op.src);
            const bx = X(op.x), by = Y(op.y), bw = op.w * PX, bh = op.h * PX;
            const scale = op.fit === "cover" ? Math.max(bw / op.nw, bh / op.nh) : op.fit === "fill" ? null : Math.min(bw / op.nw, bh / op.nh);
            const dw = scale ? op.nw * scale : bw, dh = scale ? op.nh * scale : bh;
            const dx = bx + (bw - dw) / 2, dy = by - (bh - dh) / 2 - dh;
            out.push("q", rrectPath(bx, by, bw, bh, op.radii.map((r) => r * PX)), "W n", `${f2(dw)} 0 0 ${f2(dh)} ${f2(dx)} ${f2(dy)} cm`, `/${name} Do`, "Q");
          } else if (op.type === "text" && op.color) {
            const f = fonts[op.wk];
            const run = shape(op.text, op.wk, op.rtl);
            const s = (op.size * PX) / f.upem;
            const runW = run.advance * s;
            const x0 = X(op.x) + (op.w * PX - runW) / 2; // centre in the box the browser gave it
            const base = Y(op.y + f.baseline * op.size);
            out.push("q", fillOp(op.color));
            for (const g of run.glyphs) {
              const name = await glyphName(op.wk, g.gid);
              if (name) out.push(`q ${f6(s)} 0 0 ${f6(s)} ${f2(x0 + g.x * s)} ${f2(base + g.y * s)} cm /${name} Do Q`);
            }
            out.push("Q");
          }
        }
        return out;
      }

      // Text with a known string (page numbers) drawn directly, centred on xCenter.
      async function drawLabel(text, xCenter, baselineY, sizePx, wk, color) {
        const f = fonts[wk];
        const run = shape(text, wk, false);
        const s = (sizePx * PX) / f.upem;
        const x0 = xCenter - (run.advance * s) / 2;
        const out = ["q", fillOp(color)];
        for (const g of run.glyphs) {
          const name = await glyphName(wk, g.gid);
          if (name) out.push("q", `${f6(s)} 0 0 ${f6(s)} ${f2(x0 + g.x * s)} ${f2(baselineY + g.y * s)} cm`, `/${name} Do`, "Q");
        }
        out.push("Q");
        return out;
      }

      const pageRefs = [];
      for (let i = 0; i < pages.length; i++) {
        const pg = pages[i];
        const ox = SIDE, oy = PAGE_H - TOP + pg.top * PX;
        const clipH = (pg.bottom - pg.top) * PX;
        const content = [];
        const band = hexColor(decor && decor.band), line = hexColor(decor && decor.line);
        if (band) content.push("q", fillOp(band), `0 ${f2(PAGE_H - 7)} ${f2(PAGE_W)} 7 re f`, "Q");
        if (line) content.push("q", fillOp(line), `0 ${f2(PAGE_H - 8.6)} ${f2(PAGE_W)} 1.6 re f`, "Q");
        content.push(
          "q", `${f2(SIDE - 4)} ${f2(PAGE_H - TOP - clipH - 1)} ${f2(DOC_WIDTH_PX * PX + 8)} ${f2(clipH + 6)} re W n`,
          ...(await draw(main.ops, ox, oy, (op) => op.y < pg.bottom && op.y + op.h > pg.top)),
          "Q",
        );
        if (footer.ops.length) {
          const fy = BOTTOM - 16 + footer.height * PX; // footer sits in the bottom margin
          content.push(...(await draw(footer.ops, SIDE, fy)));
        }
        if (pages.length > 1) {
          content.push(...(await drawLabel(`${i + 1} / ${pages.length}`, PAGE_W / 2, 20, 10, "700", hexColor((decor && decor.line) || "#8a95a1"))));
        }
        const cRef = await W.stream("", content.join("\n"));
        pageRefs.push(W.add(`<< /Type /Page /Parent ${pagesRef} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources ${resources} 0 R /Contents ${cRef} 0 R >>`));
      }

      const xo = [...xobjects].map(([n, r]) => `/${n} ${r} 0 R`).join(" ");
      const gs = [...gstates.values()].map((g) => `/${g.name} ${g.ref} 0 R`).join(" ");
      W.set(resources, `<< /ProcSet [/PDF /ImageB /ImageC] /XObject << ${xo} >> /ExtGState << ${gs} >> >>`);
      W.set(pagesRef, `<< /Type /Pages /Kids [${pageRefs.map((r) => r + " 0 R").join(" ")}] /Count ${pageRefs.length} >>`);
      W.set(catalog, `<< /Type /Catalog /Pages ${pagesRef} 0 R /ViewerPreferences << /Direction /R2L >> >>`);
      W.set(info, `<< /Title ${pdfTextString(title || "")} /Producer (Keep Workbook) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)}) >>`);
      return W.build(catalog, info);
    } finally {
      host.remove();
    }
  }

  window.VectorPDF = { render, init, DOC_WIDTH_PX };
})();
