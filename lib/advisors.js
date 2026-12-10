// lib/advisors.js: the advisor hub's fair view (Dec 2 2026, owner after the Alyssa Rametta meeting: "a feature that keeps
// track of all the companies that are going to certain events, for CS, civil, all those advisors"). For every upcoming fair
// at the advisor's school: the employer list the school published (fair/fairs.json), the verified company pages that said
// they're going (employers.fairs), what each says it hires, and how many students said they're going (counts only).
// The page then asks /api/listings which of those companies have open roles in the advisor's majors.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "./db.js";
import { authorOf } from "./picks.js";
import { shortSchool } from "./schools.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let FAIRS = null;
const fairsFile = () => (FAIRS ||= JSON.parse(fs.readFileSync(path.join(ROOT, "fair/fairs.json"), "utf8")).fairs || []);
const day = () => new Date().toISOString().slice(0, 10);
// fairs without an exact date: keep them when their term ("Spring 2027") hasn't ended yet
const termOpen = (term) => { const m = String(term || "").match(/(spring|summer|fall|winter)\s+(\d{4})/i); if (!m) return false;
  const end = { spring: "05-31", summer: "08-31", fall: "12-20", winter: "02-28" }[m[1].toLowerCase()]; return `${m[2]}-${end}` >= day(); };

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** The last day a fair can be on: its date, else the last day named in "Sep 15–17, 2026", else null (term only). */
export function fairEnd(f, first = false) {
  if (f.date) return f.date;
  const m = String(f.when || "").match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:\s*[–-]\s*(\d{1,2}))?,?\s+(20\d\d)/i);
  if (!m) return null;
  return `${m[4]}-${String(MON[m[1].toLowerCase()]).padStart(2, "0")}-${String(first ? m[2] : m[3] || m[2]).padStart(2, "0")}`;
}
/** Past fairs at a school, newest first (Dec 2, owner: keep them as an option; Expo is the demo example because its companies are listed). */
export function pastFairs(schoolId) {
  return fairsFile().filter((f) => Number(f.unitid) === Number(schoolId) && (fairEnd(f) ? fairEnd(f) < day() : !termOpen(f.term)))
    .sort((a, b) => String(fairEnd(b) || b.term || "").localeCompare(String(fairEnd(a) || a.term || "")));
}
export function upcomingFairs(schoolId) {
  return fairsFile().filter((f) => Number(f.unitid) === Number(schoolId) && (fairEnd(f) ? fairEnd(f) >= day() : termOpen(f.term)))
    .sort((a, b) => String(a.date || "9999").localeCompare(String(b.date || "9999")));
}

/** POST {action:"adv_fairs"} → { school, fairs:[{ id, name, date, when, where, term, source, listed:[{name,id}], pages:[{company,slug,majors,paused}], going }] } */
export async function advFairs(uid, deps) {
  const row = await deps.loadRow(uid), admin = await deps.isAdmin(uid).catch(() => false);
  const who = authorOf(row?.profile || {}, admin);
  if (!who) return { status: 403, body: { error: "The career specialist hub opens once you're verified as faculty or staff at your school." } };
  const fairs = upcomingFairs(who.school);
  const old = pastFairs(who.school);
  const ids = new Set([...fairs, ...old].map((f) => f.id));
  const [emps, studs] = await Promise.all([
    db.selectAllAsAdmin("employers?select=slug,profile,fairs,status,reviewed_by&status=eq.verified&order=clerk_user_id.asc").catch(() => []),
    db.selectAllAsAdmin("user_jobs?select=orbit_fair&orbit_fair_on=eq.true&order=clerk_user_id.asc").catch(() => []),
  ]);
  const pages = {}, going = {};
  for (const e of emps) {
    if (!e.slug || /^(removed|deleted|member:)/.test(String(e.reviewed_by || "")) || e.profile?.kind === "recruiter") continue;
    for (const fid of Array.isArray(e.fairs) ? e.fairs : []) if (ids.has(fid))
      (pages[fid] ||= []).push({ company: String(e.profile?.company || "").slice(0, 80), slug: e.slug, majors: (e.profile?.hiring?.majors || []).slice(0, 12), paused: !!e.profile?.hiring?.paused });
  }
  for (const s of studs) if (ids.has(s.orbit_fair)) going[s.orbit_fair] = (going[s.orbit_fair] || 0) + 1;
  // a fair whose list isn't posted yet: the same fair's list from last time, labeled with its term
  const nameKey = (n) => String(n || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const up = new Set(fairs.map((f) => f.id));
  const past = fairsFile().filter((p) => Number(p.unitid) === Number(who.school) && !up.has(p.id) && (p.companies || []).length);
  const lastOf = (f) => { if ((f.companies || []).length) return null;
    const p = past.filter((x) => nameKey(x.name) === nameKey(f.name)).sort((a, b) => String(fairEnd(b) || b.term).localeCompare(String(fairEnd(a) || a.term)))[0];
    return p ? { term: p.term || "", listed: p.companies.map((c) => ({ name: c.name, id: c.id || null })) } : null; };
  return { status: 200, body: { school: shortSchool(who.school), schoolId: who.school,
    past: old.map((f) => shape(f, false)), fairs: fairs.map((f) => shape(f, true)) } };
  function shape(f, upcoming) { return { id: f.id, name: f.name, date: f.date || fairEnd(f, true) || "", when: f.when || "", where: f.where || "", term: f.term || "", source: f.source || "",
      listed: (f.companies || []).map((c) => ({ name: c.name, id: c.id || null })), pages: (pages[f.id] || []).sort((a, b) => a.company.localeCompare(b.company)), going: going[f.id] || 0, last: upcoming ? lastOf(f) : null, past: !upcoming }; }
}
