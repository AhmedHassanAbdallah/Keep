/* دفتر الشغل — مخزن الورشة.
   A shared stock list kept in the user's own Firebase project (Firestore + Auth):
   the owner registers materials with a minimum level, anyone in the workshop withdraws
   from their own phone, every movement is logged, and items at or under their minimum
   are flagged and announced as notifications. Security lives in firestore.rules. */
(() => {
  "use strict";
  const A = window.KeepApp;
  if (!A) return;
  const { $, $$, esc, toast, busy, fmtQty } = A;

  const CFG_KEY = "keep.stock.v1";
  const WEB_URL = "https://ahmedhassanabdallah.github.io/Keep/";
  const HELP_URL = "https://github.com/AhmedHassanAbdallah/Keep#%D8%AA%D8%AC%D9%87%D9%8A%D8%B2-%D9%85%D8%AE%D8%B2%D9%86-%D8%A7%D9%84%D9%88%D8%B1%D8%B4%D8%A9";
  const NATIVE = window.AndroidBridge || null;
  const BAKED = window.KEEP_FIREBASE || null; // optional: js/firebase-config.js

  // ---------- Local settings ----------
  let cfg = loadCfg(); // { config, wid }
  function loadCfg() {
    try { return JSON.parse(localStorage.getItem(CFG_KEY)) || {}; } catch { return {}; }
  }
  function saveCfg() { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); }
  const firebaseConfig = () => cfg.config || BAKED;

  // ---------- Firebase ----------
  let fb = null, app = null, auth = null, db = null, user = null;
  async function boot(config) {
    if (app) return;
    fb = fb || (await import(new URL("vendor/firebase/firebase.js", document.baseURI).href));
    app = fb.initializeApp(config, "keep-stock");
    auth = fb.initializeAuth(app, { persistence: [fb.indexedDBLocalPersistence, fb.browserLocalPersistence] });
    let cache;
    try { cache = fb.persistentLocalCache({ tabManager: fb.persistentMultipleTabManager() }); } catch { cache = undefined; }
    db = fb.initializeFirestore(app, cache ? { localCache: cache } : {});
    const emu = localStorage.getItem("keep.stock.emu"); // test hook: local emulators
    if (emu) {
      fb.connectAuthEmulator(auth, `http://${emu}:9099`, { disableWarnings: true });
      fb.connectFirestoreEmulator(db, emu, 8080);
    }
    await new Promise((res) => { const off = fb.onAuthStateChanged(auth, (u) => { user = u; off(); res(); }); });
    fb.onAuthStateChanged(auth, (u) => { user = u; });
  }
  const P = (...parts) => ["workshops", cfg.wid, ...parts].join("/");

  // ---------- Live state ----------
  let ws = null;        // workshop doc
  let me = null;        // my member doc
  let items = [];
  let members = [];
  let fromCache = false;
  let unsubs = [];
  let filter = "all";
  let lastLow = null;   // ids that were low on the previous snapshot (in-app alerts)
  const isOwner = () => !!ws && !!user && ws.ownerUid === user.uid;
  const isOut = (it) => Number(it.qty) <= 0;
  const isLow = (it) => !isOut(it) && Number(it.qty) <= Number(it.min || 0);
  const needs = (it) => isOut(it) || isLow(it);
  const connected = () => !!(cfg.wid && me);

  function stopListening() {
    unsubs.forEach((u) => u());
    unsubs = [];
  }

  async function connect() {
    stopListening();
    const wsRef = fb.doc(db, P());
    const meRef = fb.doc(db, P("members", user.uid));
    // My membership first: without it nothing else is readable.
    const meSnap = await fb.getDoc(meRef);
    if (!meSnap.exists()) throw Object.assign(new Error("not a member"), { code: "not-member" });
    me = meSnap.data();
    ws = (await fb.getDoc(wsRef)).data();
    // Once removed from the workshop, reads start failing with permission-denied.
    const lost = (e) => { if (String(e?.code).endsWith("permission-denied") && me) removed(); };
    unsubs.push(fb.onSnapshot(meRef, (s) => {
      if (!s.exists()) { if (!s.metadata.fromCache) removed(); return; }
      me = s.data();
      syncWatch();
      render();
    }, lost));
    unsubs.push(fb.onSnapshot(wsRef, (s) => { if (s.exists()) { ws = s.data(); render(); } }, () => {}));
    unsubs.push(fb.onSnapshot(fb.collection(db, P("items")), { includeMetadataChanges: true }, (s) => {
      items = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      fromCache = s.metadata.fromCache;
      onItems();
    }, lost));
    unsubs.push(fb.onSnapshot(fb.collection(db, P("members")), (s) => {
      members = s.docs.map((d) => ({ uid: d.id, ...d.data() }));
      if ($("#st-settings")?.open) renderSettings();
    }, () => {}));
    syncWatch();
    render();
  }

  function removed() {
    stopListening();
    me = null; ws = null; items = [];
    cfg.wid = ""; saveCfg();
    if (user) fb.setDoc(fb.doc(db, "users", user.uid), { wid: "" }).catch(() => {});
    if (NATIVE?.stockWatch) NATIVE.stockWatch("");
    $$("dialog[open]").forEach((d) => d.id?.startsWith("st-") && d.close());
    render();
    toast("اتشالت من الورشة دي");
  }

  // ---------- Errors ----------
  function errMsg(e) {
    const c = String(e?.code || "");
    if (c === "not-member" || c.endsWith("permission-denied")) return "مش مسموح — يمكن الكود اتغيّر أو اتشلت من الورشة";
    if (c === "auth/operation-not-allowed" || c === "auth/admin-restricted-operation") return "فعّل طريقة الدخول دي من Firebase ← Authentication ← Sign-in method";
    if (c === "auth/email-already-in-use") return "الإيميل ده عليه حساب بالفعل — اختار «عندي حساب»";
    if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-login-credentials"].includes(c)) return "الإيميل أو كلمة السر غلط";
    if (c === "auth/weak-password") return "كلمة السر لازم ٦ حروف على الأقل";
    if (c === "auth/invalid-email") return "الإيميل مكتوب غلط";
    if (c === "auth/too-many-requests") return "محاولات كتير — استنى شوية وجرّب تاني";
    if (c === "auth/network-request-failed" || c.endsWith("unavailable")) return "مفيش اتصال بالنت — اتأكد من النت وجرّب تاني";
    if (c.startsWith("auth/api-key") || c === "auth/invalid-api-key") return "إعدادات Firebase غلط — راجع الـ apiKey";
    if (c.endsWith("not-found") || c.endsWith("failed-precondition")) return "اتأكد إنك عملت Firestore Database في مشروع Firebase وحطيت القواعد";
    if (c === "google/disabled") return "الدخول بجوجل لسه مش متفعّل — من Firebase ← Authentication ← Sign-in method فعّل Google";
    if (c === "google/old-app") return "نزّل آخر نسخة من التطبيق عشان الدخول بجوجل";
    if (c === "google/none") return "مفيش حساب جوجل على الموبايل ده — ضيف حساب من إعدادات الموبايل";
    if (c === "google/config") return "التطبيق لسه مش متسجّل في Firebase (بصمة SHA-1) — كلّم اللي عمل التطبيق";
    if (c.startsWith("google/")) return "الدخول بجوجل ماكملش: " + c.slice(7);
    if (c === "auth/unauthorized-domain") return "ضيف الموقع ده في Firebase ← Authentication ← Settings ← Authorized domains";
    if (c === "auth/popup-blocked") return "المتصفح منع نافذة جوجل — اسمح بالنوافذ وجرّب تاني";
    if (c === "auth/account-exists-with-different-credential") return "الإيميل ده متسجّل بطريقة تانية — ادخل بالإيميل وكلمة السر";
    if (c === "short") return "الكمية دي أكبر من الموجود في المخزن";
    if (c === "gone") return "الصنف ده اتمسح من المخزن";
    return "حصلت مشكلة: " + (e?.message || c || "غير معروفة");
  }
  // Cancelling the Google account picker is not an error.
  const CANCELLED = ["google/cancel", "auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/user-cancelled"];
  async function guarded(fn) {
    busy(true);
    try { return await fn(); }
    catch (e) {
      if (CANCELLED.includes(e?.code)) return undefined;
      if (!["short", "gone"].includes(e?.code)) console.error(e);
      toast(errMsg(e));
      return undefined;
    }
    finally { busy(false); }
  }

  // ---------- Small helpers ----------
  const num = (v) => {
    const n = Number(String(v ?? "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[٫,]/g, "."));
    return isFinite(n) ? n : NaN;
  };
  const round = (n) => Math.round(n * 1e6) / 1e6;
  const qtyU = (q, unit) => `${fmtQty(q)}${unit ? " " + unit : ""}`;
  const timeFmt = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const whenOf = (ts) => (ts?.toDate ? timeFmt.format(ts.toDate()) : "دلوقتي");
  function randomCode(n = 8) {
    const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const r = crypto.getRandomValues(new Uint32Array(n));
    return Array.from(r, (x) => abc[x % abc.length]).join("");
  }
  function parseConfig(text) {
    const o = {};
    String(text).replace(/["']?(\w+)["']?\s*:\s*["']([^"']+)["']/g, (_, k, v) => { o[k] = v; });
    if (!o.apiKey || !o.projectId || !o.appId) return null;
    return { apiKey: o.apiKey, authDomain: o.authDomain || `${o.projectId}.firebaseapp.com`, projectId: o.projectId, appId: o.appId };
  }
  const b64u = {
    enc: (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
    dec: (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))),
  };
  function makeInvite(code) {
    const c = firebaseConfig();
    return "KEEP1-" + b64u.enc(JSON.stringify({ a: c.apiKey, p: c.projectId, d: c.appId, w: cfg.wid, k: code, n: ws?.name || "" }));
  }
  function parseInvite(text) {
    const m = String(text || "").match(/KEEP1-[A-Za-z0-9_-]+/);
    if (!m) return null;
    try {
      const o = JSON.parse(b64u.dec(m[0].slice(6)));
      if (!o.a || !o.p || !o.d || !o.w || !o.k) return null;
      return { config: { apiKey: o.a, authDomain: `${o.p}.firebaseapp.com`, projectId: o.p, appId: o.d }, wid: o.w, code: o.k, name: o.n || "" };
    } catch { return null; }
  }

  // Dialogs are built on demand; the Android back button and backdrop clicks close them like the others.
  function sheet(id, { title, body, foot = "", wide = false }) {
    let d = document.getElementById(id);
    if (!d) {
      d = document.createElement("dialog");
      d.id = id;
      d.className = "sheet st-sheet" + (wide ? " wide" : "");
      d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
      document.body.appendChild(d);
    }
    // The shared toast/spinner may be parked inside this dialog; keep them alive.
    $$("#toast, #busy", d).forEach((x) => document.body.appendChild(x));
    d.innerHTML = `
      <div class="sheet-body">
        <div class="sheet-head">
          <button type="button" class="icon-btn" data-close aria-label="إغلاق">✕</button>
          <h2>${esc(title)}</h2>
          <span style="width:38px"></span>
        </div>
        <div class="sheet-content">${body}</div>
        ${foot ? `<div class="sheet-foot">${foot}</div>` : ""}
      </div>`;
    $("[data-close]", d).addEventListener("click", () => d.close());
    if (!d.open) d.showModal();
    return d;
  }

  // ---------- Rendering: the stock tab ----------
  function render() {
    const intro = $("#stock-intro"), main = $("#stock-main");
    const on = connected();
    intro.hidden = on;
    main.hidden = !on;
    if (!on) {
      renderIntro();
      updateBadge();
      A.refreshFab();
      return;
    }
    $("#stock-ws-name").textContent = ws?.name || "المخزن";
    $("#stock-role").textContent = isOwner() ? "صاحب الورشة" : `أهلاً ${me.name}`;
    const low = items.filter(isLow).length, out = items.filter(isOut).length;
    $("#st-all").textContent = items.length;
    $("#st-low").textContent = low;
    $("#st-out").textContent = out;
    $$("#stock-main .stat").forEach((b) => b.classList.toggle("active", b.dataset.f === filter));
    const alert = $("#stock-alert");
    alert.hidden = !(low + out);
    if (low + out) {
      $("#stock-alert-text").textContent = `${low + out} ${low + out === 1 ? "خامة" : low + out <= 10 ? "خامات" : "خامة"} وصلت للحد الأدنى أو خلصت`;
      $("#stock-reorder").hidden = !isOwner();
    }
    $("#stock-offline").hidden = !fromCache;
    $("#stock-report").hidden = !isOwner();
    renderFilters();
    renderList();
    updateBadge();
    A.refreshFab();
  }

  function renderIntro() {
    if (!firebaseConfig()) {
      $("#stock-intro").innerHTML = introCard(`<button class="btn primary" data-st="config">ربط المخزن بـ Firebase</button>`);
      return;
    }
    if (!signedIn()) {
      $("#stock-intro").innerHTML = introCard(`
        <button class="btn google" data-st="google">${GOOGLE_G} الدخول بحساب جوجل</button>
        <button class="btn text sm" data-st="email">أو الدخول بالإيميل</button>`,
        "صاحب الورشة والعمال، كله يدخل بحساب جوجل بتاعه.");
      return;
    }
    $("#stock-intro").innerHTML = introCard(`
      <button class="btn primary" data-st="create">أنا صاحب الورشة — اعمل مخزن جديد</button>
      <button class="btn ghost" data-st="join">انضم لورشة بكود دعوة</button>
      <p class="muted small st-who">داخل بحساب <bdi>${esc(user.email || "")}</bdi> — <button class="linkish" data-st="signout">تسجيل خروج</button></p>`,
      `أهلاً ${esc(user.displayName || "")}! لو إنت صاحب الورشة اعمل المخزن، ولو عامل الصق الدعوة اللي جاتلك.`);
  }
  const GOOGLE_G = '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
  function introCard(actions, lead) {
    return `
      <div class="card st-intro">
        <div class="st-intro-icon"><svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9 12 4l9 5v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M7 20v-7h10v7M7 16h10"/></svg></div>
        <h2>مخزن الورشة</h2>
        <p class="muted">سجّل كل الخامات اللي في المخزن، وأي حد في الورشة يسحب من موبايله والكمية تتخصم على طول. لما خامة توصل للحد الأدنى يجيلك إشعار.</p>
        ${lead ? `<p class="st-lead">${lead}</p>` : ""}
        <div class="st-intro-actions">${actions}</div>
      </div>`;
  }
  function renderFilters() {
    const cats = [...new Set(items.map((i) => i.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ar"));
    const opts = [["all", "الكل"], ["need", "⚠ محتاج توريد"], ...cats.map((c) => ["cat:" + c, c])];
    if (!["low", "out"].includes(filter) && !opts.some(([k]) => k === filter)) filter = "all";
    $("#stock-filters").innerHTML = items.length
      ? opts.map(([k, l]) => `<button class="chip ${k === filter ? "active" : ""}" data-f="${esc(k)}">${esc(l)}</button>`).join("")
      : "";
  }

  function filtered() {
    const q = $("#stock-search").value.trim().toLowerCase();
    return items
      .filter((it) => {
        if (filter === "low" && !isLow(it)) return false;
        if (filter === "out" && !isOut(it)) return false;
        if (filter === "need" && !needs(it)) return false;
        if (filter.startsWith("cat:") && it.category !== filter.slice(4)) return false;
        if (!q) return true;
        return [it.name, it.code, it.spec, it.category, it.location].some((s) => String(s || "").toLowerCase().includes(q));
      })
      .sort((a, b) => String(a.name).localeCompare(String(b.name), "ar"));
  }

  function statusOf(it) {
    if (isOut(it)) return ["out", "خلصت"];
    if (isLow(it)) return ["low", "قربت تخلص"];
    return ["ok", ""];
  }

  function cardHTML(it) {
    const [st, label] = statusOf(it);
    const min = Number(it.min || 0);
    const pct = min > 0 ? Math.min(100, (Number(it.qty) / (min * 3)) * 100) : Number(it.qty) > 0 ? 100 : 0;
    const sub = [it.spec, it.location ? "📍 " + it.location : ""].filter(Boolean).join(" · ");
    return `
      <div class="card stock-card ${st}" data-id="${esc(it.id)}" role="button" tabindex="0">
        <div class="sc-thumb">${it.thumb ? `<img src="${esc(it.thumb)}" alt="">` : `<span>${esc(String(it.name || "?").trim().charAt(0))}</span>`}</div>
        <div class="sc-main">
          <h3>${esc(it.name)}</h3>
          ${sub || it.code ? `<div class="sc-sub">${it.code ? `<span class="code-pill" dir="ltr">${esc(it.code)}</span> ` : ""}${esc(sub)}</div>` : ""}
          <div class="sc-bar"><i style="width:${pct.toFixed(0)}%"></i></div>
          <div class="sc-min">الحد الأدنى: ${esc(qtyU(min, it.unit))}${label ? ` <span class="st-tag ${st}">${label}</span>` : ""}</div>
        </div>
        <div class="sc-side">
          <div class="sc-qty"><b>${esc(fmtQty(it.qty))}</b><span>${esc(it.unit || "")}</span></div>
          <button class="btn sm primary" data-take ${isOut(it) ? "disabled" : ""}>سحب</button>
        </div>
      </div>`;
  }

  function renderList() {
    const box = $("#stock-list");
    if (!items.length) {
      box.innerHTML = A.emptyState("المخزن فاضي",
        isOwner() ? "اضغط على زر + وسجّل أول خامة في المخزن بكميتها والحد الأدنى بتاعها." : "صاحب الورشة لسه مسجّلش خامات.", "box");
      return;
    }
    const list = filtered();
    box.innerHTML = list.length ? list.map(cardHTML).join("") : A.emptyState("مفيش نتايج", "جرّب كلمة بحث أو فلتر تاني.", "search");
  }

  function updateBadge() {
    const n = connected() ? items.filter(needs).length : 0;
    const b = $("#stock-badge");
    b.textContent = n;
    b.hidden = !n;
  }

  // ---------- Alerts ----------
  function onItems() {
    const lowIds = new Set(items.filter(needs).map((i) => i.id));
    // Only items still being synced from the server count as news; the first snapshot just sets the baseline.
    if (lastLow && !fromCache) {
      const fresh = items.filter((i) => lowIds.has(i.id) && !lastLow.has(i.id));
      if (fresh.length) {
        const it = fresh[0];
        toast(fresh.length === 1
          ? `⚠ ${it.name} ${isOut(it) ? "خلصت" : "قربت تخلص"} — الباقي ${qtyU(it.qty, it.unit)}`
          : `⚠ ${fresh.length} خامات وصلت للحد الأدنى`);
      }
    }
    if (!fromCache || !lastLow) lastLow = lowIds;
    if (!fromCache) notifyLow();
    render();
    if ($("#st-item")?.open) renderItemSheet();
  }

  // System notifications. On Android the native side keeps track of what was already announced
  // (shared with the background check); in the browser it is kept in localStorage.
  function notifyLow() {
    if (!me?.notify) return;
    const low = items.filter(needs).map((i) => ({ id: i.id, name: i.name, qty: Number(i.qty), min: Number(i.min || 0), unit: i.unit || "" }));
    if (NATIVE?.stockLow) { NATIVE.stockLow(JSON.stringify(low)); return; }
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const key = "keep.stock.notified." + cfg.wid;
    let seen;
    try { seen = new Set(JSON.parse(localStorage.getItem(key)) || []); } catch { seen = new Set(); }
    const fresh = low.filter((i) => !seen.has(i.id));
    localStorage.setItem(key, JSON.stringify(low.map((i) => i.id)));
    if (!fresh.length) return;
    const title = fresh.length === 1 ? `${fresh[0].name} ${fresh[0].qty <= 0 ? "خلصت" : "قربت تخلص"}` : `${fresh.length} خامات قربت تخلص`;
    const body = fresh.slice(0, 4).map((i) => `${i.name}: باقي ${qtyU(i.qty, i.unit)} (الحد الأدنى ${fmtQty(i.min)})`).join("\n");
    const opts = { body, icon: "icons/icon-192.png", tag: "keep-stock", lang: "ar", dir: "rtl" };
    if (navigator.serviceWorker?.controller) navigator.serviceWorker.ready.then((r) => r.showNotification(title, opts)).catch(() => {});
    else try { new Notification(title, opts); } catch { /* not allowed here */ }
  }

  // Tell the Android app what it needs for the background check (every ~15 minutes).
  function syncWatch() {
    if (!NATIVE?.stockWatch) return;
    if (!me?.notify || !user || localStorage.getItem("keep.stock.emu")) { NATIVE.stockWatch(""); return; }
    const c = firebaseConfig();
    NATIVE.stockWatch(JSON.stringify({ apiKey: c.apiKey, projectId: c.projectId, wid: cfg.wid, refreshToken: user.refreshToken, name: ws?.name || "" }));
  }

  async function setNotify(on) {
    if (on) {
      if (NATIVE?.requestNotifications) NATIVE.requestNotifications();
      else if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission();
      else if ("Notification" in window && Notification.permission === "denied") toast("الإشعارات مقفولة من إعدادات المتصفح");
    }
    await guarded(() => fb.updateDoc(fb.doc(db, P("members", user.uid)), { notify: on }));
  }

  // ---------- Item details ----------
  let openItemId = null;
  let itemMovesUnsub = null;
  let itemMoves = [];
  function openItem(id) {
    openItemId = id;
    itemMoves = [];
    if (itemMovesUnsub) itemMovesUnsub();
    itemMovesUnsub = fb.onSnapshot(fb.query(fb.collection(db, P("moves")), fb.where("itemId", "==", id)), (s) => {
      itemMoves = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderItemSheet();
    }, () => {});
    renderItemSheet();
    $("#st-item").addEventListener("close", () => { if (itemMovesUnsub) itemMovesUnsub(); itemMovesUnsub = null; }, { once: true });
  }

  function moveText(m) {
    const amount = qtyU(Math.abs(m.qty), m.unit);
    switch (m.type) {
      case "out": return ["out", `<b>${esc(m.byName)}</b> سحب <b>${esc(amount)}</b>`];
      case "in": return ["in", `<b>${esc(m.byName)}</b> ورّد <b>${esc(amount)}</b>`];
      case "adjust": return ["adjust", `<b>${esc(m.byName)}</b> عدّل الكمية بالجرد (${m.qty >= 0 ? "+" : "−"}${esc(amount)})`];
      case "create": return ["in", `<b>${esc(m.byName)}</b> سجّل الصنف بكمية <b>${esc(amount)}</b>`];
      case "delete": return ["out", `<b>${esc(m.byName)}</b> مسح الصنف`];
      default: return ["", esc(m.type)];
    }
  }
  const moveIcon = { out: "↓", in: "↑", adjust: "≈", "": "•" };
  function moveRowHTML(m, withItem) {
    const [k, text] = moveText(m);
    return `
      <div class="mv ${k}">
        <span class="mv-ic">${moveIcon[k]}</span>
        <div class="mv-main">
          <div>${text}${withItem ? ` — ${esc(m.itemName || "")}` : ""}</div>
          ${m.note ? `<div class="mv-note">${esc(m.note)}</div>` : ""}
        </div>
        <div class="mv-side"><div>${esc(whenOf(m.at))}</div>${m.after != null && m.type !== "delete" ? `<div class="muted">الباقي ${esc(fmtQty(m.after))}</div>` : ""}</div>
      </div>`;
  }
  const byTimeDesc = (a, b) => (b.at?.toMillis?.() ?? Infinity) - (a.at?.toMillis?.() ?? Infinity);

  function renderItemSheet() {
    const it = items.find((x) => x.id === openItemId);
    if (!it) { $("#st-item")?.close(); return; }
    const [st, label] = statusOf(it);
    const owner = isOwner();
    const facts = [
      it.code ? ["كود المخزن", it.code] : null,
      ["الحد الأدنى", qtyU(it.min || 0, it.unit)],
      it.category ? ["التصنيف", it.category] : null,
      it.location ? ["مكانها", it.location] : null,
    ].filter(Boolean);
    const hist = itemMoves.slice().sort(byTimeDesc).slice(0, 40);
    const d = sheet("st-item", {
      title: it.name,
      body: `
        <div class="st-detail ${st}">
          ${it.thumb ? `<img class="st-photo" src="${esc(it.thumb)}" alt="">` : ""}
          <div class="st-big"><b>${esc(fmtQty(it.qty))}</b> <span>${esc(it.unit || "")}</span></div>
          <div class="muted">${label ? `<span class="st-tag ${st}">${label}</span>` : "موجودة في المخزن"}</div>
          ${it.spec ? `<p class="st-spec">${esc(it.spec)}</p>` : ""}
          <div class="st-facts">${facts.map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(v)}</b></div>`).join("")}</div>
        </div>
        <div class="subsection">
          <h3>آخر الحركات</h3>
          <div class="mv-list">${hist.length ? hist.map((m) => moveRowHTML(m, false)).join("") : '<p class="muted small">مفيش حركات لسه.</p>'}</div>
        </div>`,
      foot: `
        <button class="btn primary" data-act="take" ${isOut(it) ? "disabled" : ""}>سحب من المخزن</button>
        ${owner ? `<button class="btn ghost" data-act="in">توريد</button>
        <button class="btn ghost" data-act="adjust">جرد</button>
        <button class="btn text" data-act="edit">تعديل</button>
        <button class="btn text danger" data-act="delete">مسح</button>` : ""}`,
    });
    $(".sheet-foot", d).addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (!act) return;
      if (act === "take" || act === "in" || act === "adjust") openMove(it.id, act);
      else if (act === "edit") openEdit(it.id);
      else if (act === "delete") deleteItem(it);
    });
  }

  // ---------- Withdraw / receive / count ----------
  function openMove(id, mode) {
    const it = items.find((x) => x.id === id);
    if (!it) return;
    const T = {
      take: { title: "سحب من المخزن", label: "الكمية اللي هتاخدها", btn: "سحب", note: "لأي شغلانة؟ (اختياري)", ph: "مثال: تشطيب الدور التالت" },
      in: { title: "توريد للمخزن", label: "الكمية اللي دخلت المخزن", btn: "إضافة للمخزن", note: "ملاحظة (اختياري)", ph: "مثال: من المورد فلان — فاتورة 123" },
      adjust: { title: "جرد — الكمية الفعلية", label: "الكمية الموجودة فعلاً دلوقتي", btn: "حفظ الجرد", note: "ملاحظة (اختياري)", ph: "مثال: جرد آخر الشهر" },
    }[mode];
    const d = sheet("st-move", {
      title: T.title,
      body: `
        <form id="st-move-form" class="st-move" autocomplete="off">
          <div class="st-move-item">
            <b>${esc(it.name)}</b>
            <span class="muted">الموجود: ${esc(qtyU(it.qty, it.unit))}</span>
          </div>
          <label class="field"><span>${T.label}${it.unit ? ` (${esc(it.unit)})` : ""}</span>
            <div class="stepper">
              <button type="button" class="icon-btn" data-step="1" aria-label="زوّد">+</button>
              <input name="qty" inputmode="decimal" dir="ltr" value="${mode === "adjust" ? esc(fmtQty(it.qty)).replace(/,/g, "") : ""}" placeholder="0" required>
              <button type="button" class="icon-btn" data-step="-1" aria-label="قلّل">−</button>
            </div>
          </label>
          <div class="st-after muted" id="st-after"></div>
          <label class="field"><span>${T.note}</span><input name="note" maxlength="140" placeholder="${T.ph}"></label>
        </form>`,
      foot: `<button class="btn primary" form="st-move-form" type="submit">${T.btn}</button>`,
    });
    const f = $("#st-move-form", d);
    const after = () => {
      const q = num(f.qty.value);
      const cur = Number(it.qty);
      let v = null;
      if (!isNaN(q) && f.qty.value !== "") v = mode === "take" ? cur - q : mode === "in" ? cur + q : q;
      const box = $("#st-after", d);
      if (v == null) { box.textContent = ""; box.className = "st-after muted"; return; }
      if (mode === "take" && q > cur) { box.textContent = "⚠ الكمية أكبر من الموجود"; box.className = "st-after bad"; return; }
      const warn = v <= Number(it.min || 0);
      box.textContent = `الباقي بعد كده: ${qtyU(round(v), it.unit)}${warn ? (v <= 0 ? " — هتخلص" : " — هتوصل للحد الأدنى") : ""}`;
      box.className = "st-after " + (warn ? "warn" : "muted");
    };
    f.qty.addEventListener("input", after);
    $$("[data-step]", f).forEach((b) => b.addEventListener("click", () => {
      const v = Math.max(0, (num(f.qty.value) || 0) + Number(b.dataset.step));
      f.qty.value = round(v);
      after();
    }));
    after();
    if (!A.TOUCH) f.qty.focus();
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const q = num(f.qty.value);
      if (isNaN(q) || q < 0 || (mode !== "adjust" && q === 0)) { toast("اكتب كمية صحيحة"); return; }
      const res = await guarded(() => applyMove(it.id, mode, q, f.note.value.trim()));
      if (!res) return;
      d.close();
      const u = res.unit;
      if (mode === "take") toast(`تم سحب ${qtyU(q, u)} — الباقي ${qtyU(res.after, u)}`);
      else if (mode === "in") toast(`تم إضافة ${qtyU(q, u)} — بقى ${qtyU(res.after, u)}`);
      else toast(`تم الجرد — الكمية ${qtyU(res.after, u)}`);
    });
  }

  function applyMove(itemId, mode, q, note) {
    const ref = fb.doc(db, P("items", itemId));
    const mref = fb.doc(fb.collection(db, P("moves")));
    return fb.runTransaction(db, async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists()) throw { code: "gone" };
      const it = s.data();
      const before = Number(it.qty);
      let after;
      if (mode === "take") {
        if (q > before + 1e-9) throw { code: "short" };
        after = round(Math.max(0, before - q));
      } else if (mode === "in") after = round(before + q);
      else after = round(q);
      const type = mode === "take" ? "out" : mode;
      tx.update(ref, { qty: after, updatedAt: fb.serverTimestamp(), lastMove: mref.id });
      tx.set(mref, {
        type, itemId, itemName: it.name, unit: it.unit || "",
        qty: type === "adjust" ? round(after - before) : q, before, after,
        by: user.uid, byName: me.name, note, at: fb.serverTimestamp(),
      });
      return { before, after, unit: it.unit || "" };
    });
  }

  // ---------- Add / edit item (owner) ----------
  let draftThumb = "";
  function openEdit(id) {
    const it = id ? items.find((x) => x.id === id) : null;
    draftThumb = it?.thumb || "";
    const cats = [...new Set(items.map((i) => i.category).filter(Boolean))];
    const d = sheet("st-edit", {
      title: it ? "تعديل الصنف" : "صنف جديد في المخزن",
      body: `
        <form id="st-edit-form" autocomplete="off">
          <label class="field"><span>اسم الخامة * <em class="muted">(اكتب واختار من قائمة الصرف)</em></span><input name="name" required maxlength="120" value="${esc(it?.name || "")}" placeholder="مثال: كوع PPR 25 مم"></label>
          <div class="suggest" hidden></div>
          <div class="grid2">
            <label class="field"><span>كود المخزن</span><input name="code" dir="ltr" maxlength="40" value="${esc(it?.code || "")}" placeholder="PPR-E25"></label>
            <label class="field"><span>التوصيف</span><input name="spec" maxlength="200" value="${esc(it?.spec || "")}" placeholder="مثال: أبيض — PN20"></label>
          </div>
          <div class="grid2">
            ${it ? "" : `<label class="field"><span>الكمية الموجودة دلوقتي *</span><input name="qty" inputmode="decimal" dir="ltr" required placeholder="0"></label>`}
            <label class="field"><span>الوحدة</span><input name="unit" list="units-list" maxlength="30" value="${esc(it?.unit || "")}" placeholder="قطعة، متر، ماسورة…"></label>
            <label class="field"><span>الحد الأدنى (نبّهني لما توصل له) *</span><input name="min" inputmode="decimal" dir="ltr" required value="${it ? esc(String(it.min ?? 0)) : ""}" placeholder="مثال: 5"></label>
            <label class="field"><span>التصنيف</span><input name="category" list="st-cats" maxlength="40" value="${esc(it?.category || "")}" placeholder="مثال: مواسير، وصلات، محابس…"></label>
            <label class="field"><span>مكانها في المخزن</span><input name="location" maxlength="60" value="${esc(it?.location || "")}" placeholder="مثال: رف 3"></label>
          </div>
          <datalist id="st-cats">${cats.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
          <div class="field"><span>صورة (اختياري)</span>
            <div class="mat-photo" id="st-photo"></div>
          </div>
        </form>`,
      foot: `<button class="btn primary" form="st-edit-form" type="submit">${it ? "حفظ التعديل" : "إضافة للمخزن"}</button>`,
    });
    const renderPhoto = () => {
      $("#st-photo", d).innerHTML = `
        ${draftThumb ? `<img src="${esc(draftThumb)}" alt="">` : ""}
        <label class="btn ghost sm">${draftThumb ? "تغيير الصورة" : "📷 إضافة صورة"}<input type="file" accept="image/*" hidden data-photo></label>
        ${draftThumb ? '<button type="button" class="btn text danger sm" data-photo-remove>إزالة</button>' : ""}`;
    };
    renderPhoto();
    $("#st-photo", d).addEventListener("click", (e) => { if (e.target.closest("[data-photo-remove]")) { draftThumb = ""; renderPhoto(); } });
    $("#st-photo", d).addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try { draftThumb = await A.resizeImage(file, 360, "image/jpeg"); renderPhoto(); }
      catch { toast("تعذّر قراءة الصورة"); }
    });
    const f = $("#st-edit-form", d);
    A.bindSuggest?.(f.name, $(".suggest", f), (m) => {
      f.name.value = m.name;
      if (m.code) f.code.value = m.code;
      if (m.spec) f.spec.value = m.spec;
      if (m.unit) f.unit.value = m.unit;
      if (m.category && !f.category.value) f.category.value = m.category;
      (f.qty || f.min).focus();
    });
    if (!it && !A.TOUCH) f.name.focus();
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const min = num(f.min.value);
      const qty = it ? Number(it.qty) : num(f.qty.value);
      if (isNaN(qty) || qty < 0) { toast("اكتب الكمية صح"); return; }
      if (isNaN(min) || min < 0) { toast("اكتب الحد الأدنى صح"); return; }
      const data = {
        name: f.name.value.trim(), code: f.code.value.trim(), spec: f.spec.value.trim(), unit: f.unit.value.trim(),
        category: f.category.value.trim(), location: f.location.value.trim(), min: round(min),
      };
      if (!data.name) { toast("اكتب اسم الخامة"); return; }
      if (draftThumb) data.thumb = draftThumb;
      const ok = await guarded(async () => {
        if (it) {
          // Rewrite the whole item (so a removed photo really goes away), keeping the live quantity:
          // read it inside a transaction in case someone withdraws meanwhile.
          const ref = fb.doc(db, P("items", it.id));
          await fb.runTransaction(db, async (tx) => {
            const s = await tx.get(ref);
            if (!s.exists()) throw { code: "gone" };
            const { thumb, ...rest } = s.data();
            tx.set(ref, { ...rest, ...data, updatedAt: fb.serverTimestamp() });
          });
        } else {
          const ref = fb.doc(fb.collection(db, P("items")));
          const mref = fb.doc(fb.collection(db, P("moves")));
          const b = fb.writeBatch(db);
          b.set(ref, { ...data, qty: round(qty), createdAt: fb.serverTimestamp(), updatedAt: fb.serverTimestamp(), lastMove: mref.id });
          b.set(mref, { type: "create", itemId: ref.id, itemName: data.name, unit: data.unit, qty: round(qty), before: 0, after: round(qty), by: user.uid, byName: me.name, note: "", at: fb.serverTimestamp() });
          await b.commit();
        }
        return true;
      });
      if (!ok) return;
      d.close();
      toast(it ? "تم حفظ التعديل ✔" : "تمت إضافة الصنف للمخزن ✔");
    });
  }
  async function deleteItem(it) {
    if (!confirm(`مسح «${it.name}» من المخزن نهائياً؟ سجل الحركة بتاعه هيفضل موجود.`)) return;
    const ok = await guarded(async () => {
      const mref = fb.doc(fb.collection(db, P("moves")));
      const b = fb.writeBatch(db);
      b.delete(fb.doc(db, P("items", it.id)));
      b.set(mref, { type: "delete", itemId: it.id, itemName: it.name, unit: it.unit || "", qty: Number(it.qty), before: Number(it.qty), after: 0, by: user.uid, byName: me.name, note: "", at: fb.serverTimestamp() });
      await b.commit();
      return true;
    });
    if (!ok) return;
    $("#st-item")?.close();
    toast("تم مسح الصنف");
  }

  // ---------- Movement log ----------
  let logUnsub = null, logMoves = [], logFilter = "all";
  function openLog() {
    logMoves = [];
    logFilter = "all";
    const d = sheet("st-log", {
      title: "سجل حركة المخزن",
      body: `
        <div class="toolbar"><div class="search">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input id="st-log-search" type="search" placeholder="ابحث باسم الشخص أو الخامة…" autocomplete="off">
        </div></div>
        <div class="chips" id="st-log-filters"></div>
        <div class="mv-list" id="st-log-list"><p class="muted small">جاري التحميل…</p></div>`,
    });
    if (logUnsub) logUnsub();
    logUnsub = fb.onSnapshot(fb.query(fb.collection(db, P("moves")), fb.orderBy("at", "desc"), fb.limit(300)), (s) => {
      logMoves = s.docs.map((x) => ({ id: x.id, ...x.data() }));
      renderLog();
    }, (e) => { $("#st-log-list").innerHTML = `<p class="muted small">${esc(errMsg(e))}</p>`; });
    d.addEventListener("close", () => { if (logUnsub) logUnsub(); logUnsub = null; }, { once: true });
    $("#st-log-search", d).addEventListener("input", renderLog);
    $("#st-log-filters", d).addEventListener("click", (e) => {
      const c = e.target.closest(".chip");
      if (c) { logFilter = c.dataset.f; renderLog(); }
    });
  }
  function renderLog() {
    const q = ($("#st-log-search")?.value || "").trim().toLowerCase();
    $("#st-log-filters").innerHTML = [["all", "الكل"], ["out", "سحب"], ["in", "توريد"], ["adjust", "جرد"]]
      .map(([k, l]) => `<button class="chip ${k === logFilter ? "active" : ""}" data-f="${k}">${l}</button>`).join("");
    const list = logMoves.filter((m) => {
      if (logFilter === "in" && !["in", "create"].includes(m.type)) return false;
      if (logFilter !== "all" && logFilter !== "in" && m.type !== logFilter) return false;
      return !q || [m.byName, m.itemName, m.note].some((s) => String(s || "").toLowerCase().includes(q));
    });
    const dayF = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { weekday: "long", day: "numeric", month: "long" });
    let lastDay = "";
    $("#st-log-list").innerHTML = list.length ? list.map((m) => {
      const day = m.at?.toDate ? dayF.format(m.at.toDate()) : "دلوقتي";
      const head = day !== lastDay ? `<div class="mv-day">${esc(day)}</div>` : "";
      lastDay = day;
      return head + moveRowHTML(m, true);
    }).join("") : '<p class="muted small">مفيش حركات.</p>';
  }

  // ---------- Reorder & report (owner) ----------
  function reorder() {
    const low = items.filter(needs).sort((a, b) => String(a.name).localeCompare(String(b.name), "ar"));
    if (!low.length) return toast("مفيش خامات ناقصة");
    const suggest = (it) => {
      const min = Number(it.min || 0), q = Number(it.qty);
      return String(round(Math.max(min * 2 - q, min, 1)));
    };
    A.openRequest(null, {
      title: `توريد خامات للمخزن — ${ws?.name || ""}`.trim(),
      to: "", notes: "الكميات مقترحة على أساس الحد الأدنى لكل خامة — عدّلها حسب الحاجة.",
      items: low.map((it) => ({ name: it.name, code: it.code || "", qty: suggest(it), unit: it.unit || "", spec: [it.spec, `الموجود ${qtyU(it.qty, it.unit)}`].filter(Boolean).join(" — "), imageId: "" })),
    });
    toast("راجع الطلب واحفظه");
  }

  function report() {
    if (!items.length) return toast("المخزن فاضي");
    A.requireProfileName();
    const sorted = items.slice().sort((a, b) => String(a.name).localeCompare(String(b.name), "ar"));
    const low = sorted.filter(needs);
    const row = (it) => ({ name: it.name, code: it.code || "", qty: fmtQty(it.qty), unit: it.unit, spec: [it.spec, `الحد الأدنى ${qtyU(it.min || 0, it.unit)}`, it.location ? `المكان: ${it.location}` : "", isOut(it) ? "خلصت" : isLow(it) ? "قربت تخلص" : ""].filter(Boolean).join(" — ") });
    const sec = (t, n) => `<div class="x-sec" data-keep-next><div class="t">${esc(t)}</div><div class="rule"></div><div class="count">${n} صنف</div></div>`;
    const p = A.state.profile;
    const inner = `
      ${A.docHeader(p)}
      ${A.docTitle("تقرير المخزن", [["الورشة", ws?.name || "—"], ["التاريخ", A.fmtDate(A.todayISO())]])}
      ${low.length ? sec("محتاج توريد", low.length) + A.itemsListHTML(low.map(row)) : ""}
      ${sec("كل الخامات", sorted.length)}
      ${A.itemsListHTML(sorted.map(row))}`;
    A.openPreview(A.wrapDoc(inner, p), A.safeFilename(`stock-${A.todayISO()}`), "تقرير المخزن");
  }

  // ---------- Settings ----------
  let joinCode = "";
  async function openSettings() {
    if (isOwner() && !joinCode) {
      try { joinCode = (await fb.getDoc(fb.doc(db, P("private", "join")))).data()?.code || ""; } catch { /* offline */ }
    }
    renderSettings(true);
  }
  function renderSettings(open) {
    if (!open && !$("#st-settings")?.open) return;
    const owner = isOwner();
    const ms = members.slice().sort((a, b) => (a.role === "owner" ? -1 : b.role === "owner" ? 1 : String(a.name).localeCompare(String(b.name), "ar")));
    const d = sheet("st-settings", {
      title: "إعدادات المخزن",
      body: `
        <form id="st-me-form" class="card form">
          <h2 class="card-title">بياناتك في الورشة</h2>
          <label class="field"><span>اسمك (بيظهر في سجل الحركة)</span><input name="name" maxlength="60" value="${esc(me.name)}" required></label>
          <label class="check"><input type="checkbox" name="notify" ${me.notify ? "checked" : ""}> نبهني لما خامة توصل للحد الأدنى</label>
          <div class="form-actions"><button class="btn primary sm" type="submit">حفظ</button></div>
        </form>
        ${owner ? `
        <div class="card form">
          <h2 class="card-title">ضيف ناس للورشة</h2>
          <p class="muted small">ابعت الدعوة لأي حد في الورشة. يفتح التطبيق ← المخزن ← «انضم لورشة» ويلصقها. أي حد معاه الدعوة يقدر ينضم، فلو حد ساب الشغل غيّر الكود.</p>
          <div class="st-code" dir="ltr">${esc(joinCode || "—")}</div>
          <div class="form-actions">
            <button class="btn primary sm" type="button" data-act="share-invite">مشاركة الدعوة</button>
            <button class="btn ghost sm" type="button" data-act="copy-invite">نسخ</button>
            <button class="btn text sm" type="button" data-act="new-code">تغيير الكود</button>
          </div>
        </div>
        <form id="st-ws-form" class="card form">
          <h2 class="card-title">اسم الورشة</h2>
          <label class="field"><input name="name" maxlength="80" value="${esc(ws?.name || "")}" required></label>
          <div class="form-actions"><button class="btn ghost sm" type="submit">حفظ الاسم</button></div>
        </form>` : ""}
        <div class="card form">
          <h2 class="card-title">الناس اللي في الورشة <span class="badge">${ms.length}</span></h2>
          <div class="st-members">${ms.map((m) => `
            <div class="st-member">
              <span class="av">${esc(String(m.name || "?").charAt(0))}</span>
              <div class="grow"><b>${esc(m.name)}</b>${m.uid === user.uid ? ' <span class="muted small">(إنت)</span>' : ""}<div class="muted small">${m.role === "owner" ? "صاحب الورشة" : "عامل — يسحب بس"}</div></div>
              ${owner && m.role !== "owner" ? `<button class="btn text danger sm" type="button" data-remove="${esc(m.uid)}">شيل</button>` : ""}
            </div>`).join("")}
          </div>
        </div>
        <div class="card form">
          <h2 class="card-title">الجهاز ده</h2>
          <p class="muted small">داخل بحساب: <bdi>${esc(user.email || "")}</bdi></p>
          <div class="form-actions">
            <button class="btn ghost sm" type="button" data-act="signout">تسجيل الخروج</button>
            ${owner ? "" : '<button class="btn text danger sm" type="button" data-act="leave">اخرج من الورشة</button>'}
          </div>
        </div>`,
    });
    $("#st-me-form", d).addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      const name = f.name.value.trim();
      if (!name) return toast("اكتب اسمك");
      if (f.notify.checked && !me.notify) await setNotify(true);
      const ok = await guarded(() => fb.updateDoc(fb.doc(db, P("members", user.uid)), { name, notify: f.notify.checked }).then(() => true));
      if (ok) toast("تم الحفظ ✔");
    });
    $("#st-ws-form", d)?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = e.target.name.value.trim();
      if (!name) return;
      if (await guarded(() => fb.updateDoc(fb.doc(db, P()), { name }).then(() => true))) toast("تم تغيير الاسم ✔");
    });
    d.querySelector(".sheet-content").onclick = async (e) => {
      const rm = e.target.closest("[data-remove]");
      if (rm) {
        const m = members.find((x) => x.uid === rm.dataset.remove);
        if (m && confirm(`شيل «${m.name}» من الورشة؟ مش هيقدر يشوف المخزن تاني. (لو معاه الدعوة القديمة غيّر الكود)`)) {
          if (await guarded(() => fb.deleteDoc(fb.doc(db, P("members", m.uid))).then(() => true))) toast("اتشال من الورشة");
        }
        return;
      }
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (act === "share-invite") shareInvite();
      else if (act === "copy-invite") copyText(inviteMessage()).then((ok) => toast(ok ? "اتنسخت الدعوة ✔" : "انسخ الكود يدوي"));
      else if (act === "new-code") {
        if (!confirm("تغيير الكود؟ الدعوة القديمة مش هتشتغل، واللي انضموا قبل كده هيفضلوا.")) return;
        const code = randomCode();
        if (await guarded(() => fb.setDoc(fb.doc(db, P("private", "join")), { code }).then(() => true))) {
          joinCode = code;
          renderSettings();
          toast("تم تغيير الكود — ابعت الدعوة الجديدة");
        }
      } else if (act === "signout") {
        if (!confirm("تسجيل الخروج من الجهاز ده؟")) return;
        await leaveDevice();
      } else if (act === "leave") {
        if (!confirm("تخرج من الورشة؟ هتحتاج دعوة جديدة عشان ترجع.")) return;
        await guarded(async () => {
          await fb.deleteDoc(fb.doc(db, P("members", user.uid)));
          await fb.setDoc(fb.doc(db, "users", user.uid), { wid: "" });
        });
        stopListening();
        me = null; ws = null; items = []; members = []; lastLow = null;
        cfg.wid = ""; saveCfg();
        if (NATIVE?.stockWatch) NATIVE.stockWatch("");
        $$("dialog.st-sheet[open]").forEach((x) => x.close());
        render();
        toast("خرجت من الورشة");
      }
    };
  }
  async function leaveDevice() {
    stopListening();
    try { await fb.signOut(auth); } catch { /* ignore */ }
    if (NATIVE?.stockWatch) NATIVE.stockWatch("");
    me = null; ws = null; items = []; members = []; joinCode = ""; lastLow = null;
    cfg = cfg.config ? { config: cfg.config } : {};
    saveCfg();
    user = null;
    $$("dialog[open]").forEach((x) => x.close());
    render();
  }

  function inviteMessage() {
    const inv = makeInvite(joinCode);
    return `انضم لمخزن «${ws?.name || "الورشة"}» على تطبيق دفتر الشغل 📦\n\n`
      + `من التطبيق: افتح «المخزن» ← «انضم لورشة بكود دعوة» والصق الرسالة دي.\n`
      + `أو افتح اللينك ده: ${WEB_URL}#join=${inv}\n\n${inv}`;
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
    const t = document.createElement("textarea");
    t.value = text;
    (document.querySelector("dialog[open]") || document.body).appendChild(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { /* ignore */ }
    t.remove();
    return ok;
  }
  async function shareInvite() {
    if (!joinCode) return toast("مفيش نت — جرّب تاني");
    const text = inviteMessage();
    if (NATIVE?.shareText) { NATIVE.shareText(text); return; }
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === "AbortError") return; } }
    toast((await copyText(text)) ? "اتنسخت الدعوة — ابعتها على واتساب" : "انسخ الكود يدوي");
  }

  // ---------- Sign-in (Google for everyone; email as a fallback) ----------
  const signedIn = () => !!user && !user.isAnonymous;
  let pendingInvite = ""; // an invite waiting for the person to sign in first

  // The OAuth client of the project's Google sign-in, read from Firebase's public project config
  // (so turning Google on in the console is enough; nothing to copy into the app).
  async function googleClientId() {
    const c = firebaseConfig();
    if (c.googleClientId) return c.googleClientId;
    if (localStorage.getItem("keep.stock.emu")) return "emulator";
    const key = "keep.stock.gcid." + c.projectId;
    const cached = localStorage.getItem(key);
    if (cached) return cached;
    // Ask Firebase to start a Google sign-in; the URL it returns carries the client id.
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${encodeURIComponent(c.apiKey)}`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ providerId: "google.com", continueUri: "http://localhost/" }),
    });
    const j = await r.json();
    const id = j.authUri ? new URL(j.authUri).searchParams.get("client_id") : "";
    if (!id) throw { code: String(j.error?.message || "").includes("OPERATION_NOT_ALLOWED") ? "google/disabled" : "google/" + (j.error?.message || "failed") };
    localStorage.setItem(key, id);
    return id;
  }

  async function signInGoogle() {
    await boot(firebaseConfig());
    if (NATIVE) {
      if (!NATIVE.googleSignIn) throw { code: "google/old-app" };
      // Google blocks its sign-in page inside apps' web views, so Android signs in natively
      // and hands the Google ID token over.
      const clientId = await googleClientId();
      const idToken = await new Promise((resolve, reject) => {
        window.__keepGoogle = (token, err) => (token ? resolve(token) : reject({ code: "google/" + (err || "failed") }));
        NATIVE.googleSignIn(clientId);
      });
      return (await fb.signInWithCredential(auth, fb.GoogleAuthProvider.credential(idToken))).user;
    }
    const provider = new fb.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    return (await fb.signInWithPopup(auth, provider, fb.browserPopupRedirectResolver)).user;
  }

  // After any sign-in: go straight to this person's workshop if they already belong to one.
  async function afterSignIn(u) {
    user = u;
    let wid = "";
    try {
      const s = await fb.getDoc(fb.doc(db, "users", user.uid));
      wid = s.exists() ? s.data().wid || "" : "";
    } catch { /* offline: fall through to the choice screen */ }
    if (wid) {
      cfg.wid = wid;
      saveCfg();
      try {
        await connect();
        $$("dialog.st-sheet[open]").forEach((x) => x.close());
        A.showView("stock");
        toast(`أهلاً بيك في ${ws?.name || "الورشة"} ✔`);
        return;
      } catch (e) {
        if (!(e.code === "not-member" || String(e.code).endsWith("permission-denied"))) throw e;
        cfg.wid = "";
        saveCfg();
      }
    }
    render();
    if (pendingInvite) { const inv = pendingInvite; pendingInvite = ""; openJoin(inv); }
  }

  async function doGoogle() {
    const u = await guarded(signInGoogle);
    if (u) await guarded(() => afterSignIn(u));
  }

  function openEmailSignIn() {
    let mode = "signin";
    const d = sheet("st-setup", {
      title: "الدخول بالإيميل",
      body: `
        <form id="st-auth-form" class="st-steps" autocomplete="on">
          <div class="seg" role="tablist">
            <button type="button" class="active" data-mode="signin">عندي حساب</button>
            <button type="button" data-mode="signup">حساب جديد</button>
          </div>
          <label class="field"><span>الإيميل</span><input name="email" type="email" dir="ltr" required autocomplete="username"></label>
          <label class="field"><span>كلمة السر</span><input name="password" type="password" dir="ltr" required minlength="6" autocomplete="current-password"></label>
          <button type="button" class="btn text sm" data-act="reset">نسيت كلمة السر؟</button>
        </form>`,
      foot: '<button class="btn primary" form="st-auth-form" type="submit">دخول</button>',
    });
    const f = $("#st-auth-form", d);
    $(".seg", d).onclick = (e) => {
      const b = e.target.closest("[data-mode]");
      if (!b) return;
      mode = b.dataset.mode;
      $$(".seg button", d).forEach((x) => x.classList.toggle("active", x === b));
      f.password.autocomplete = mode === "signup" ? "new-password" : "current-password";
      $("[data-act=reset]", d).hidden = mode === "signup";
      $(".sheet-foot .btn", d).textContent = mode === "signup" ? "إنشاء الحساب" : "دخول";
    };
    $("[data-act=reset]", d).onclick = async () => {
      if (!f.email.value) return toast("اكتب الإيميل الأول");
      await guarded(async () => { await boot(firebaseConfig()); await fb.sendPasswordResetEmail(auth, f.email.value.trim()); toast("بعتنالك إيميل لتغيير كلمة السر"); });
    };
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = f.email.value.trim(), pass = f.password.value;
      const u = await guarded(async () => {
        await boot(firebaseConfig());
        return (mode === "signup"
          ? await fb.createUserWithEmailAndPassword(auth, email, pass)
          : await fb.signInWithEmailAndPassword(auth, email, pass)).user;
      });
      if (!u) return;
      d.close();
      await guarded(() => afterSignIn(u));
    });
  }

  // Only when the app has no Firebase settings built in (js/firebase-config.js).
  function openConfigStep() {
    const d = sheet("st-setup", {
      title: "ربط المخزن بـ Firebase",
      body: `
        <div class="st-steps">
          <p>المخزن بيتحفظ أونلاين على حساب <b>Firebase</b> بتاعك (مجاني)، عشان كل اللي في الورشة يشوفوا نفس الكميات من موبايلاتهم.</p>
          <ol class="st-howto">
            <li>ادخل <b dir="ltr">console.firebase.google.com</b> واعمل مشروع جديد.</li>
            <li>من <b>Authentication</b> فعّل <b>Google</b>.</li>
            <li>من <b>Firestore Database</b> اعمل قاعدة بيانات، وفي تبويب <b>Rules</b> الصق القواعد واضغط Publish.</li>
            <li>من إعدادات المشروع ⚙ ← <b>Your apps</b> ← أيقونة الويب &lt;/&gt; سجّل تطبيق، وانسخ الـ <b dir="ltr">firebaseConfig</b>.</li>
          </ol>
          <div class="form-actions">
            <button class="btn ghost sm" type="button" data-act="rules">نسخ القواعد</button>
            <a class="btn text sm" href="${HELP_URL}" target="_blank" rel="noopener">الشرح بالتفصيل</a>
          </div>
          <label class="field"><span>الصق الـ firebaseConfig هنا</span>
            <textarea name="config" rows="7" dir="ltr" placeholder="const firebaseConfig = {&#10;  apiKey: &quot;…&quot;,&#10;  projectId: &quot;…&quot;,&#10;  appId: &quot;…&quot;&#10;};"></textarea>
          </label>
        </div>`,
      foot: '<button class="btn primary" type="button" data-act="next">حفظ</button>',
    });
    d.querySelector(".sheet-body").onclick = async (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (act === "rules") {
        try {
          const txt = await (await fetch("firestore.rules")).text();
          toast((await copyText(txt)) ? "اتنسخت القواعد ✔ الصقها في Firestore ← Rules" : "افتح الشرح وانسخها من هناك");
        } catch { toast("افتح الشرح وانسخها من هناك"); }
      } else if (act === "next") {
        const c = parseConfig($("textarea[name=config]", d).value);
        if (!c) return toast("الإعدادات ناقصة — لازم يكون فيها apiKey و projectId و appId");
        cfg = { config: c };
        saveCfg();
        location.reload();
      }
    };
  }

  // ---------- New workshop (owner) ----------
  function openCreateWorkshop() {
    const d = sheet("st-setup", {
      title: "مخزن جديد",
      body: `
        <form id="st-ws-new" class="st-steps">
          <p>إنت هتبقى صاحب المخزن: تضيف الخامات وتعدّلها وتورّد، وتبعت دعوة للعمال يسحبوا.</p>
          <label class="field"><span>اسم الورشة</span><input name="ws" required maxlength="80" placeholder="مثال: ورشة النجارة — المصنع"></label>
          <label class="field"><span>اسمك</span><input name="name" required maxlength="60" value="${esc(A.state.profile.name || user?.displayName || "")}"></label>
        </form>`,
      foot: '<button class="btn primary" form="st-ws-new" type="submit">إنشاء المخزن</button>',
    });
    $("#st-ws-new", d).addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      const ok = await guarded(async () => {
        const ref = fb.doc(fb.collection(db, "workshops"));
        const code = randomCode();
        const b = fb.writeBatch(db);
        b.set(ref, { name: f.ws.value.trim(), ownerUid: user.uid, createdAt: fb.serverTimestamp() });
        b.set(fb.doc(db, `workshops/${ref.id}/private/join`), { code });
        b.set(fb.doc(db, `workshops/${ref.id}/members/${user.uid}`), { name: f.name.value.trim(), role: "owner", code: "", joinedAt: fb.serverTimestamp(), notify: true });
        b.set(fb.doc(db, "users", user.uid), { wid: ref.id });
        await b.commit();
        cfg.wid = ref.id;
        joinCode = code;
        saveCfg();
        await connect();
        return true;
      });
      if (!ok) return;
      d.close();
      A.showView("stock");
      setNotify(true);
      toast("المخزن جاهز ✔ ابدأ سجّل الخامات بزر +");
    });
  }

  // ---------- Join with an invite ----------
  function openJoin(prefill = "") {
    const d = sheet("st-setup", {
      title: "انضم لورشة",
      body: `
        <form id="st-join" class="st-steps" autocomplete="off">
          <p>صاحب الورشة يبعتلك دعوة من إعدادات المخزن. انسخ الرسالة كلها والصقها هنا.</p>
          <label class="field"><span>الدعوة</span><textarea name="invite" rows="4" dir="ltr" required placeholder="KEEP1-…">${esc(prefill)}</textarea></label>
          <div id="st-join-ws" class="st-join-ws" hidden></div>
          <label class="field"><span>اسمك (هيظهر لصاحب الورشة في سجل الحركة)</span><input name="name" required maxlength="60" value="${esc(A.state.profile.name || user?.displayName || "")}"></label>
          ${signedIn() ? `<p class="muted small">هتنضم بحساب: <bdi>${esc(user.email || "")}</bdi></p>` : ""}
        </form>`,
      foot: `<button class="btn primary" form="st-join" type="submit">${signedIn() ? "انضم" : "سجّل بجوجل وانضم"}</button>`,
    });
    const f = $("#st-join", d);
    const show = () => {
      const inv = parseInvite(f.invite.value);
      const box = $("#st-join-ws", d);
      box.hidden = !inv;
      if (inv) box.innerHTML = `ورشة: <b>${esc(inv.name || "—")}</b>`;
    };
    f.invite.addEventListener("input", show);
    show();
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const inv = parseInvite(f.invite.value);
      if (!inv) return toast("الدعوة مش صحيحة — انسخ الرسالة كلها من صاحب الورشة");
      const name = f.name.value.trim();
      if (!name) return toast("اكتب اسمك");
      if (app && JSON.stringify(inv.config) !== JSON.stringify(firebaseConfig())) {
        // Another Firebase project: restart cleanly with its settings, then finish joining.
        cfg = { config: inv.config };
        saveCfg();
        sessionStorage.setItem("keep.stock.pendingJoin", JSON.stringify({ invite: f.invite.value, name }));
        location.reload();
        return;
      }
      if (!app) await guarded(() => boot(inv.config));
      if (!signedIn()) {
        const u = await guarded(signInGoogle);
        if (!u) return;
        user = u;
      }
      const ok = await guarded(async () => {
        const ref = fb.doc(db, `workshops/${inv.wid}/members/${user.uid}`);
        const existing = await fb.getDoc(ref).catch(() => null);
        if (!existing?.exists()) {
          await fb.setDoc(ref, { name, role: "worker", code: inv.code, joinedAt: fb.serverTimestamp(), notify: false });
        }
        await fb.setDoc(fb.doc(db, "users", user.uid), { wid: inv.wid });
        cfg = { ...cfg, config: cfg.config || (BAKED ? undefined : inv.config), wid: inv.wid };
        saveCfg();
        await connect();
        return true;
      });
      if (!ok) return;
      d.close();
      if (location.hash.startsWith("#join=")) history.replaceState(null, "", location.pathname + location.search);
      A.showView("stock");
      toast(`أهلاً بيك في ${ws?.name || "الورشة"} ✔`);
    });
  }

  // ---------- Events ----------
  function bind() {
    $("#stock-intro").addEventListener("click", (e) => {
      const b = e.target.closest("[data-st]");
      if (!b) return;
      const st = b.dataset.st;
      if (st === "google") doGoogle();
      else if (st === "email") openEmailSignIn();
      else if (st === "config") openConfigStep();
      else if (st === "create") openCreateWorkshop();
      else if (st === "join") openJoin();
      else if (st === "signout") leaveDevice();
    });
    $("#stock-search").addEventListener("input", renderList);
    $("#stock-filters").addEventListener("click", (e) => {
      const c = e.target.closest(".chip");
      if (!c) return;
      filter = c.dataset.f;
      render();
    });
    $("#stock-stats").addEventListener("click", (e) => {
      const b = e.target.closest(".stat");
      if (!b) return;
      filter = filter === b.dataset.f ? "all" : b.dataset.f;
      render();
    });
    $("#stock-list").addEventListener("click", (e) => {
      const card = e.target.closest(".stock-card");
      if (!card) return;
      if (e.target.closest("[data-take]")) openMove(card.dataset.id, "take");
      else openItem(card.dataset.id);
    });
    $("#stock-list").addEventListener("keydown", (e) => {
      const card = e.target.closest(".stock-card");
      if (card && (e.key === "Enter" || e.key === " ") && e.target === card) { e.preventDefault(); openItem(card.dataset.id); }
    });
    $("#stock-log").addEventListener("click", openLog);
    $("#stock-settings").addEventListener("click", openSettings);
    $("#stock-reorder").addEventListener("click", reorder);
    $("#stock-report").addEventListener("click", report);
    window.addEventListener("online", () => render());
    window.addEventListener("hashchange", () => {
      if (location.hash.startsWith("#join=") && !connected()) { A.showView("stock"); openJoin(decodeURIComponent(location.hash.slice(6))); }
    });
  }

  // ---------- Start ----------
  async function start() {
    bind();
    render();
    const hashInvite = location.hash.startsWith("#join=") ? decodeURIComponent(location.hash.slice(6)) : "";
    const pending = sessionStorage.getItem("keep.stock.pendingJoin");
    sessionStorage.removeItem("keep.stock.pendingJoin");
    if (firebaseConfig()) {
      try {
        await boot(firebaseConfig());
        if (signedIn() && cfg.wid) {
          try {
            await connect();
            if (!hashInvite) A.showView("stock");
          } catch (e) {
            if (e.code === "not-member" || String(e.code).endsWith("permission-denied")) removed();
            else throw e;
          }
        }
      } catch (e) {
        console.error(e);
        toast(errMsg(e));
      }
      render();
    }
    const invite = pending ? JSON.parse(pending).invite : hashInvite;
    if (invite && !connected()) {
      A.showView("stock");
      openJoin(invite);
    }
  }

  window.KeepStock = {
    fab() {
      if (!connected()) return;
      if (isOwner()) openEdit();
    },
    fabVisible: () => connected() && isOwner(),
    stockItems: () => (connected() ? items : []),
    onShow() { render(); },
  };
  // Android: a tap on a low-stock notification opens the stock tab on the items that need restocking.
  window.__keepOpen = (what) => {
    if (what !== "stock") return;
    A.showView("stock");
    if (connected()) { filter = "need"; render(); }
  };
  // Test hook.
  window.__keepStock = { get items() { return items; }, get me() { return me; }, get ws() { return ws; }, parseInvite, makeInvite: () => makeInvite(joinCode), inviteMessage };
  start();
})();
