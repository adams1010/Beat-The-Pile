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

export const KINDS = { internship: "Internship", job: "Job", event: "Event", research: "Research", scholarship: "Scholarship", program: "Program", other: "Other" };
export const MAX_PICKS = 40;
const t = (s, n) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const day = (d = new Date()) => d.toISOString().slice(0, 10);

/** One pick from the form → a clean pick, or { error }. */
export function cleanPick(p = {}) {
  const title = t(p.title, 120); if (title.length < 3) return { error: "Give it a title." };
  let url = t(p.url, 600); try { const u = new URL(url); if (u.protocol !== "https:") throw 0; url = u.href; } catch { return { error: "Add the https:// link students should open." }; }
  const majors = [...new Set((Array.isArray(p.majors) ? p.majors : String(p.majors || "").split(",")).map((m) => t(m, 80)).filter(Boolean))].slice(0, 12);
  return { pick: { id: /^[a-f0-9]{10}$/.test(String(p.id || "")) ? p.id : crypto.randomBytes(5).toString("hex"), title, org: t(p.org, 80), url,
    kind: KINDS[p.kind] ? p.kind : "other", majors, deadline: /^\d{4}-\d{2}-\d{2}$/.test(String(p.deadline || "")) ? p.deadline : "", note: t(p.note, 400) } };
}

/** Keep the author's picks when they save their profile (the profile form never sends them). */
export const keepPicks = (base) => (Array.isArray(base?.picks) && base.picks.length ? { picks: base.picks } : {});

/** Who may post, and as what. */
export function authorOf(profile = {}, admin = false) {
  const v = profile.staffVerified;
  if (v && v.schoolId) return { school: Number(v.schoolId), label: [v.role, shortSchool(v.schoolId)].filter(Boolean).join(" · ") };
  if (admin && profile.schoolId) return { school: Number(profile.schoolId), label: "Beat the Pile team" };
  return null;
}

const asFields = (m) => fieldsForMajor(m) || [];
/** Does this pick fit a student's major? No majors on the pick = every major. */
export function fits(pick, major) {
  if (!pick.majors?.length) return true;
  if (!major) return false;
  const m = String(major).toLowerCase();
  if (pick.majors.some((x) => x.toLowerCase() === m)) return true;
  const mine = new Set(asFields(major).filter((f) => f !== "engineering"));
  return pick.majors.some((x) => asFields(x).some((f) => mine.has(f)));
}

/** Clicks per pick id: { all, d30 }. */
async function clicksFor(ids) {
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
  if (action === "picks_mine") {
    const c = await clicksFor(mine.map((p) => p.id));
    return { status: 200, body: { can: !!who, label: who?.label || null, school: who ? shortSchool(who.school) : null, schoolId: who?.school || null,
      picks: mine.map((p) => ({ ...p, clicks: c[p.id] || { all: 0, d30: 0 } })), kinds: KINDS } };
  }
  if (!who) return { status: 403, body: { error: "Posting picks opens once you're verified as faculty or staff at your school (Profile → Verify you work at your school)." } };
  if (action === "picks_delete") {
    const id = String(body.id || "");
    await deps.mutate(uid, (r) => ({ profile: { ...(r.profile || {}), picks: (r.profile?.picks || []).filter((p) => p.id !== id) } }));
    return { status: 200, body: { ok: true } };
  }
  const c = cleanPick(body.pick || {}); if (c.error) return { status: 400, body: { error: c.error } };
  const pick = { ...c.pick, school: who.school, by: { name: t(profile.name, 60) || "An advisor", label: who.label, handle: row?.handle || null }, at: new Date().toISOString() };
  let full = false;
  await deps.mutate(uid, (r) => {
    const list = Array.isArray(r.profile?.picks) ? [...r.profile.picks] : [];
    const i = list.findIndex((p) => p.id === pick.id);
    if (i >= 0) list[i] = { ...pick, at: list[i].at || pick.at, edited: pick.at };
    else { if (list.length >= MAX_PICKS) { full = true; return {}; } list.unshift(pick); }
    return { profile: { ...(r.profile || {}), picks: list } };
  });
  if (full) return { status: 400, body: { error: `You have ${MAX_PICKS} picks. Delete an old one first.` } };
  return { status: 200, body: { pick } };
}

/** Public: open picks at one school (deadline not passed), newest first; `fit` when a major is given. */
export async function schoolPicks(schoolId, major = "") {
  const id = Number(schoolId); if (!Number.isInteger(id) || id < 100000) return { school: null, picks: [] };
  const rows = await db.selectAllAsAdmin(`user_jobs?select=picks:profile->picks&order=clerk_user_id.asc`);
  const today = day();
  const picks = [];
  for (const r of rows) {
    let list = r.picks; if (typeof list === "string") { try { list = JSON.parse(list); } catch { list = null; } }
    if (!Array.isArray(list)) continue;
    for (const p of list) if (Number(p.school) === id && (!p.deadline || p.deadline >= today))
      picks.push({ id: p.id, title: p.title, org: p.org, url: p.url, kind: p.kind, kindName: KINDS[p.kind] || "Other", majors: p.majors || [], deadline: p.deadline || "", note: p.note || "",
        at: p.at, by: { name: p.by?.name || "An advisor", label: p.by?.label || "", handle: p.by?.handle || null }, ...(major ? { fit: fits(p, major) } : {}) });
  }
  picks.sort((a, b) => (major ? Number(!!b.fit) - Number(!!a.fit) : 0) || String(b.at).localeCompare(String(a.at)));
  return { school: shortSchool(id), schoolId: id, picks };
}

/** A student opened a pick: +1 for that day (totals only). */
export async function pickClick(id) {
  if (!/^[a-f0-9]{10}$/.test(String(id || ""))) return;
  await db.rpc("click_add", { p_company: `pick:${id}`, p_kind: "pick" });
}
