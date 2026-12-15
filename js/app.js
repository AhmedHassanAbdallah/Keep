/* دفتر الشغل — Work notes & material requests with branded vector PDF export.
   All data stays in the browser: records in localStorage, photos in IndexedDB. */
(() => {
  "use strict";

  // ---------- Constants ----------
  const STORE_KEY = "keep.workbook.v1";
  // c = main colour, soft = light tint, deep = dark shade for the PDF header band.
  const ACCENTS = [
    { c: "#a07c3b", soft: "#f6efe2", deep: "#17171a", name: "أسود وذهبي", swatch: "linear-gradient(135deg,#17171a 50%,#b8955a 50%)" },
    { c: "#1e3a8a", soft: "#e8edfa", deep: "#101a38", name: "كحلي" },
    { c: "#0f766e", soft: "#e6f4f2", deep: "#0a3431", name: "أخضر مزرق" },
    { c: "#9f1239", soft: "#fbe9ee", deep: "#3a0918", name: "عنابي" },
    { c: "#334155", soft: "#edf0f4", deep: "#181d25", name: "رمادي داكن" },
    { c: "#6d28d9", soft: "#f0eafc", deep: "#221145", name: "بنفسجي" },
    { c: "#15803d", soft: "#e7f6ec", deep: "#0c2e1c", name: "أخضر" },
    { c: "#b45309", soft: "#fdf1e3", deep: "#35200d", name: "برتقالي محروق" },
  ];
  const GOLD = "#b8955a";
  const PRIORITY = { normal: "عادية", high: "مهمة", urgent: "عاجلة" };
  const STATUS = { draft: "مسودة", sent: "تم الإرسال", approved: "معتمد", received: "تم الاستلام" };
  // Plumbing first: units, note categories and a starter list of common materials.
  const DEFAULT_UNITS = ["قطعة", "ماسورة", "متر", "لفة", "بكرة", "طقم", "علبة", "عبوة", "كرتونة", "كيس", "جالون", "كيلو"];
  const NOTE_CATEGORIES = ["معاينة", "تأسيس", "تشطيب", "صيانة", "كشف تسريب", "صرف صحي", "تغذية مياه", "اجتماع"];
  const PLUMBING_STARTER = [
    // [category, name, unit, spec]
    ["مواسير تغذية", "ماسورة PPR 20 مم", "ماسورة", "PN20 — طول 4 متر"],
    ["مواسير تغذية", "ماسورة PPR 25 مم", "ماسورة", "PN20 — طول 4 متر"],
    ["مواسير تغذية", "ماسورة PPR 32 مم", "ماسورة", "PN20 — طول 4 متر"],
    ["مواسير تغذية", "ماسورة PPR 40 مم", "ماسورة", "PN20 — طول 4 متر"],
    ["وصلات PPR", "كوع PPR 20 مم", "قطعة", "90 درجة"],
    ["وصلات PPR", "كوع PPR 25 مم", "قطعة", "90 درجة"],
    ["وصلات PPR", "كوع PPR 20 مم 45 درجة", "قطعة", ""],
    ["وصلات PPR", "تيه PPR 20 مم", "قطعة", ""],
    ["وصلات PPR", "تيه PPR 25 مم", "قطعة", ""],
    ["وصلات PPR", "تيه مسلوب PPR 25×20 مم", "قطعة", ""],
    ["وصلات PPR", "جلبة PPR 20 مم", "قطعة", "وصلة مستقيمة"],
    ["وصلات PPR", "جلبة PPR 25 مم", "قطعة", "وصلة مستقيمة"],
    ["وصلات PPR", "مسلوب PPR 25×20 مم", "قطعة", ""],
    ["وصلات PPR", "كوع مسن داخلي PPR 20 مم × 1/2 بوصة", "قطعة", "سن نحاس داخلي"],
    ["وصلات PPR", "كوع مسن خارجي PPR 20 مم × 1/2 بوصة", "قطعة", "سن نحاس خارجي"],
    ["وصلات PPR", "جلبة مسن داخلي PPR 25 مم × 3/4 بوصة", "قطعة", "سن نحاس داخلي"],
    ["وصلات PPR", "كبري PPR 20 مم", "قطعة", "لتعدية المواسير"],
    ["وصلات PPR", "طبة PPR 20 مم", "قطعة", "سدادة"],
    ["محابس", "محبس دفن PPR 20 مم", "قطعة", ""],
    ["محابس", "محبس دفن PPR 25 مم", "قطعة", ""],
    ["محابس", "محبس زاوية 1/2 بوصة", "قطعة", "كروم"],
    ["محابس", "محبس عمومي 3/4 بوصة", "قطعة", "بلف كورة"],
    ["محابس", "عوامة خزان 1/2 بوصة", "قطعة", ""],
    ["صرف", "ماسورة صرف PVC 2 بوصة (50 مم)", "ماسورة", "طول 4 متر"],
    ["صرف", "ماسورة صرف PVC 3 بوصة (75 مم)", "ماسورة", "طول 4 متر"],
    ["صرف", "ماسورة صرف PVC 4 بوصة (110 مم)", "ماسورة", "طول 4 متر"],
    ["صرف", "كوع صرف 2 بوصة", "قطعة", "90 درجة"],
    ["صرف", "كوع صرف 4 بوصة", "قطعة", "90 درجة"],
    ["صرف", "كوع صرف 2 بوصة 45 درجة", "قطعة", ""],
    ["صرف", "تيه صرف 2 بوصة", "قطعة", ""],
    ["صرف", "واي صرف 4×2 بوصة", "قطعة", "Y"],
    ["صرف", "جلبة صرف 4 بوصة", "قطعة", ""],
    ["صرف", "سيفون أرضي (جاليتراب)", "قطعة", "مخرج 2 بوصة"],
    ["صرف", "صفاية أرضية 10×10 سم", "قطعة", "استانلس"],
    ["صرف", "غطاء تفتيش 4 بوصة", "قطعة", ""],
    ["أدوات صحية", "خلاط حوض", "قطعة", ""],
    ["أدوات صحية", "خلاط دش", "قطعة", ""],
    ["أدوات صحية", "خلاط مطبخ", "قطعة", ""],
    ["أدوات صحية", "طقم دش", "طقم", "دش يد + خرطوم + حامل"],
    ["أدوات صحية", "وصلة خرطوم مرن 40 سم", "قطعة", "1/2 × 1/2 بوصة"],
    ["أدوات صحية", "صندوق طرد", "قطعة", ""],
    ["أدوات صحية", "كوع مرحاض (بيبة)", "قطعة", ""],
    ["أدوات صحية", "حوض وش", "قطعة", "مع الحامل"],
    ["مستلزمات", "شريط تفلون", "بكرة", ""],
    ["مستلزمات", "غراء PVC", "علبة", ""],
    ["مستلزمات", "سيليكون شفاف", "عبوة", ""],
    ["مستلزمات", "حامل مواسير (كلبس) 20 مم", "قطعة", ""],
    ["مستلزمات", "حامل مواسير (كلبس) 25 مم", "قطعة", ""],
    ["مستلزمات", "خوابير ومسامير", "كيس", ""],
  ];

  // ---------- State ----------
  const defaultState = () => ({
    profile: {
      name: "", title: "", company: "", department: "", phone: "", email: "", address: "",
      logo: "", extra: [], accent: ACCENTS[0].c, footerNote: "", showSignature: true, pdfShow: null,
    },
    notes: [],
    requests: [],
    catalog: [], // قائمة الصرف: { id, name, code, spec, unit, category }
  });

  let state = load();
  let currentView = "notes";
  let notesFilter = "all";
  let requestsFilter = "all";
  let requestsMode = "requests"; // or "catalog" (قائمة الصرف)
  let catalogFilter = "all";
  let editingCatalogId = null;
  let editingNoteId = null;
  let editingRequestId = null;
  let pendingDoc = null; // { html, footer, filename, title, blob, promise }

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaultState();
      const data = JSON.parse(raw);
      const d = defaultState();
      return {
        profile: { ...d.profile, ...(data.profile || {}) },
        notes: Array.isArray(data.notes) ? data.notes : [],
        requests: Array.isArray(data.requests) ? data.requests : [],
        catalog: Array.isArray(data.catalog) ? data.catalog : [],
      };
    } catch (e) {
      console.error(e);
      return defaultState();
    }
  }
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.error(e);
      toast("مساحة التخزين ممتلئة. جرّب شعار أصغر أو احذف عناصر قديمة.");
      return false;
    }
  }

  // ---------- Helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  // On phones, don't pop the keyboard up the moment a form opens.
  const TOUCH = window.matchMedia("(pointer: coarse)").matches;
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const todayISO = () => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };
  const dateFmt = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric" });
  const dateTimeFmt = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  function fmtDate(iso) {
    if (!iso) return "";
    const d = new Date(iso.length === 10 ? iso + "T00:00:00" : iso);
    return isNaN(d) ? iso : dateFmt.format(d);
  }
  function accentOf(color) {
    return ACCENTS.find((a) => a.c === color) || ACCENTS[0];
  }
  // Download names stay ASCII: several browsers drop non-Latin names and fall back to "download".
  function safeFilename(s) {
    return String(s || "file").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "file";
  }
  function fmtQty(q) {
    if (q === "" || q == null) return "";
    const n = Number(q);
    return isNaN(n) ? String(q) : n.toLocaleString("en-US", { maximumFractionDigits: 3 });
  }

  // ---------- Material suggestions (قائمة الصرف + المخزن + earlier requests) ----------
  // Arabic-tolerant matching: ignore diacritics and the usual alef / ya / ta marbuta spellings.
  function norm(s) {
    return String(s || "").toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
      .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
      .replace(/[×x*]/g, "x").replace(/\s+/g, " ").trim();
  }
  function materialSources() {
    const byKey = new Map();
    const add = (src, it, avail) => {
      if (!it?.name) return;
      const key = norm(it.name) + "|" + norm(it.code);
      const have = byKey.get(key);
      if (have) { if (avail != null && have.avail == null) Object.assign(have, { avail, availUnit: it.unit || "" }); return; }
      byKey.set(key, { name: it.name, code: it.code || "", spec: it.spec || "", unit: it.unit || "", category: it.category || "", src, avail, availUnit: it.unit || "" });
    };
    state.catalog.forEach((it) => add("catalog", it));
    (window.KeepStock?.stockItems?.() || []).forEach((it) => add("stock", it, Number(it.qty)));
    state.requests.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .forEach((r) => (r.items || []).forEach((it) => add("history", it)));
    return [...byKey.values()];
  }
  function findMaterials(q, limit = 8) {
    const nq = norm(q);
    if (!nq) return [];
    const toks = nq.split(" ");
    const rank = { catalog: 6, stock: 4, history: 0 };
    const hits = [];
    for (const m of materialSources()) {
      const name = norm(m.name), code = norm(m.code);
      const hay = name + " " + code + " " + norm(m.spec) + " " + norm(m.category);
      if (!toks.every((t) => hay.includes(t))) continue;
      let score = rank[m.src];
      if (code && code === nq) score += 100; else if (code && code.startsWith(nq)) score += 60;
      if (name === nq) score += 80; else if (name.startsWith(nq)) score += 40; else if (name.includes(nq)) score += 20;
      hits.push([score, m]);
    }
    return hits.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name, "ar")).slice(0, limit).map((h) => h[1]);
  }
  function suggestHTML(list) {
    return list.map((m, i) => `
      <button type="button" class="sg-item" data-sg="${i}">
        <span class="sg-main"><b>${esc(m.name)}</b>${m.code ? `<span class="sg-code" dir="ltr">${esc(m.code)}</span>` : ""}</span>
        <span class="sg-sub">${[m.spec, m.unit && !m.spec ? m.unit : ""].filter(Boolean).map(esc).join(" · ")}${m.avail != null ? `<em class="${m.avail > 0 ? "" : "none"}">في المخزن: ${esc(fmtQty(m.avail))} ${esc(m.availUnit)}</em>` : ""}</span>
      </button>`).join("");
  }
  // Shows matching materials under `input` (in `box`); picking one calls onPick(material).
  function bindSuggest(input, box, onPick) {
    if (!input || !box) return;
    let list = [];
    const show = () => {
      list = findMaterials(input.value);
      box.innerHTML = suggestHTML(list);
      box.hidden = !list.length;
    };
    input.addEventListener("input", show);
    input.addEventListener("focus", () => { if (input.value.trim()) show(); });
    input.addEventListener("blur", () => setTimeout(() => { box.hidden = true; }, 200));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") box.hidden = true;
      if (e.key === "Enter" && !box.hidden && list.length) { e.preventDefault(); box.hidden = true; onPick(list[0]); }
    });
    box.addEventListener("mousedown", (e) => e.preventDefault()); // keep the keyboard open while choosing
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-sg]");
      if (!b) return;
      box.hidden = true;
      onPick(list[+b.dataset.sg]);
    });
  }

  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    topHost().appendChild(t);
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
  }
  function busy(on) {
    const b = $("#busy");
    if (on) topHost().appendChild(b);
    b.hidden = !on;
  }
  // Modal dialogs live in the browser's top layer; overlays must sit inside the open one to be visible.
  function topHost() {
    const open = $$("dialog[open]");
    return open[open.length - 1] || document.body;
  }

  // ---------- Photo store (IndexedDB; localStorage is too small for photos) ----------
  const images = new Map(); // id -> data URL (all loaded at start-up)
  let idb = null;
  function openDb() {
    if (idb) return idb;
    idb = new Promise((resolve, reject) => {
      const req = indexedDB.open("keep-workbook", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("images");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return idb;
  }
  async function idbDo(mode, fn) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("images", mode);
      const r = fn(tx.objectStore("images"));
      tx.oncomplete = () => resolve(r && r.result);
      tx.onerror = () => reject(tx.error);
    });
  }
  async function loadImages() {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const req = db.transaction("images").objectStore("images").openCursor();
        req.onsuccess = () => {
          const c = req.result;
          if (!c) return resolve();
          images.set(c.key, c.value);
          c.continue();
        };
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.error("Photo storage unavailable", e);
    }
  }
  async function putImage(id, dataUrl) {
    await idbDo("readwrite", (st) => st.put(dataUrl, id));
    images.set(id, dataUrl);
  }
  function usedImageIds() {
    const used = new Set();
    state.requests.forEach((r) => (r.items || []).forEach((it) => it.imageId && used.add(it.imageId)));
    return used;
  }
  // Drop photos no saved request uses any more (removed items, deleted requests, unsaved drafts).
  async function gcImages(keep = []) {
    const used = usedImageIds();
    keep.forEach((id) => id && used.add(id));
    const stale = [...images.keys()].filter((id) => !used.has(id));
    if (!stale.length) return;
    stale.forEach((id) => images.delete(id));
    try { await idbDo("readwrite", (st) => stale.forEach((id) => st.delete(id))); } catch (e) { console.error(e); }
  }

  function applyTheme() {
    const a = accentOf(state.profile.accent);
    document.documentElement.style.setProperty("--accent", a.c);
    document.documentElement.style.setProperty("--accent-soft", a.soft);
    $('meta[name="theme-color"]').setAttribute("content", a.c);
    if (window.AndroidBridge) window.AndroidBridge.setThemeColor(a.c);
    const name = state.profile.name.trim();
    $("#greeting").textContent = name ? `أهلاً ${name.split(/\s+/)[0]} 👋` : "ملاحظات وطلبات خامات السباكة في مكان واحد";
  }

  // ---------- Navigation ----------
  function showView(view) {
    currentView = view;
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + view));
    $$(".tabbar button").forEach((b) => {
      const on = b.dataset.view === view;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on);
    });
    refreshFab();
    if (view === "profile") renderProfile();
    if (view === "stock") window.KeepStock?.onShow();
    window.scrollTo({ top: 0 });
  }

  function refreshFab() {
    const fab = $("#fab");
    fab.hidden = currentView === "profile" || (currentView === "stock" && !window.KeepStock?.fabVisible());
    const labels = { notes: "ملاحظة جديدة", requests: requestsMode === "catalog" ? "خامة جديدة في قائمة الصرف" : "طلب خامات جديد", stock: "صنف جديد في المخزن" };
    fab.setAttribute("aria-label", labels[currentView] || "إضافة");
  }

  // ---------- Notes ----------
  function renderNotes() {
    const q = $("#notes-search").value.trim().toLowerCase();
    const cats = [...new Set(state.notes.map((n) => n.category).filter(Boolean))];

    // filters
    const fBox = $("#notes-filters");
    if (state.notes.length) {
      const opts = [["all", "الكل"], ["pinned", "📌 المثبتة"], ["urgent", "عاجلة"], ...cats.map((c) => ["cat:" + c, c])];
      if (!opts.some(([k]) => k === notesFilter)) notesFilter = "all";
      fBox.innerHTML = opts.map(([k, l]) => `<button class="chip ${k === notesFilter ? "active" : ""}" data-f="${esc(k)}">${esc(l)}</button>`).join("");
    } else fBox.innerHTML = "";

    $("#categories-list").innerHTML = [...new Set([...cats, ...NOTE_CATEGORIES])].map((c) => `<option value="${esc(c)}">`).join("");

    const list = filteredNotes(q);
    const box = $("#notes-list");
    if (!state.notes.length) {
      box.innerHTML = emptyState("لا توجد ملاحظات بعد", "اضغط على زر + لكتابة أول ملاحظة عمل.", "note");
      return;
    }
    if (!list.length) {
      box.innerHTML = emptyState("لا توجد نتائج", "جرّب كلمة بحث أو فلتر مختلف.", "search");
      return;
    }
    box.innerHTML = list.map((n) => `
      <button class="card item-card ${n.priority !== "normal" ? esc(n.priority) : ""}" data-id="${esc(n.id)}">
        <div class="row">
          <h3>${n.pinned ? '<span class="pin" title="مثبتة">📌</span> ' : ""}${esc(n.title)}</h3>
          ${n.priority !== "normal" ? `<span class="badge ${esc(n.priority)}">${PRIORITY[n.priority]}</span>` : ""}
        </div>
        ${n.body ? `<p class="excerpt">${esc(n.body)}</p>` : ""}
        <div class="meta">
          <span>${esc(fmtDate(n.date))}</span>
          ${n.category ? `<span class="badge">${esc(n.category)}</span>` : ""}
        </div>
      </button>`).join("");
  }

  function filteredNotes(q = $("#notes-search").value.trim().toLowerCase()) {
    return state.notes
      .filter((n) => {
        if (notesFilter === "pinned" && !n.pinned) return false;
        if (notesFilter === "urgent" && n.priority !== "urgent") return false;
        if (notesFilter.startsWith("cat:") && n.category !== notesFilter.slice(4)) return false;
        if (!q) return true;
        return [n.title, n.body, n.category].some((s) => (s || "").toLowerCase().includes(q));
      })
      .sort((a, b) => (b.pinned - a.pinned) || (b.date || "").localeCompare(a.date || "") || (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  function openNote(id) {
    editingNoteId = id || null;
    const n = id ? state.notes.find((x) => x.id === id) : null;
    const f = $("#note-form");
    f.reset();
    f.title.value = n?.title || "";
    f.date.value = n?.date || todayISO();
    f.category.value = n?.category || "";
    f.priority.value = n?.priority || "normal";
    f.body.value = n?.body || "";
    f.pinned.checked = !!n?.pinned;
    $("#note-dialog-title").textContent = n ? "تعديل ملاحظة" : "ملاحظة جديدة";
    $('#note-form [data-action="delete"]').hidden = !n;
    $("#note-dialog").showModal();
    if (!n && !TOUCH) f.title.focus();
  }

  function saveNoteFromForm() {
    const f = $("#note-form");
    if (!f.title.value.trim()) {
      f.title.focus();
      toast("اكتب عنوان للملاحظة");
      return null;
    }
    const now = Date.now();
    const data = {
      title: f.title.value.trim(),
      date: f.date.value || todayISO(),
      category: f.category.value.trim(),
      priority: f.priority.value,
      body: f.body.value.replace(/\s+$/, ""),
      pinned: f.pinned.checked,
      updatedAt: now,
    };
    let note;
    if (editingNoteId) {
      note = state.notes.find((x) => x.id === editingNoteId);
      Object.assign(note, data);
    } else {
      note = { id: uid(), createdAt: now, ...data };
      state.notes.push(note);
      editingNoteId = note.id;
    }
    if (!save()) return null;
    renderNotes();
    return note;
  }

  // ---------- Material requests ----------
  function nextRequestNumber() {
    const year = new Date().getFullYear();
    const prefix = `REQ-${year}-`;
    const max = state.requests.reduce((m, r) => {
      if (r.number?.startsWith(prefix)) {
        const n = parseInt(r.number.slice(prefix.length), 10);
        return isNaN(n) ? m : Math.max(m, n);
      }
      return m;
    }, 0);
    return prefix + String(max + 1).padStart(3, "0");
  }

  function renderRequests() {
    const q = $("#requests-search").value.trim().toLowerCase();
    const fBox = $("#requests-filters");
    if (state.requests.length) {
      const opts = [["all", "الكل"], ...Object.entries(STATUS)];
      fBox.innerHTML = opts.map(([k, l]) => `<button class="chip ${k === requestsFilter ? "active" : ""}" data-f="${k}">${l}</button>`).join("");
    } else fBox.innerHTML = "";

    // suggestions from history
    const units = new Set(DEFAULT_UNITS), recips = new Set();
    state.catalog.forEach((it) => { if (it.unit) units.add(it.unit); });
    state.requests.forEach((r) => {
      if (r.to) recips.add(r.to);
      (r.items || []).forEach((it) => { if (it.unit) units.add(it.unit); });
    });
    $("#units-list").innerHTML = [...units].map((m) => `<option value="${esc(m)}">`).join("");
    $("#recipients-list").innerHTML = [...recips].map((m) => `<option value="${esc(m)}">`).join("");

    const list = state.requests
      .filter((r) => {
        if (requestsFilter !== "all" && r.status !== requestsFilter) return false;
        if (!q) return true;
        return [r.number, r.title, r.to, r.notes, ...(r.items || []).map((i) => i.name + " " + (i.code || "") + " " + i.spec)]
          .some((s) => (s || "").toLowerCase().includes(q));
      })
      .sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0));

    const box = $("#requests-list");
    if (!state.requests.length) {
      box.innerHTML = emptyState("لا توجد طلبات خامات بعد", "اضغط على زر + لعمل طلب خامات جديد وحدد الخامات والكميات والتوصيف.", "box");
      return;
    }
    if (!list.length) {
      box.innerHTML = emptyState("لا توجد نتائج", "جرّب كلمة بحث أو فلتر مختلف.", "search");
      return;
    }
    box.innerHTML = list.map((r) => {
      const items = r.items || [];
      const names = items.map((i) => i.name).filter(Boolean);
      const thumbs = items.map((i) => i.imageId && images.get(i.imageId)).filter(Boolean);
      return `
      <button class="card item-card" data-id="${esc(r.id)}">
        <div class="row">
          <h3>${esc(r.title)}</h3>
          <span class="badge ${esc(r.status)}">${STATUS[r.status] || ""}</span>
        </div>
        ${names.length ? `<p class="excerpt">${esc(names.slice(0, 6).join("، "))}${names.length > 6 ? "…" : ""}</p>` : ""}
        <div class="meta">
          <span dir="ltr">${esc(r.number)}</span>
          <span>${esc(fmtDate(r.date))}</span>
          <span>${items.length} ${items.length === 1 ? "خامة" : items.length >= 3 && items.length <= 10 ? "خامات" : "خامة"}</span>
          ${r.neededBy ? `<span>مطلوب قبل: ${esc(fmtDate(r.neededBy))}</span>` : ""}
        </div>
        ${thumbs.length ? `<div class="thumbs">${thumbs.slice(0, 5).map((t) => `<img src="${t}" alt="">`).join("")}${thumbs.length > 5 ? `<span>+${thumbs.length - 5}</span>` : ""}</div>` : ""}
      </button>`;
    }).join("");
  }

  function itemRowHTML(it, i) {
    const img = it.imageId && images.get(it.imageId);
    return `
      <div class="mat-item" data-i="${i}">
        <div class="mat-item-head">
          <span class="mat-index">${i + 1}</span>
          <div class="mat-tools">
            <button type="button" class="icon-btn" data-move="-1" title="لأعلى" aria-label="تحريك لأعلى">↑</button>
            <button type="button" class="icon-btn" data-move="1" title="لأسفل" aria-label="تحريك لأسفل">↓</button>
            <button type="button" class="icon-btn" data-remove title="حذف الخامة" aria-label="حذف الخامة" style="color:var(--danger)">✕</button>
          </div>
        </div>
        <div class="mat-grid">
          <label class="field name"><span>اسم الخامة * <em class="muted">(اكتب الاسم أو الكود واختار)</em></span><input data-k="name" autocomplete="off" value="${esc(it.name)}" placeholder="مثال: ماسورة PPR 25 مم"></label>
          <div class="suggest" hidden></div>
          <label class="field"><span>كود المخزن</span><input data-k="code" dir="ltr" autocomplete="off" value="${esc(it.code || "")}" placeholder="—"></label>
          <label class="field"><span>الكمية</span><input data-k="qty" inputmode="decimal" value="${esc(it.qty)}" placeholder="0"></label>
          <label class="field"><span>الوحدة</span><input data-k="unit" list="units-list" value="${esc(it.unit)}" placeholder="قطعة"></label>
          <label class="field full"><span>التوصيف / المواصفات</span><textarea data-k="spec" rows="2" placeholder="المقاس، الضغط، النوع، الماركة…">${esc(it.spec)}</textarea></label>
        </div>
        <div class="mat-photo">
          ${img ? `<img src="${img}" alt="صورة الخامة">` : ""}
          <label class="btn ghost sm">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>
            ${img ? "تغيير الصورة" : "إضافة صورة للخامة"}
            <input type="file" accept="image/*" data-photo hidden>
          </label>
          ${img ? `<button type="button" class="btn text danger sm" data-photo-remove>إزالة الصورة</button>` : ""}
        </div>
      </div>`;
  }

  let draftItems = [];
  function renderItems(focusLast = false) {
    const box = $("#items-list");
    box.innerHTML = draftItems.map(itemRowHTML).join("");
    $$(".mat-item", box).forEach((row) => {
      const i = +row.dataset.i;
      bindSuggest($('input[data-k="name"]', row), $(".suggest", row), (m) => {
        Object.assign(draftItems[i], { name: m.name, code: m.code || "", unit: m.unit || draftItems[i].unit, spec: m.spec || "" });
        renderItems();
        const q = $(`.mat-item[data-i="${i}"] input[data-k="qty"]`, box);
        q?.focus();
      });
    });
    $("#items-count").textContent = draftItems.length ? draftItems.length : "";
    if (focusLast) {
      const inputs = $$('input[data-k="name"]', box);
      inputs[inputs.length - 1]?.focus();
    }
  }
  const blankItem = () => ({ name: "", code: "", qty: "", unit: "", spec: "", imageId: "" });

  function openRequest(id, template) {
    editingRequestId = id || null;
    const r = id ? state.requests.find((x) => x.id === id) : template || null;
    const f = $("#request-form");
    f.reset();
    f.number.value = id ? r.number : nextRequestNumber();
    f.status.value = id ? r.status : "draft";
    f.title.value = r?.title || "";
    f.to.value = r?.to || "";
    f.date.value = id ? r.date : todayISO();
    f.neededBy.value = id ? r.neededBy || "" : "";
    f.notes.value = r?.notes || "";
    draftItems = r?.items?.length ? r.items.map((x) => ({ ...x })) : [blankItem()];
    renderItems();
    $("#request-dialog-title").textContent = id ? "تعديل طلب خامات" : "طلب خامات جديد";
    $$('#request-form [data-action="delete"], #request-form [data-action="duplicate"]').forEach((b) => (b.hidden = !id));
    $("#request-dialog").showModal();
    $("#request-form .sheet-content").scrollTop = 0;
    if (!id && !TOUCH) f.title.focus();
  }

  function saveRequestFromForm() {
    const f = $("#request-form");
    if (!f.title.value.trim()) {
      f.title.focus();
      toast("اكتب اسم المشروع أو الغرض من الطلب");
      return null;
    }
    const items = draftItems
      .map((it) => ({ name: it.name.trim(), code: String(it.code || "").trim(), qty: String(it.qty).trim(), unit: (it.unit || "").trim(), spec: (it.spec || "").replace(/\s+$/, ""), imageId: it.imageId || "" }))
      .filter((it) => it.name || it.qty || it.spec || it.imageId);
    if (!items.length) {
      toast("أضف خامة واحدة على الأقل");
      return null;
    }
    const missing = items.findIndex((it) => !it.name);
    if (missing >= 0) {
      toast(`اكتب اسم الخامة رقم ${missing + 1}`);
      $$('#items-list input[data-k="name"]')[missing]?.focus();
      return null;
    }
    const now = Date.now();
    const data = {
      number: f.number.value.trim() || nextRequestNumber(),
      status: f.status.value,
      title: f.title.value.trim(),
      to: f.to.value.trim(),
      date: f.date.value || todayISO(),
      neededBy: f.neededBy.value,
      notes: f.notes.value.replace(/\s+$/, ""),
      items,
      updatedAt: now,
    };
    let req;
    if (editingRequestId) {
      req = state.requests.find((x) => x.id === editingRequestId);
      Object.assign(req, data);
    } else {
      req = { id: uid(), createdAt: now, ...data };
      state.requests.push(req);
      editingRequestId = req.id;
    }
    if (!save()) return null;
    draftItems = items.map((x) => ({ ...x }));
    renderItems();
    renderRequests();
    gcImages();
    return req;
  }

  // ---------- قائمة الصرف (materials catalog) ----------
  function setRequestsMode(mode) {
    requestsMode = mode;
    $$("#req-seg button").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
    $("#req-pane").hidden = mode !== "requests";
    $("#cat-pane").hidden = mode !== "catalog";
    if (mode === "catalog") renderCatalog();
    refreshFab();
  }

  function catalogCats() {
    return [...new Set(state.catalog.map((c) => c.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ar"));
  }
  function filteredCatalog() {
    const q = norm($("#catalog-search").value);
    const toks = q ? q.split(" ") : [];
    return state.catalog
      .filter((c) => {
        if (catalogFilter !== "all" && c.category !== catalogFilter) return false;
        if (!toks.length) return true;
        const hay = norm(`${c.name} ${c.code} ${c.spec} ${c.category}`);
        return toks.every((t) => hay.includes(t));
      })
      .sort((a, b) => (a.category || "").localeCompare(b.category || "", "ar") || a.name.localeCompare(b.name, "ar"));
  }

  function renderCatalog() {
    $("#cat-count").textContent = state.catalog.length || "";
    const cats = catalogCats();
    if (catalogFilter !== "all" && !cats.includes(catalogFilter)) catalogFilter = "all";
    $("#catalog-filters").innerHTML = state.catalog.length
      ? [["all", "الكل"], ...cats.map((c) => [c, c])].map(([k, l]) => `<button class="chip ${k === catalogFilter ? "active" : ""}" data-f="${esc(k)}">${esc(l)}</button>`).join("")
      : "";
    const box = $("#catalog-list");
    const tools = `
      <div class="cat-tools">
        <button type="button" class="btn ghost sm" data-cat-act="starter">+ خامات سباكة جاهزة</button>
        ${state.requests.length ? '<button type="button" class="btn ghost sm" data-cat-act="history">+ من طلباتي القديمة</button>' : ""}
      </div>`;
    if (!state.catalog.length) {
      box.innerHTML = `
        <div class="empty">
          ${emptyState("قائمة الصرف فاضية", "سجّل هنا الخامات اللي بتصرفها بالاسم والكود والتوصيف. ولما تعمل طلب خامات واكتب أول حروف من الاسم أو الكود، هتظهرلك تختار منها وتتملى لوحدها.", "box").replace(/^\s*<div class="empty">|<\/div>\s*$/g, "")}
          <div class="cat-start">
            <button type="button" class="btn primary" data-cat-act="starter">ابدأ بقائمة خامات سباكة جاهزة (${PLUMBING_STARTER.length} صنف)</button>
            ${state.requests.length ? '<button type="button" class="btn ghost" data-cat-act="history">استورد الخامات من طلباتي القديمة</button>' : ""}
            <p class="muted small">أو اضغط + وضيف خامة خامة. تقدر تعدّل أي حاجة وتحط أكواد المخزن بتاعتك.</p>
          </div>
        </div>`;
      return;
    }
    const list = filteredCatalog();
    if (!list.length) {
      box.innerHTML = emptyState("مفيش نتايج", "جرّب كلمة بحث أو تصنيف تاني.", "search") + tools;
      return;
    }
    let lastCat = null;
    box.innerHTML = list.map((c) => {
      const head = catalogFilter === "all" && c.category !== lastCat ? `<div class="cat-group">${esc(c.category || "بدون تصنيف")}</div>` : "";
      lastCat = c.category;
      return `${head}
        <button class="card item-card cat-card" data-id="${esc(c.id)}">
          <div class="row">
            <h3>${esc(c.name)}</h3>
            ${c.code ? `<span class="code-pill" dir="ltr">${esc(c.code)}</span>` : '<span class="code-pill empty">بدون كود</span>'}
          </div>
          ${c.spec || c.unit ? `<div class="meta">${c.spec ? `<span>${esc(c.spec)}</span>` : ""}${c.unit ? `<span>الوحدة: ${esc(c.unit)}</span>` : ""}</div>` : ""}
        </button>`;
    }).join("") + tools;
  }

  function openCatalogItem(id, prefill) {
    editingCatalogId = id || null;
    const c = id ? state.catalog.find((x) => x.id === id) : prefill || {};
    const f = $("#cat-form");
    f.reset();
    ["name", "code", "unit", "category", "spec"].forEach((k) => (f[k].value = c?.[k] || ""));
    $("#cat-cats").innerHTML = [...new Set([...catalogCats(), ...PLUMBING_STARTER.map((x) => x[0])])].map((x) => `<option value="${esc(x)}">`).join("");
    $("#cat-dialog-title").textContent = id ? "تعديل خامة" : "خامة جديدة في قائمة الصرف";
    $('#cat-form [data-action="delete"]').hidden = !id;
    $("#cat-dialog").showModal();
    if (!id && !TOUCH) f.name.focus();
  }

  function saveCatalogFromForm() {
    const f = $("#cat-form");
    const data = {
      name: f.name.value.trim(), code: f.code.value.trim(), unit: f.unit.value.trim(),
      category: f.category.value.trim(), spec: f.spec.value.replace(/\s+$/, ""),
    };
    if (!data.name) { f.name.focus(); toast("اكتب اسم الخامة"); return false; }
    const others = state.catalog.filter((x) => x.id !== editingCatalogId);
    const sameCode = data.code && others.find((x) => norm(x.code) === norm(data.code));
    if (sameCode && !confirm(`الكود ${data.code} مستخدم لـ «${sameCode.name}». تكمل برضه؟`)) return false;
    const sameName = !data.code && others.find((x) => norm(x.name) === norm(data.name) && !x.code);
    if (sameName && !confirm(`«${data.name}» موجودة في القائمة. تضيفها تاني؟`)) return false;
    if (editingCatalogId) Object.assign(state.catalog.find((x) => x.id === editingCatalogId), data, { updatedAt: Date.now() });
    else state.catalog.push({ id: uid(), ...data, createdAt: Date.now() });
    if (!save()) return false;
    renderCatalog();
    renderRequests();
    return true;
  }

  function addToCatalog(entries) {
    const have = new Set(state.catalog.map((c) => norm(c.name) + "|" + norm(c.code)));
    let added = 0;
    entries.forEach((e) => {
      const key = norm(e.name) + "|" + norm(e.code);
      if (!e.name || have.has(key)) return;
      have.add(key);
      state.catalog.push({ id: uid(), name: e.name, code: e.code || "", unit: e.unit || "", category: e.category || "", spec: e.spec || "", createdAt: Date.now() });
      added++;
    });
    if (added && !save()) return 0;
    renderCatalog();
    renderRequests();
    return added;
  }

  function catalogDocHTML(list, profile = state.profile) {
    const groups = new Map();
    list.forEach((c) => {
      const k = c.category || "بدون تصنيف";
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push({ ...c, spec: [c.spec, c.unit ? `الوحدة: ${c.unit}` : ""].filter(Boolean).join(" — ") });
    });
    const inner = `
      ${docHeader(profile)}
      ${docTitle("قائمة الصرف", [["عدد الأصناف", String(list.length)], ["التاريخ", fmtDate(todayISO())]])}
      <div style="height:14px"></div>
      ${[...groups].map(([cat, items]) => `
        <div class="x-sec" data-keep-next><div class="t">${esc(cat)}</div><div class="rule"></div><div class="count">${items.length} صنف</div></div>
        ${itemsListHTML(items, { noQty: true })}
        <div style="height:18px"></div>`).join("")}`;
    return wrapDoc(inner, profile);
  }

  // ---------- Profile ----------
  function renderProfile() {
    const p = state.profile;
    const f = $("#profile-form");
    ["name", "title", "company", "department", "phone", "email", "address", "footerNote"].forEach((k) => (f[k].value = p[k] || ""));
    f.showSignature.checked = p.showSignature !== false;
    $("#pdf-show").innerHTML = PDF_FIELDS.map(([k, l]) =>
      `<label class="check"><input type="checkbox" data-show="${k}" ${shows(p, k) ? "checked" : ""}> ${l}</label>`).join("");
    renderLogo(p.logo);
    renderExtra(p.extra);
    renderSwatches(p.accent);
  }
  let draftLogo = null;
  let draftAccent = null;
  function renderLogo(src) {
    draftLogo = src || "";
    const el = $("#logo-preview");
    el.style.backgroundImage = src ? `url("${src}")` : "";
    el.textContent = src ? "" : "بدون شعار";
    $("#logo-remove").hidden = !src;
  }
  function renderExtra(extra) {
    const list = extra && extra.length ? extra : [];
    $("#extra-list").innerHTML = list.map((e) => extraRowHTML(e)).join("");
  }
  function extraRowHTML(e = { label: "", value: "" }) {
    return `<div class="extra-row">
      <input data-k="label" value="${esc(e.label)}" placeholder="اسم الحقل (مثال: الرقم الوظيفي)">
      <input data-k="value" value="${esc(e.value)}" placeholder="القيمة">
      <button type="button" class="icon-btn" data-remove aria-label="حذف الحقل" style="color:var(--danger)">✕</button>
    </div>`;
  }
  function renderSwatches(selected) {
    draftAccent = selected || ACCENTS[0].c;
    $("#accent-picker").innerHTML = ACCENTS.map((a) =>
      `<button type="button" class="swatch" role="radio" aria-checked="${a.c === draftAccent}" aria-label="${a.name}" title="${a.name}" data-c="${a.c}" style="background:${a.swatch || a.c}"></button>`
    ).join("");
  }
  function readProfileForm() {
    const f = $("#profile-form");
    const extra = $$("#extra-list .extra-row")
      .map((row) => ({ label: $('[data-k="label"]', row).value.trim(), value: $('[data-k="value"]', row).value.trim() }))
      .filter((e) => e.label || e.value);
    return {
      name: f.name.value.trim(),
      title: f.title.value.trim(),
      company: f.company.value.trim(),
      department: f.department.value.trim(),
      phone: f.phone.value.trim(),
      email: f.email.value.trim(),
      address: f.address.value.trim(),
      footerNote: f.footerNote.value.trim(),
      showSignature: f.showSignature.checked,
      pdfShow: Object.fromEntries($$("#pdf-show [data-show]").map((c) => [c.dataset.show, c.checked])),
      logo: draftLogo || "",
      accent: draftAccent || ACCENTS[0].c,
      extra,
    };
  }

  function resizeImage(file, max = 360, type = "image/png") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
          const c = document.createElement("canvas");
          c.width = w; c.height = h;
          const ctx = c.getContext("2d");
          if (type === "image/jpeg") { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); }
          ctx.drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL(type, 0.86));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // ---------- PDF templates ----------
  // Which profile details go into the PDF (chosen by the user in «بياناتي»).
  const PDF_FIELDS = [
    ["title", "المسمى الوظيفي"], ["company", "الشركة"], ["logo", "الشعار / الصورة"], ["phone", "الهاتف"],
    ["email", "البريد الإلكتروني"], ["department", "القسم"], ["address", "العنوان"], ["extra", "البيانات الإضافية"],
  ];
  const DEFAULT_PDF_SHOW = { title: true, company: true, logo: true, phone: true, email: false, department: false, address: false, extra: false };
  const shows = (p, k) => ({ ...DEFAULT_PDF_SHOW, ...(p.pdfShow || {}) })[k];

  function docHeader(p) {
    const role = [shows(p, "title") && p.title, shows(p, "company") && p.company].filter(Boolean).join(" · ");
    const initial = ((p.name || "").trim().charAt(0) || "✦").toUpperCase();
    const mark = shows(p, "logo") && p.logo
      ? `<div class="x-logo"><img src="${p.logo}" alt=""></div>`
      : `<div class="x-mono">${esc(initial)}</div>`;
    return `
      <div class="x-head">
        <div class="x-who">
          <div class="x-name">${esc(p.name || "اسمك هنا")}</div>
          ${role ? `<div class="x-role">${esc(role)}</div>` : ""}
          <div class="x-goldbar"></div>
        </div>
        ${mark}
      </div>`;
  }

  function docTitle(title, meta) {
    return `
      <div class="x-titlebar" data-keep>
        <div>
          <div class="x-title">${esc(title)}</div>
          <div class="x-title-line"></div>
        </div>
        <div class="x-meta">${meta.map(([l, v, ltr]) => `<div><div class="l">${esc(l)}</div><div class="v">${ltr ? `<bdi>${esc(v)}</bdi>` : esc(v)}</div></div>`).join("")}</div>
      </div>`;
  }

  function themeVars(profile) {
    const a = accentOf(profile.accent);
    return `--c:${a.c};--c-soft:${a.soft};--deep:${a.deep};--gold:${GOLD}`;
  }

  // Footer is drawn at the bottom of every PDF page.
  function docFooterHTML(p) {
    const contact = [
      shows(p, "phone") && p.phone ? `<span dir="ltr">${esc(p.phone)}</span>` : "",
      shows(p, "email") && p.email ? `<span dir="ltr">${esc(p.email)}</span>` : "",
      shows(p, "department") && p.department ? `<span>${esc(p.department)}</span>` : "",
      shows(p, "address") && p.address ? `<span>${esc(p.address)}</span>` : "",
      ...(shows(p, "extra") ? (p.extra || []).filter((e) => e.value).map((e) => `<span>${e.label ? esc(e.label) + ": " : ""}${esc(e.value)}</span>`) : []),
    ].filter(Boolean);
    return `<div class="x-foot" style="${themeVars(p)}">
      <div class="contact">${contact.join("")}</div>
      <div class="x-brand">${esc(p.footerNote || p.name || "")}</div>
    </div>`;
  }

  function wrapDoc(inner, profile) {
    return `<div class="doc" style="${themeVars(profile)}">${inner}</div>`;
  }

  const num2 = (i) => String(i + 1).padStart(2, "0");
  const qtyHTML = (it) => `<span class="n">${esc(fmtQty(it.qty)) || "—"}</span>${it.unit ? ` <span class="u">${esc(it.unit)}</span>` : ""}`;

  // Without photos: an elegant numbered list (with a code column when any item has a warehouse code).
  function itemsListHTML(items, { noQty = false } = {}) {
    const withCode = items.some((it) => it.code);
    return `
      <div class="x-list-head" data-keep-next><div class="c-n">#</div>${withCode ? '<div class="c-c">الكود</div>' : ""}<div class="c-d">الخامة والتوصيف</div>${noQty ? "" : '<div class="c-q">الكمية</div>'}</div>
      <div class="x-list">${items.map((it, i) => `
        <div class="x-row" data-keep>
          <div class="x-num">${num2(i)}</div>
          ${withCode ? `<div class="x-code">${it.code ? `<span class="x-cpill"><bdi>${esc(it.code)}</bdi></span>` : '<span class="x-cnone">—</span>'}</div>` : ""}
          <div class="x-desc">
            <div class="x-iname">${esc(it.name)}</div>
            ${it.spec ? `<div class="x-spec">${esc(it.spec)}</div>` : ""}
          </div>
          ${noQty ? "" : `<div class="x-qty"><div class="x-qpill">${qtyHTML(it)}</div></div>`}
        </div>`).join("")}
      </div>`;
  }

  // With photos: a two-column gallery of cards, photo on top.
  function itemsGridHTML(items) {
    const cards = items.map((it, i) => {
      const img = it.imageId && images.get(it.imageId);
      return `
        <div class="x-card">
          ${img ? `<img class="x-ph" src="${img}" alt="">` : `<div class="x-ph x-ph-empty"><div class="big">${num2(i)}</div><div class="small">بدون صورة</div></div>`}
          ${img ? `<div class="x-badge">${num2(i)}</div>` : ""}
          <div class="x-body">
            ${it.code ? `<div class="x-icode">كود المخزن: <bdi>${esc(it.code)}</bdi></div>` : ""}
            <div class="x-iname">${esc(it.name)}</div>
            ${it.spec ? `<div class="x-spec">${esc(it.spec)}</div>` : ""}
            <div class="x-grow"></div>
            <div class="x-card-foot"><span class="l">الكمية</span><span class="x-qchip">${qtyHTML(it)}</span></div>
          </div>
        </div>`;
    });
    const rows = [];
    for (let i = 0; i < cards.length; i += 2) {
      rows.push(`<div class="x-grid-row" data-keep>${cards[i]}${cards[i + 1] || '<div class="x-card-spacer"></div>'}</div>`);
    }
    return `<div class="x-grid">${rows.join("")}</div>`;
  }

  function requestDocHTML(r, profile = state.profile) {
    const items = r.items || [];
    const withPhotos = items.some((it) => it.imageId && images.get(it.imageId));
    const facts = [
      ["المشروع", r.title],
      r.neededBy ? ["مطلوب قبل", fmtDate(r.neededBy)] : null,
      r.to ? ["مقدَّم إلى", r.to] : null,
    ].filter(Boolean);
    const inner = `
      ${docHeader(profile)}
      ${docTitle("طلب خامات", [["رقم الطلب", r.number, true], ["التاريخ", fmtDate(r.date)]])}
      <div class="x-facts" data-keep>${facts.map(([l, v]) => `<div class="x-fact"><div class="l">${esc(l)}</div><div class="v">${esc(v)}</div></div>`).join("")}</div>
      <div class="x-sec" data-keep-next><div class="t">الخامات المطلوبة</div><div class="rule"></div><div class="count">${items.length} ${items.length === 1 ? "بند" : items.length <= 10 && items.length > 2 ? "بنود" : "بند"}</div></div>
      ${withPhotos ? itemsGridHTML(items) : itemsListHTML(items)}
      ${r.notes ? `<div class="x-notebox" data-keep><div class="bar"></div><div class="in"><div class="x-label">ملاحظات</div><div class="x-text">${esc(r.notes)}</div></div></div>` : ""}
      ${profile.showSignature !== false ? `
      <div class="x-sign" data-keep>
        <div class="s"><div class="l">مقدم الطلب</div><div class="n">${esc(profile.name)}</div><div class="line"></div><div class="hint">التوقيع</div></div>
      </div>` : ""}`;
    return wrapDoc(inner, profile);
  }

  const dayFmt = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric" });
  const monthYearFmt = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { month: "long", year: "numeric" });
  function noteBlockHTML(n) {
    const d = new Date((n.date || todayISO()) + "T00:00:00");
    return `
      <div class="x-note">
        <div class="x-ndate" data-keep><div class="d">${dayFmt.format(d)}</div><div class="m">${esc(monthYearFmt.format(d))}</div></div>
        <div class="x-ncontent">
          <div data-keep-next>
            <div class="x-ntitle">${esc(n.title)}</div>
            ${n.category || n.priority !== "normal" ? `<div class="x-ntags">${n.category ? `<span class="x-tag">${esc(n.category)}</span>` : ""}${n.priority !== "normal" ? `<span class="x-tag ${esc(n.priority)}">${PRIORITY[n.priority]}</span>` : ""}</div>` : ""}
          </div>
          ${n.body ? `<div class="x-nbody">${esc(n.body)}</div>` : ""}
        </div>
      </div>`;
  }

  function notesDocHTML(notes, profile = state.profile) {
    const single = notes.length === 1;
    const meta = single ? [["التاريخ", fmtDate(notes[0].date)]] : [["عدد الملاحظات", String(notes.length)], ["تاريخ الإصدار", fmtDate(todayISO())]];
    const inner = `
      ${docHeader(profile)}
      ${docTitle(single ? "ملاحظة عمل" : "ملاحظات العمل", meta)}
      <div class="x-notes">${notes.map(noteBlockHTML).join("")}</div>`;
    return wrapDoc(inner, profile);
  }

  function sampleDoc(profile) {
    return requestDocHTML({
      number: "REQ-0000-001", title: "مثال: تأسيس سباكة حمام الدور الثالث", to: "المخزن", status: "draft",
      date: todayISO(), neededBy: "", notes: "هذا مثال لمعاينة شكل الملف فقط.",
      items: [
        { name: "ماسورة PPR 25 مم", code: "PPR-25", qty: "12", unit: "ماسورة", spec: "PN20 — طول 4 متر" },
        { name: "كوع PPR 25 مم", code: "PPR-E25", qty: "30", unit: "قطعة", spec: "90 درجة" },
        { name: "محبس دفن PPR 25 مم", code: "VLV-25", qty: "4", unit: "قطعة", spec: "" },
        { name: "ماسورة صرف PVC 4 بوصة (110 مم)", code: "DR-110", qty: "3", unit: "ماسورة", spec: "طول 4 متر" },
      ],
    }, profile);
  }

  // ---------- Preview & PDF ----------
  const DOC_W = 700;
  function openPreview(html, filename, title, profile = state.profile) {
    const a = accentOf(profile.accent);
    pendingDoc = { html, filename, title, footer: docFooterHTML(profile), decor: { band: a.deep, line: GOLD }, blob: null };
    const stage = $("#preview-stage");
    stage.innerHTML = `<div class="preview-frame"><div class="preview-scale"><div class="preview-page" style="border-top:7px solid ${a.deep};box-shadow:inset 0 2px 0 ${GOLD},0 6px 24px rgba(0,0,0,.18)">${html}${pendingDoc.footer}</div></div></div>`;
    $("#pdf-share").hidden = !canShareFiles();
    $("#preview-dialog").showModal();
    fitPreview();
    // Start building right away so the buttons respond instantly.
    pendingDoc.promise = makePdf(pendingDoc).catch((e) => { console.error(e); return null; });
  }
  // Inside the Android app the page talks to native code through this bridge.
  const NATIVE = window.AndroidBridge || null;
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1] || "");
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }
  // Save a file: Downloads/Keep in the Android app, a normal download in the browser.
  async function saveBlob(blob, name, mime) {
    if (NATIVE) {
      const res = NATIVE.saveFile(name, mime, await blobToBase64(blob));
      if (res !== "ok" && res !== "share") throw new Error(res);
      return res;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return "ok";
  }

  function canShareFiles() {
    if (NATIVE) return true;
    try {
      return !!(navigator.canShare && navigator.canShare({ files: [new File([""], "a.pdf", { type: "application/pdf" })] }));
    } catch { return false; }
  }
  function fitPreview() {
    const stage = $("#preview-stage");
    const frame = $(".preview-frame", stage);
    if (!frame) return;
    const inner = frame.firstElementChild;
    const full = DOC_W + 64;
    const scale = Math.min(1, (stage.clientWidth - 24) / full);
    inner.style.transform = `scale(${scale})`;
    frame.style.width = full * scale + "px";
    frame.style.height = inner.offsetHeight * scale + "px";
  }
  window.addEventListener("resize", fitPreview);

  async function ensureFonts() {
    try {
      await Promise.all([400, 600, 700, 800].map((w) => document.fonts.load(`${w} 16px Cairo`, "عربي abc 123")));
      await document.fonts.ready;
    } catch (e) { /* ignore */ }
  }

  async function makePdf(doc) {
    if (doc.blob) return doc.blob;
    doc.blob = await window.VectorPDF.render({ html: doc.html, footerHtml: doc.footer, title: doc.title, decor: doc.decor });
    return doc.blob;
  }
  async function getPdfFile() {
    const doc = pendingDoc;
    busy(true);
    try {
      const blob = (await doc.promise) || (await makePdf(doc));
      return new File([blob], doc.filename + ".pdf", { type: "application/pdf" });
    } finally {
      busy(false);
    }
  }

  async function downloadPdf() {
    if (!pendingDoc) return;
    try {
      const file = await getPdfFile();
      const res = await saveBlob(file, file.name, "application/pdf");
      if (res === "ok") toast(NATIVE ? "تم الحفظ في التنزيلات ← مجلد Keep ✔" : "تم حفظ ملف PDF ✔");
    } catch (e) {
      console.error(e);
      toast("تعذّر إنشاء الملف، جرّب زر الطباعة واختر «حفظ كـ PDF»");
    }
  }

  async function sharePdf() {
    if (!pendingDoc) return;
    try {
      const file = await getPdfFile();
      if (NATIVE) {
        const res = NATIVE.shareFile(file.name, "application/pdf", await blobToBase64(file));
        if (res !== "ok") throw new Error(res);
        return;
      }
      await navigator.share({ files: [file], title: pendingDoc.title });
    } catch (e) {
      if (e.name !== "AbortError") {
        console.error(e);
        toast("تعذّرت المشاركة، جرّب زر الحفظ");
      }
    }
  }

  async function printDoc() {
    if (!pendingDoc) return;
    if (NATIVE) {
      // Android prints the vector PDF itself through the system print service.
      try {
        const file = await getPdfFile();
        const res = NATIVE.printPdf(file.name, await blobToBase64(file));
        if (res !== "ok") throw new Error(res);
      } catch (e) {
        console.error(e);
        toast("تعذّرت الطباعة");
      }
      return;
    }
    $("#print-root").innerHTML = pendingDoc.html + pendingDoc.footer;
    const prevTitle = document.title;
    document.title = pendingDoc.filename;
    ensureFonts().then(() => {
      window.print();
      document.title = prevTitle;
    });
  }

  // Export still works without a name (the header shows a placeholder), but remind the user.
  function requireProfileName() {
    if (!state.profile.name.trim()) toast("أضف اسمك من صفحة «بياناتي» عشان يظهر في الملف");
  }

  // ---------- Backup ----------
  function exportBackup() {
    const used = usedImageIds();
    const imgs = {};
    used.forEach((id) => { if (images.has(id)) imgs[id] = images.get(id); });
    const blob = new Blob([JSON.stringify({ app: "keep-workbook", version: 2, exportedAt: new Date().toISOString(), ...state, images: imgs })], { type: "application/json" });
    saveBlob(blob, `keep-backup-${todayISO()}.json`, "application/json")
      .then((res) => { if (res === "ok") toast(NATIVE ? "تم حفظ النسخة في التنزيلات ← مجلد Keep ✔" : "تم تنزيل النسخة الاحتياطية ✔"); })
      .catch((e) => { console.error(e); toast("تعذّر حفظ النسخة الاحتياطية"); });
  }
  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data || (!Array.isArray(data.notes) && !Array.isArray(data.requests))) throw new Error("bad file");
        if (!confirm("سيتم استبدال كل البيانات الحالية بالنسخة الاحتياطية. متأكد؟")) return;
        const d = defaultState();
        state = {
          profile: { ...d.profile, ...(data.profile || {}) },
          notes: Array.isArray(data.notes) ? data.notes : [],
          requests: Array.isArray(data.requests) ? data.requests : [],
          catalog: Array.isArray(data.catalog) ? data.catalog : [],
        };
        for (const [id, src] of Object.entries(data.images || {})) {
          if (typeof src === "string" && src.startsWith("data:image/")) await putImage(id, src);
        }
        save();
        applyTheme();
        renderAll();
        renderProfile();
        toast("تم استرجاع النسخة الاحتياطية ✔");
      } catch (e) {
        console.error(e);
        toast("الملف غير صالح");
      }
    };
    reader.readAsText(file);
  }

  // ---------- Empty states ----------
  function emptyState(title, text, icon) {
    const icons = {
      note: '<svg viewBox="0 0 24 24" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h12l4 4v12H4z"/><path d="M8 9h6M8 13h8M8 17h5"/></svg>',
      box: '<svg viewBox="0 0 24 24" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>',
      search: '<svg viewBox="0 0 24 24" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    };
    return `<div class="empty">${icons[icon] || ""}<h3>${esc(title)}</h3><p>${esc(text)}</p></div>`;
  }

  function renderAll() {
    renderNotes();
    renderRequests();
    renderCatalog();
  }

  // ---------- Events ----------
  function bind() {
    $$(".tabbar button").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
    $("#fab").addEventListener("click", () => {
      if (currentView === "notes") openNote();
      else if (currentView === "stock") window.KeepStock?.fab();
      else if (requestsMode === "catalog") openCatalogItem();
      else openRequest();
    });

    // dialogs: close buttons
    $$("dialog [data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));

    // notes
    $("#notes-search").addEventListener("input", renderNotes);
    $("#notes-filters").addEventListener("click", (e) => {
      const c = e.target.closest(".chip");
      if (!c) return;
      notesFilter = c.dataset.f;
      renderNotes();
    });
    $("#notes-list").addEventListener("click", (e) => {
      const card = e.target.closest(".item-card");
      if (card) openNote(card.dataset.id);
    });
    $("#note-form").addEventListener("submit", (e) => {
      e.preventDefault();
      if (saveNoteFromForm()) {
        $("#note-dialog").close();
        toast("تم حفظ الملاحظة ✔");
      }
    });
    $('#note-form [data-action="pdf"]').addEventListener("click", () => {
      const n = saveNoteFromForm();
      if (!n) return;
      requireProfileName();
      $("#note-dialog").close();
      openPreview(notesDocHTML([n]), safeFilename(`note-${n.date}-${n.id.slice(-4)}`), n.title);
    });
    $('#note-form [data-action="delete"]').addEventListener("click", () => {
      if (!editingNoteId || !confirm("حذف هذه الملاحظة نهائياً؟")) return;
      state.notes = state.notes.filter((x) => x.id !== editingNoteId);
      save();
      renderNotes();
      $("#note-dialog").close();
      toast("تم حذف الملاحظة");
    });
    $("#notes-export-all").addEventListener("click", () => {
      const list = filteredNotes();
      if (!list.length) return toast("لا توجد ملاحظات للتصدير");
      requireProfileName();
      openPreview(notesDocHTML(list), safeFilename(`work-notes-${todayISO()}`), "ملاحظات العمل");
    });

    // قائمة الصرف
    $("#req-seg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-mode]");
      if (b) setRequestsMode(b.dataset.mode);
    });
    $("#catalog-search").addEventListener("input", renderCatalog);
    $("#catalog-filters").addEventListener("click", (e) => {
      const c = e.target.closest(".chip");
      if (!c) return;
      catalogFilter = c.dataset.f;
      renderCatalog();
    });
    $("#catalog-list").addEventListener("click", (e) => {
      const act = e.target.closest("[data-cat-act]")?.dataset.catAct;
      if (act === "starter") {
        const n = addToCatalog(PLUMBING_STARTER.map(([category, name, unit, spec]) => ({ category, name, unit, spec })));
        toast(n ? `اتضاف ${n} صنف ✔ — عدّل وحط أكواد المخزن بتاعتك` : "كل الخامات الجاهزة موجودة بالفعل");
        return;
      }
      if (act === "history") {
        const items = [];
        state.requests.forEach((r) => (r.items || []).forEach((it) => items.push(it)));
        const n = addToCatalog(items);
        toast(n ? `اتضاف ${n} صنف من طلباتك ✔` : "كل خامات طلباتك موجودة بالفعل");
        return;
      }
      const card = e.target.closest(".cat-card");
      if (card) openCatalogItem(card.dataset.id);
    });
    $("#catalog-pdf").addEventListener("click", () => {
      const list = filteredCatalog();
      if (!list.length) return toast("قائمة الصرف فاضية");
      requireProfileName();
      openPreview(catalogDocHTML(list), safeFilename(`materials-list-${todayISO()}`), "قائمة الصرف");
    });
    $("#cat-form").addEventListener("submit", (e) => {
      e.preventDefault();
      if (saveCatalogFromForm()) {
        $("#cat-dialog").close();
        toast("تم الحفظ في قائمة الصرف ✔");
      }
    });
    $('#cat-form [data-action="delete"]').addEventListener("click", () => {
      const c = state.catalog.find((x) => x.id === editingCatalogId);
      if (!c || !confirm(`حذف «${c.name}» من قائمة الصرف؟`)) return;
      state.catalog = state.catalog.filter((x) => x.id !== editingCatalogId);
      save();
      renderCatalog();
      $("#cat-dialog").close();
      toast("اتحذفت من قائمة الصرف");
    });

    // requests
    $("#requests-search").addEventListener("input", renderRequests);
    $("#requests-filters").addEventListener("click", (e) => {
      const c = e.target.closest(".chip");
      if (!c) return;
      requestsFilter = c.dataset.f;
      renderRequests();
    });
    $("#requests-list").addEventListener("click", (e) => {
      const card = e.target.closest(".item-card");
      if (card) openRequest(card.dataset.id);
    });
    $("#items-list").addEventListener("input", (e) => {
      const k = e.target.dataset.k;
      const row = e.target.closest(".mat-item");
      if (!k || !row) return;
      draftItems[+row.dataset.i][k] = e.target.value;
    });
    $("#items-list").addEventListener("click", (e) => {
      const row = e.target.closest(".mat-item");
      if (!row) return;
      const i = +row.dataset.i;
      if (e.target.closest("[data-photo-remove]")) {
        draftItems[i].imageId = "";
        renderItems();
      } else if (e.target.closest("[data-remove]")) {
        draftItems.splice(i, 1);
        if (!draftItems.length) draftItems.push(blankItem());
        renderItems();
      } else if (e.target.closest("[data-move]")) {
        const j = i + Number(e.target.closest("[data-move]").dataset.move);
        if (j < 0 || j >= draftItems.length) return;
        [draftItems[i], draftItems[j]] = [draftItems[j], draftItems[i]];
        renderItems();
      }
    });
    $("#items-list").addEventListener("change", async (e) => {
      if (!e.target.matches("[data-photo]")) return;
      const row = e.target.closest(".mat-item");
      const file = e.target.files[0];
      e.target.value = "";
      if (!file || !row) return;
      busy(true);
      try {
        const id = "img_" + uid();
        await putImage(id, await resizeImage(file, 1200, "image/jpeg"));
        draftItems[+row.dataset.i].imageId = id;
        renderItems();
      } catch (err) {
        console.error(err);
        toast("تعذّر حفظ الصورة");
      } finally {
        busy(false);
      }
    });
    $("#item-add").addEventListener("click", () => {
      draftItems.push(blankItem());
      renderItems(true);
    });
    $("#request-form").addEventListener("submit", (e) => {
      e.preventDefault();
      if (saveRequestFromForm()) {
        $("#request-dialog").close();
        toast("تم حفظ الطلب ✔");
      }
    });
    $('#request-form [data-action="pdf"]').addEventListener("click", () => {
      const r = saveRequestFromForm();
      if (!r) return;
      requireProfileName();
      $("#request-dialog").close();
      openPreview(requestDocHTML(r), safeFilename(`materials-${r.number}`), `طلب خامات ${r.number} — ${r.title}`);
    });
    $('#request-form [data-action="duplicate"]').addEventListener("click", () => {
      const r = state.requests.find((x) => x.id === editingRequestId);
      if (!r) return;
      $("#request-dialog").close();
      openRequest(null, { ...r, title: r.title + " (نسخة)" });
      toast("تم نسخ الطلب، عدّل واحفظ");
    });
    $('#request-form [data-action="delete"]').addEventListener("click", () => {
      if (!editingRequestId || !confirm("حذف طلب الخامات نهائياً؟")) return;
      state.requests = state.requests.filter((x) => x.id !== editingRequestId);
      save();
      renderRequests();
      gcImages();
      $("#request-dialog").close();
      toast("تم حذف الطلب");
    });

    // profile
    $("#profile-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const p = readProfileForm();
      if (!p.name) {
        $("#profile-form").name.focus();
        return toast("اكتب اسمك");
      }
      const prev = state.profile;
      state.profile = p;
      if (!save()) {
        state.profile = prev;
        return;
      }
      applyTheme();
      renderExtra(p.extra);
      toast("تم حفظ بياناتك ✔");
    });
    $("#profile-preview").addEventListener("click", () => {
      const p = readProfileForm();
      openPreview(sampleDoc(p), "preview-sample", "معاينة", p);
    });
    $("#logo-input").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      try {
        renderLogo(await resizeImage(file));
        toast("اضغط «حفظ البيانات» لتثبيت الشعار");
      } catch {
        toast("تعذّر قراءة الصورة");
      }
    });
    $("#logo-remove").addEventListener("click", () => renderLogo(""));
    $("#extra-add").addEventListener("click", () => {
      $("#extra-list").insertAdjacentHTML("beforeend", extraRowHTML());
      $$("#extra-list .extra-row input").slice(-2)[0].focus();
    });
    $("#extra-list").addEventListener("click", (e) => {
      if (e.target.closest("[data-remove]")) e.target.closest(".extra-row").remove();
    });
    $("#accent-picker").addEventListener("click", (e) => {
      const s = e.target.closest(".swatch");
      if (!s) return;
      draftAccent = s.dataset.c;
      $$(".swatch").forEach((x) => x.setAttribute("aria-checked", x === s));
      const a = accentOf(draftAccent);
      document.documentElement.style.setProperty("--accent", a.c);
      document.documentElement.style.setProperty("--accent-soft", a.soft);
    });

    // preview actions
    $("#pdf-download").addEventListener("click", downloadPdf);
    $("#pdf-share").addEventListener("click", sharePdf);
    $("#pdf-print").addEventListener("click", printDoc);

    // backup
    $("#backup-export").addEventListener("click", exportBackup);
    $("#backup-import").addEventListener("change", (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (f) importBackup(f);
    });

    // close dialogs on backdrop click (desktop)
    $$("dialog").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));
  }

  // ---------- Init ----------
  bind();
  applyTheme();
  renderAll();
  loadImages().then(() => { renderRequests(); gcImages(); });
  if (!state.profile.name && !state.notes.length && !state.requests.length) {
    showView("profile");
    setTimeout(() => toast("ابدأ بإضافة اسمك وبياناتك عشان تظهر في ملفات PDF"), 400);
  }

  // Android back button: close the top-most open sheet; report whether anything was closed.
  window.__keepBack = () => {
    const open = $$("dialog[open]");
    if (!open.length) return false;
    open[open.length - 1].close();
    return true;
  };

  // The Android app bundles its files, so it doesn't need the offline service worker.
  if (!window.AndroidBridge && "serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  // Shared with js/stock.js (the workshop stock module).
  window.KeepApp = {
    $, $$, esc, toast, busy, fmtQty, fmtDate, todayISO, safeFilename, resizeImage, emptyState, TOUCH,
    showView, refreshFab, openRequest, openPreview, requireProfileName,
    docHeader, docTitle, wrapDoc, itemsListHTML, bindSuggest, findMaterials, DEFAULT_UNITS,
    get state() { return state; },
  };

  // expose for testing
  window.__keep = { get state() { return state; }, images, findMaterials, catalogDocHTML, requestDocHTML, notesDocHTML, docFooterHTML, putImage };
})();
