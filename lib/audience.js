// Audience numbers for /bots (Dec 1 2026, Maddox: "give us all the data we need" for growth and the NLx partner ask).
// Owners only (GET /api/discovery?bots=1&audience=1). Counts only: no names, emails or ids leave this file.
//   Students     Clerk sign-ups (created_at) and activity (last_active_at), the two owners and business accounts left out
//   Reach        schools, majors, graduation years, fairs students say they're going to (user_jobs profile fields only)
//   Engagement   saved jobs, tracked applications, follows, resumes + QR on, Orbit connections, messages
//   Apply clicks clicks to employers' own job pages from /jobs (table apply_clicks, supabase/apply_clicks.sql), totals only
//   Employers    company pages / recruiters by status, scanned leads, ATS connections, paid fair placements
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { db } from "./db.js";
import { isAdminEmail } from "./admins.js";
import { officialSchool } from "./schools.js";

const DAY = 864e5;
const n = (x) => (Number.isFinite(x) ? x : 0);
const top = (o, k = 10) => Object.entries(o).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, k);
const tally = (arr) => { const o = {}; for (const v of arr) if (v) o[v] = (o[v] || 0) + 1; return o; };
const cleanSchool = (s) => { const t = String(s || "").replace(/\s+/g, " ").trim().slice(0, 120); return (t && officialSchool(t)) || t; };   // "Virginia Tech" + the official name = one school
const cleanMajor = (s) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 100);

/** Every Clerk sign-in (500 a page, up to 20,000). */
async function clerkUsers(deps) {
  if (deps?.clerkList) return deps.clerkList();
  if (!process.env.CLERK_SECRET_KEY) return null;
  const H = { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` }, all = [];
  for (let off = 0; off < 20000; off += 500) {
    const r = await fetch(`https://api.clerk.com/v1/users?limit=500&offset=${off}&order_by=%2Bcreated_at`, { headers: H });
    if (!r.ok) throw new Error("clerk list " + r.status);
    const page = await r.json(); all.push(...page); if (page.length < 500) break;
  }
  return all;
}
const ownerOf = (u) => (u.email_addresses || []).some((e) => e?.verification?.status === "verified" && isAdminEmail(String(e.email_address || "").toLowerCase()));

/** Students from the sign-in system: sign-ups by week, active in the last 7 / 30 days. */
export function studentStats(users, now = Date.now()) {
  const people = users.filter((u) => !ownerOf(u));
  const role = (u) => u.unsafe_metadata?.role || "student";
  const students = people.filter((u) => role(u) !== "employer");
  const at = (u) => Number(u.created_at) || Date.parse(u.created_at) || 0;
  const seen = (u) => Number(u.last_active_at) || Number(u.last_sign_in_at) || 0;
  const weeks = Array.from({ length: 12 }, (_, i) => { const end = now - i * 7 * DAY, start = end - 7 * DAY; return students.filter((u) => at(u) > start && at(u) <= end).length; }).reverse();
  return {
    students: students.length, educators: students.filter((u) => role(u) === "educator").length,
    businessAccounts: people.filter((u) => role(u) === "employer").length,
    new7: students.filter((u) => at(u) > now - 7 * DAY).length, new30: students.filter((u) => at(u) > now - 30 * DAY).length,
    active7: students.filter((u) => seen(u) > now - 7 * DAY).length, active30: students.filter((u) => seen(u) > now - 30 * DAY).length,
    weeks, firstSignup: students.length ? new Date(Math.min(...students.map(at))).toISOString() : null,
  };
}

/** What students did, from their saved rows (profile fields only, never photos). */
export function profileStats(rows, fairs = new Map(), today = new Date().toISOString().slice(0, 10)) {
  const studs = rows.filter((r) => !r.staff);
  const withProfile = studs.filter((r) => r.name || r.school || r.major);
  const schools = tally(withProfile.map((r) => cleanSchool(r.school)));
  const majors = tally(withProfile.map((r) => cleanMajor(r.major)));
  const years = tally(withProfile.map((r) => (/^\d{4}$/.test(String(r.gradYear || "")) ? String(r.gradYear) : "")));
  const going = tally(studs.filter((r) => r.orbit_fair_on === true && r.orbit_fair).map((r) => r.orbit_fair));
  const len = (v) => (Array.isArray(v) ? v.length : 0);
  const heard = tally(studs.map((r) => (r.heard_from && typeof r.heard_from === "object" ? String(r.heard_from.src || "") : "")));
  return {
    profiles: withProfile.length, publicProfiles: studs.filter((r) => r.profile_public === true).length,
    openToEmployers: studs.filter((r) => r.open === "true" || r.open === true).length,
    resumes: studs.filter((r) => r.resume_path).length, qrOn: studs.filter((r) => r.resume_path && r.resume_share === true).length,
    alertsOn: studs.filter((r) => r.alert_on === true).length, remindersOn: studs.filter((r) => r.remind_email === true).length,
    schools: Object.keys(schools).length, topSchools: top(schools), majors: Object.keys(majors).length, topMajors: top(majors),
    gradYears: Object.entries(years).sort((a, b) => a[0].localeCompare(b[0])),
    saved: studs.reduce((t, r) => t + len(r.saved), 0), savers: studs.filter((r) => len(r.saved)).length,
    apps: studs.reduce((t, r) => t + len(r.apps), 0), trackers: studs.filter((r) => len(r.apps)).length,
    follows: studs.reduce((t, r) => t + len(r.starred), 0), followers: studs.filter((r) => len(r.starred)).length,
    fairsGoing: Object.entries(going).map(([id, v]) => { const f = fairs.get(id); return [f ? `${f.name}${f.school ? " · " + f.school : ""}` : id, v, f?.date || ""]; })
      .filter((x) => !x[2] || x[2] >= today).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, v, date]) => [name, v, date]),
    heard: top(heard, 8),
  };
}

/** Apply clicks per day / company / job type → totals for today, 7 and 30 days, by type, top companies, last 30 days by day. */
export function clickStats(rows, names = new Map(), now = Date.now()) {
  const day = (d) => Date.parse(d + "T12:00:00Z");
  const within = (d, days) => day(d) > now - days * DAY;
  const sum = (a) => a.reduce((t, r) => t + n(r.n), 0);
  const last30 = rows.filter((r) => within(r.day, 30));
  const byKind = {}, byCo = {}, byDay = {};
  for (const r of last30) { byKind[r.kind] = (byKind[r.kind] || 0) + n(r.n); byCo[r.company_id] = (byCo[r.company_id] || 0) + n(r.n); byDay[r.day] = (byDay[r.day] || 0) + n(r.n); }
  const days = Array.from({ length: 30 }, (_, i) => new Date(now - (29 - i) * DAY).toISOString().slice(0, 10)).map((d) => [d, byDay[d] || 0]);
  return { today: sum(rows.filter((r) => within(r.day, 1))), d7: sum(rows.filter((r) => within(r.day, 7))), d30: sum(last30), all: sum(rows),
    byKind: top(byKind), topCompanies: top(byCo, 10).map(([id, v]) => [names.get(id) || id, v]), days, since: rows.length ? rows.map((r) => r.day).sort()[0] : null };
}

/** Business side: pages by status (markers and co-owner links left out), leads, ATS, paid placements. */
export function employerStats(emps, leads, featured) {
  const real = emps.filter((e) => !/^member:/.test(e.reviewed_by || "") && !["deleted", "removed"].includes(e.reviewed_by || ""));
  const kind = (e) => (e.profile?.kind === "recruiter" ? "recruiter" : "company");
  const st = (k, s) => real.filter((e) => kind(e) === k && e.status === s).length;
  const month = Date.now() - 30 * DAY;
  return {
    companies: { verified: st("company", "verified"), pending: st("company", "pending"), unfinished: st("company", "new"), rejected: st("company", "rejected") },
    recruiters: { verified: st("recruiter", "verified"), pending: st("recruiter", "pending") },
    atsConnected: real.filter((e) => e.ats && e.ats.kind).length,
    leads: leads.length, leads30: leads.filter((l) => Date.parse(l.created_at) > month).length,
    scanned: leads.filter((l) => l.via === "scan").length, sentToAts: leads.filter((l) => l.ats_status === "sent").length,
    companiesWithLeads: new Set(leads.map((l) => l.employer_key)).size,
    placements: (featured || []).length,
  };
}

let FAIRS = null;
function fairMap() {
  try { FAIRS ||= new Map(JSON.parse(fs.readFileSync(fileURLToPath(new URL("../fair/fairs.json", import.meta.url)), "utf8")).fairs.map((f) => [f.id, f])); } catch { FAIRS = new Map(); }
  return FAIRS;
}
function featuredList() {
  try { return JSON.parse(fs.readFileSync(fileURLToPath(new URL("../fair/featured.json", import.meta.url)), "utf8")).featured || []; } catch { return []; }
}

/** Everything for the Audience section. Each part fails on its own (null + a plain note), never the whole page. */
export async function audience(deps = {}) {
  const notes = [];
  const part = async (name, fn) => { try { return await fn(); } catch (e) { notes.push(name); console.error("[audience]", name, e?.message); return null; } };
  const COLS = "clerk_user_id,handle,profile_public,resume_path,resume_share,orbit_fair,orbit_fair_on,alert_on,remind_email,heard_from,apps,saved,starred," +
    "name:profile->>name,school:profile->>school,major:profile->>major,gradYear:profile->>gradYear,staff:profile->>staff,open:profile->>openToEmployers";
  const [users, rows, emps, leads, clicks, links, msgs30, msgsAll] = await Promise.all([
    part("sign-ups (Clerk)", () => clerkUsers(deps)),
    part("student profiles", () => db.selectAllAsAdmin(`user_jobs?select=${COLS}&order=clerk_user_id.asc`)),
    part("business accounts", () => db.selectAllAsAdmin("employers?select=clerk_user_id,status,reviewed_by,profile->>kind,ats&order=clerk_user_id.asc")
      .then((r) => r.map((e) => ({ ...e, profile: { kind: e.kind } })))),
    part("fair leads", () => db.selectAllAsAdmin("fair_leads?select=*&order=id.asc")),
    part("apply clicks", () => db.selectAllAsAdmin(`apply_clicks?select=day,company_id,kind,n&kind=neq.pick&day=gte.${new Date(Date.now() - 400 * DAY).toISOString().slice(0, 10)}&order=day.asc`)),
    // orbit_links has no id column (db.count asks for one), so count the rows themselves
    part("Orbit connections", () => db.selectAllAsAdmin("orbit_links?select=status&status=eq.accepted&order=user_a.asc,user_b.asc").then((r) => r.length)),
    part("messages", () => db.countAsAdmin(`orbit_messages?created_at=gt.${new Date(Date.now() - 30 * DAY).toISOString()}`)),
    part("messages", () => db.countAsAdmin("orbit_messages")),
  ]);
  let names = new Map();
  if (clicks && clicks.length) {
    const ids = [...new Set(clicks.map((r) => r.company_id))].slice(0, 300);
    const cos = await db.selectAsAdmin(`company_candidates?select=id,company&id=in.(${ids.map((x) => `"${x}"`).join(",")})&limit=300`).catch(() => []);
    names = new Map(cos.map((c) => [c.id, c.company]));
  }
  const S = users ? studentStats(users) : null, P = rows ? profileStats(rows, fairMap()) : null;
  return {
    at: new Date().toISOString(), missing: [...new Set(notes)],
    students: S, profiles: P,
    engagement: { connections: links, messages30: msgs30, messages: msgsAll },
    clicks: clicks ? clickStats(clicks, names) : null,
    employers: emps ? employerStats(emps, leads || [], featuredList()) : null,
  };
}
