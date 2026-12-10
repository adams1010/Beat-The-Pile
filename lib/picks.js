// Advisor picks (Dec 1 2026, owner: advisors who work in Handshake all day hate it, so make their job easier).
// A verified faculty or staff member (profile.staffVerified, lib/staffcheck.js) posts an opportunity once: an internship,
// event, research spot, scholarship… Students at that school see it on /picks/ and on /jobs, their major's picks first.
// The advisor sees how many students opened each one: totals only, never who (apply_clicks rows, kind "pick").
// Stored in user_jobs.profile.picks (server-owned, kept across profile saves like staffVerified), so no new table.
// Owners can post too (to try it with an advisor in the room); their picks say "Beat the Pile team", never a school role.
import crypto from "node:crypto";
import { db } from "./db.js";
import { fieldsForMajor } from "./geo.js";
import { shortSchool } from "./schools.js";
import { sameMajor, majorKey } from "./orbit.js";
// Dec 10 (owner): "Academic advisor" is still the stored role, but people read "Career specialist"
export const roleName = (r) => r === "Academic advisor" ? "Career specialist" : r;
// Dec 2 (owner, after the Alyssa meeting): the advisor hub. Advisors send events and announcements to ONLY the majors and
// class years they choose (students outside them never see it), with companies attending, RSVPs (the advisor gets the
// attendance list: name, major, class year), reach counts per major, and the same posts land in each student's weekly email.

export const KINDS = { event: "Event", announcement: "Announcement", deadline: "Deadline", internship: "Internship", job: "Job", research: "Research", scholarship: "Scholarship", program: "Program", other: "Other" };
const NEEDS_LINK = new Set(["internship", "job", "research", "scholarship", "program", "other"]);   // events, announcements and deadlines can stand on their own
export const MAX_GOING = 3000;
export const MAX_PICKS = 40;
const t = (s, n) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const day = (d = new Date()) => d.toISOString().slice(0, 10);

/** One pick from the form → a clean pick, or { error }. */
export function cleanPick(p = {}) {
  const title = t(p.title, 120); if (title.length < 3) return { error: "Give it a title." };
  const kind = KINDS[p.kind] ? p.kind : "other";
  let url = t(p.url, 600);
  if (url || NEEDS_LINK.has(kind)) { try { const u = new URL(url); if (u.protocol !== "https:") throw 0; url = u.href; } catch { return { error: url ? "Links need to start with https://" : "Add the https:// link students should open." }; } }
  const majors = [...new Set((Array.isArray(p.majors) ? p.majors : String(p.majors || "").split(",")).map((m) => t(m, 80)).filter(Boolean))].slice(0, 24);
  const years = [...new Set((Array.isArray(p.years) ? p.years : String(p.years || "").split(",")).map((y) => parseInt(y, 10)).filter((y) => y >= 2024 && y <= 2036))].sort().slice(0, 8);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || "")) ? p.date : "";
  if (kind === "deadline" && !/^\d{4}-\d{2}-\d{2}$/.test(String(p.deadline || p.date || ""))) return { error: "Pick the deadline date." };
  const companies = [...new Set((Array.isArray(p.companies) ? p.companies : String(p.companies || "").split(",")).map((c) => t(c, 80)).filter(Boolean))].slice(0, 30);
  return { pick: { id: /^[a-f0-9]{10}$/.test(String(p.id || "")) ? p.id : crypto.randomBytes(5).toString("hex"), title, org: t(p.org, 80), url,
    kind, majors, deadline: /^\d{4}-\d{2}-\d{2}$/.test(String(p.deadline || "")) ? p.deadline : kind === "deadline" ? date : "", note: t(p.note, 600),
    date: kind === "deadline" ? "" : date, time: t(p.time, 40), place: t(p.place, 120), companies, years,
    only: p.only === true && (majors.length > 0 || years.length > 0),          // true = ONLY these majors / class years see it
    rsvp: kind === "event" && p.rsvp !== false } };
}

/** The last day a post is shown: the event date, else the deadline, else never ends. */
export const endsOn = (p) => p.kind === "event" && p.date ? p.date : p.deadline || "";
/** Who may see a post. viewer = { major, grad } from the student's own profile (signed in), or {} when signed out.
 *  Targeted (only) posts need a major/class year that matches; "everyone, these majors first" posts show to all. */
export function visibleTo(p, viewer = {}) {
  if (!p.only) return true;
  if (p.majors?.length && !(viewer.major && p.majors.some((m) => sameMajor(m, viewer.major) || String(m).toLowerCase() === String(viewer.major).toLowerCase()))) return false;
  if (p.years?.length && !(viewer.grad && p.years.includes(Number(viewer.grad)))) return false;
  return true;
}
const goingKey = (uid) => crypto.createHash("sha256").update("btp-going:" + uid).digest("hex").slice(0, 20);

/** Keep the author's picks when they save their profile (the profile form never sends them). */
export const keepPicks = (base) => ({ ...(Array.isArray(base?.picks) && base.picks.length ? { picks: base.picks } : {}),
  ...(base?.advMail && typeof base.advMail === "object" ? { advMail: base.advMail } : {}) });   // Dec 2: the career specialist Monday email setting is server-owned too

/** Who may post, and as what. */
export function authorOf(profile = {}, admin = false) {
  const v = profile.staffVerified;
  if (v && v.schoolId) return { school: Number(v.schoolId), label: [roleName(v.role), shortSchool(v.schoolId)].filter(Boolean).join(" · ") };
  if (admin && profile.schoolId) return { school: Number(profile.schoolId), label: "Beat the Pile team" };
  return null;
}

const asFields = (m) => fieldsForMajor(m) || [];
/** Does this pick fit a student's major? No majors on the pick = every major. */
export function fits(pick, major) {
  if (!pick.majors?.length) return true;
  if (!major) return false;
  const m = String(major).toLowerCase();
  if (pick.majors.some((x) => x.toLowerCase() === m || sameMajor(x, major))) return true;
  const mine = new Set(asFields(major).filter((f) => f !== "engineering"));
  return pick.majors.some((x) => asFields(x).some((f) => mine.has(f)));
}

/** Clicks per pick id: { all, d30 }. */
export async function clicksFor(ids) {
  if (!ids.length) return {};
  const since = day(new Date(Date.now() - 30 * 864e5));
  const rows = await db.selectAllAsAdmin(`apply_clicks?select=day,company_id,n&kind=eq.pick&company_id=in.(${ids.map((i) => `"pick:${i}"`).join(",")})&order=day.asc`).catch(() => []);
  const out = {};
  for (const r of rows) { const id = String(r.company_id).slice(5); const o = (out[id] ||= { all: 0, d30: 0 }); o.all += r.n || 0; if (r.day >= since) o.d30 += r.n || 0; }
  return out;
}

/** POST actions: picks_mine | picks_save {pick} | picks_delete {id}. deps: { isAdmin(uid), mutate, loadRow(uid) } */
export async function picksAction(uid, action, body, deps) {
  const row = await deps.loadRow(uid), profile = row?.profile || {};
  const admin = await deps.isAdmin(uid).catch(() => false);
  const who = authorOf(profile, admin);
  const mine = Array.isArray(profile.picks) ? profile.picks : [];
  if (action === "picks_rsvp") return rsvpPick(uid, String(body.id || ""), body.on !== false, { ...deps, handle: row?.handle || null });
  if (action === "adv_reach") { if (!who) return { status: 403, body: { error: "For verified faculty and staff." } }; return { status: 200, body: await schoolReach(who.school) }; }
  if (action === "picks_mine") {
    const c = await clicksFor(mine.map((p) => p.id));
    return { status: 200, body: { can: !!who, label: who?.label || null, school: who ? shortSchool(who.school) : null, schoolId: who?.school || null, mail: !profile.advMail?.off,
      picks: mine.map((p) => { const g = Array.isArray(p.going) ? p.going : [];
        return { ...p, going: g.length, goingList: g.map((x) => ({ name: x.name, major: x.major, grad: x.grad, handle: x.handle, at: x.at })), clicks: c[p.id] || { all: 0, d30: 0 } }; }), kinds: KINDS } };
  }
  if (!who) return { status: 403, body: { error: "Posting picks opens once you're verified as faculty or staff at your school (Profile → Verify you work at your school)." } };
  if (action === "picks_delete") {
    const id = String(body.id || "");
    await deps.mutate(uid, (r) => ({ profile: { ...(r.profile || {}), picks: (r.profile?.picks || []).filter((p) => p.id !== id) } }));
    return { status: 200, body: { ok: true } };
  }
  const c = cleanPick(body.pick || {}); if (c.error) return { status: 400, body: { error: c.error } };
  const pick = { ...c.pick, school: who.school, by: { name: t(profile.name, 60) || "A career specialist", label: who.label, handle: row?.handle || null }, at: new Date().toISOString() };
  let full = false;
  await deps.mutate(uid, (r) => {
    const list = Array.isArray(r.profile?.picks) ? [...r.profile.picks] : [];
    const i = list.findIndex((p) => p.id === pick.id);
    if (i >= 0) list[i] = { ...pick, at: list[i].at || pick.at, edited: pick.at, ...(Array.isArray(list[i].going) ? { going: list[i].going } : {}) };
    else { if (list.length >= MAX_PICKS) { full = true; return {}; } list.unshift(pick); }
    return { profile: { ...(r.profile || {}), picks: list } };
  });
  if (full) return { status: 400, body: { error: `You have ${MAX_PICKS} picks. Delete an old one first.` } };
  return { status: 200, body: { pick } };
}

/** Every post at one school with its author row (scans profiles: picks live in user_jobs.profile.picks). */
async function allPicks() {
  const rows = await db.selectAllAsAdmin(`user_jobs?select=clerk_user_id,picks:profile->picks&order=clerk_user_id.asc`);
  const out = [];
  for (const r of rows) {
    let list = r.picks; if (typeof list === "string") { try { list = JSON.parse(list); } catch { list = null; } }
    if (Array.isArray(list)) for (const p of list) out.push({ p, author: r.clerk_user_id });
  }
  return out;
}
const pub = (p, viewer, uid) => {
  const g = Array.isArray(p.going) ? p.going : [], k = uid ? goingKey(uid) : null;
  return { id: p.id, title: p.title, org: p.org, url: p.url || "", kind: p.kind, kindName: KINDS[p.kind] || "Other", majors: p.majors || [], years: p.years || [], only: !!p.only,
    deadline: p.deadline || "", date: p.date || "", time: p.time || "", place: p.place || "", companies: p.companies || [], note: p.note || "", rsvp: !!p.rsvp,
    going: g.length, ...(k ? { mine: g.some((x) => x.k === k) } : {}),
    at: p.at, by: { name: p.by?.name || "A career specialist", label: String(p.by?.label || "").replace(/^Academic advisor\b/, "Career specialist"), handle: p.by?.handle || null }, ...(viewer.major ? { fit: fits(p, viewer.major) } : {}) };
};
/** Open posts at one school that this viewer may see. viewer: { major, grad } (signed in) or a bare major string (old callers). */
export async function schoolPicks(schoolId, viewer = {}, uid = null) {
  if (typeof viewer === "string") viewer = { major: viewer };
  // only a major/class year read from the signed-in student's own profile unlocks targeted posts; a ?major= in a link just sorts
  const seeAs = viewer.trusted ? viewer : {};
  const id = Number(schoolId); if (!Number.isInteger(id) || id < 100000) return { school: null, picks: [] };
  const today = day(), picks = [];
  for (const { p } of await allPicks()) { const end = endsOn(p); if (Number(p.school) === id && (!end || end >= today) && visibleTo(p, seeAs)) picks.push(pub(p, viewer, uid)); }
  const when = (p) => p.date || p.deadline || "9999";
  picks.sort((a, b) => (viewer.major ? Number(!!b.fit) - Number(!!a.fit) : 0) || String(b.at).localeCompare(String(a.at)));
  return { school: shortSchool(id), schoolId: id, picks, upcoming: picks.filter((p) => p.date).sort((a, b) => when(a).localeCompare(when(b))).map((p) => p.id) };
}

/** A student says "I'm going" (or not) to an advisor's event. The advisor gets name, major and class year. */
export async function rsvpPick(uid, id, on, deps) {
  if (!/^[a-f0-9]{10}$/.test(String(id || ""))) return { status: 400, body: { error: "Which event?" } };
  const me = (await deps.loadRow(uid))?.profile || {};
  const hit = (await allPicks()).find((x) => x.p.id === id);
  if (!hit || !hit.p.rsvp) return { status: 404, body: { error: "That event isn't taking RSVPs." } };
  if (Number(me.schoolId) !== Number(hit.p.school)) return { status: 403, body: { error: "This event is for students at another school." } };
  if (!visibleTo(hit.p, { major: me.major, grad: me.gradYear })) return { status: 403, body: { error: "This event is for other majors." } };
  if (endsOn(hit.p) && endsOn(hit.p) < day()) return { status: 400, body: { error: "This event already happened." } };
  const k = goingKey(uid); let count = 0;
  await deps.mutate(hit.author, (r) => {
    const list = Array.isArray(r.profile?.picks) ? r.profile.picks.map((p) => ({ ...p })) : [];
    const p = list.find((x) => x.id === id); if (!p) return {};
    let g = (Array.isArray(p.going) ? p.going : []).filter((x) => x.k !== k);
    if (on && g.length < MAX_GOING) g.push({ k, name: t(me.name, 60) || "A student", major: t(me.major, 80), grad: Number(me.gradYear) || null, handle: deps.handle || null, at: new Date().toISOString() });
    p.going = g; count = g.length;
    return { profile: { ...(r.profile || {}), picks: list } };
  });
  return { status: 200, body: { ok: true, going: !!on, count } };
}

/** Advisor reach: students on Beat the Pile at the advisor's school, by major and class year (counts only; 1-2 shown as "1-2"). */
export async function schoolReach(schoolId) {
  const rows = await db.selectAllAsAdmin(`user_jobs?select=sid:profile->>schoolId,major:profile->>major,grad:profile->>gradYear,staff:profile->>staff,sv:profile->staffVerified,alert_on&order=clerk_user_id.asc`).catch(() => []);
  const mine = rows.filter((r) => Number(r.sid) === Number(schoolId) && !r.staff && !r.sv);   // Dec 2: verified career specialists aren't students
  const byMajor = new Map(), byYear = {};
  for (const r of mine) {
    const k = majorKey(r.major || ""); if (k) { const e = byMajor.get(k) || { name: r.major, n: 0 }; e.n++; byMajor.set(k, e); }
    const y = Number(r.grad); if (y >= 2024 && y <= 2036) byYear[y] = (byYear[y] || 0) + 1;
  }
  const show = (n) => (n < 3 ? "1-2" : n);
  return { total: mine.length, alerts: mine.filter((r) => r.alert_on === true).length,
    majors: [...byMajor.values()].sort((a, b) => b.n - a.n).map((m) => ({ name: m.name, n: m.n, shown: show(m.n) })),
    years: Object.entries(byYear).sort().map(([y, n]) => ({ year: +y, n, shown: show(n) })) };
}

/** Posts a student should hear about in their weekly email: their school, visible to them, new since `since`, not over. */
export async function picksForEmail(viewer, since, cache) {
  const all = cache || (await allPicks()), today = day();
  return all.map((x) => x.p).filter((p) => Number(p.school) === Number(viewer.schoolId) && String(p.at || "") > String(since || "") && (!endsOn(p) || endsOn(p) >= today) && visibleTo(p, viewer)).slice(0, 5);
}
export { allPicks };

/** A student opened a pick: +1 for that day (totals only). */
export async function pickClick(id) {
  if (!/^[a-f0-9]{10}$/.test(String(id || ""))) return;
  await db.rpc("click_add", { p_company: `pick:${id}`, p_kind: "pick" });
}
