// "Add your school" (Dec 2026, owner: "make sure absolutely every school has each feature").
// Anyone (student, career center, club officer, employer) can send a career fair, a club / design team, or their
// school's career center page for ANY US college. Each one is stored in the feedback table (no new table):
//   page = "school:<IPEDS unitid>", kind = "school_add:<fair|club|career>" (waiting), message = the JSON below.
// An owner approves or rejects it on /business/admin/ → kind "school_ok:<type>" / "school_no:<type>".
// Approved ones are public at GET /api/discovery?schooladds=1, and GitHub school-adds.yml (hourly) merges them into
// fair/fairs.json, clubs/<school>.json + clubs/index.json and schools/career.json, so every page that reads those
// files (students and employers) sees them without any other change. Every item keeps its official link as source.
import fs from "node:fs";
import { fileURLToPath } from "node:url";

export const TYPES = ["fair", "club", "career"];
export const ROLES = ["student", "career_center", "club", "employer", "faculty", "other"];
export const FAIR_KINDS = ["career", "engineering", "business", "health", "education", "tech", "parttime", "grad", "other"];
// Same groups /clubs uses (clubs/*.json "group")
export const CLUB_GROUPS = ["vehicles", "aero", "energy", "civil", "engineering", "business", "tech", "health", "science", "law_policy", "education", "arts_media", "other"];

let SCHOOLS = null, DOMAINS = null;
function schoolMaps() {
  if (!SCHOOLS) {
    const rd = (p) => JSON.parse(fs.readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8"));
    try { SCHOOLS = new Map(rd("../schools/index.json").map((s) => [s[0], s])); } catch { SCHOOLS = new Map(); }
    try { DOMAINS = rd("../schools/domains.json"); } catch { DOMAINS = {}; }
  }
  return { SCHOOLS, DOMAINS };
}
export function schoolOf(unitid) {
  const { SCHOOLS, DOMAINS } = schoolMaps(), s = SCHOOLS.get(Number(unitid));
  return s ? { unitid: s[0], name: s[1], short: String(s[2] || "").split("|")[0] || s[1], city: s[3], state: s[4], domain: DOMAINS[String(s[0])] || "" } : null;
}

const clip = (v, n) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const httpsLink = (v) => { try { const u = new URL(String(v || "").trim()); return u.protocol === "https:" && !u.username && !u.password ? u.href.slice(0, 400) : ""; } catch { return ""; } };
const regDom = (h) => String(h || "").toLowerCase().replace(/^www\./, "").split(".").slice(-2).join(".");
// Is the link on the school's own website? (shown to the owner as a check; not required, some fairs live on a
// county or consortium site)
export function onSchoolSite(link, domain) { try { return !!domain && regDom(new URL(link).host) === regDom(domain); } catch { return false; } }
export function termOf(date) {
  const m = /^(\d{4})-(\d\d)-\d\d$/.exec(date || ""); if (!m) return "";
  const mo = +m[2]; return `${mo <= 5 ? "Spring" : mo <= 8 ? "Summer" : "Fall"} ${m[1]}`;
}
export function whenOf(date, end) {
  const f = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  if (!/^\d{4}-\d\d-\d\d$/.test(date || "")) return "";
  const y = date.slice(0, 4);
  return end && end > date ? `${f(date)} – ${f(end)}, ${y}` : `${f(date)}, ${y}`;
}
const slug = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

// Checks a submission. Returns { item } or { error } (plain words for the form).
export function cleanSchoolAdd(b, now = new Date()) {
  const type = String(b?.type || "");
  if (!TYPES.includes(type)) return { error: "Pick what you're adding" };
  const school = schoolOf(b?.unitid);
  if (!school) return { error: "Pick your school from the list" };
  const link = httpsLink(b?.link);
  if (!link) return { error: "Add the official https link (the school's own page is best)" };
  const role = ROLES.includes(b?.role) ? b.role : "other";
  const item = { type, unitid: school.unitid, school: school.name, link, role, note: clip(b?.note, 300) };
  if (type === "fair") {
    const name = clip(b?.name, 90), date = String(b?.date || ""), end = String(b?.end || "");
    if (name.length < 4) return { error: "Add the fair's name" };
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || isNaN(Date.parse(date))) return { error: "Add the fair's date" };
    const today = now.toISOString().slice(0, 10), max = new Date(now.getTime() + 400 * 864e5).toISOString().slice(0, 10);
    if (date < today) return { error: "That date has passed. Add upcoming fairs only." };
    if (date > max) return { error: "That's more than a year away. Add it closer to the date." };
    Object.assign(item, { name, date, end: /^\d{4}-\d\d-\d\d$/.test(end) && end >= date && end <= max ? end : "",
      time: clip(b?.time, 40), place: clip(b?.place, 90), kind: FAIR_KINDS.includes(b?.kind) ? b.kind : "career" });
  } else if (type === "club") {
    const name = clip(b?.name, 90), does = clip(b?.does, 300);
    if (name.length < 3) return { error: "Add the club's name" };
    if (does.length < 20) return { error: "Say what the club does in a sentence or two" };
    Object.assign(item, { name, does, group: CLUB_GROUPS.includes(b?.group) ? b.group : "other" });
  }
  return { item };
}

export async function submitSchoolAdd(db, body, now = new Date()) {
  const { item, error } = cleanSchoolAdd(body, now);
  if (error) return { error };
  const contact = clip(body?.contact, 120);
  await db.insert("feedback", [{ page: `school:${item.unitid}`, kind: `school_add:${item.type}`, message: JSON.stringify(item), contact: contact || null }]);
  return { ok: true };
}

const parse = (r) => { try { return JSON.parse(r.message || "{}"); } catch { return {}; } };

// Owners: everything waiting, newest first, with the checks they need to decide.
export async function adminSchoolAdds(db) {
  const rows = await db.selectAsAdmin("feedback?select=id,created_at,kind,message,contact&kind=like.school_add:*&order=created_at.desc&limit=200");
  return rows.map((r) => { const it = parse(r), sc = schoolOf(it.unitid);
    return { id: r.id, at: r.created_at, contact: r.contact || "", ...it, domain: sc?.domain || "", onSchoolSite: onSchoolSite(it.link, sc?.domain) }; });
}
// ok = true → approved (optional small edits: name, date, end, place, time, does, group, link); false → rejected.
export async function reviewSchoolAdd(db, id, ok, edits = {}) {
  id = Number(id); if (!Number.isInteger(id) || id < 1) return { error: "Pick an item" };
  const row = (await db.selectAsAdmin(`feedback?select=id,kind,message&id=eq.${id}&limit=1`))[0];
  if (!row || !/^school_(add|ok|no):/.test(row.kind)) return { error: "Not found" };
  const type = row.kind.split(":")[1];
  let message = row.message;
  if (ok) {
    const merged = { ...parse(row), ...Object.fromEntries(Object.entries(edits || {}).filter(([k, v]) => ["name", "date", "end", "place", "time", "does", "group", "link", "kind"].includes(k) && v != null)) };
    const { item, error } = cleanSchoolAdd(merged, new Date(Math.min(Date.now(), Date.parse(merged.date || "") || Date.now())));
    if (error) return { error };
    message = JSON.stringify(item);
  }
  await db.update(`feedback?id=eq.${id}`, { kind: `school_${ok ? "ok" : "no"}:${type}`, message, handled_at: new Date().toISOString() });
  return { ok: true };
}

// Public: approved items only (no contact, no role), for the merge workflow and pages.
export async function approvedSchoolAdds(db) {
  const rows = await db.selectAllAsAdmin("feedback?select=id,created_at,kind,message&kind=like.school_ok:*&order=id.asc");
  return rows.map((r) => { const it = parse(r); delete it.role; delete it.note; return { id: `s${r.id}`, ...it }; }).filter((x) => TYPES.includes(x.type));
}

// Pure merge used by scripts/school-adds.mjs. Never removes or edits hand-made entries; an approved item is added
// once (by its id), so re-running changes nothing.
export function mergeSchoolAdds({ fairs, clubsIndex, clubFiles, career }, adds) {
  const F = fairs.fairs, have = new Set(F.map((f) => f.id)), changed = new Set();
  for (const a of adds) {
    const sc = schoolOf(a.unitid) || { name: a.school, short: a.school, city: "", state: "" };
    if (a.type === "fair") {
      const id = `${a.id}-${slug(a.name)}`;
      if (have.has(id)) continue;
      // Skip a fair we already list (same school, same day, same name).
      if (F.some((f) => f.unitid === a.unitid && f.date === a.date && slug(f.name) === slug(a.name))) continue;
      F.push({ id, name: a.name, school: sc.short, term: termOf(a.date), date: a.date, ...(a.end ? { end: a.end } : {}), when: whenOf(a.date, a.end),
        where: a.place || [sc.city, sc.state].filter(Boolean).join(", "), ...(a.time ? { time: a.time } : {}), source: a.link, companies: [], unitid: a.unitid, added: "school-add" });
      have.add(id); changed.add("fairs");
    } else if (a.type === "career") {
      if (career[a.unitid]?.url === a.link) continue;
      career[a.unitid] = { url: a.link, src: "added" }; changed.add("career");
    } else if (a.type === "club") {
      let ent = clubsIndex.schools.find((s) => s.unitid === a.unitid);
      if (!ent) { ent = { unitid: a.unitid, school: sc.short, file: `${a.unitid}.json` }; clubsIndex.schools.push(ent); changed.add("index"); }
      const file = clubFiles[ent.file] ||= { school: sc.short, unitid: a.unitid, updated: "", clubs: [] };
      if (file.clubs.some((c) => c.id === a.id || slug(c.name) === slug(a.name))) continue;
      file.clubs.push({ id: a.id, name: a.name, kind: "Student club", group: a.group || "other", does: a.does, fields: [], jobs: [], links: [["Club page", a.link]], sources: [a.link], added: "school-add" });
      file.updated = new Date().toISOString().slice(0, 10); changed.add(ent.file);
    }
  }
  return [...changed];
}
