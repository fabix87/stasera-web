/* =========================================================
   COSA GUARDO STASERA
   Videoteca dei titoli visti + quiz rapido + 5 consigli.
   Dati: TMDB tramite la funzione Supabase "stasera-tmdb".
   Titoli segnati: tabella stream_marks (progetto LEI).
   ========================================================= */
"use strict";
{
const CFG = window.STASERA_CONFIG || {};
const SB = CFG.supabase || {};
const FN = `${SB.url}/functions/v1/${CFG.fn || "stasera-tmdb"}`;
const IMG = (p, w = 342) => (p ? `https://image.tmdb.org/t/p/w${w}${p}` : "");
const PN = { N: "Netflix", D: "Disney+", P: "Prime Video", X: "Paramount+" };
const MO = { R: "ti fa ridere", E: "emoziona", T: "tiene sulle spine", V: "ti porta altrove", P: "fa pensare", L: "è leggero" };
const CO = { S: "perfetto da solo", C: "da vedere in coppia", A: "da guardare con gli amici", B: "adatto ai bambini" };

/* generi TMDB per umore (film / serie) */
const MOOD = {
  R: { movie: [35], tv: [35] },
  E: { movie: [18, 10749, 10402], tv: [18] },
  T: { movie: [53, 80, 9648, 27], tv: [80, 9648, 10759] },
  V: { movie: [12, 14, 878], tv: [10765, 10759] },
  P: { movie: [99, 36, 18], tv: [99, 10768, 18] },
  L: { movie: [35, 10751, 16, 10749], tv: [35, 10764, 16, 10751] },
};
const KIDS = { movie: [10751, 16], tv: [10762, 10751, 16] };
const NOKIDS = { movie: [27, 53, 80, 10752], tv: [80, 10768] };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/&/g, " e ").replace(/[^a-z0-9]+/g, " ").trim();
function toast(t) { const e = $("toast"); e.textContent = t; e.style.display = "block"; clearTimeout(toast.h); toast.h = setTimeout(() => (e.style.display = "none"), 2600); }
const ls = {
  get(k, d) { try { const v = localStorage.getItem("stasera." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("stasera." + k, JSON.stringify(v)); } catch { } },
  del(k) { try { localStorage.removeItem("stasera." + k); } catch { } },
};

/* ---------------- accesso (come Lei: email e password Supabase) ---------------- */
let session = ls.get("session", null) || (() => { try { return JSON.parse(localStorage.getItem("lei.sb.session")); } catch { return null; } })();
async function authCall(grant, body) {
  const r = await fetch(`${SB.url}/auth/v1/token?grant_type=${grant}`, { method: "POST", headers: { apikey: SB.key, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error_description || j.msg || j.message || `Errore ${r.status}`); e.status = r.status; throw e; }
  session = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600), email: j.user?.email || session?.email || "", uid: j.user?.id || session?.uid || "" };
  ls.set("session", session);
  return session;
}
let refreshing = null;
async function token() {
  if (!session) throw Object.assign(new Error("Accesso richiesto"), { status: 401 });
  if (session.expires_at - 60 > Date.now() / 1000) return session.access_token;
  if (!refreshing) refreshing = authCall("refresh_token", { refresh_token: session.refresh_token })
    .catch((e) => { if (e.status === 400 || e.status === 401) signOut(); throw e; })
    .finally(() => (refreshing = null));
  return (await refreshing).access_token;
}
function signOut() { session = null; ls.del("session"); showLogin(); }

async function rest(path, opts = {}) {
  const headers = { apikey: SB.key, Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" };
  if (opts.prefer) headers.Prefer = opts.prefer;
  const r = await fetch(`${SB.url}/rest/v1/${path}`, { method: opts.method || "GET", headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  if (r.status === 401) { signOut(); throw new Error("Accesso scaduto"); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || `Errore ${r.status}`);
  return r.status === 204 ? null : r.json().catch(() => null);
}
async function api(action, body = {}) {
  const r = await fetch(FN, { method: "POST", headers: { apikey: SB.key, Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { signOut(); throw new Error("Accesso scaduto"); }
  if (!r.ok) throw new Error(j.error || `Errore ${r.status}`);
  return j;
}
const offline = (e) => !navigator.onLine || /failed to fetch|networkerror|load failed/i.test(e?.message || "");
const errMsg = (e) => (offline(e) ? "Serve la connessione" : "Errore: " + e.message);

/* ---------------- titoli segnati ---------------- */
let marks = ls.get("marks", {}); // key -> {kind,media,tmdb_id,title,year,poster}
let queue = ls.get("queue", []); // modifiche da inviare
let wish = ls.get("wish", {}); // wish list: key -> {media,tmdb_id,title,year,poster,plat}
const saveLocal = () => { ls.set("marks", marks); ls.set("wish", wish); ls.set("queue", queue); };
const keyOf = (c) => c.key || ((c.id || c.tmdb_id) ? `${c.media}:${c.id || c.tmdb_id}` : "t:" + norm(c.t || c.title).replace(/ /g, "-").slice(0, 80));
const GEN = (c) => (Array.isArray(c.g) && c.g.length ? c.g : Array.isArray(c.genres) && c.genres.length && typeof c.genres[0] === "number" ? c.genres : null);
const isOut = (c) => !!marks[keyOf(c)];

function mark(c, kind) {
  const key = keyOf(c);
  const rec = { key, kind, media: (c.id || c.tmdb_id) ? c.media : null, tmdb_id: c.id || c.tmdb_id || null, title: c.t || c.title, year: c.y || c.year || null, poster: c.poster || null, genres: GEN(c) };
  marks[key] = rec; queue.push({ op: "up", rec }); saveLocal(); flush();
}
function unmark(key) { delete marks[key]; queue.push({ op: "del", key }); saveLocal(); flush(); }
const PLAT_OF = (s) => { const n = norm(s); return /netflix/.test(n) ? "N" : /disney/.test(n) ? "D" : /prime|amazon/.test(n) ? "P" : /paramount/.test(n) ? "X" : null; };
function addWish(c, plat) {
  const key = keyOf(c), old = wish[key] || {};
  const rec = { key, media: (c.id || c.tmdb_id) ? c.media : null, tmdb_id: c.id || c.tmdb_id || null, title: c.t || c.title, year: c.y || c.year || null, poster: c.poster || null, plat: plat || old.plat || null, genres: GEN(c) || old.genres || null };
  wish[key] = rec; queue.push({ op: "up", t: "stream_wish", rec }); saveLocal(); flush();
}
function delWish(key) { delete wish[key]; queue.push({ op: "del", t: "stream_wish", key }); saveLocal(); flush(); }
const isWish = (c) => !!wish[keyOf(c)];
function toggleWish(c) { const k = keyOf(c); if (wish[k]) { delWish(k); toast(`Tolto dalla wish list: ${c.t || c.title}`); } else { addWish(c); toast(`★ Aggiunto alla wish list: ${c.t || c.title}`); } refreshStars(); if ($("quiz").classList.contains("on") && step >= Q.length) drawRes(); }
let flushing = false;
async function flush() {
  if (flushing || !session || !queue.length) return;
  flushing = true;
  try {
    while (queue.length) {
      const q = queue[0];
      const tb = q.t || "stream_marks";
      if (q.op === "up") await rest(`${tb}?on_conflict=user_id,key`, { method: "POST", body: [q.rec], prefer: "resolution=merge-duplicates,return=minimal" });
      else await rest(`${tb}?key=eq.${encodeURIComponent(q.key)}`, { method: "DELETE", prefer: "return=minimal" });
      queue.shift(); ls.set("queue", queue);
    }
  } catch (e) { if (!offline(e)) toast(errMsg(e)); }
  flushing = false;
}
async function pull() {
  try {
    await flush();
    const [rows, wrows] = await Promise.all([
      rest("stream_marks?select=key,kind,media,tmdb_id,title,year,poster,genres&order=title"),
      rest("stream_wish?select=key,media,tmdb_id,title,year,poster,plat,genres,created_at&order=created_at.desc").catch(() => null),
    ]);
    if (queue.length) return; // modifiche arrivate nel frattempo: si riprova alla prossima apertura
    marks = Object.fromEntries(rows.map((r) => [r.key, r]));
    if (wrows) wish = Object.fromEntries(wrows.map((r) => [r.key, r]));
    saveLocal(); renderShelf(); renderWish(); fillGenres();
  } catch (e) { if (!offline(e)) toast(errMsg(e)); }
}
// completa genere e anno dei titoli salvati prima che esistessero i filtri
let filling = false;
async function fillGenres() {
  if (filling || !session) return;
  filling = true;
  try {
    for (const [tb, store] of [["stream_marks", () => marks], ["stream_wish", () => wish]]) {
      const todo = Object.values(store()).filter((r) => r.tmdb_id && r.media && (tb === "stream_wish" || r.kind === "visto") && (!Array.isArray(r.genres) || (!r.poster && !tried["p:" + r.key])));
      for (let i = 0; i < todo.length; i += 40) {
        const part = todo.slice(i, i + 40);
        const { items } = await api("genres", { items: part.map((r) => ({ media: r.media, id: r.tmdb_id })) });
        const got = new Map(items.map((x) => [x.media + ":" + x.id, x]));
        const recs = [];
        for (const r of part) { const x = got.get(r.media + ":" + r.tmdb_id); if (!x) continue;
          const cur = store()[r.key]; if (!cur) continue;
          tried["p:" + r.key] = 1;
          cur.genres = x.g || []; if (!cur.year && x.y) cur.year = x.y; if (!cur.poster && x.poster) cur.poster = x.poster;
          const { created_at, ...rec } = cur; recs.push(rec); }
        if (recs.length) await rest(`${tb}?on_conflict=user_id,key`, { method: "POST", body: recs, prefer: "resolution=merge-duplicates,return=minimal" });
        saveLocal(); ls.set("tried", tried); renderShelf(); renderWish();
      }
    }
    // titoli non trovati su TMDB: un nuovo tentativo, una volta sola per titolo
    let found = 0;
    for (const [isWishList, store] of [[false, () => marks], [true, () => wish]]) {
      // 1° giro: titolo intero; 2° giro: solo il nome della serie prima dei due punti ("Serie: episodio")
      for (const [tag, q] of [["m:", (r) => r.title], ["m2:", (r) => (/:/.test(r.title) ? r.title.split(":")[0].trim() : "")]]) {
        const todo = Object.values(store()).filter((r) => !r.tmdb_id && (isWishList || r.kind === "visto") && !tried[tag + r.key] && q(r));
        for (let i = 0; i < todo.length; i += 25) {
          const part = todo.slice(i, i + 25);
          const { items } = await api("match", { titles: part.map((r) => ({ t: q(r), y: tag === "m:" ? r.year || null : null })) });
          items.forEach((x, j) => { const old = part[j]; tried[tag + old.key] = 1; if (x.sure && store()[old.key] && !store()[keyOf({ media: x.sure.media, id: x.sure.id })]) { replaceRec(old, x.sure, isWishList, true); found++; }
            else if (x.sure && store()[old.key]) { isWishList ? delWish(old.key) : unmark(old.key); found++; } });
          ls.set("tried", tried);
        }
      }
    }
    if (found) { renderShelf(); renderWish(); toast(`Trovati online ${found} titoli che mancavano`); }
  } catch (e) { if (!offline(e)) console.warn("dati mancanti", e); }
  filling = false;
}
let tried = ls.get("tried", {});
// sostituisce un titolo (non trovato o sbagliato) con quello giusto di TMDB
function replaceRec(old, c, isWishList, quiet) {
  const nk = keyOf({ media: c.media, id: c.id });
  if (isWishList) { if (nk !== old.key) delWish(old.key); addWish(c, old.plat); }
  else { if (nk !== old.key) unmark(old.key); mark(c, old.kind || "visto"); }
  if (!quiet) { renderShelf(); renderWish(); }
  return nk;
}
addEventListener("online", () => { flush(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && session) pull(); });

/* ---------------- copertine ---------------- */
const PAL = [["#e63946", "#7a1020"], ["#0a9396", "#033b45"], ["#ffb703", "#c75400"], ["#3a86ff", "#14286e"], ["#2a9d8f", "#173f3a"], ["#8338ec", "#2f0f66"], ["#fb5607", "#7d1d00"], ["#1b1d3a", "#3d4d8a"], ["#ef476f", "#5c0d2c"], ["#06d6a0", "#0b5d4a"], ["#f4a261", "#7a3b14"], ["#264653", "#0d1c22"]];
const hash = (s) => { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
function motif(h) {
  const a = PAL[h % PAL.length];
  return `<svg class="m" viewBox="0 0 100 150" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="g${h}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a[0]}"/><stop offset="1" stop-color="${a[1]}"/></linearGradient></defs><rect width="100" height="150" fill="url(#g${h})"/><circle cx="${20 + (h >> 6) % 60}" cy="${25 + (h >> 9) % 40}" r="26" fill="#fff" opacity=".2"/></svg>`;
}
function cover(c) {
  const t = c.t || c.title, p = c.poster;
  return `<div class="cov${p ? " img" : ""}">${motif(hash(t))}${p ? `<img src="${esc(IMG(p, 342))}" alt="" loading="lazy">` : ""}<b>${esc(t)}</b></div>`;
}

/* ---------------- filtri e ordinamento ---------------- */
// generi TMDB (film e serie) raccolti in etichette italiane comuni
const GL = { 28: ["Azione"], 12: ["Avventura"], 10759: ["Azione", "Avventura"], 16: ["Animazione"], 35: ["Commedia"], 80: ["Crime"], 99: ["Documentario"], 18: ["Dramma"],
  10751: ["Famiglia"], 10762: ["Bambini"], 14: ["Fantasy"], 878: ["Fantascienza"], 10765: ["Fantascienza", "Fantasy"], 36: ["Storia"], 27: ["Horror"], 10402: ["Musica"],
  9648: ["Mistero"], 10749: ["Romantico"], 53: ["Thriller"], 10752: ["Guerra"], 10768: ["Guerra"], 37: ["Western"], 10770: ["Film TV"], 10763: ["Notizie"], 10764: ["Reality"], 10766: ["Soap"], 10767: ["Talk show"] };
const gLabels = (r) => [...new Set((r.genres || []).flatMap((id) => GL[id] || []))];
const FDEF = { q: "", m: "", g: "", d: "", s: "az", st: "", p: "" };
const F = { vid: { ...FDEF, ...ls.get("f.vid", {}) }, wish: { ...FDEF, ...ls.get("f.wish", {}) } };
F.vid.q = F.wish.q = "";
const decade = (y) => (y ? Math.floor(y / 10) * 10 : 0);
const decLabel = (d) => (d ? (d >= 2000 ? `${d}–${d + 9}` : `Anni '${String(d).slice(2)}`) : "Anno sconosciuto");
function applyF(list, f, wishMode) {
  const q = norm(f.q);
  let out = list.filter((r) => (!f.m || r.media === f.m) && (!f.g || gLabels(r).includes(f.g)) && (!f.d || decade(r.year) === +f.d) && (!q || norm(r.title).includes(q)));
  if (wishMode) out = out.filter((r) => (!f.p || r.plat === f.p) && (!f.st || (f.st === "seen") === (marks[r.key]?.kind === "visto")));
  const az = (a, b) => a.title.localeCompare(b.title, "it");
  const cmp = { az, za: (a, b) => -az(a, b), yd: (a, b) => (b.year || 0) - (a.year || 0) || az(a, b), ya: (a, b) => (a.year || 9999) - (b.year || 9999) || az(a, b),
    g: (a, b) => { const x = gLabels(a)[0], y = gLabels(b)[0]; return (!x - !y) || (x && y ? x.localeCompare(y, "it") : 0) || az(a, b); }, new: (a, b) => String(b.created_at || "9").localeCompare(String(a.created_at || "9")) }[f.s] || az;
  return out.sort(cmp);
}
// gruppi con etichetta quando si ordina per genere o per anno
function groupsOf(list, f) {
  if (f.s === "g") return grp(list, (r) => gLabels(r)[0] || "Genere sconosciuto");
  if (f.s === "yd" || f.s === "ya") return grp(list, (r) => decLabel(decade(r.year)));
  return [["", list]];
}
function grp(list, by) { const m = new Map(); for (const r of list) { const k = by(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return [...m]; }
function fbar(id, f, base, wishMode) {
  const opt = (v, l, cur) => `<option value="${esc(v)}"${String(cur) === String(v) ? " selected" : ""}>${esc(l)}</option>`;
  const gs = [...new Set(base.flatMap(gLabels))].sort((a, b) => a.localeCompare(b, "it"));
  const ds = [...new Set(base.map((r) => decade(r.year)).filter(Boolean))].sort((a, b) => b - a);
  const sel = (k, label, opts) => `<label class="fsel${f[k] && !(k === "s" && f[k] === "az") ? " on" : ""}"><span>${label}</span><select data-f="${k}">${opts}</select></label>`;
  const el = $(id);
  const html = `<div class="fq"><input type="search" data-f="q" placeholder="Cerca un titolo" value="${esc(f.q)}" aria-label="Cerca un titolo"></div><div class="fsels">` +
    (wishMode ? sel("st", "Stato", opt("", "Tutti", f.st) + opt("todo", "Da vedere", f.st) + opt("seen", "Già visti", f.st)) : "") +
    sel("m", "Tipo", opt("", "Film e serie", f.m) + opt("movie", "Film", f.m) + opt("tv", "Serie", f.m)) +
    sel("g", "Genere", opt("", "Tutti", f.g) + gs.map((g) => opt(g, g, f.g)).join("")) +
    sel("d", "Anni", opt("", "Tutti", f.d) + ds.map((d) => opt(d, decLabel(d), f.d)).join("")) +
    sel("s", "Ordina", opt("az", "A → Z", f.s) + opt("za", "Z → A", f.s) + opt("yd", "Più recenti", f.s) + opt("ya", "Più vecchi", f.s) + opt("g", "Per genere", f.s) + (wishMode ? opt("new", "Aggiunti ora", f.s) : "")) +
    `<button class="freset" data-f="reset"${["m", "g", "d", "st", "p"].some((k) => f[k]) || f.q ? "" : " hidden"}>Azzera</button></div>`;
  if (el.dataset.h !== html.replace(/value="[^"]*"/, "")) { // non ridisegnare mentre si scrive
    const foc = document.activeElement === el.querySelector("input");
    el.innerHTML = html; el.dataset.h = html.replace(/value="[^"]*"/, "");
    if (foc) { const i = el.querySelector("input"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }
}
function wireF(id, key, redraw) {
  const el = $(id), f = F[key];
  const save = () => { const { q, ...rest } = f; ls.set("f." + key, rest); redraw(); };
  el.addEventListener("input", (e) => { if (e.target.dataset.f === "q") { f.q = e.target.value; redraw(); } });
  el.addEventListener("change", (e) => { const k = e.target.dataset.f; if (k && k !== "q") { f[k] = e.target.value; save(); } });
  el.addEventListener("click", (e) => { if (e.target.dataset.f === "reset") { Object.assign(f, FDEF, { s: f.s }); save(); } });
}
const countLine = (n, tot, what) => (n === tot ? `${tot} ${what}` : `${n} di ${tot} ${what}`);

/* ---------------- scaffale ---------------- */
const SPT = ["#1b1d3a", "#222a4a", "#1d2b3a", "#2a2238"]; // dorsi: toni scuri uniformi
const GCOL = { Azione: "#e63946", Avventura: "#f4a261", Animazione: "#06d6a0", Commedia: "#ffb703", Crime: "#8d99ae", Documentario: "#90be6d", Dramma: "#4cc9f0", Famiglia: "#f9c74f",
  Bambini: "#f9c74f", Fantasy: "#b388eb", Fantascienza: "#3a86ff", Storia: "#c08552", Horror: "#9d0208", Musica: "#ff70a6", Mistero: "#7b2cbf", Romantico: "#ef476f", Thriller: "#6c757d", Guerra: "#606c38", Western: "#bc6c25" };
let view = ls.get("view", "case");
const GAP = 14, PAD = 14;
function renderShelf() {
  const all = Object.values(marks).filter((r) => r.kind === "visto");
  fbar("vf", F.vid, all, false);
  const items = applyF(all, F.vid, false), groups = groupsOf(items, F.vid);
  const sp = view === "spine";
  $("vSp").setAttribute("aria-pressed", sp); $("vCa").setAttribute("aria-pressed", !sp);
  $("nVid").textContent = all.length;
  const gh = (g, n) => (g ? `<div class="sgrp"><b>${esc(g)}</b><span>${n}</span></div>` : "");
  const sh = $("shelf"), W = Math.max(280, sh.clientWidth || 360);
  const caseW = (W - 2 * PAD - 3 * GAP) / 4, caseH = caseW * 190 / 135; // custodia DVD 135×190 mm
  const plank = `<div class="plank"></div>`;
  const xBtn = (r) => `<button class="x" data-k="${esc(r.key)}" aria-label="Togli ${esc(r.title)}">×</button>`;
  if (!items.length && all.length) {
    sh.innerHTML = `<p class="fnone">Nessun titolo con questi filtri. <button class="linkbtn" data-f="reset">Azzera i filtri</button></p>`;
  } else if (!items.length) {
    sh.innerHTML = `<div class="srow cases ghostrow">${[1, 2, 3, 4].map((i) => `<div class="slot"><div class="case"><div class="cov">${motif(i * 977 + 3)}</div></div></div>`).join("")}</div>` + plank;
    $("shelfNote").textContent = "Lo scaffale è vuoto: carica i titoli che hai già visto dalla scheda Sfoglia, o cercali e segnali.";
  } else if (!sp) {
    let html = "";
    for (const [g, items] of groups) { html += gh(g, items.length);
    for (let i = 0; i < items.length; i += 4) html += `<div class="srow cases">${items.slice(i, i + 4).map((r) => `<div class="slot"><div class="case${r.tmdb_id ? "" : " out"}" data-open="${esc(r.key)}" role="button" tabindex="0" aria-label="Scheda di ${esc(r.title)}">${cover(r)}</div>${xBtn(r)}</div>`).join("")}</div>` + plank; }
    sh.innerHTML = html;
  } else {
    // dorsi: stessa altezza delle custodie, spessore in proporzione (14 mm su 190)
    const h = Math.round(caseH), w = Math.max(26, Math.round(h * 14 / 190) + 6), fs = Math.max(13, Math.round(w * 0.56));
    const per = Math.max(1, Math.floor((W - 2 * PAD + 3) / (w + 3)));
    let html = "";
    for (const [g, items] of groups) { html += gh(g, items.length);
    for (let i = 0; i < items.length; i += per) html += `<div class="srow">${items.slice(i, i + per).map((r) => {
      const tone = SPT[hash(r.title) % SPT.length], gc = GCOL[gLabels(r)[0]] || "#8a8fb3";
      return `<div class="slot"><button class="spine" data-open="${esc(r.key)}" style="width:${w}px;height:${h}px;font-size:${fs}px;--sp:${tone};--gc:${gc}" title="${esc(r.title)}${r.year ? " (" + r.year + ")" : ""}"><span>${esc(r.title)}</span></button></div>`; }).join("")}</div>` + plank; }
    sh.innerHTML = html;
  }
  if (items.length) {
    const out = all.filter((r) => !r.tmdb_id).length;
    const no = Object.values(marks).filter((r) => r.kind === "no").length;
    $("shelfNote").textContent = countLine(items.length, all.length, "titoli visti") + (out ? `, di cui ${out} non trovati su TMDB (copertina disegnata)` : "") + (no ? `. ${no} scartati con “Non mi va”.` : ".") + (sp ? "" : " Tocca la × su una custodia per toglierla.");
  }
  document.querySelectorAll(".ci").forEach((b) => b.setAttribute("aria-pressed", marks[b.dataset.k]?.kind === "visto"));
}
let shelfW = 0;
const shelfRO = new ResizeObserver(() => { const w = $("shelf").clientWidth; if (w && Math.abs(w - shelfW) > 8) { shelfW = w; renderShelf(); } });
shelfRO.observe($("shelf"));
wireF("vf", "vid", () => renderShelf());
$("shelf").addEventListener("click", (e) => { if (e.target.dataset.f === "reset") { Object.assign(F.vid, FDEF, { s: F.vid.s }); ls.set("f.vid", { ...F.vid, q: undefined }); renderShelf(); } });
$("shelf").addEventListener("click", (e) => { const o = !e.target.closest(".x") && e.target.closest("[data-open]"); if (o) { const r = marks[o.dataset.open]; if (r) openSheet(r, false); return; } const b = e.target.closest(".x"); if (b) { const r = marks[b.dataset.k]; unmark(b.dataset.k); renderShelf(); toast(`Tolto: ${r.title}`); } });
$("vSp").onclick = () => { view = "spine"; ls.set("view", view); renderShelf(); };
$("vCa").onclick = () => { view = "case"; ls.set("view", view); renderShelf(); };

/* ---------------- sfoglia / cerca ---------------- */
const starBtn = (k, t) => `<button class="wst" data-w="${esc(k)}" aria-pressed="${!!wish[k]}" aria-label="Wish list: ${esc(t)}">${wish[k] ? "★" : "☆"}</button>`;
function refreshStars() {
  document.querySelectorAll(".wst").forEach((b) => { const on = !!wish[b.dataset.w]; b.setAttribute("aria-pressed", on); b.textContent = on ? "★" : "☆"; });
  $("nWish").textContent = Object.keys(wish).length; renderWish(); if (sheetRec) drawSheet();
}
let bm = "movie", bpage = 1, shown = new Map();
function catHtml(list) {
  return list.map((c) => { const k = keyOf(c); shown.set(k, c);
    return `<div class="cw"><button class="ci" data-k="${esc(k)}" aria-pressed="${marks[k]?.kind === "visto"}">${cover(c)}<span>${esc(c.t)}${c.y ? " · " + c.y : ""}</span></button>${starBtn(k, c.t)}</div>`; }).join("");
}
async function loadPopular(reset) {
  if (reset) { bpage = 1; $("cat").innerHTML = `<div class="load"><div class="spin"></div></div>`; }
  try {
    const { items } = await api("popular", { media: bm, page: bpage });
    if (reset) $("cat").innerHTML = "";
    $("cat").insertAdjacentHTML("beforeend", catHtml(items));
    $("more").style.display = "";
  } catch (e) { $("cat").innerHTML = `<p class="small">${esc(errMsg(e))}</p>`; }
}
let qt;
$("q").oninput = () => { clearTimeout(qt); qt = setTimeout(async () => {
  const q = $("q").value.trim();
  if (!q) { loadPopular(true); return; }
  $("more").style.display = "none";
  try { const { items } = await api("search", { q }); if ($("q").value.trim() !== q) return;
    $("cat").innerHTML = catHtml(items) || `<p class="small">Nessun titolo trovato.</p>`;
  } catch (e) { $("cat").innerHTML = `<p class="small">${esc(errMsg(e))}</p>`; }
}, 350); };
$("bm").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; bm = b.dataset.m; [...$("bm").children].forEach((x) => x.setAttribute("aria-pressed", x === b)); $("q").value = ""; loadPopular(true); };
$("more").onclick = () => { bpage++; loadPopular(false); };
document.addEventListener("click", (e) => { const s = e.target.closest(".wst"); if (!s) return; e.stopPropagation();
  const k = s.dataset.w, c = shown.get(k) || wish[k] || recs.find((x) => keyOf(x) === k); if (c) toggleWish(c); }, true);
$("cat").onclick = (e) => { const b = e.target.closest(".ci"); if (!b) return; const k = b.dataset.k, c = shown.get(k);
  if (marks[k]?.kind === "visto") unmark(k); else mark(c, "visto"); renderShelf(); };

/* ---------------- import titoli visti ---------------- */
function csvRows(txt) { const rows = []; let r = [], f = "", q = false; for (let i = 0; i < txt.length; i++) { const ch = txt[i];
  if (q) { if (ch === '"') { if (txt[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
  else if (ch === '"') q = true; else if (ch === ",") { r.push(f); f = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && txt[i + 1] === "\n") i++; r.push(f); rows.push(r); r = []; f = ""; } else f += ch; }
  if (f || r.length) { r.push(f); rows.push(r); } return rows.filter((x) => x.some((v) => v.trim())); }
function parseList(txt, mode) {
  const first = (txt.split(/\r?\n/)[0] || "").toLowerCase();
  if (/^"?(titolo|title)"?\s*,/.test(first) && /piattaform|platform|in_lista|stato/.test(first)) {
    const rows = csvRows(txt), h = rows[0].map((x) => x.trim().toLowerCase());
    const ti = h.indexOf(h.includes("titolo") ? "titolo" : "title"), si = h.indexOf("stato"), li = h.indexOf("in_lista"), ki = h.indexOf("tipo");
    const pi = h.findIndex((x) => /piattaform|platform/.test(x));
    return rows.slice(1).filter((r) => mode === "wish" ? (li < 0 || (r[li] || "").trim()) : (si < 0 || /visto|watched/i.test(r[si] || "")))
      .map((r) => ({ t: r[ti], y: null, p: PLAT_OF((li >= 0 && mode === "wish" ? r[li] : r[pi]) || ""), m: /serie|tv/i.test(r[ki] || "") ? "tv" : /film|movie/i.test(r[ki] || "") ? "movie" : null }));
  }
  if (/letterboxd uri/.test(first) || (/\bname\b/.test(first) && /\byear\b/.test(first))) {
    const rows = csvRows(txt), h = rows[0].map((x) => x.trim().toLowerCase()), ni = h.indexOf("name"), yi = h.indexOf("year");
    return rows.slice(1).map((r) => ({ t: r[ni], y: +r[yi] || null }));
  }
  if (/^"?title"?\s*,\s*"?date"?/.test(first)) {
    return csvRows(txt).slice(1).map((r) => ({ t: (r[0] || "").split(/:\s*(?=(?:stagione|season|parte|part|capitolo|chapter|volume|libro|book|miniserie|limited series|serie limitata|episodio|episode)\b)/i)[0].trim(), y: null }));
  }
  return txt.split(/\r?\n/).map((l) => l.replace(/^[\s\-*•\d.)]+(?=\D)/, "").trim()).filter(Boolean)
    .map((l) => { let p = null; const pb = l.match(/^(.*?)\s*[\[(]([^\])]+)[\])]\s*$/); if (pb && PLAT_OF(pb[2])) { p = PLAT_OF(pb[2]); l = pb[1].trim(); }
      const sp = l.match(/^(.*?)\s*[;\t|]\s*(netflix|disney\+?|prime video|amazon prime video|paramount\+?)\s*$/i); if (sp) { p = PLAT_OF(sp[2]); l = sp[1].trim(); }
      const m = l.match(/^(.*?)[\s,(]+((?:19|20)\d\d)\)?$/); return m ? { t: m[1].trim(), y: +m[2], p } : { t: l, y: null, p }; });
}
let pending = ls.get("pending", []); // titoli da confermare: restano salvati anche ricaricando
const alias = ls.get("alias", { visto: {}, wish: {} }); // titoli già importati (com'erano scritti nell'elenco)
const savePending = () => { ls.set("pending", pending); ls.set("alias", alias); };
function known(mode, t) {
  const n = norm(t); if (!n) return true;
  if (alias[mode][n] || pending.some((p) => p.mode === mode && norm(p.q.t) === n)) return true;
  const recs = mode === "wish" ? Object.values(wish) : Object.values(marks).filter((r) => r.kind === "visto");
  return recs.some((r) => norm(r.title) === n);
}
const UI = { visto: { imp: "imp", prog: "prog", conf: "conf", paste: "paste", file: "file" }, wish: { imp: "wimp", prog: "wprog", conf: "wconf", paste: "wpaste", file: "wfile" } };
function applyImport(mode, c, plat, q) { if (q) { alias[mode][norm(q)] = 1; savePending(); } if (mode === "wish") addWish(c, plat); else if (!isOut(c)) mark(c, "visto"); }
async function doImport(txt, mode = "visto") {
  const ui = UI[mode], seen = new Set();
  let skip = 0;
  const list = parseList(txt, mode).filter((x) => { const k = norm(x.t); if (!k || seen.has(k)) return false; seen.add(k); if (known(mode, x.t)) { skip++; return false; } return true; });
  if (!list.length) { toast(skip ? `Tutti i ${skip} titoli ci sono già (o sono da confermare qui sotto)` : "Non trovo titoli in questo testo"); return; }
  const pr = $(ui.prog), bar = pr.firstElementChild; pr.style.display = "block"; bar.style.width = "0";
  $(ui.imp).disabled = true;
  let ok = 0, none = 0, conf = 0;
  try {
    for (let i = 0; i < list.length; i += 25) {
      const { items } = await api("match", { titles: list.slice(i, i + 25) });
      for (const m of items) {
        let sure = m.sure;
        if (!sure && m.q.m && m.cand?.length) { // tipo noto dal file (film/serie): basta un solo titolo uguale di quel tipo
          const n = norm(m.q.t), same = m.cand.filter((c) => c.media === m.q.m && (norm(c.t) === n || norm(c.ot) === n));
          if (same.length === 1) sure = same[0];
        }
        if (sure) { applyImport(mode, sure, m.q.p, m.q.t); ok++; }
        else if (m.cand?.length) { pending.push({ ...m, mode }); savePending(); conf++; }
        else { applyImport(mode, { t: m.q.t, y: m.q.y }, m.q.p, m.q.t); none++; }
      }
      bar.style.width = Math.min(100, ((i + 25) / list.length) * 100) + "%";
      renderShelf(); renderConf(mode); refreshStars();
    }
    toast(`${ok} riconosciuti` + (conf ? `, ${conf} da confermare` : "") + (none ? `, ${none} non trovati` : "") + (skip ? `, ${skip} c'erano già` : ""));
  } catch (e) { toast(errMsg(e)); }
  $(ui.imp).disabled = false; setTimeout(() => (pr.style.display = "none"), 800);
}
function renderConf(mode) {
  const list = pending.map((p, i) => ({ p, i })).filter((x) => x.p.mode === mode);
  $(UI[mode].conf).innerHTML = list.length ? `<p class="small" style="margin:0">Da confermare (${list.length}): quale intendevi?</p>` + list.slice(0, 12).map(({ p, i }) =>
    `<div class="q"><p>“${esc(p.q.t)}”${p.q.y ? ` (${p.q.y})` : ""}${p.q.p ? ` · ${PN[p.q.p]}` : ""}</p><div class="cands">${p.cand.map((c, j) =>
      `<button data-i="${i}" data-j="${j}"><img src="${esc(IMG(c.poster, 92))}" alt="">${esc(c.t)}<br>${c.y || ""} · ${c.media === "tv" ? "serie" : "film"}</button>`).join("")}
      <button data-i="${i}" data-j="-1" style="grid-template-columns:auto">Nessuno, tienilo così</button><button data-i="${i}" data-j="-2" style="grid-template-columns:auto">Salta</button></div></div>`).join("") : "";
}
function onConf(e) { const b = e.target.closest("button"); if (!b) return; const i = +b.dataset.i, p = pending[i], j = +b.dataset.j; if (!p) return;
  if (j >= 0) applyImport(p.mode, p.cand[j], p.q.p, p.q.t); else if (j === -1) applyImport(p.mode, { t: p.q.t, y: p.q.y }, p.q.p, p.q.t); else alias[p.mode][norm(p.q.t)] = 1;
  pending.splice(i, 1); savePending(); renderConf("visto"); renderConf("wish"); renderShelf(); refreshStars(); }
$("conf").onclick = onConf; $("wconf").onclick = onConf;
renderConf("visto"); renderConf("wish");
for (const mode of ["visto", "wish"]) {
  const ui = UI[mode];
  $(ui.imp).onclick = () => { const v = $(ui.paste).value.trim(); if (!v) { toast("Incolla prima qualche titolo"); return; } $(ui.paste).value = ""; doImport(v, mode); };
  $(ui.file).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { await doImport(await f.text(), mode); } catch { toast("Non riesco a leggere il file"); } e.target.value = ""; };
}

/* ---------------- wish list ---------------- */
function renderWish() {
  const all = Object.values(wish), f = F.wish, list = applyF(all, f, true);
  $("nWish").textContent = all.length;
  $("wpf").innerHTML = [["", "Tutte"], ...Object.entries(PN)].map(([k, v]) => `<button data-p="${k}" aria-pressed="${k === f.p}">${v}</button>`).join("");
  fbar("wf", f, all, true);
  $("wcount").textContent = all.length ? countLine(list.length, all.length, "titoli") : "";
  $("wgrid").innerHTML = groupsOf(list, f).map(([g, items]) => (g ? `<div class="sgrp"><b>${esc(g)}</b><span>${items.length}</span></div>` : "") + items.map((r) => { const seenIt = marks[r.key]?.kind === "visto";
    return `<div class="cw wi"><div class="ci" data-open="${esc(r.key)}" role="button" tabindex="0">${cover(r)}<span>${esc(r.title)}${r.year ? " · " + r.year : ""}</span>${r.plat ? `<i class="badge p${r.plat}">${PN[r.plat]}</i>` : ""}${seenIt ? `<em>Visto</em>` : ""}</div>${starBtn(r.key, r.title)}</div>`; }).join("")).join("")
    || `<p class="small">${all.length ? "Nessun titolo con questi filtri." : "La wish list è vuota: carica qui sotto il tuo elenco, oppure tocca la ☆ sulle locandine in Sfoglia e sui consigli."}</p>`;
}
$("wpf").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; F.wish.p = b.dataset.p; const { q, ...r } = F.wish; ls.set("f.wish", r); renderWish(); };
wireF("wf", "wish", () => renderWish());
$("wgrid").addEventListener("click", (e) => { if (e.target.closest(".wst")) return; const o = e.target.closest("[data-open]"); if (o && wish[o.dataset.open]) openSheet(wish[o.dataset.open], true); });
for (const id of ["shelf", "wgrid"]) $(id).addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.dataset.open) { e.preventDefault(); e.target.click(); } });

/* ---------------- scheda del titolo ---------------- */
const DET = new Map();
let sheetRec = null, sheetWish = false;
function fmtDate(d) { try { return new Date(d + "T12:00:00").toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" }); } catch { return d; } }
function openSheet(r, isWishList) {
  sheetRec = r; sheetWish = isWishList;
  $("sheet").classList.add("on"); document.body.style.overflow = "hidden";
  drawSheet();
  if (r.tmdb_id && r.media && !DET.has(r.key)) api("details", { items: [{ media: r.media, id: r.tmdb_id }] }).then(({ items }) => { if (items[0]) DET.set(r.key, items[0]); if (sheetRec === r) drawSheet(); }).catch((e) => { DET.set(r.key, { err: errMsg(e) }); if (sheetRec === r) drawSheet(); });
  $("shx").focus();
}
function closeSheet() { $("sheet").classList.remove("on"); document.body.style.overflow = ""; sheetRec = null; }
function drawSheet() {
  const r = sheetRec; if (!r) return;
  const d = DET.get(r.key), seen = marks[r.key]?.kind === "visto", inW = !!wish[r.key];
  const tipo = r.media === "movie" ? "Film" : r.media === "tv" ? "Serie" : "";
  let info = "";
  if (!r.tmdb_id) info = `<p class="small">Questo titolo non è stato trovato su TMDB, quindi mancano locandina e dati. Cercalo qui sotto e scegli quello giusto.</p>
    <div class="shs"><input type="search" id="shq" value="${esc(r.title)}" aria-label="Titolo da cercare"><button class="btn teal" id="shgo">Cerca</button></div><div id="shres"></div>`;
  else if (!d) info = `<div class="load"><div class="spin"></div></div>`;
  else if (d.err) info = `<p class="small">${esc(d.err)}</p>`;
  else {
    const meta = [tipo + (r.media === "movie" && d.runtime ? ` · ${d.runtime} min` : "") + (r.media === "tv" && d.seasons ? ` · ${d.seasons} stagion${d.seasons > 1 ? "i" : "e"}` : ""), d.date ? fmtDate(d.date) : r.year].filter(Boolean);
    info = `<div class="shmeta">${meta.map((m) => `<span>${esc(m)}</span>`).join("")}${d.v ? `<span class="shv">★ ${d.v.toFixed(1)}<small>/10 · ${d.n} voti</small></span>` : ""}</div>
      ${d.genres?.length ? `<p class="shg">${d.genres.map((g) => `<i>${esc(g)}</i>`).join("")}</p>` : ""}
      ${d.dir?.length ? `<p><b>${r.media === "tv" ? "Ideata da" : "Regia"}:</b> ${esc(d.dir.join(", "))}</p>` : ""}
      ${d.cast?.length ? `<p><b>Con:</b> ${esc(d.cast.join(", "))}</p>` : ""}
      ${d.tagline ? `<p class="shtag">“${esc(d.tagline)}”</p>` : ""}
      <p class="shov">${esc(d.ov || "Trama non disponibile.")}</p>
      <p class="shpl">${d.plats?.length ? `Ora su: ${d.plats.map((p) => `<span class="badge p${p}">${PN[p]}</span>`).join(" ")}` : "Ora non è incluso nei tuoi abbonamenti."}${d.link ? ` <a href="${esc(d.link)}" target="_blank" rel="noopener">Dove vederlo ↗</a>` : ""}</p>`;
  }
  const poster = r.poster || d?.poster;
  $("shbody").innerHTML = `<div class="shtop"><div class="shcov">${cover({ title: r.title, poster })}</div><div><h2 id="sht">${esc(d?.t || r.title)}</h2>${d?.ot && d.ot !== d.t ? `<p class="small">${esc(d.ot)}</p>` : ""}${!d && r.year ? `<p class="small">${tipo} · ${r.year}</p>` : ""}
    <div class="shacts">${starBtn(r.key, r.title)}<span class="small">${inW ? "Nella wish list" : "Aggiungi alla wish list"}</span></div></div></div>${info}
    <div class="acts shfoot">${seen ? `<button class="btn sec" id="shun">Togli dalla videoteca</button>` : `<button class="btn teal" id="shseen">Già visto</button>`}</div>`;
  if ($("shseen")) $("shseen").onclick = () => { mark(r, "visto"); if (wish[r.key]) delWish(r.key); toast(`In videoteca: ${r.title}`); renderShelf(); refreshStars(); drawSheet(); };
  if ($("shun")) $("shun").onclick = () => { unmark(r.key); toast(`Tolto: ${r.title}`); renderShelf(); renderWish(); closeSheet(); };
  if ($("shgo")) { const go = async () => { const q = $("shq").value.trim(); if (!q) return; $("shres").innerHTML = `<div class="load"><div class="spin"></div></div>`;
      try { const { items } = await api("search", { q }); $("shres").innerHTML = items.length ? `<div class="shlist">${items.slice(0, 8).map((c, i) => `<button data-i="${i}">${cover(c)}<span>${esc(c.t)}<small>${c.media === "movie" ? "Film" : "Serie"}${c.y ? " · " + c.y : ""}</small></span></button>`).join("")}</div>` : `<p class="small">Nessun risultato.</p>`;
        $("shres").onclick = (e) => { const b = e.target.closest("[data-i]"); if (!b) return; const c = items[+b.dataset.i]; const nk = replaceRec(r, c, sheetWish); toast(`Aggiornato: ${c.t}`); openSheet((sheetWish ? wish : marks)[nk], sheetWish); };
      } catch (e) { $("shres").innerHTML = `<p class="small">${esc(errMsg(e))}</p>`; } };
    $("shgo").onclick = go; $("shq").onkeydown = (e) => { if (e.key === "Enter") go(); }; }
}
$("shx").onclick = closeSheet;
$("sheet").addEventListener("click", (e) => { if (e.target.id === "sheet") closeSheet(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("sheet").classList.contains("on")) closeSheet(); });

/* ---------------- quiz ---------------- */
const I = {
  film: `<svg viewBox="0 0 100 100"><rect x="14" y="40" width="72" height="46" rx="6" fill="#1b1d3a"/><path d="M14 30 L84 18 L86 30 L16 42Z" fill="#ffb703"/><path d="M26 28 l8 10 M42 25 l8 10 M58 22 l8 10" stroke="#1b1d3a" stroke-width="5"/><rect x="24" y="54" width="52" height="6" rx="3" fill="#fff" opacity=".5"/><rect x="24" y="66" width="34" height="6" rx="3" fill="#fff" opacity=".5"/></svg>`,
  serie: `<svg viewBox="0 0 100 100"><path d="M40 22 L50 32 L62 16" stroke="#1b1d3a" stroke-width="4" fill="none"/><rect x="12" y="32" width="76" height="52" rx="10" fill="#1b1d3a"/><rect x="20" y="39" width="60" height="38" rx="5" fill="#0a9396"/><g fill="#ffb703"><rect x="26" y="45" width="14" height="26" rx="3"/><rect x="43" y="45" width="14" height="26" rx="3"/><rect x="60" y="45" width="14" height="26" rx="3" opacity=".5"/></g><rect x="30" y="86" width="40" height="6" rx="3" fill="#1b1d3a"/></svg>`,
  pop: `<svg viewBox="0 0 100 100"><circle cx="34" cy="30" r="13" fill="#ffe7b0"/><circle cx="52" cy="22" r="14" fill="#fff4e4"/><circle cx="68" cy="31" r="12" fill="#ffe7b0"/><path d="M22 36 H78 L70 92 H30Z" fill="#fff"/><path d="M28 36 L34 92 H42 L40 36Z M56 36 V92 H64 L68 36Z" fill="#e63946"/></svg>`,
  clock: (p) => { const a = p * 2 * Math.PI, x = 50 + 30 * Math.sin(a), y = 54 - 30 * Math.cos(a); return `<svg viewBox="0 0 100 100"><circle cx="50" cy="54" r="38" fill="#1b1d3a"/><circle cx="50" cy="54" r="30" fill="#fff4e4"/>${p >= 1 ? `<circle cx="50" cy="54" r="30" fill="#ffb703"/>` : `<path d="M50 54 V24 A30 30 0 ${p > 0.5 ? 1 : 0} 1 ${x.toFixed(1)} ${y.toFixed(1)}Z" fill="#ffb703"/>`}<circle cx="50" cy="54" r="4" fill="#1b1d3a"/><rect x="44" y="8" width="12" height="9" rx="3" fill="#1b1d3a"/></svg>`; },
  face: (mouth, extra = "", col = "#ffb703") => `<svg viewBox="0 0 100 100"><circle cx="50" cy="52" r="38" fill="${col}"/><circle cx="50" cy="52" r="38" fill="none" stroke="#1b1d3a" stroke-width="4"/>${extra}${mouth}</svg>`,
  people: (n, kid) => { const P = (x, s, c) => `<circle cx="${x}" cy="${62 - 26 * s}" r="${11 * s}" fill="${c}"/><path d="M${x - 17 * s} 92 Q${x - 17 * s} ${68 - 8 * s} ${x} ${68 - 8 * s} Q${x + 17 * s} ${68 - 8 * s} ${x + 17 * s} 92Z" fill="${c}"/>`;
    const cs = ["#0a9396", "#e63946", "#ffb703"]; let g = "";
    if (kid) g = P(38, 1, "#0a9396") + P(70, 0.65, "#e63946"); else { const xs = n === 1 ? [50] : n === 2 ? [36, 64] : [26, 50, 74]; g = xs.map((x, i) => P(x, n === 3 && i !== 1 ? 0.85 : 1, cs[i])).join(""); }
    return `<svg viewBox="0 0 100 100">${g}</svg>`; },
};
const eyes = `<circle cx="38" cy="44" r="5" fill="#1b1d3a"/><circle cx="62" cy="44" r="5" fill="#1b1d3a"/>`;
const PCOL = { N: "#e50914", D: "#113ccf", P: "#00a8e1", X: "#0064ff" };
const Q = [
  { id: "k", h: "Film o serie?", o: [["movie", "Un film", "Una storia, una sera", I.film], ["tv", "Una serie", "Qualche episodio", I.serie], ["", "Fa lo stesso", "Sorprendimi", I.pop]] },
  { id: "t", h: "Quanto tempo hai?", o: [["1", "Un'oretta", "Film fino a 100 minuti", I.clock(0.25)], ["2", "Un paio d'ore", "Fino a 2 ore e mezza", I.clock(0.6)], ["3", "Tutta la sera", "Anche un film lungo", I.clock(1)]] },
  { id: "m", h: "Come ti senti stasera?", o: [
    ["R", "Voglio ridere", "", I.face(`<path d="M30 58 Q50 84 70 58Z" fill="#1b1d3a"/>`, `<path d="M32 44 q6 -8 12 0 M56 44 q6 -8 12 0" stroke="#1b1d3a" stroke-width="4" fill="none"/>`)],
    ["E", "Emozionarmi", "", I.face(`<path d="M38 68 Q50 60 62 68" stroke="#1b1d3a" stroke-width="4" fill="none"/>`, eyes + `<path d="M64 52 q4 10 0 14 q-4 -4 0 -14Z" fill="#3a86ff"/>`, "#f4a261")],
    ["T", "Tensione", "", I.face(`<ellipse cx="50" cy="70" rx="8" ry="10" fill="#1b1d3a"/>`, `<circle cx="38" cy="44" r="8" fill="#fff"/><circle cx="62" cy="44" r="8" fill="#fff"/>` + eyes, "#e63946")],
    ["V", "Evadere", "", `<svg viewBox="0 0 100 100"><circle cx="50" cy="56" r="26" fill="#3a86ff"/><ellipse cx="50" cy="56" rx="44" ry="10" fill="none" stroke="#ffb703" stroke-width="6"/><path d="M28 50 q10 -10 20 -2 q10 8 22 -4" stroke="#06d6a0" stroke-width="7" fill="none"/><circle cx="20" cy="18" r="3" fill="#ffb703"/><circle cx="82" cy="24" r="4" fill="#ffb703"/></svg>`],
    ["P", "Riflettere", "", `<svg viewBox="0 0 100 100"><circle cx="50" cy="42" r="28" fill="#ffb703"/><path d="M38 64 H62 V78 H38Z" fill="#1b1d3a"/><rect x="40" y="80" width="20" height="6" rx="3" fill="#1b1d3a"/><path d="M42 50 L50 40 L58 50" stroke="#1b1d3a" stroke-width="4" fill="none"/><path d="M50 4 V10 M14 40 H20 M80 40 H86 M24 14 l5 5 M76 14 l-5 5" stroke="#ffb703" stroke-width="5"/></svg>`],
    ["L", "Qualcosa di leggero", "Senza impegno", `<svg viewBox="0 0 100 100"><path d="M24 70 a18 18 0 0 1 6 -34 a22 22 0 0 1 40 0 a16 16 0 0 1 6 34Z" fill="#a9d6ff"/><path d="M24 70 H76" stroke="#3a86ff" stroke-width="4"/><circle cx="42" cy="52" r="3" fill="#1b1d3a"/><circle cx="58" cy="52" r="3" fill="#1b1d3a"/><path d="M44 60 q6 6 12 0" stroke="#1b1d3a" stroke-width="3" fill="none"/></svg>`]] },
  { id: "c", h: "Con chi guardi?", o: [["S", "Da solo", "", I.people(1)], ["C", "In coppia", "", I.people(2)], ["A", "Con amici", "", I.people(3)], ["B", "Con bambini", "", I.people(0, 1)]] },
  { id: "p", h: "Su quali piattaforme?", multi: 1, o: Object.entries(PN).map(([k, v]) => [k, v, "", `<svg viewBox="0 0 100 100"><rect x="10" y="22" width="80" height="56" rx="14" fill="${PCOL[k]}"/><text x="50" y="60" text-anchor="middle" font-family="Fredoka,sans-serif" font-weight="700" font-size="${k === "X" ? 13 : k === "P" ? 13 : k === "D" ? 19 : 21}" ${k === "X" || k === "P" ? 'textLength="66"' : ""} lengthAdjust="spacingAndGlyphs" fill="#fff">${v}</text></svg>`]) },
];
let step = 0, A = {}, recs = [], pool = [];
function openQuiz() { step = 0; A = { p: ls.get("plats", Object.keys(PN)) }; $("quiz").classList.add("on"); document.body.style.overflow = "hidden"; renderQ(); if (location.hash !== "#scegli") history.replaceState(null, "", "#scegli"); }
function closeQuiz() { $("quiz").classList.remove("on"); document.body.style.overflow = ""; if (location.hash === "#scegli") history.replaceState(null, "", location.pathname + location.search); renderShelf(); }
function renderQ() {
  $("qbar").style.width = (step / Q.length) * 100 + "%";
  if (step >= Q.length) { runPick(); return; }
  const q = Q[step];
  $("qbody").innerHTML = `<h2 id="qh">${q.h}</h2><div class="opts">${q.o.map(([v, l, s, svg]) => `<button class="opt" data-v="${v}" aria-pressed="${q.multi ? A.p.includes(v) : A[q.id] === v}">${svg}<span class="ol">${l}${s ? `<small>${s}</small>` : ""}</span></button>`).join("")}</div>` +
    (q.multi ? `<div class="qfoot"><button class="btn" id="qgo">Mostrami 5 titoli</button></div>` : "");
}
$("qbody").addEventListener("click", (e) => {
  const b = e.target.closest(".opt");
  if (b) { const q = Q[step], v = b.dataset.v;
    if (q.multi) { A.p = A.p.includes(v) ? A.p.filter((x) => x !== v) : [...A.p, v]; b.setAttribute("aria-pressed", A.p.includes(v)); $("qgo").disabled = !A.p.length; return; }
    A[q.id] = v; b.setAttribute("aria-pressed", "true"); setTimeout(() => { step++; renderQ(); }, 200); return; }
  if (e.target.id === "qgo") { ls.set("plats", A.p); step++; renderQ(); return; }
  if (e.target.id === "again") { step = 0; renderQ(); return; }
  if (e.target.id === "retry") { runPick(); return; }
  if (e.target.matches(".rc p")) { e.target.classList.toggle("open"); return; }
  const a = e.target.closest("[data-act]");
  if (a) { const r = recs.find((x) => keyOf(x) === a.dataset.k); if (!r) return;
    if (a.dataset.act === "visto" && isWish(r)) delWish(keyOf(r));
    if (a.dataset.act === "visto") { mark(r, "visto"); toast(`${r.t} è nella videoteca`); } else { mark(r, "no"); toast(`Ok, niente ${r.t}`); }
    recs = recs.filter((x) => x !== r);
    const nx = pool.find((x) => !recs.includes(x) && !isOut(x));
    if (nx) { recs.push(nx); enrich([nx]); }
    drawRes(); }
});
$("qx").onclick = closeQuiz;
$("qb").onclick = () => { if (step > 0) { step = Math.min(step, Q.length) - 1; renderQ(); } else closeQuiz(); };
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("quiz").classList.contains("on")) closeQuiz(); });

const join = (a) => (a && a.length ? a.join("|") : undefined);
async function runPick() {
  $("qbar").style.width = "100%";
  $("qbody").innerHTML = `<div class="load"><div class="spin"></div><h2 id="qh">Cerco tra le tue piattaforme…</h2></div>`;
  const medias = A.k ? [A.k] : ["movie", "tv"];
  const genres = {}, without = {}, runtime = {};
  for (const m of medias) {
    genres[m] = A.c === "B" ? join(KIDS[m]) : join(MOOD[A.m]?.[m]);
    if (A.c === "B") without[m] = join(NOKIDS[m]);
    runtime[m] = m === "movie" ? (A.t === "1" ? 100 : A.t === "2" ? 150 : undefined) : (A.t === "1" ? 60 : undefined);
  }
  try {
    const { items } = await api("pick", { media: medias, plats: A.p, genres, without, runtime, pages: 2 });
    const prim = (c) => MOOD[A.m]?.[c.media]?.[0];
    pool = items.filter((c) => !isOut(c)).map((c) => {
      let s = (c.v || 0) * 0.55 + Math.log10(1 + (c.pop || 0)) * 1.2 + Math.random() * 2.2;
      if (A.m && c.g.includes(prim(c))) s += 1.2;
      if (A.c === "B" && A.m && (MOOD[A.m]?.[c.media] || []).some((g) => c.g.includes(g))) s += 1;
      if (A.t === "3" && c.media === "movie") s += 0.3;
      if (isWish(c)) s += 2.5; // dalla wish list: un po' più in alto
      return { ...c, s };
    }).sort((a, b) => b.s - a.s);
    recs = pool.slice(0, 5);
    drawRes(); enrich(recs);
  } catch (e) {
    $("qbody").innerHTML = `<h2 id="qh">Qualcosa non va</h2><p>${esc(errMsg(e))}</p><div class="qfoot"><button class="btn" id="retry">Riprova</button></div>`;
  }
}
async function enrich(list) {
  const need = list.filter((c) => !c.det);
  if (!need.length) return;
  try { const { items } = await api("details", { items: need.map((c) => ({ media: c.media, id: c.id })) });
    for (const d of items) { const c = need.find((x) => x.id === d.id && x.media === d.media); if (c) c.det = d; }
    if ($("quiz").classList.contains("on") && step >= Q.length) drawRes();
  } catch { /* i dettagli sono un di più */ }
}
function whyOf(c) {
  const w = [];
  if (isWish(c)) w.push("è nella tua wish list");
  if (A.m) w.push(MO[A.m]);
  if (A.c) w.push(CO[A.c]);
  const rt = c.det?.runtime;
  if (rt && A.t === "1") w.push(c.media === "tv" ? `episodi da ${rt} min` : `dura ${rt} min`);
  return w;
}
function drawRes() {
  const left = pool.filter((x) => !recs.includes(x) && !isOut(x)).length;
  $("qbody").innerHTML = `<h2 id="qh">${recs.length ? "Ecco i tuoi 5 per stasera" : "Niente da proporre"}</h2>` +
    (recs.length ? `<div class="res">${recs.map((c) => { const d = c.det || {}, plats = (d.plats?.length ? d.plats : c.plats || []).filter((p) => PN[p]), why = whyOf(c), k = keyOf(c);
      return `<article class="rc">${cover(c)}<div class="hd"><h3>${isWish(c) ? `<span class="star" title="Nella tua wish list">★</span> ` : ""}${esc(c.t)}</h3>
      <div class="meta">${plats.map((p) => `<span class="badge p${p}">${PN[p]}</span>`).join("")}<span>${c.y || ""}</span><span>${c.media === "movie" ? `Film${d.runtime ? ` · ${d.runtime} min` : ""}` : `Serie${d.seasons ? ` · ${d.seasons} stag.` : ""}${d.runtime ? ` · ${d.runtime} min a ep.` : ""}`}</span>${d.genres ? `<span>${esc(d.genres.slice(0, 3).join(", "))}</span>` : ""}<span>★ ${(+c.v).toFixed(1)}</span></div></div>
      <div class="bd"><p>${esc(d.ov || c.ov || "Trama non disponibile.")}</p>${why.length ? `<div class="why">Perché ${esc(why.join(", "))}</div>` : ""}
      <div class="acts"><button class="btn sec" data-act="visto" data-k="${esc(k)}">Già visto</button><button class="btn sec" data-act="no" data-k="${esc(k)}">Non mi va</button>${starBtn(k, c.t)}
      ${d.link && /^https:\/\//.test(d.link) ? `<a href="${esc(d.link)}" target="_blank" rel="noopener">Dove vederlo ↗</a>` : ""}</div></div></article>`; }).join("")}</div>`
    : `<p>Con queste risposte non trovo titoli che non hai già visto. Prova a cambiare tipo, tempo o piattaforme.</p>`) +
    `<p class="small">${left} altri titoli in riserva: “Già visto” e “Non mi va” li sostituiscono.</p><div class="qfoot"><button class="btn sec" id="again">Rifai le domande</button></div>`;
}
$("go").onclick = openQuiz;
function showTab(t) {
  const T = { home: "tHome", vid: "tVid", wish: "tWish" }, M = { home: "home", vid: "videoteca", wish: "wish" };
  for (const k in T) { $(M[k]).hidden = k !== t; if (k === t) $(T[k]).setAttribute("aria-current", "page"); else $(T[k]).removeAttribute("aria-current"); }
  if (t === "vid") renderShelf();
  if (t === "wish") renderWish();
}
function route() {
  const h = location.hash;
  if (h === "#scegli") { if (!$("quiz").classList.contains("on")) openQuiz(); return; }
  if ($("quiz").classList.contains("on")) closeQuiz();
  showTab(h === "#videoteca" ? "vid" : h === "#wishlist" ? "wish" : "home");
}
$("tHome").onclick = (e) => { e.preventDefault(); history.replaceState(null, "", location.pathname + location.search); showTab("home"); };
addEventListener("hashchange", route);

/* ---------------- avvio ---------------- */
function showLogin() { $("login").classList.add("on"); $("app").classList.add("off"); $("quiz").classList.remove("on"); }
function showApp() {
  $("login").classList.remove("on"); $("app").classList.remove("off");
  $("who").textContent = session?.email || "";
  renderShelf(); renderWish(); route(); pull(); loadPopular(true);
}
$("lf").onsubmit = async (e) => {
  e.preventDefault(); $("lerr").textContent = "";
  try { await authCall("password", { email: $("le").value.trim(), password: $("lp").value }); showApp(); }
  catch (err) { $("lerr").textContent = /invalid/i.test(err.message) ? "Email o password non corrette" : errMsg(err); }
};
$("out").onclick = () => { marks = {}; wish = {}; queue = []; saveLocal(); signOut(); };
if (session) showApp(); else showLogin();
}
