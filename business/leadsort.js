// business/leadsort.js — sort Fair leads by several things at once (Dec 10 2026, HITT: "sort by graduation date, major,
// related construction experience, location … stars on our three scales"; Adam: "sort by several things at once … click a
// column head to sort"). Browser module for /business/leads/ (and tests). Builds on what Maddox's Dec 9 leads already carry:
// gradYear, major, prefs (the "Rank in order" picks), xp/relevant/relMo/kw (lib/leads.js xpView), answers (scorecard).
import { SCALES } from "../lib/scorecard.js";

export const STAGE_ORDER = ["new", "contacted", "interview", "offer", "hired", "pass"];
const yearOf = (l) => +(l.gradYear || (String(l.grad || "").match(/\b20\d\d\b/) || [])[0] || 0) || null;
const score = (scale, v) => { const s = SCALES[scale]; const o = s && s.opts.find((x) => x[0] === String(v)); return o ? o[2] : null; };
const kwTotal = (l) => (l.kw || []).reduce((n, [, c]) => n + c, 0);

/** Every way this company's leads can be sorted. card = its scorecard, rank = {label, options} (rankOf). Each key:
 *  { k, label, dir (1 = small first), get(l) → number|string|null, short (column header), up/down words }. */
export function sortKeys(card, rank) {
  const K = [
    { k: "met", label: "Date met", dir: -1, get: (l) => Date.parse(l.at) || null, up: "oldest first", down: "newest first" },
    { k: "name", label: "Name", dir: 1, get: (l) => String(l.name || "").toLowerCase() || null, up: "A to Z", down: "Z to A" },
    { k: "year", label: "Graduation", dir: 1, get: yearOf, up: "soonest first", down: "latest first" },
    { k: "major", label: "Major", dir: 1, get: (l) => String(l.major || "").toLowerCase() || null, up: "A to Z", down: "Z to A" },
    { k: "xp", label: "Relevant experience", dir: -1, get: (l) => (l.relMo || 0) * 100 + (l.relevant || 0) || (l.relevant ? 1 : null), up: "least first", down: "most months first" },
    { k: "kw", label: "Keywords", dir: -1, get: (l) => kwTotal(l) || null, up: "fewest first", down: "most first" },
  ];
  const ov = card && (card.fields || []).find((f) => f.type === "rating" && f.overall);
  K.push({ k: "rating", label: ov && ov.scale !== "stars5" ? ov.label || "Overall" : "Rating", dir: -1,
    get: (l) => ov && ov.scale !== "stars5" ? score(ov.scale, l.answers && l.answers[ov.id]) : (l.rating || null), up: "lowest first", down: "highest first" });
  for (const f of (card && card.fields) || []) {
    if (f.type === "rating" && !f.overall) K.push({ k: "f:" + f.id, label: f.label, dir: -1, get: (l) => score(f.scale, l.answers && l.answers[f.id]), up: "lowest first", down: "highest first" });
    if (f.type === "grid") for (const r of f.rows || []) K.push({ k: `g:${f.id}:${r.id}`, label: r.label, dir: -1, get: (l) => { const v = l.answers && l.answers[f.id]; return v && typeof v === "object" ? score(f.scale, v[r.id]) : null; }, up: "lowest first", down: "highest first" });
  }
  if (rank && rank.options) for (const o of rank.options) K.push({ k: "o:" + o, label: `Ranked ${o}`, dir: 1, office: o,
    get: (l) => { const i = (l.prefs || []).indexOf(o); return i < 0 ? null : i + 1; }, up: "1st choice first", down: "last choice first" });
  K.push({ k: "stage", label: "Stage", dir: 1, get: (l) => STAGE_ORDER.indexOf(l.stage || "new"), up: "New first", down: "Hired first" });
  return K;
}

/** chain = [{k, d}] (d: 1 | -1); keys from sortKeys. Missing values always go last. Ties keep the list's order (newest met). */
export function sortLeads(leads, chain, keys) {
  const byK = new Map(keys.map((x) => [x.k, x])), C = (chain || []).map((c) => ({ ...c, key: byK.get(c.k) })).filter((c) => c.key);
  if (!C.length) return leads.slice();
  return leads.map((l, i) => ({ l, i, v: C.map((c) => c.key.get(l)) })).sort((a, b) => {
    for (let j = 0; j < C.length; j++) {
      const x = a.v[j], y = b.v[j];
      if (x == null && y == null) continue; if (x == null) return 1; if (y == null) return -1;
      const r = typeof x === "string" ? x.localeCompare(y) : x - y; if (r) return r * C[j].d;
    }
    return a.i - b.i;
  }).map((z) => z.l);
}

/** A click on a column head: that key goes first (or flips if it already is); the others stay behind it, 3 kept. */
export function clickSort(chain, k, keys) {
  const key = keys.find((x) => x.k === k); if (!key) return chain;
  const cur = (chain || [])[0];
  if (cur && cur.k === k) return [{ k, d: -cur.d }, ...chain.slice(1)];
  return [{ k, d: key.dir }, ...(chain || []).filter((c) => c.k !== k)].slice(0, 3);
}
/** "Graduation, soonest first" */
export const sortText = (c, keys) => { const k = keys.find((x) => x.k === c.k); return k ? `${k.label}, ${c.d === 1 ? k.up : k.down}` : ""; };
/** Dec 9 single sorts (btp_leads_f.sort) → a chain. */
export const fromOld = (s) => s === "rating" ? [{ k: "rating", d: -1 }] : s === "year" ? [{ k: "year", d: 1 }] : s === "name" ? [{ k: "name", d: 1 }] : [];
