/* دفتر الشغل — Work notes & material requests with branded PDF export.
   All data is stored locally in the browser (localStorage). */
(() => {
  "use strict";

  // ---------- Constants ----------
  const STORE_KEY = "keep.workbook.v1";
  const ACCENTS = [
    { c: "#0f766e", soft: "#e6f4f2", name: "أخضر مزرق" },
    { c: "#1e3a8a", soft: "#e8edfa", name: "كحلي" },
    { c: "#9f1239", soft: "#fbe9ee", name: "عنابي" },
    { c: "#b45309", soft: "#fdf1e3", name: "برتقالي محروق" },
    { c: "#334155", soft: "#edf0f4", name: "رمادي داكن" },
    { c: "#6d28d9", soft: "#f0eafc", name: "بنفسجي" },
    { c: "#15803d", soft: "#e7f6ec", name: "أخضر" },
  ];
  const PRIORITY = { normal: "عادية", high: "مهمة", urgent: "عاجلة" };
  const STATUS = { draft: "مسودة", sent: "تم الإرسال", approved: "معتمد", received: "تم الاستلام" };
  const DEFAULT_UNITS = ["قطعة", "متر", "متر مربع", "متر مكعب", "كيلو", "طن", "لتر", "شيكارة", "علبة", "كرتونة", "لفة", "لوح", "عبوة", "جالون", "طقم"];

  // ---------- State ----------
  const defaultState = () => ({
    profile: {
      name: "", title: "", company: "", department: "", phone: "", email: "", address: "",
      logo: "", extra: [], accent: ACCENTS[0].c, footerNote: "", showSignature: true,
    },
    notes: [],
    requests: [],
  });

  let state = load();
  let currentView = "notes";
  let notesFilter = "all";
  let requestsFilter = "all";
  let editingNoteId = null;
  let editingRequestId = null;
  let pendingDoc = null; // { html, filename }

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

  function applyTheme() {
    const a = accentOf(state.profile.accent);
    document.documentElement.style.setProperty("--accent", a.c);
    document.documentElement.style.setProperty("--accent-soft", a.soft);
    $('meta[name="theme-color"]').setAttribute("content", a.c);
    const name = state.profile.name.trim();
    $("#greeting").textContent = name ? `أهلاً ${name.split(/\s+/)[0]} 👋` : "ملاحظاتك وطلبات الخامات في مكان واحد";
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
    $("#fab").hidden = view === "profile";
    $("#fab").setAttribute("aria-label", view === "notes" ? "ملاحظة جديدة" : "طلب خامات جديد");
    if (view === "profile") renderProfile();
    window.scrollTo({ top: 0 });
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

    $("#categories-list").innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join("");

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
    if (!n) setTimeout(() => f.title.focus(), 50);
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
    const mats = new Set(), units = new Set(DEFAULT_UNITS), recips = new Set();
    state.requests.forEach((r) => {
      if (r.to) recips.add(r.to);
      (r.items || []).forEach((it) => { if (it.name) mats.add(it.name); if (it.unit) units.add(it.unit); });
    });
    $("#materials-list").innerHTML = [...mats].map((m) => `<option value="${esc(m)}">`).join("");
    $("#units-list").innerHTML = [...units].map((m) => `<option value="${esc(m)}">`).join("");
    $("#recipients-list").innerHTML = [...recips].map((m) => `<option value="${esc(m)}">`).join("");

    const list = state.requests
      .filter((r) => {
        if (requestsFilter !== "all" && r.status !== requestsFilter) return false;
        if (!q) return true;
        return [r.number, r.title, r.to, r.notes, ...(r.items || []).map((i) => i.name + " " + i.spec)]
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
      </button>`;
    }).join("");
  }

  function itemRowHTML(it, i) {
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
          <label class="field name"><span>اسم الخامة *</span><input data-k="name" list="materials-list" value="${esc(it.name)}" placeholder="مثال: أسمنت بورتلاندي"></label>
          <label class="field"><span>الكمية</span><input data-k="qty" inputmode="decimal" value="${esc(it.qty)}" placeholder="0"></label>
          <label class="field"><span>الوحدة</span><input data-k="unit" list="units-list" value="${esc(it.unit)}" placeholder="شيكارة"></label>
          <label class="field full"><span>التوصيف / المواصفات</span><textarea data-k="spec" rows="2" placeholder="المقاس، النوع، الماركة، اللون، الدرجة…">${esc(it.spec)}</textarea></label>
        </div>
      </div>`;
  }

  let draftItems = [];
  function renderItems(focusLast = false) {
    const box = $("#items-list");
    box.innerHTML = draftItems.map(itemRowHTML).join("");
    $("#items-count").textContent = draftItems.length ? draftItems.length : "";
    if (focusLast) {
      const inputs = $$('input[data-k="name"]', box);
      inputs[inputs.length - 1]?.focus();
    }
  }
  const blankItem = () => ({ name: "", qty: "", unit: "", spec: "" });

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
    if (!id) setTimeout(() => f.title.focus(), 50);
  }

  function saveRequestFromForm() {
    const f = $("#request-form");
    if (!f.title.value.trim()) {
      f.title.focus();
      toast("اكتب اسم المشروع أو الغرض من الطلب");
      return null;
    }
    const items = draftItems
      .map((it) => ({ name: it.name.trim(), qty: String(it.qty).trim(), unit: it.unit.trim(), spec: it.spec.replace(/\s+$/, "") }))
      .filter((it) => it.name || it.qty || it.spec);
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
    return req;
  }

  // ---------- Profile ----------
  function renderProfile() {
    const p = state.profile;
    const f = $("#profile-form");
    ["name", "title", "company", "department", "phone", "email", "address", "footerNote"].forEach((k) => (f[k].value = p[k] || ""));
    f.showSignature.checked = p.showSignature !== false;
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
      `<button type="button" class="swatch" role="radio" aria-checked="${a.c === draftAccent}" aria-label="${a.name}" title="${a.name}" data-c="${a.c}" style="background:${a.c}"></button>`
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
      logo: draftLogo || "",
      accent: draftAccent || ACCENTS[0].c,
      extra,
    };
  }

  function resizeImage(file, max = 360) {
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
          c.getContext("2d").drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL("image/png"));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // ---------- PDF templates ----------
  function docHeader(profile, kind, number) {
    const p = profile;
    const roleParts = [p.title, p.company].filter(Boolean);
    const first = (p.name || "").trim().split(/\s+/);
    const initials = /[A-Za-z]/.test(first[0] || "") ? first.slice(0, 2).map((w) => w[0]).join("").toUpperCase() : (first[0] || "").charAt(0);
    const contact = [
      ["القسم", p.department],
      ["الهاتف", p.phone, "ltr"],
      ["البريد", p.email, "ltr"],
      ["العنوان", p.address],
      ...(p.extra || []).map((e) => [e.label, e.value]),
    ].filter(([l, v]) => l && v);
    return `
      <div class="doc-header">
        <div class="doc-logo">${p.logo ? `<img src="${p.logo}" alt="">` : `<span class="initials">${esc(initials || "✦")}</span>`}</div>
        <div class="doc-owner">
          <div class="name">${esc(p.name || "اسمك هنا")}</div>
          ${roleParts.length ? `<div class="role">${esc(roleParts.join(" — "))}</div>` : ""}
        </div>
        <div class="doc-kind">
          <div class="kind">${esc(kind)}</div>
          ${number ? `<div class="num"><bdi>${esc(number)}</bdi></div>` : ""}
        </div>
      </div>
      ${contact.length ? `<div class="doc-contact">${contact.map(([l, v, dir]) =>
        `<div class="ci"><b>${esc(l)}:</b><span${dir ? ` dir="${dir}"` : ""}>${esc(v)}</span></div>`).join("")}</div>` : ""}`;
  }

  function docFooter(profile) {
    return `<div class="doc-footer">
      <span>${esc(profile.footerNote || (profile.company ? profile.company : profile.name))}</span>
      <span>تاريخ الإصدار: ${esc(dateTimeFmt.format(new Date()))}</span>
    </div>`;
  }

  function wrapDoc(inner, profile) {
    const a = accentOf(profile.accent);
    return `<div class="doc" style="--c:${a.c};--c-soft:${a.soft}">${inner}</div>`;
  }

  function requestDocHTML(r, profile = state.profile) {
    const items = r.items || [];
    const meta = [
      ["المشروع / الغرض", r.title],
      ["تاريخ الطلب", fmtDate(r.date)],
      r.neededBy ? ["مطلوب قبل", fmtDate(r.neededBy)] : null,
      r.to ? ["موجّه إلى", r.to] : null,
      ["الحالة", STATUS[r.status] || ""],
    ].filter(Boolean);
    const rows = items.map((it, i) => `
      <tr class="avoid-break">
        <td class="c-idx">${i + 1}</td>
        <td class="c-name">${esc(it.name)}</td>
        <td class="c-qty">${esc(fmtQty(it.qty))}</td>
        <td class="c-unit">${esc(it.unit)}</td>
        <td class="spec">${esc(it.spec) || '<span style="color:#9aa5b1">—</span>'}</td>
      </tr>`).join("");
    const inner = `
      ${docHeader(profile, "طلب خامات", r.number)}
      <div class="doc-meta avoid-break">${meta.map(([l, v]) => `<div class="m"><div class="l">${esc(l)}</div><div class="v">${esc(v)}</div></div>`).join("")}</div>
      <div class="doc-section-title"><span>الخامات المطلوبة</span></div>
      <table class="doc-table">
        <thead><tr><th class="c-idx">#</th><th class="c-name">الخامة</th><th class="c-qty">الكمية</th><th class="c-unit">الوحدة</th><th>التوصيف / المواصفات</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr class="avoid-break"><td></td><td colspan="4">إجمالي عدد البنود: ${items.length}</td></tr></tfoot>
      </table>
      ${r.notes ? `<div class="avoid-break"><div class="doc-section-title"><span>ملاحظات</span></div><div class="doc-box">${esc(r.notes)}</div></div>` : ""}
      ${profile.showSignature !== false ? `
      <div class="doc-sign avoid-break">
        <div class="s"><div class="l">مقدم الطلب</div><div class="n">${esc(profile.name)}</div><div class="line"></div></div>
        <div class="s"><div class="l">الاعتماد</div><div class="n"></div><div class="line"></div></div>
        <div class="s"><div class="l">الاستلام</div><div class="n"></div><div class="line"></div></div>
      </div>` : ""}
      <div class="avoid-break">${docFooter(profile)}</div>`;
    return wrapDoc(inner, profile);
  }

  function noteBlockHTML(n) {
    return `
      <div class="doc-note">
        <div class="avoid-break">
          <div class="doc-note-title">${esc(n.title)}</div>
          <div class="doc-tags">
            <span class="doc-tag accent">${esc(fmtDate(n.date))}</span>
            ${n.category ? `<span class="doc-tag">${esc(n.category)}</span>` : ""}
            ${n.priority !== "normal" ? `<span class="doc-tag ${esc(n.priority)}">${PRIORITY[n.priority]}</span>` : ""}
          </div>
        </div>
        ${n.body ? n.body.split(/\n{2,}/).map((p) => `<div class="doc-body avoid-break">${esc(p)}</div><div style="height:10px"></div>`).join("") : ""}
      </div>`;
  }

  function notesDocHTML(notes, profile = state.profile) {
    const single = notes.length === 1;
    const inner = `
      ${docHeader(profile, single ? "ملاحظة عمل" : "ملاحظات العمل", single ? "" : `عدد الملاحظات: ${notes.length}`)}
      ${notes.map(noteBlockHTML).join("")}
      <div class="avoid-break">${docFooter(profile)}</div>`;
    return wrapDoc(inner, profile);
  }

  function sampleDoc(profile) {
    return requestDocHTML({
      number: "REQ-0000-001", title: "مثال: تشطيب الدور الثالث", to: "إدارة المشتريات", status: "draft",
      date: todayISO(), neededBy: "", notes: "هذا مثال لمعاينة شكل الملف فقط.",
      items: [
        { name: "أسمنت بورتلاندي", qty: "50", unit: "شيكارة", spec: "مقاوم للأملاح — وزن 50 كجم" },
        { name: "حديد تسليح", qty: "2.5", unit: "طن", spec: "قطر 12 مم — درجة 52" },
        { name: "دهان بلاستيك", qty: "6", unit: "جالون", spec: "لون أبيض مطفي — داخلي" },
      ],
    }, profile);
  }

  // ---------- Preview & PDF ----------
  function openPreview(html, filename) {
    pendingDoc = { html, filename };
    const stage = $("#preview-stage");
    stage.innerHTML = `<div class="preview-frame"><div class="preview-scale">${html}</div></div>`;
    $("#pdf-share").hidden = !(navigator.canShare && window.File && navigator.canShare({ files: [new File([""], "a.pdf", { type: "application/pdf" })] }));
    $("#preview-dialog").showModal();
    fitPreview();
  }
  function fitPreview() {
    const stage = $("#preview-stage");
    const frame = $(".preview-frame", stage);
    if (!frame) return;
    const inner = frame.firstElementChild;
    const scale = Math.min(1, (stage.clientWidth - 32) / 718);
    inner.style.transform = `scale(${scale})`;
    frame.style.width = 718 * scale + "px";
    frame.style.height = inner.offsetHeight * scale + "px";
  }
  window.addEventListener("resize", fitPreview);

  async function ensureFonts() {
    try {
      await Promise.all([400, 600, 700, 800].map((w) => document.fonts.load(`${w} 16px Cairo`, "عربي abc 123")));
      await document.fonts.ready;
    } catch (e) { /* ignore */ }
  }

  /* html2canvas draws text word-by-word onto a left-to-right canvas, which
     breaks Arabic spacing and punctuation. To get a faithful render we give
     every word its own element (so the browser lays out the gaps) and wrap
     Arabic words in an RTL embedding so digits/punctuation keep their side. */
  const AR = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;
  function prepareForCanvas(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) if (walker.currentNode.nodeValue.trim()) nodes.push(walker.currentNode);
    nodes.forEach((node) => {
      const frag = document.createDocumentFragment();
      node.nodeValue.split(/(\s+)/).forEach((part) => {
        if (!part) return;
        if (/^\s+$/.test(part)) return frag.appendChild(document.createTextNode(part));
        const span = document.createElement("span");
        span.textContent = AR.test(part) ? "‫" + part + "‬" : part;
        frag.appendChild(span);
      });
      node.parentNode.replaceChild(frag, node);
    });
  }

  async function buildPdf(html) {
    if (!window.html2pdf) throw new Error("PDF library not loaded");
    await ensureFonts();
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;top:0;left:-10000px;width:718px;";
    host.innerHTML = html;
    document.body.appendChild(host);
    const el = host.firstElementChild;
    prepareForCanvas(el);
    // html2canvas mis-positions captures inside an RTL root; the document itself keeps its own RTL direction.
    const rootDir = document.documentElement.dir;
    document.documentElement.dir = "ltr";
    try {
      const worker = window.html2pdf().set({
        margin: [10, 10, 14, 10],
        image: { type: "jpeg", quality: 0.96 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: "#ffffff", letterRendering: false, scrollX: 0, scrollY: 0, windowWidth: 718 },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait", compress: true },
        pagebreak: { mode: ["css"], avoid: [".avoid-break", "tr"] },
      }).from(el).toPdf();
      const pdf = await worker.get("pdf");
      const total = pdf.internal.getNumberOfPages();
      const a = accentOf(state.profile.accent);
      for (let i = 1; i <= total; i++) {
        pdf.setPage(i);
        pdf.setFontSize(9);
        pdf.setTextColor(120, 130, 140);
        pdf.text(`${i} / ${total}`, 105, 290, { align: "center" });
        pdf.setDrawColor(a.c);
        pdf.setLineWidth(0.8);
        pdf.line(95, 286, 115, 286);
      }
      return pdf.output("blob");
    } finally {
      document.documentElement.dir = rootDir;
      host.remove();
    }
  }

  async function downloadPdf() {
    if (!pendingDoc) return;
    busy(true);
    try {
      const blob = await buildPdf(pendingDoc.html);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = pendingDoc.filename + ".pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      toast("تم تجهيز ملف PDF ✔");
    } catch (e) {
      console.error(e);
      toast("تعذّر إنشاء الملف، استخدم زر الطباعة واختر «حفظ كـ PDF»");
    } finally {
      busy(false);
    }
  }

  async function sharePdf() {
    if (!pendingDoc) return;
    busy(true);
    try {
      const blob = await buildPdf(pendingDoc.html);
      const file = new File([blob], pendingDoc.filename + ".pdf", { type: "application/pdf" });
      busy(false);
      await navigator.share({ files: [file], title: document.title });
    } catch (e) {
      if (e.name !== "AbortError") {
        console.error(e);
        toast("تعذّرت المشاركة، جرّب التحميل");
      }
    } finally {
      busy(false);
    }
  }

  function printDoc() {
    if (!pendingDoc) return;
    const root = $("#print-root");
    root.innerHTML = pendingDoc.html;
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
    const blob = new Blob([JSON.stringify({ app: "keep-workbook", version: 1, exportedAt: new Date().toISOString(), ...state }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `keep-backup-${todayISO()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data || (!Array.isArray(data.notes) && !Array.isArray(data.requests))) throw new Error("bad file");
        if (!confirm("سيتم استبدال كل البيانات الحالية بالنسخة الاحتياطية. متأكد؟")) return;
        const d = defaultState();
        state = {
          profile: { ...d.profile, ...(data.profile || {}) },
          notes: Array.isArray(data.notes) ? data.notes : [],
          requests: Array.isArray(data.requests) ? data.requests : [],
        };
        save();
        applyTheme();
        renderAll();
        renderProfile();
        toast("تم استرجاع النسخة الاحتياطية ✔");
      } catch (e) {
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
  }

  // ---------- Events ----------
  function bind() {
    $$(".tabbar button").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
    $("#fab").addEventListener("click", () => (currentView === "notes" ? openNote() : openRequest()));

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
      openPreview(notesDocHTML([n]), safeFilename(`note-${n.date}-${n.id.slice(-4)}`));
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
      openPreview(notesDocHTML(list), safeFilename(`work-notes-${todayISO()}`));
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
      if (e.target.closest("[data-remove]")) {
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
      openPreview(requestDocHTML(r), safeFilename(`materials-${r.number}`));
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
      openPreview(sampleDoc(readProfileForm()), "preview-sample");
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
  if (!state.profile.name && !state.notes.length && !state.requests.length) {
    showView("profile");
    setTimeout(() => toast("ابدأ بإضافة اسمك وبياناتك عشان تظهر في ملفات PDF"), 400);
  }

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  // expose for testing
  window.__keep = { get state() { return state; }, requestDocHTML, notesDocHTML, buildPdf };
})();
