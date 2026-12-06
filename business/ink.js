// /business/ink.js — writing on the resume, the back of the page and handwriting boxes (Dec 6 2026, Maddox: "they should be able
// to use a stylus pen to write on it … almost like a Notability thing … just as good as grabbing the paper").
//
// How it behaves (the Notability / GoodNotes conventions recruiters with an iPad already know):
//   • An Apple Pencil (or any stylus: pointerType "pen") always writes, and with a pencil in use your finger and palm only
//     scroll and zoom (palm rejection). Its pressure makes the line thinner or thicker.
//   • Without a pencil, "Finger writes" switches the finger to writing (and off again to scroll).
//   • A mouse always writes (laptops).
//   • Pen, highlighter and a stroke eraser; 4 colors, 3 sizes; undo / redo across every page and box on the screen.
// Strokes are stored box-relative (0–1) as {c, w, h?, p:[[x,y] | [x,y,pressure]]}: the same shape lib/scorecard.js cleans.
export const COLORS = [["#060A2C", "Black"], ["#1E3A8A", "Blue"], ["#D92D20", "Red"], ["#4A7000", "Green"]];
export const SIZES = [["fine", 1, "Fine"], ["med", 2, "Medium"], ["bold", 4, "Bold"]];
export const HL = "#F5C400";
export const state = { tool: "pen", color: "#1E3A8A", size: 2, finger: false, penSeen: false };
const subs = new Set();
export const onState = (fn) => { subs.add(fn); return () => subs.delete(fn); };
const emit = () => subs.forEach((f) => { try { f(state); } catch {} });
export function set(patch) { Object.assign(state, patch); try { localStorage.setItem("btp_ink", JSON.stringify({ tool: state.tool === "erase" ? "pen" : state.tool, color: state.color, size: state.size })); } catch {} document.querySelectorAll("canvas.inkc").forEach((c) => c.classList.toggle("fingerdraw", state.finger && !state.penSeen)); emit(); }
try { const k = JSON.parse(localStorage.getItem("btp_ink") || "null"); if (k) { if (COLORS.some((c) => c[0] === k.color)) state.color = k.color; if (SIZES.some((z) => z[1] === k.size)) state.size = k.size; if (k.tool === "hl") state.tool = "hl"; } } catch {}

// ── one undo / redo history for everything on the screen ──
const undos = [], redos = [];
export const canUndo = () => undos.length > 0, canRedo = () => redos.length > 0;
export function undo() { const h = undos.pop(); if (!h) return; h.s.set(h.before); redos.push(h); h.s.changed(); emit(); }
export function redo() { const h = redos.pop(); if (!h) return; h.s.set(h.after); undos.push(h); h.s.changed(); emit(); }
export function clearHistory() { undos.length = 0; redos.length = 0; emit(); }
function record(s, before, after) { undos.push({ s, before, after }); if (undos.length > 200) undos.shift(); redos.length = 0; emit(); }

// ── drawing ──
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const widthOf = (st, W, pr) => {
  const base = (st.h ? 16 : st.w) * W / 600;
  return pr == null || st.h ? base : base * (0.45 + Math.min(1, pr) * 1.1);
};
function begin(x, st) {
  x.save(); x.lineCap = "round"; x.lineJoin = "round"; x.strokeStyle = st.h ? HL : st.c; x.fillStyle = st.h ? HL : st.c;
  if (st.h) { x.globalAlpha = 0.35; x.globalCompositeOperation = "multiply"; }
}
/** Draw one stroke: smoothed through midpoints; with pressure, each piece gets its own width. */
export function drawStroke(x, st, W, H) {
  const P = st.p.map((q) => [q[0] * W, q[1] * H, q[2]]); if (!P.length) return;
  begin(x, st);
  if (P.length === 1) { x.beginPath(); x.arc(P[0][0], P[0][1], widthOf(st, W, P[0][2]) / 2, 0, Math.PI * 2); x.fill(); x.restore(); return; }
  if (P[0][2] == null || st.h) {
    x.lineWidth = widthOf(st, W); x.beginPath(); x.moveTo(P[0][0], P[0][1]);
    for (let i = 1; i < P.length - 1; i++) { const m = mid(P[i], P[i + 1]); x.quadraticCurveTo(P[i][0], P[i][1], m[0], m[1]); }
    x.lineTo(P[P.length - 1][0], P[P.length - 1][1]); x.stroke();
  } else {
    let from = P[0];
    for (let i = 1; i < P.length; i++) {
      const to = i < P.length - 1 ? mid(P[i], P[i + 1]) : P[i];
      x.lineWidth = widthOf(st, W, (P[i - 1][2] + P[i][2]) / 2); x.beginPath(); x.moveTo(from[0], from[1]); x.quadraticCurveTo(P[i][0], P[i][1], to[0], to[1]); x.stroke();
      from = to;
    }
  }
  x.restore();
}
export function drawAll(x, strokes, W, H) { for (const st of strokes || []) drawStroke(x, st, W, H); }

// iOS: a stylus touch must not scroll the page (a finger still does). Pointer events still arrive.
function stylusNoScroll(el) {
  const stop = (e) => { for (const tch of e.changedTouches || []) if (tch.touchType === "stylus") { e.preventDefault(); return; } };
  el.addEventListener("touchstart", stop, { passive: false }); el.addEventListener("touchmove", stop, { passive: false });
}

/** Make a canvas writable. opts: { strokes, onChange(strokes) }. The caller sizes the canvas (pixels) and its CSS box.
 *  Returns { set(strokes), get(), paint(), changed() }. */
export function surface(cv, opts = {}) {
  let strokes = (opts.strokes || []).slice(), cur = null, erasing = null, snap = null, pid = null;
  cv.classList.add("inkc"); cv.classList.toggle("fingerdraw", state.finger && !state.penSeen);
  const x = cv.getContext("2d");
  const s = {
    get: () => strokes,
    set(list) { strokes = (list || []).slice(); s.paint(); },
    paint() { x.clearRect(0, 0, cv.width, cv.height); drawAll(x, strokes, cv.width, cv.height); },
    changed() { if (opts.onChange) opts.onChange(strokes); },
    clear() { if (!strokes.length) return; const before = strokes.slice(); strokes = []; s.paint(); record(s, before, []); s.changed(); },
  };
  const writes = (e) => e.pointerType === "pen" || e.pointerType === "mouse" || (e.pointerType === "touch" && state.finger && !state.penSeen);
  const at = (e, r) => [Math.round(((e.clientX - r.left) / r.width) * 1e4) / 1e4, Math.round(((e.clientY - r.top) / r.height) * 1e4) / 1e4,
    ...(e.pointerType === "pen" && e.pressure > 0 ? [Math.round(e.pressure * 100) / 100] : [])];
  function eraseAt(q, r) {
    const R = 12, before = strokes.length;
    strokes = strokes.filter((st) => !st.p.some((p) => Math.hypot((p[0] - q[0]) * r.width, (p[1] - q[1]) * r.height) < R + st.w));
    if (strokes.length !== before) s.paint();
  }
  cv.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "pen" && !state.penSeen) { state.penSeen = true; set({}); }
    if (!writes(e) || (e.pointerType === "mouse" && e.button !== 0) || pid !== null) return;
    e.preventDefault(); pid = e.pointerId; try { cv.setPointerCapture(e.pointerId); } catch {}
    const r = cv.getBoundingClientRect();
    if (state.tool === "erase") { erasing = { before: strokes.slice() }; eraseAt(at(e, r), r); return; }
    cur = { c: state.color, w: state.size, ...(state.tool === "hl" ? { h: true } : {}), p: [at(e, r)] };
    if (cur.h) { snap = document.createElement("canvas"); snap.width = cv.width; snap.height = cv.height; snap.getContext("2d").drawImage(cv, 0, 0); }
    else drawStroke(x, cur, cv.width, cv.height);
  });
  cv.addEventListener("pointermove", (e) => {
    if (e.pointerId !== pid) return;
    e.preventDefault();
    const r = cv.getBoundingClientRect(), evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || []; if (!evs.length) evs.push(e);
    if (erasing) { for (const ev of evs) eraseAt(at(ev, r), r); return; }
    if (!cur) return;
    for (const ev of evs) {
      const q = at(ev, r), l = cur.p[cur.p.length - 1];
      if (Math.hypot((q[0] - l[0]) * r.width, (q[1] - l[1]) * r.height) < 0.75 || cur.p.length >= 2000) continue;
      cur.p.push(q);
      if (!cur.h) {   // draw just the new piece: last midpoint → new midpoint, bent through the last point
        const n = cur.p.length, W = cv.width, H = cv.height, P = cur.p.slice(Math.max(0, n - 3)).map((p) => [p[0] * W, p[1] * H, p[2]]);
        const a = P.length === 3 ? mid(P[0], P[1]) : P[0], c = P[P.length - 2], b = mid(P[P.length - 2], P[P.length - 1]);
        begin(x, cur); x.lineWidth = widthOf(cur, W, c[2] == null ? null : (c[2] + P[P.length - 1][2]) / 2);
        x.beginPath(); x.moveTo(a[0], a[1]); x.quadraticCurveTo(c[0], c[1], b[0], b[1]); x.stroke(); x.restore();
      }
    }
    if (cur.h) { x.clearRect(0, 0, cv.width, cv.height); x.drawImage(snap, 0, 0); drawStroke(x, cur, cv.width, cv.height); }
  });
  const end = (e) => {
    if (e.pointerId !== pid) return; pid = null;
    if (erasing) { const before = erasing.before; erasing = null; if (before.length !== strokes.length) { record(s, before, strokes.slice()); s.changed(); } return; }
    if (!cur) return;
    const before = strokes.slice(); strokes = [...strokes, cur]; cur = null; snap = null; s.paint();
    record(s, before, strokes.slice()); s.changed();
  };
  cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
  stylusNoScroll(cv);
  s.paint();
  return s;
}

/** The toolbar: pen colors, sizes, highlighter, eraser, undo/redo, finger switch. Returns HTML; wireBar(root) makes it work. */
const PEN = `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/></svg>`;
const HLI = `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 15l-3 3h5l1-1"/><path d="M9 15l7-11 4 3-7 11z"/><path d="M4 21h16"/></svg>`;
const ERI = `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 20h12"/><path d="M4.5 15.5l9-9a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L11 19H8z"/><path d="M9 11l5 5"/></svg>`;
const UNI = `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>`;
const REI = `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/></svg>`;
export function barHtml() {
  return `<div class="inkbar" role="toolbar" aria-label="Writing tools">
    <div class="ig"><button type="button" class="it" data-ink-tool="pen" aria-label="Pen">${PEN}</button><button type="button" class="it" data-ink-tool="hl" aria-label="Highlighter">${HLI}</button><button type="button" class="it" data-ink-tool="erase" aria-label="Eraser">${ERI}</button></div>
    <div class="ig">${COLORS.map(([c, n]) => `<button type="button" class="isw" data-ink-color="${c}" aria-label="${n}" style="--c:${c}"></button>`).join("")}</div>
    <div class="ig">${SIZES.map(([k, w, n]) => `<button type="button" class="isz" data-ink-size="${w}" aria-label="${n} line"><i style="width:${4 + w * 3}px;height:${4 + w * 3}px"></i></button>`).join("")}</div>
    <div class="ig"><button type="button" class="it" data-ink-undo aria-label="Undo">${UNI}</button><button type="button" class="it" data-ink-redo aria-label="Redo">${REI}</button></div>
    <button type="button" class="ifinger" data-ink-finger></button>
  </div>`;
}
export function wireBar(root) {
  const paint = () => {
    root.querySelectorAll("[data-ink-tool]").forEach((b) => b.setAttribute("aria-pressed", String(state.tool === b.dataset.inkTool)));
    root.querySelectorAll("[data-ink-color]").forEach((b) => b.setAttribute("aria-pressed", String(state.tool !== "erase" && state.color === b.dataset.inkColor)));
    root.querySelectorAll("[data-ink-size]").forEach((b) => b.setAttribute("aria-pressed", String(state.size === +b.dataset.inkSize)));
    root.querySelectorAll("[data-ink-undo]").forEach((b) => b.disabled = !canUndo());
    root.querySelectorAll("[data-ink-redo]").forEach((b) => b.disabled = !canRedo());
    root.querySelectorAll("[data-ink-finger]").forEach((b) => {
      b.hidden = !matchMedia("(pointer:coarse)").matches && !state.penSeen;
      b.textContent = state.penSeen ? "Pencil writes · finger scrolls" : state.finger ? "Finger writes · tap to scroll" : "Finger scrolls · tap to write";
      b.setAttribute("aria-pressed", String(state.finger && !state.penSeen)); b.disabled = state.penSeen;
    });
  };
  root.querySelectorAll("[data-ink-tool]").forEach((b) => b.onclick = () => set({ tool: b.dataset.inkTool }));
  root.querySelectorAll("[data-ink-color]").forEach((b) => b.onclick = () => set({ color: b.dataset.inkColor, tool: state.tool === "erase" ? "pen" : state.tool }));
  root.querySelectorAll("[data-ink-size]").forEach((b) => b.onclick = () => set({ size: +b.dataset.inkSize, tool: state.tool === "erase" ? "pen" : state.tool }));
  root.querySelectorAll("[data-ink-undo]").forEach((b) => b.onclick = undo);
  root.querySelectorAll("[data-ink-redo]").forEach((b) => b.onclick = redo);
  root.querySelectorAll("[data-ink-finger]").forEach((b) => b.onclick = () => set({ finger: !state.finger }));
  paint(); return onState(paint);
}
/** Shared CSS for the toolbar and writable canvases (pages add it once). */
export const CSS = `
canvas.inkc{touch-action:pan-x pan-y pinch-zoom;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;cursor:crosshair}
canvas.inkc.fingerdraw{touch-action:none}
.inkbar{display:flex;gap:6px 10px;align-items:center;flex-wrap:wrap}
.inkbar .ig{display:flex;gap:4px;align-items:center;background:#F1F4F9;border-radius:999px;padding:3px}
.inkbar .it,.inkbar .isz{width:36px;height:36px;border-radius:999px;border:0;background:transparent;color:#060A2C;display:inline-grid;place-items:center;cursor:pointer;padding:0}
.inkbar .it[aria-pressed=true]{background:#060A2C;color:#fff}
.inkbar .it[disabled]{opacity:.35;cursor:default}
.inkbar .isz i{display:block;border-radius:50%;background:#060A2C}
.inkbar .isz[aria-pressed=true]{background:#fff;box-shadow:inset 0 0 0 2px #060A2C}
.inkbar .isw{width:28px;height:28px;border-radius:50%;border:3px solid #F1F4F9;background:var(--c);cursor:pointer;padding:0;margin:0 2px}
.inkbar .isw[aria-pressed=true]{outline:2px solid #060A2C;outline-offset:1px}
.inkbar .ifinger{font:inherit;font-size:13px;font-weight:600;border:1px solid #DCE2EC;background:#fff;color:#060A2C;border-radius:999px;padding:7px 12px;cursor:pointer;min-height:36px}
.inkbar .ifinger[aria-pressed=true]{background:#B0F701;border-color:#B0F701}
.inkbar .ifinger[disabled]{cursor:default;opacity:1;background:#F2FADF;border-color:#DDF3A8;color:#3A5A00}
`;
