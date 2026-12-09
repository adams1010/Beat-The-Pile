// lib/bizschools.js — "Compare schools" for verified employers (Dec 5 2026, owner: "a lot of employers like the fact that we're
// splitting up by school"; the first live piece of the Orbit galaxy idea, Design artifact BVEdyBth8AKzRVo6WYfuM9).
// Counts only, per school: students on Beat the Pile, students open to employers (public profile AND "Let employers find me",
// the same people Find talent already shows), how many of those study what the company hires for, followers, and the school's
// upcoming fairs with "on their plan" counts. Majors and class years only in groups of MIN_GROUP or more. Never names or ids.
import { fieldsForMajor } from "./geo.js";
import { sameMajor, schoolKey } from "./orbit.js";
import { shortSchool } from "./schools.js";

export const MIN_GROUP = 3, MAX_SCHOOLS = 30, ALL_MAX = 300;
const s = (v, n = 80) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

/** Does a student's major fit what the company hires for? Same major, or the same job areas (lib/geo.js fieldsForMajor). */
export function hireMatcher(majors) {
  const list = (Array.isArray(majors) ? majors : []).map((m) => s(m, 80)).filter(Boolean);
  if (!list.length) return null;
  const areas = new Set(list.flatMap((m) => fieldsForMajor(m) || []).filter((f) => f !== "engineering" && f !== "other"));
  return (major) => {
    const m = s(major, 100); if (!m) return false;
    if (list.some((x) => sameMajor(x, m))) return true;
    return (fieldsForMajor(m) || []).some((f) => areas.has(f));
  };
}

/** rows: { starred, orbit_fair, orbit_fair_on, profile_public, profile: { schoolId, school, major, gradYear, openToEmployers, staff } }
 *  ctx: { keys (follow keys), hireMajors, myFairs (fair ids the company ticked), fairs (fairs.json list), fairEnd, planToVisit, today } */
export function compareSchools(rows, ctx = {}) {
  const keys = new Set((ctx.keys || []).filter(Boolean)), mine = new Set(ctx.myFairs || []);
  const match = hireMatcher(ctx.hireMajors), today = ctx.today || new Date().toISOString().slice(0, 10);
  const by = new Map();
  const students = (rows || []).filter((r) => r && r.profile && !r.profile.staff);
  for (const r of students) {
    const p = r.profile, id = Number(p.schoolId) > 99999 ? Number(p.schoolId) : null;
    const k = id ? "id:" + id : schoolKey(p.school); if (!k) continue;
    let g = by.get(k);
    if (!g) by.set(k, g = { key: k, unitid: id || (k.startsWith("id:") ? Number(k.slice(3)) : null), name: "", total: 0, open: 0, inFields: 0, followers: 0, majors: {}, years: {} });
    if (!g.name) g.name = s(shortSchool(id || p.school) || p.school, 80);
    g.total++;
    if ((r.starred || []).some((x) => keys.has(x))) g.followers++;
    if (r.profile_public === true && p.openToEmployers === true) {
      g.open++;
      if (match && match(p.major)) g.inFields++;
      const m = s(p.major, 60), y = Number(p.gradYear) || 0;
      if (m) g.majors[m] = (g.majors[m] || 0) + 1;
      if (y >= 2020 && y <= 2040) g.years[y] = (g.years[y] || 0) + 1;
    }
  }
  const top = (o, n) => Object.entries(o).filter(([, c]) => c >= MIN_GROUP).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, n).map(([name, c]) => ({ name, n: c }));
  const fairEnd = ctx.fairEnd || ((f) => f.date || null);
  const upcoming = (unitid) => (ctx.fairs || []).filter((f) => unitid && Number(f.unitid) === unitid && (fairEnd(f) || "") >= today)
    .sort((a, b) => String(fairEnd(a, true)).localeCompare(String(fairEnd(b, true)))).slice(0, 3);
  // schools of fairs the company ticked show even before any of their students signed up.
  // Dec 9 (Maddox, galaxy): ctx.all = EVERY school we list career fairs for shows, students or not, plus every school
  // with any student (no 3-student floor): "so we can show companies you can go to different schools".
  const fairSchools = new Set((ctx.fairs || []).filter((f) => f.unitid).map((f) => Number(f.unitid)));
  for (const f of ctx.fairs || []) {
    if (!f.unitid || (!ctx.all && (!mine.has(f.id) || (fairEnd(f) || "") < today))) continue;
    const k = "id:" + Number(f.unitid);
    if (!by.has(k)) by.set(k, { key: k, unitid: Number(f.unitid), name: s(shortSchool(Number(f.unitid)) || f.school, 80), total: 0, open: 0, inFields: 0, followers: 0, majors: {}, years: {} });
  }
  const out = [];
  for (const g of by.values()) {
    const fairs = upcoming(g.unitid).map((f) => ({ id: f.id, name: s(f.name, 80), date: fairEnd(f, true) || "", mine: mine.has(f.id),
      plan: ctx.planToVisit ? ctx.planToVisit(students, [...keys], f, mine.has(f.id)).n : 0 }));
    const yours = fairs.some((f) => f.mine);
    if (!ctx.all && g.total < MIN_GROUP && !yours) continue;
    out.push({ key: g.key, unitid: g.unitid, name: g.name, total: g.total, open: g.open, inFields: match ? g.inFields : null, followers: g.followers,
      majors: top(g.majors, 6).map((m) => ({ ...m, fit: match ? !!match(m.name) : false })), years: top(g.years, 6).sort((a, b) => Number(a.name) - Number(b.name)), fairs, yours,
      hasFairs: !!g.unitid && fairSchools.has(g.unitid) });
  }
  out.sort((a, b) => (ctx.all ? (b.total > 0) - (a.total > 0) : 0) || (b.yours - a.yours) || (b.open - a.open) || (b.total - a.total) || a.name.localeCompare(b.name));
  return { schools: out.slice(0, ctx.all ? ALL_MAX : MAX_SCHOOLS), counted: out.length, hireSet: !!match,
    totals: { students: students.length, open: students.filter((r) => r.profile_public === true && r.profile.openToEmployers === true).length } };
}
