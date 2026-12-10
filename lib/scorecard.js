// lib/scorecard.js — the company's booth scorecard (Dec 6 2026, Maddox: "the employer has the iPad, scans the student, and then
// has an editable document … every company is a little bit different … a rating system 1 through 5, or yes / maybe / no …
// a stylus pen to write on it … just as good as grabbing the paper").
//
// One file for the server (lib/leads.js cleans and stores) and the browser (/business/scorecard/ editor, /business/scan/
// card, /business/leads/ chips import it as a module). No Node imports here.
//
// A scorecard = { v:1, name, layout: "side"|"stack", fields:[…] }. It lives raw on the company's employers row
// (profile.scorecard, outside cleanBizProfile so it never reaches /co/), and a recruiter on the same team uses the company
// page's card unless they saved their own. Answers live on the lead (fair_leads.marks.card, next to the resume ink), saved
// as small patches {fieldId: value|null} so two teammates never overwrite each other's whole card.

/** Rating scales companies actually use. Each option: [key, label, score 0–1]. Best first for word scales. */
export const SCALES = {
  stars5: { name: "Stars, 1 to 5", kind: "stars", opts: [["1", "1", 0], ["2", "2", 0.25], ["3", "3", 0.5], ["4", "4", 0.75], ["5", "5", 1]] },
  num5: { name: "Numbers, 1 to 5", kind: "num", opts: [1, 2, 3, 4, 5].map((n) => [String(n), String(n), (n - 1) / 4]) },
  num10: { name: "Numbers, 1 to 10", kind: "num", opts: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => [String(n), String(n), (n - 1) / 9]) },
  ymn: { name: "Yes / Maybe / No", kind: "words", opts: [["yes", "Yes", 1], ["maybe", "Maybe", 0.5], ["no", "No", 0]] },
  hire4: { name: "Strong yes / Yes / No / Strong no", kind: "words", opts: [["sy", "Strong yes", 1], ["y", "Yes", 0.67], ["n", "No", 0.33], ["sn", "Strong no", 0]] },
  hire4b: { name: "Strong hire / Hire / No hire / Strong no hire", kind: "words", opts: [["sh", "Strong hire", 1], ["h", "Hire", 0.67], ["nh", "No hire", 0.33], ["snh", "Strong no hire", 0]] },
  abc: { name: "A / B / C pile", kind: "words", opts: [["a", "A", 1], ["b", "B", 0.5], ["c", "C", 0]] },
  light: { name: "Green / Yellow / Red", kind: "light", opts: [["g", "Green", 1], ["y", "Yellow", 0.5], ["r", "Red", 0]] },
  thumbs: { name: "Thumbs up / down", kind: "thumbs", opts: [["up", "Thumbs up", 1], ["down", "Thumbs down", 0]] },
  meets: { name: "Exceeds / Meets / Below", kind: "words", opts: [["ex", "Exceeds", 1], ["meets", "Meets", 0.5], ["below", "Below", 0]] },
  hml: { name: "High / Medium / Low", kind: "words", opts: [["high", "High", 1], ["med", "Medium", 0.5], ["low", "Low", 0]] },
};
export const SCALE_KEYS = Object.keys(SCALES);

/** Field types, in the order the editor's "Add a question" menu shows them. */
export const TYPES = {
  rating: { name: "Rating", blurb: "One score: stars, 1 to 10, yes / maybe / no, A / B / C, traffic light, thumbs…" },
  grid: { name: "Rate several things", blurb: "Score each skill on the same scale: technical, communication, interest…" },
  next: { name: "Next step", blurb: "Interview, phone screen, keep on file, not a fit. Moves the lead to that stage." },
  tags: { name: "Quick tags", blurb: "Tap as many as fit: Strong fit, Follow up, Wants co-op…" },
  choice: { name: "Pick one", blurb: "One answer from a list: role they want, start term, location…" },
  rank: { name: "Rank in order", blurb: "Tap in order of preference: offices they'd work at, roles, start dates. Your leads filter by it." },
  check: { name: "Checklist", blurb: "Boxes to tick: meets GPA bar, authorized to work, open to relocating…" },
  yesno: { name: "Yes / no question", blurb: "One quick question, like \"Would you hire them today?\"" },
  number: { name: "Number", blurb: "A number they told you, like GPA or years of experience." },
  text: { name: "Short answer", blurb: "One line, like the role they want." },
  note: { name: "Typed notes", blurb: "A notes box. The first one also fills the Notes column in exports." },
  ink: { name: "Write by hand", blurb: "A blank box to write in with a stylus or finger." },
};
export const TYPE_KEYS = Object.keys(TYPES);

/** Lead stages (same keys as STAGES in lib/leads.js; tests check they match). */
export const STAGE_KEYS = ["new", "contacted", "interview", "offer", "hired", "pass"];
export const STAGE_NAMES = { new: "New", contacted: "Contacted", interview: "Interviewing", offer: "Offer", hired: "Hired", pass: "Not a fit" };

export const INK_COLORS = ["#D92D20", "#1E3A8A", "#4A7000", "#060A2C", "#F5C400"];
export const INK_WIDTHS = [1, 2, 3, 4, 6, 8, 12, 16];
export const MAX_FIELDS = 24, MAX_OPTS = 12, MAX_ROWS = 10;

const t = (s, n) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const tLong = (s, n) => String(s ?? "").replace(/[\u0000-\u0009\u000b-\u001f]/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);
const ID = /^[a-z0-9]{1,12}$/;
const slugId = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 10);

/** Strokes in box-relative coordinates (0–1): [{c, w, h?, p:[[x,y] or [x,y,pressure]]}]. Anything else is dropped. */
export function cleanStrokes(list, maxStrokes = 600, maxPts = 2000) {
  const out = [];
  for (const st of (Array.isArray(list) ? list : []).slice(0, maxStrokes)) {
    const pts = Array.isArray(st?.p) ? st.p.slice(0, maxPts).filter((q) => Array.isArray(q) && (q.length === 2 || q.length === 3) && q.every((v) => Number.isFinite(v))
      && q[0] >= -0.05 && q[0] <= 1.05 && q[1] >= -0.05 && q[1] <= 1.05 && (q.length === 2 || (q[2] >= 0 && q[2] <= 1)))
      .map((q) => q.length === 3 ? [Math.round(q[0] * 1e4) / 1e4, Math.round(q[1] * 1e4) / 1e4, Math.round(q[2] * 100) / 100] : [Math.round(q[0] * 1e4) / 1e4, Math.round(q[1] * 1e4) / 1e4]) : [];
    if (!pts.length) continue;
    out.push({ c: INK_COLORS.includes(st.c) ? st.c : INK_COLORS[0], w: INK_WIDTHS.includes(st.w) ? st.w : 3, ...(st.h === true ? { h: true } : {}), p: pts });
  }
  return out;
}

function cleanOpts(list, max = MAX_OPTS, withStage = false) {
  const out = [], seen = new Set();
  for (const o of (Array.isArray(list) ? list : []).slice(0, max * 2)) {
    const label = t(typeof o === "string" ? o : o?.label, 40); if (!label) continue;
    let id = typeof o === "object" && ID.test(o?.id || "") ? o.id : slugId(label) || "o";
    while (seen.has(id)) id = id.slice(0, 10) + Math.floor(Math.random() * 90 + 10);
    seen.add(id);
    out.push(withStage ? { id, label, stage: STAGE_KEYS.includes(o?.stage) ? o.stage : "new" } : { id, label });
    if (out.length >= max) break;
  }
  return out;
}

/** Clean a scorecard the editor sent. Unknown types and empty fields are dropped; ids stay stable so answers keep matching. */
export function cleanScorecard(def) {
  const d = def && typeof def === "object" ? def : {};
  const fields = [], seen = new Set();
  let overall = false;
  for (const f of (Array.isArray(d.fields) ? d.fields : []).slice(0, MAX_FIELDS * 2)) {
    if (!f || !TYPES[f.type]) continue;
    let id = ID.test(f.id || "") ? f.id : "f" + (fields.length + 1);
    while (seen.has(id)) id = "f" + Math.floor(Math.random() * 9000 + 1000);
    seen.add(id);
    const o = { id, type: f.type, label: t(f.label, 80) || TYPES[f.type].name };
    const help = t(f.help, 140); if (help) o.help = help;
    if (f.type === "rating" || f.type === "grid") o.scale = SCALES[f.scale] ? f.scale : "stars5";
    if (f.type === "rating" && f.overall === true && !overall) { o.overall = true; overall = true; }
    if (f.type === "grid") { o.rows = cleanOpts(f.rows, MAX_ROWS); if (!o.rows.length) continue; }
    if (f.type === "choice" || f.type === "tags" || f.type === "check" || f.type === "rank") { o.options = cleanOpts(f.options); if (!o.options.length) continue; }
    if (f.type === "next") { o.options = cleanOpts(f.options, 8, true); if (!o.options.length) continue; }
    if (f.type === "text" || f.type === "note" || f.type === "number") { const ph = t(f.placeholder, 80); if (ph) o.placeholder = ph; }
    if (f.type === "ink") o.size = ["s", "m", "l"].includes(f.size) ? f.size : "m";
    fields.push(o);
    if (fields.length >= MAX_FIELDS) break;
  }
  if (!overall) { const r = fields.find((f) => f.type === "rating"); if (r) r.overall = true; }
  const relevant = cleanWords(d.relevant);
  return { v: 1, name: t(d.name, 60) || "Booth scorecard", layout: d.layout === "stack" ? "stack" : "side", fields, ...(relevant.length ? { relevant } : {}) };
}

/** Clean one answer patch {fieldId: value|null} against the card. null / "" = clear that answer. Unknown ids are dropped. */
export function cleanAnswerPatch(def, patch) {
  const out = {}, byId = new Map((def?.fields || []).map((f) => [f.id, f]));
  for (const [id, v] of Object.entries(patch && typeof patch === "object" ? patch : {}).slice(0, MAX_FIELDS + 4)) {
    const f = byId.get(id); if (!f) continue;
    if (v === null || v === "" || (Array.isArray(v) && !v.length)) { out[id] = null; continue; }
    const val = cleanValue(f, v);
    out[id] = val === undefined ? null : val;
  }
  return out;
}
function cleanValue(f, v) {
  const okKey = (scale, k) => SCALES[scale].opts.some((o) => o[0] === k);
  const optIds = (f.options || []).map((o) => o.id);
  switch (f.type) {
    case "rating": return okKey(f.scale, String(v)) ? String(v) : undefined;
    case "grid": { if (!v || typeof v !== "object") return undefined; const r = {};
      for (const row of f.rows) if (v[row.id] != null && okKey(f.scale, String(v[row.id]))) r[row.id] = String(v[row.id]);
      return Object.keys(r).length ? r : undefined; }
    case "choice": case "next": return optIds.includes(String(v)) ? String(v) : undefined;
    case "rank": { const a = [...new Set((Array.isArray(v) ? v : [v]).map(String))].filter((x) => optIds.includes(x)); return a.length ? a : undefined; }   // order = preference
    case "tags": case "check": { const a = [...new Set((Array.isArray(v) ? v : [v]).map(String))].filter((x) => optIds.includes(x)); return a.length ? a : undefined; }
    case "yesno": return v === "yes" || v === "no" ? v : undefined;
    case "number": { const n = Number(v); return Number.isFinite(n) && Math.abs(n) <= 1e6 ? Math.round(n * 100) / 100 : undefined; }
    case "text": return t(v, 200) || undefined;
    case "note": return tLong(v, 2000) || undefined;
    case "ink": { const p = cleanStrokes(v?.p, 300, 1500); return p.length ? { p } : undefined; }
  }
  return undefined;
}
/** Apply a cleaned patch to saved answers. Answers to questions the company later removed are kept (they're still the record). */
export function applyPatch(saved, patch) {
  const out = { ...(saved && typeof saved === "object" ? saved : {}) };
  for (const [k, v] of Object.entries(patch)) { if (v === null) delete out[k]; else out[k] = v; }
  return out;
}

const tone = (s) => s >= 0.67 ? "good" : s >= 0.34 ? "mid" : "bad";
/** The overall answer: {label, score 0–1, tone, rating 1–5, scale} or null. */
export function overallOf(def, ans) {
  const f = (def?.fields || []).find((x) => x.type === "rating" && x.overall) || (def?.fields || []).find((x) => x.type === "rating");
  if (!f || !ans || ans[f.id] == null) return null;
  const o = SCALES[f.scale].opts.find((x) => x[0] === String(ans[f.id])); if (!o) return null;
  const kind = SCALES[f.scale].kind;
  const label = kind === "stars" ? "★".repeat(+o[0]) : kind === "num" ? `${o[0]}/${SCALES[f.scale].opts.length}` : o[1];
  return { label, score: o[2], tone: tone(o[2]), rating: 1 + Math.round(o[2] * 4), scale: f.scale, field: f.id };
}
/** The stage a "Next step" answer moves the lead to, or null. */
export function stageOf(def, ans) {
  const f = (def?.fields || []).find((x) => x.type === "next"); if (!f || !ans || !ans[f.id]) return null;
  const o = f.options.find((x) => x.id === ans[f.id]); return o ? o.stage : null;
}
/** The first typed-notes field's text (fills the lead's Notes column), or null when the card has no notes field. */
export function noteOf(def, ans) {
  const f = (def?.fields || []).find((x) => x.type === "note"); if (!f) return null;
  return ans && typeof ans[f.id] === "string" ? ans[f.id] : "";
}
/** Dec 9 (HITT: "Charleston is number one, then Fort Lauderdale, also LA … being able to rank that"): the first "Rank in order"
 *  question and the labels picked, in order. {field, label, options:[labels], picks:[labels]} or null when the card has none. */
export function rankOf(def, ans) {
  const f = (def?.fields || []).find((x) => x.type === "rank"); if (!f) return null;
  const v = ans && Array.isArray(ans[f.id]) ? ans[f.id] : [];
  return { field: f.id, label: f.label, options: f.options.map((o) => o.label), picks: v.map((id) => (f.options.find((o) => o.id === id) || {}).label).filter(Boolean) };
}

// ── Relevant experience (Dec 9, HITT: "if you go to a GC or work for a subcontractor … in the field, I want that highlighted").
// A company lists words (scorecard.relevant); empty = words for its industry. An experience on the student's profile counts
// when its title, company or first lines name one of them. Words match at the start of a word, so "estimat" finds estimating.
export const INDUSTRY_WORDS = {
  "Construction & Real Estate": ["construction", "contractor", "contracting", "subcontractor", "general contractor", "GC", "builder", "building", "project engineer", "field engineer", "superintendent", "estimat", "preconstruction", "jobsite", "job site", "MEP", "carpent", "concrete", "real estate"],
  "Engineering Services": ["engineer", "engineering", "design", "CAD", "drafting", "survey", "civil", "structural", "mechanical", "electrical", "construction"],
  "Aerospace & Defense": ["aerospace", "aircraft", "defense", "engineer", "propulsion", "avionics", "manufactur", "rocket", "satellite", "design team"],
  "Automotive": ["automotive", "vehicle", "engineer", "manufactur", "mechanic", "formula sae", "baja"],
  "Manufacturing": ["manufactur", "production", "plant", "process engineer", "quality", "industrial", "machin", "assembly", "lean", "six sigma"],
  "Energy & Utilities": ["energy", "utility", "utilities", "power", "electric", "solar", "wind", "oil", "gas", "nuclear", "grid"],
  "Software & Internet": ["software", "developer", "engineer", "programm", "web", "data", "machine learning", "IT", "app", "hackathon"],
  "Telecommunications": ["telecom", "network", "wireless", "software", "engineer", "IT"],
  "Banking & Financial Services": ["bank", "finance", "financial", "investment", "analyst", "accounting", "audit", "tax", "wealth", "trading"],
  "Insurance": ["insurance", "actuar", "underwrit", "claims", "risk", "finance"],
  "Consulting": ["consult", "analyst", "strategy", "research", "project"],
  "Healthcare": ["hospital", "clinic", "patient", "health", "medical", "nurs", "EMT", "scribe", "research", "pharma"],
  "Biotech & Pharma": ["lab", "laboratory", "research", "biotech", "pharma", "clinical", "chemistry", "biology"],
  "Transportation & Logistics": ["logistics", "supply chain", "transport", "warehouse", "operations", "freight", "shipping"],
  "Consumer Goods & Retail": ["retail", "sales", "marketing", "merchandis", "store", "brand", "customer"],
  "Media & Entertainment": ["media", "film", "video", "journalism", "marketing", "content", "production", "design"],
  "Government & Public Sector": ["government", "public", "policy", "city of", "county", "state of", "federal", "legislat"],
  "Education": ["teach", "tutor", "school", "education", "camp", "mentor"],
  "Nonprofit": ["nonprofit", "volunteer", "community", "foundation", "outreach"],
};
export const MAX_WORDS = 30;
export function cleanWords(list) {
  const out = [], seen = new Set();
  for (const w of (Array.isArray(list) ? list : String(list || "").split(/[,\n;]/))) {
    const x = t(w, 30); if (x.length < 2 || seen.has(x.toLowerCase())) continue;
    seen.add(x.toLowerCase()); out.push(x); if (out.length >= MAX_WORDS) break;
  }
  return out;
}
/** The words this company counts as relevant: its own list, else its industry's, else none. */
export function relevantWords(def, industry) {
  if (Array.isArray(def?.relevant) && def.relevant.length) return def.relevant;
  return INDUSTRY_WORDS[industry] || [];
}
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Experience items ({title, org, type, desc?}) that name one of the words. Short all-caps words (GC, MEP, IT) match case-sensitively. */
export function relevantXp(xp, words) {
  if (!Array.isArray(xp) || !xp.length || !words?.length) return [];
  const res = words.map((w) => /^[A-Z]{2,4}$/.test(w) ? new RegExp(`\\b${reEsc(w)}\\b`) : new RegExp(`\\b${reEsc(w)}`, "i"));
  return xp.filter((x) => { const s = [x.title, x.org, String(x.desc || "").slice(0, 400)].join(" \u00b7 "); return res.some((r) => r.test(s)); });
}
/** Dec 10 (HITT: "sort by keywords … highlight it in their resume"): how often each word shows up in a text, same matching
 *  rules as relevantXp (start of a word; short all-caps words case-sensitive). [[word, count], …] most hits first. */
export function wordRe(w) { return /^[A-Z]{2,4}$/.test(w) ? new RegExp(`\\b${reEsc(w)}\\w*`, "g") : new RegExp(`\\b${reEsc(w)}\\w*`, "gi"); }
export function keywordHits(text, words) {
  const s = String(text || ""); if (!s || !words?.length) return [];
  return words.map((w) => [w, (s.match(wordRe(w)) || []).length]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
/** Internships and co-ops on a profile's experience list ("type" from the profile timeline, else the title says so). */
export const isInternship = (x) => x && (x.type === "internship" || /\b(intern|internship|co-?op)\b/i.test(String(x.title || "")));

/** One line for CSV / ATS / lists: "Decision: Yes · Technical 4/5 · Tags: Strong fit, Follow up · Next step: Interview". */
export function summaryText(def, ans) {
  if (!def || !ans) return "";
  const parts = [], lab = (scale, k) => { const s = SCALES[scale], o = s.opts.find((x) => x[0] === String(k)); return !o ? "" : s.kind === "stars" || s.kind === "num" ? `${o[0]}/${s.opts.length}` : o[1]; };
  const optLab = (f, id) => (f.options.find((o) => o.id === id) || {}).label || "";
  for (const f of def.fields) {
    const v = ans[f.id]; if (v == null) continue;
    if (f.type === "rating") parts.push(`${f.label}: ${lab(f.scale, v)}`);
    else if (f.type === "grid") { const r = f.rows.filter((row) => v[row.id] != null).map((row) => `${row.label} ${lab(f.scale, v[row.id])}`); if (r.length) parts.push(r.join(" · ")); }
    else if (f.type === "choice" || f.type === "next") parts.push(`${f.label}: ${optLab(f, v)}`);
    else if (f.type === "rank") parts.push(`${f.label}: ${v.map((x, i) => `${i + 1}. ${optLab(f, x)}`).join(", ")}`);
    else if (f.type === "tags" || f.type === "check") parts.push(`${f.label}: ${v.map((x) => optLab(f, x)).filter(Boolean).join(", ")}`);
    else if (f.type === "yesno") parts.push(`${f.label}: ${v === "yes" ? "Yes" : "No"}`);
    else if (f.type === "number" || f.type === "text") parts.push(`${f.label}: ${v}`);
    else if (f.type === "ink") parts.push(`${f.label}: handwritten`);
  }
  return parts.join(" · ").slice(0, 1500);
}

// ── Templates: starting points. Every company can change any of it. ──
const NEXT = [{ id: "int", label: "Interview them", stage: "interview" }, { id: "phone", label: "Phone screen", stage: "contacted" },
  { id: "file", label: "Keep on file", stage: "new" }, { id: "pass", label: "Not a fit", stage: "pass" }];
const o = (...labels) => labels.map((label) => ({ id: slugId(label), label }));
export const TEMPLATES = [
  { id: "quick", name: "Quick stars", blurb: "Stars, a few tags and a note. The fastest card.", def: { name: "Quick stars", fields: [
    { id: "ov", type: "rating", label: "How was it?", scale: "stars5", overall: true },
    { id: "tg", type: "tags", label: "Quick tags", options: o("Strong fit", "Follow up", "Great communicator", "Technical", "Wants an internship", "Wants full-time", "Not a fit") },
    { id: "nx", type: "next", label: "Next step", options: NEXT },
    { id: "nt", type: "note", label: "Notes", placeholder: "What stood out? Role they want, anything to remember." }] } },
  { id: "ymn", name: "Yes / Maybe / No", blurb: "The paper-pile sort: one decision, why, and what's next.", def: { name: "Yes / Maybe / No", fields: [
    { id: "ov", type: "rating", label: "Decision", scale: "ymn", overall: true },
    { id: "why", type: "tags", label: "Why", options: o("Strong resume", "Great conversation", "Right major", "Right class year", "Relevant projects", "Not the right fit right now") },
    { id: "nx", type: "next", label: "Next step", options: NEXT },
    { id: "nt", type: "note", label: "Notes" }] } },
  { id: "abc", name: "A / B / C pile", blurb: "Sort like the stacks on the table, with room to write by hand.", def: { name: "A / B / C pile", fields: [
    { id: "ov", type: "rating", label: "Pile", scale: "abc", overall: true, help: "A = interview, B = maybe, C = not now" },
    { id: "role", type: "choice", label: "What they want", options: o("Internship", "Co-op", "Full-time") },
    { id: "hw", type: "ink", label: "Notes (write by hand)", size: "l" }] } },
  { id: "eng", name: "Engineering scorecard", blurb: "Score each skill 1 to 5, then a hire call.", def: { name: "Engineering scorecard", fields: [
    { id: "sk", type: "grid", label: "Skills", scale: "stars5", rows: o("Technical knowledge", "Projects and hands-on work", "Communication", "Teamwork and leadership", "Interest in us") },
    { id: "ov", type: "rating", label: "Overall", scale: "hire4", overall: true },
    { id: "disc", type: "choice", label: "Discipline", options: o("Mechanical", "Electrical", "Civil", "Software", "Industrial", "Other") },
    { id: "nx", type: "next", label: "Next step", options: NEXT },
    { id: "nt", type: "note", label: "Notes" }] } },
  { id: "campus", name: "Campus recruiting form", blurb: "The full paper form: score, role, start, must-haves, GPA.", def: { name: "Campus recruiting form", fields: [
    { id: "ov", type: "rating", label: "Overall score", scale: "num10", overall: true },
    { id: "role", type: "choice", label: "Role they want", options: o("Internship", "Co-op", "Full-time") },
    { id: "start", type: "choice", label: "Can start", options: o("Summer 2027", "Fall 2027", "Spring 2028", "After graduation") },
    { id: "must", type: "check", label: "Must-haves", options: o("Meets our GPA bar", "Authorized to work in the US", "Open to relocating", "Relevant coursework", "Relevant experience") },
    { id: "gpa", type: "number", label: "GPA they told you", placeholder: "3.5" },
    { id: "soft", type: "grid", label: "At the booth", scale: "meets", rows: o("Communication", "Professionalism", "Knew about us") },
    { id: "nx", type: "next", label: "Next step", options: NEXT },
    { id: "nt", type: "note", label: "Notes" }] } },
  { id: "offices", name: "Offices and fit", blurb: "Stars, the offices they'd work at in order, relevant experience, next step.", def: { name: "Offices and fit", fields: [
    { id: "ov", type: "rating", label: "How was it?", scale: "stars5", overall: true },
    { id: "off", type: "rank", label: "Office preference", help: "Tap their first choice first", options: o("Headquarters", "Second office", "Third office", "Anywhere") },
    { id: "rx", type: "tags", label: "Relevant experience", options: o("Interned in our industry", "Worked for a subcontractor or vendor", "Field or site experience", "Related club or team", "None yet") },
    { id: "role", type: "choice", label: "What they want", options: o("Internship", "Co-op", "Full-time") },
    { id: "nx", type: "next", label: "Next step", options: NEXT },
    { id: "nt", type: "note", label: "Notes" }] } },
  { id: "light", name: "Traffic light", blurb: "Green, yellow, red, and a box to write in.", def: { name: "Traffic light", fields: [
    { id: "ov", type: "rating", label: "Call", scale: "light", overall: true },
    { id: "hw", type: "ink", label: "Notes (write by hand)", size: "m" },
    { id: "nx", type: "next", label: "Next step", options: NEXT }] } },
  { id: "blank", name: "Start blank", blurb: "Build your own from nothing.", def: { name: "Our scorecard", fields: [] } },
];
export const DEFAULT_ID = "quick";
export const defaultScorecard = () => cleanScorecard(TEMPLATES.find((x) => x.id === DEFAULT_ID).def);
