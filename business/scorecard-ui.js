// /business/scorecard-ui.js — draws a company's booth scorecard (lib/scorecard.js) and makes it tappable (Dec 6 2026).
// Used by /business/scan/ (the real card after a scan) and /business/scorecard/ (the editor's live preview).
// mountCard(root, def, answers, { onChange(patch), ink: {fieldId: strokes} }) → { set(answers), setInk(id, strokes) }
// Every tap calls onChange({fieldId: value | null}) right away (typing waits until you pause). Tapping a picked answer clears it.
import { SCALES } from "../lib/scorecard.js";
import * as ink from "./ink.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const tone = (s) => s >= 0.67 ? "good" : s >= 0.34 ? "mid" : "bad";
const THUMB = (down) => `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${down ? 'style="transform:rotate(180deg)"' : ""}><path d="M7 10v11H4V10z"/><path d="M7 10l4-7c1.7 0 2.7 1.2 2.4 2.8L13 9h6a2 2 0 0 1 2 2.3l-1.3 7.5A2.5 2.5 0 0 1 17.2 21H7"/></svg>`;

/** One scale control: stars, number row, or word pills. `cur` = picked key. data-q / data-row / data-v carry the tap. */
function scaleHtml(scaleKey, cur, q, row, small) {
  const sc = SCALES[scaleKey], d = `data-q="${esc(q)}"${row ? ` data-row="${esc(row)}"` : ""}`;
  if (sc.kind === "stars") {
    const n = cur ? +cur : 0;
    return `<div class="sstars${small ? " sm" : ""}" role="group">${sc.opts.map(([k]) => `<button type="button" ${d} data-v="${k}" aria-pressed="${+k <= n}" aria-label="${k} of 5">★</button>`).join("")}</div>`;
  }
  if (sc.kind === "num") return `<div class="snums${small ? " sm" : ""}${sc.opts.length > 5 ? " ten" : ""}" role="group">${sc.opts.map(([k]) => `<button type="button" ${d} data-v="${k}" aria-pressed="${cur === k}">${k}</button>`).join("")}</div>`;
  return `<div class="spills${small ? " sm" : ""}" role="group">${sc.opts.map(([k, label, s]) => `<button type="button" class="spill t-${tone(s)}${sc.kind === "light" ? " light" : ""}" ${d} data-v="${k}" aria-pressed="${cur === k}">${
    sc.kind === "light" ? `<i class="dot l-${k}"></i>` : sc.kind === "thumbs" ? THUMB(k === "down") : ""}${esc(label)}</button>`).join("")}</div>`;
}

export function fieldHtml(f, ans) {
  const v = ans ? ans[f.id] : undefined, q = f.id;
  const head = `<div class="sql">${esc(f.label)}${f.overall ? `<span class="sov" title="Sorts and filters your leads">Overall</span>` : ""}</div>${f.help ? `<div class="sqh">${esc(f.help)}</div>` : ""}`;
  let body = "";
  switch (f.type) {
    case "rating": body = scaleHtml(f.scale, v, q); break;
    case "grid": body = `<div class="sgrid">${f.rows.map((r) => `<div class="sgr"><span>${esc(r.label)}</span>${scaleHtml(f.scale, v && v[r.id], q, r.id, true)}</div>`).join("")}</div>`; break;
    case "choice": case "next": body = `<div class="spills">${f.options.map((o) => `<button type="button" class="spill${f.type === "next" ? " t-" + (o.stage === "pass" ? "bad" : o.stage === "new" ? "mid" : "good") : ""}" data-q="${q}" data-v="${esc(o.id)}" aria-pressed="${v === o.id}">${esc(o.label)}</button>`).join("")}</div>`; break;
    case "rank": { const cur = Array.isArray(v) ? v : [];   // Dec 9: tap in order of preference; tap again to take it out
      body = `<div class="sranks">${f.options.map((o) => { const n = cur.indexOf(o.id) + 1; return `<button type="button" data-q="${q}" data-v="${esc(o.id)}" data-rank aria-pressed="${n > 0}" aria-label="${esc(o.label)}${n ? ", choice " + n : ""}"><i aria-hidden="true">${n || ""}</i>${esc(o.label)}</button>`; }).join("")}</div>${cur.length ? "" : `<div class="sqh" style="margin:6px 0 0">Tap their first choice first.</div>`}`; break; }
    case "tags": body = `<div class="stags">${f.options.map((o) => `<button type="button" data-q="${q}" data-v="${esc(o.id)}" data-multi aria-pressed="${Array.isArray(v) && v.includes(o.id)}">${esc(o.label)}</button>`).join("")}</div>`; break;
    case "check": body = `<div class="schecks">${f.options.map((o) => `<button type="button" data-q="${q}" data-v="${esc(o.id)}" data-multi aria-pressed="${Array.isArray(v) && v.includes(o.id)}"><i aria-hidden="true"></i>${esc(o.label)}</button>`).join("")}</div>`; break;
    case "yesno": body = `<div class="spills"><button type="button" class="spill t-good" data-q="${q}" data-v="yes" aria-pressed="${v === "yes"}">Yes</button><button type="button" class="spill t-bad" data-q="${q}" data-v="no" aria-pressed="${v === "no"}">No</button></div>`; break;
    case "number": body = `<input class="snum" type="text" inputmode="decimal" data-q="${q}" data-type="number" value="${v == null ? "" : esc(v)}" placeholder="${esc(f.placeholder || "")}" aria-label="${esc(f.label)}">`; break;
    case "text": body = `<input type="text" maxlength="200" data-q="${q}" data-type="text" value="${esc(v || "")}" placeholder="${esc(f.placeholder || "")}" aria-label="${esc(f.label)}">`; break;
    case "note": body = `<textarea maxlength="2000" data-q="${q}" data-type="note" placeholder="${esc(f.placeholder || "What stood out?")}" aria-label="${esc(f.label)}">${esc(v || "")}</textarea>`; break;
    case "ink": body = `<div class="sink s-${f.size || "m"}" data-inkbox="${q}"><canvas aria-label="${esc(f.label)}: write here"></canvas><button type="button" class="sinkclr" data-inkclear="${q}">Clear</button></div>`; break;
  }
  return `<div class="sq" data-f="${esc(f.id)}">${head}${body}</div>`;
}

export function mountCard(root, def, answers, opts = {}) {
  let A = { ...(answers || {}) };
  const fields = def.fields || [];
  root.classList.add("scard");
  root.innerHTML = fields.length ? fields.map((f) => fieldHtml(f, A)).join("") : `<p class="sempty">No questions yet. Add one from the list.</p>`;
  const byId = new Map(fields.map((f) => [f.id, f]));
  const send = (patch) => { if (opts.onChange) opts.onChange(patch); };
  const repaint = (id) => { const f = byId.get(id), el = root.querySelector(`.sq[data-f="${globalThis.CSS.escape(id)}"]`); if (!f || !el || f.type === "ink") return;
    const fresh = document.createElement("div"); fresh.innerHTML = fieldHtml(f, A); el.replaceWith(fresh.firstChild); wireInputs(); };
  root.onclick = (e) => {
    const b = e.target.closest("button[data-q]"); if (!b || !root.contains(b)) return;
    const f = byId.get(b.dataset.q); if (!f) return;
    const v = b.dataset.v;
    if (f.type === "grid") { const cur = { ...(A[f.id] || {}) }; if (cur[b.dataset.row] === v) delete cur[b.dataset.row]; else cur[b.dataset.row] = v;
      A[f.id] = Object.keys(cur).length ? cur : undefined; send({ [f.id]: A[f.id] || null }); }
    else if (b.hasAttribute("data-rank")) { const cur = [...(A[f.id] || [])], k = cur.indexOf(v); if (k >= 0) cur.splice(k, 1); else cur.push(v); A[f.id] = cur.length ? cur : undefined; send({ [f.id]: A[f.id] || null }); }
    else if (b.hasAttribute("data-multi")) { const cur = new Set(A[f.id] || []); cur.has(v) ? cur.delete(v) : cur.add(v); A[f.id] = cur.size ? [...cur] : undefined; send({ [f.id]: A[f.id] || null }); }
    else { A[f.id] = A[f.id] === v ? undefined : v; send({ [f.id]: A[f.id] || null }); }
    if (A[f.id] === undefined) delete A[f.id];
    repaint(f.id);
  };
  const timers = {};
  function wireInputs() {
    root.querySelectorAll("input[data-q],textarea[data-q]").forEach((el) => {
      if (el._w) return; el._w = 1;
      const id = el.dataset.q, push = () => { clearTimeout(timers[id]); const raw = el.value.trim();
        let val = raw; if (el.dataset.type === "number") { const n = Number(raw.replace(/,/g, ".")); val = raw === "" ? null : Number.isFinite(n) ? n : undefined; if (val === undefined) return; }
        if ((A[id] ?? "") === (val ?? "")) return; if (val === null || val === "") delete A[id]; else A[id] = val; send({ [id]: val === "" ? null : val }); };
      el.addEventListener("input", () => { clearTimeout(timers[id]); timers[id] = setTimeout(push, 700); });
      el.addEventListener("blur", push);
    });
  }
  wireInputs();
  // handwriting boxes
  const surfaces = {};
  root.querySelectorAll("[data-inkbox]").forEach((box) => {
    const id = box.dataset.inkbox, cv = box.querySelector("canvas");
    const size = () => { const dpr = Math.min(2, window.devicePixelRatio || 1); const w = Math.round(box.clientWidth * dpr), h = Math.round(box.clientHeight * dpr); if (w && (cv.width !== w || cv.height !== h)) { cv.width = w; cv.height = h; surfaces[id] && surfaces[id].paint(); } };
    size();
    surfaces[id] = ink.surface(cv, { strokes: (opts.ink && opts.ink[id]) || [], onChange: (st) => { if (st.length) A[id] = { p: st }; else delete A[id]; send({ [id]: st.length ? { p: st } : null }); } });
    if (window.ResizeObserver) new ResizeObserver(size).observe(box);
  });
  root.querySelectorAll("[data-inkclear]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); const s = surfaces[b.dataset.inkclear]; if (s) s.clear(); });
  return {
    set(next) { A = { ...(next || {}) }; for (const f of fields) repaint(f.id); },
    setInk(id, strokes) { if (surfaces[id]) surfaces[id].set(strokes || []); },
    answers: () => A,
  };
}

export const CSS = `
.scard{display:grid;gap:16px}
.scard .sempty{color:#55627A;margin:0}
.sq .sql{font-weight:650;font-size:15px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px}
.sq .sqh{color:#55627A;font-size:13px;margin:-3px 0 7px}
.sov{font-size:11.5px;font-weight:600;background:#F2FADF;color:#3A5A00;border-radius:999px;padding:1px 8px}
.sstars{display:grid;grid-template-columns:repeat(5,minmax(0,48px));gap:6px}
.sstars button{font:inherit;font-size:24px;line-height:1;width:100%;height:auto;aspect-ratio:1;min-height:40px;border-radius:10px;border:1px solid #DCE2EC;background:#fff;cursor:pointer;color:#C4CCDA;padding:0}
.sstars button[aria-pressed=true]{color:#4A7000;border-color:#4A7000;background:#F2FADF}
.sstars.sm{grid-template-columns:repeat(5,minmax(0,36px))}.sstars.sm button{min-height:32px;font-size:18px;border-radius:8px}
.snums{display:flex;gap:6px;flex-wrap:wrap}
.snums button{font:inherit;font-weight:650;font-size:16px;font-variant-numeric:tabular-nums;width:48px;height:48px;border-radius:10px;border:1px solid #DCE2EC;background:#fff;color:#060A2C;cursor:pointer;padding:0}
.snums.ten button{width:42px;height:44px}
.snums.sm button{width:36px;height:36px;font-size:14px;border-radius:8px}
.snums button[aria-pressed=true]{background:#060A2C;color:#fff;border-color:#060A2C}
.spills{display:flex;gap:6px;flex-wrap:wrap}
.spill{font:inherit;font-size:15px;font-weight:600;min-height:46px;padding:8px 16px;border-radius:999px;border:1px solid #DCE2EC;background:#fff;color:#060A2C;cursor:pointer;display:inline-flex;align-items:center;gap:7px}
.spills.sm .spill{min-height:36px;padding:5px 12px;font-size:13.5px}
.spill[aria-pressed=true]{background:#060A2C;border-color:#060A2C;color:#fff}
.spill.t-good[aria-pressed=true]{background:#4A7000;border-color:#4A7000}
.spill.t-mid[aria-pressed=true]{background:#8A5A00;border-color:#8A5A00}
.spill.t-bad[aria-pressed=true]{background:#A3261A;border-color:#A3261A}
.spill .dot{width:12px;height:12px;border-radius:50%;display:inline-block}
.dot.l-g{background:#3F8F2A}.dot.l-y{background:#E0A800}.dot.l-r{background:#D92D20}
.spill[aria-pressed=true] .dot{outline:2px solid #fff}
.stags{display:flex;gap:6px;flex-wrap:wrap}
.stags button{font:inherit;font-size:14px;border:1px solid #DCE2EC;background:#fff;color:#060A2C;border-radius:999px;padding:8px 14px;cursor:pointer;min-height:40px}
.stags button[aria-pressed=true]{background:#F2FADF;border-color:#4A7000;color:#3A5A00;font-weight:600}
.sranks{display:flex;gap:6px;flex-wrap:wrap}
.sranks button{font:inherit;font-size:14.5px;display:inline-flex;align-items:center;gap:8px;border:1px solid #DCE2EC;background:#fff;color:#060A2C;border-radius:999px;padding:6px 14px 6px 6px;cursor:pointer;min-height:44px}
.sranks button i{width:28px;height:28px;border-radius:50%;border:2px dashed #B9C3D3;display:inline-grid;place-items:center;font-style:normal;font-weight:700;font-variant-numeric:tabular-nums;flex:none}
.sranks button[aria-pressed=true]{border-color:#060A2C;font-weight:600}
.sranks button[aria-pressed=true] i{background:#060A2C;border:2px solid #060A2C;color:#B0F701}
.schecks{display:grid;gap:6px}
.schecks button{font:inherit;font-size:14.5px;text-align:left;display:flex;align-items:center;gap:10px;border:1px solid #DCE2EC;background:#fff;color:#060A2C;border-radius:10px;padding:10px 12px;cursor:pointer;min-height:44px}
.schecks button i{width:22px;height:22px;border-radius:6px;border:2px solid #B9C3D3;flex:none;display:inline-grid;place-items:center}
.schecks button[aria-pressed=true]{border-color:#4A7000;background:#F2FADF}
.schecks button[aria-pressed=true] i{background:#4A7000;border-color:#4A7000}
.schecks button[aria-pressed=true] i::after{content:"";width:6px;height:11px;border:solid #fff;border-width:0 2.5px 2.5px 0;transform:translateY(-1px) rotate(45deg)}
.sgrid{display:grid;gap:8px}
.sgr{display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap;justify-content:space-between;padding:6px 0;border-top:1px solid #EEF1F6}
.sgr:first-child{border-top:0}.sgr>span{font-size:14.5px;min-width:0;flex:1 1 140px}
.scard input,.scard textarea{width:100%;font:inherit;font-size:16px;padding:10px 12px;border:1px solid #DCE2EC;border-radius:10px;background:#fff;color:#060A2C}
.scard input.snum{max-width:140px;font-variant-numeric:tabular-nums}
.scard textarea{min-height:110px;resize:vertical}
.sink{position:relative;border:1px solid #DCE2EC;border-radius:10px;background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='32'%3E%3Cpath d='M0 31.5h8' stroke='%23E4E9F1'/%3E%3C/svg%3E");overflow:hidden}
.sink.s-s{height:130px}.sink.s-m{height:220px}.sink.s-l{height:340px}
.sink canvas{position:absolute;inset:0;width:100%;height:100%}
.sinkclr{position:absolute;right:8px;top:8px;font:inherit;font-size:12.5px;font-weight:600;border:1px solid #DCE2EC;background:#fff;color:#55627A;border-radius:999px;padding:3px 10px;cursor:pointer}
`;
