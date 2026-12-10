// Dec 2 2026 (from the brainstorm, owner: "lets do it"): the advisor Monday email. Every verified faculty/staff member
// (profile.staffVerified) gets one short email on Monday mornings (US Eastern, from the daily reminders cron):
//   · new internships this week for the majors they post to (else their school's biggest majors), near the school first
//   · career fairs coming up at their school
//   · how their posts are doing (RSVPs, opens) and how many of their students are on Beat the Pile
//   · one button: post to your students
// Value without logging in; counts only, never student names. Off with one click (profile.advMail.off, kept by keepPicks),
// at most one every 6 days (profile.advMail.last). "Send me a test" in the Advisor hub sends it now.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { db } from "./db.js";
import { fieldsForMajor } from "./geo.js";
import { shortSchool } from "./schools.js";
import { schoolReach, clicksFor, authorOf } from "./picks.js";
import { upcomingFairs, fairEnd } from "./advisors.js";
import { emailFor, sendEmail } from "./remind.js";

const SITE = "https://www.beatthepile.com";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const FOOTER_ADDR = () => `Beat the Pile, a service of CuzzoCore LLC${process.env.MAIL_ADDRESS ? " · " + process.env.MAIL_ADDRESS : ""}`;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (iso) => { const m = String(iso || "").match(/^\d{4}-(\d{2})-(\d{2})/); return m ? `${MON[+m[1] - 1]} ${+m[2]}` : ""; };
const eastern = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
export const isMonday = (ms) => new Date(eastern(ms) + "T12:00:00Z").getUTCDay() === 1;
const PER_RUN = 200, GAP_DAYS = 6;

let SCHOOLS = null;
function schoolState(id) {
  try { SCHOOLS ||= new Map(JSON.parse(fs.readFileSync(path.join(ROOT, "schools/index.json"), "utf8")).map((r) => [Number(r[0]), r[4]])); } catch { SCHOOLS = new Map(); }
  return SCHOOLS.get(Number(id)) || "";
}

/** The majors this advisor posts to (their posts), else their school's 3 biggest majors on Beat the Pile. */
export function majorsFor(profile, reach) {
  const posted = [...new Set((profile.picks || []).flatMap((p) => p.majors || []))].slice(0, 6);
  return posted.length ? posted : (reach?.majors || []).slice(0, 3).map((m) => m.name);
}
const fieldsOf = (majors) => [...new Set(majors.flatMap((m) => fieldsForMajor(m) || []).filter((f) => f && f !== "engineering"))].slice(0, 8);

/** Everything the email says, from live data. */
export async function digestFor(profile, now = Date.now()) {
  const who = authorOf(profile); if (!who) return null;
  const school = who.school, schoolName = shortSchool(school) || "your school", st = schoolState(school);
  const reach = await schoolReach(school).catch(() => ({ total: 0, alerts: 0, majors: [] }));
  const majors = majorsFor(profile, reach), fields = fieldsOf(majors);
  const since = new Date(now - 7 * 864e5).toISOString();
  let jobs = { all: 0, near: 0, rows: [] };
  if (fields.length) {
    const base = `listings?closed_at=is.null&or=(link_ok.is.null,link_ok.eq.true)&kind=eq.intern&field=in.(${fields.join(",")})&first_seen=gte.${encodeURIComponent(since)}`;
    const [all, near, rows] = await Promise.all([
      db.count(base).catch(() => 0),
      st ? db.count(`${base}&state=eq.${st}`).catch(() => 0) : 0,
      db.selectAsAdmin(`${base.replace("listings?", "listings?select=company,title,location,state,url&")}${st ? `&state=eq.${st}` : ""}&order=first_seen.desc&limit=5`).catch(() => []),
    ]);
    jobs = { all, near, rows };
  }
  const fairs = upcomingFairs(school).slice(0, 2).map((f) => ({ name: f.name, date: fairEnd(f, true), n: (f.companies || []).length }));
  const today = eastern(now);
  const live = (profile.picks || []).filter((p) => !p.date && !p.deadline ? true : String(p.date || p.deadline) >= today);
  const clicks = await clicksFor(live.map((p) => p.id)).catch(() => ({}));
  const posts = live.slice(0, 5).map((p) => ({ title: p.title, going: Array.isArray(p.going) ? p.going.length : 0, opens: (clicks[p.id] || {}).d30 || 0, rsvp: !!p.rsvp }));
  return { name: String(profile.name || "").split(" ")[0], school, schoolName, st, majors, fields, jobs, fairs, posts, students: reach.total || 0, alerts: reach.alerts || 0 };
}

export function buildDigest(d, unsubToken) {
  const unsub = `${SITE}/api/me?unsub=${encodeURIComponent(unsubToken)}&k=advisor`;
  const who = d.majors.length ? d.majors.slice(0, 3).join(", ") + (d.majors.length > 3 ? " and more" : "") : "your students";
  const jobsLink = `${SITE}/jobs/?major=${encodeURIComponent(d.fields.join(","))}&mn=${encodeURIComponent(d.majors[0] || "")}${d.st ? "&state=" + d.st : ""}&kind=intern`;
  const subject = d.jobs.all ? `${d.jobs.all.toLocaleString("en-US")} new internships this week for ${d.majors[0] || "your"} students` : `Your week on Beat the Pile, ${d.schoolName}`;
  const h2 = (t) => `<h2 style="font-size:16px;margin:20px 0 6px;color:#060A2C">${esc(t)}</h2>`;
  const row = (l, r) => `<tr><td style="padding:7px 0;border-top:1px solid #E3E7ED">${l}</td><td style="padding:7px 0;border-top:1px solid #E3E7ED;text-align:right;white-space:nowrap;color:#3D4A60">${r}</td></tr>`;
  const jobsHtml = d.fields.length ? `${h2(`New internships for ${who}`)}
<p style="margin:0 0 8px;font-size:15px;line-height:1.5">${d.jobs.all.toLocaleString("en-US")} posted this week on companies' own job boards${d.st ? `, ${d.jobs.near.toLocaleString("en-US")} in ${esc(d.st)}` : ""}.</p>
${d.jobs.rows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:1.4">${d.jobs.rows.map((j) => row(`<b>${esc(j.company)}</b><br><span style="color:#5B6675">${esc(j.title)}</span>`, esc(j.location || j.state || ""))).join("")}</table>` : ""}
<p style="margin:8px 0 0;font-size:14px"><a href="${jobsLink}" style="color:#3A5A00;font-weight:600">See them all</a> · share the link in your newsletter</p>` : "";
  const fairsHtml = d.fairs.length ? `${h2(`Coming up at ${d.schoolName}`)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">${d.fairs.map((f) => row(`<b>${esc(f.name)}</b>`, `${esc(md(f.date))}${f.n ? ` · ${f.n} companies listed` : ""}`)).join("")}</table>
<p style="margin:8px 0 0;font-size:14px"><a href="${SITE}/advisors/#fairs" style="color:#3A5A00;font-weight:600">Which companies are hiring your majors</a></p>` : "";
  const postsHtml = d.posts.length ? `${h2("Your posts")}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">${d.posts.map((p) => row(esc(p.title), `${p.rsvp ? `${p.going} going · ` : ""}${p.opens} opens (30 days)`)).join("")}</table>` : "";
  const html = `<!doctype html><body style="margin:0;background:#F6F7F9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#060A2C">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:560px;background:#fff;border:1px solid #E3E7ED;border-radius:12px" cellpadding="0" cellspacing="0"><tr><td style="padding:22px 24px">
<div style="font-weight:700;color:#4A7000;font-size:14px">Beat the Pile · for career specialists</div>
<h1 style="font-size:20px;margin:10px 0 6px">${d.name ? `Good morning, ${esc(d.name)}` : "Good morning"}</h1>
<p style="margin:0;font-size:15px;line-height:1.5;color:#1A2230">Here's your week for ${esc(d.schoolName)}. ${d.students ? `${d.students.toLocaleString("en-US")} of your students are on Beat the Pile${d.alerts ? `, ${d.alerts.toLocaleString("en-US")} with weekly job emails on` : ""}.` : ""}</p>
${jobsHtml}${fairsHtml}${postsHtml}
<p style="margin:22px 0 0"><a href="${SITE}/advisors/#post" style="display:inline-block;background:#4A7000;color:#fff;text-decoration:none;font-weight:700;border-radius:999px;padding:11px 20px">Post to your students</a>
<a href="${SITE}/advisors/#office-dash" style="display:inline-block;margin-left:10px;color:#3A5A00;font-weight:600;text-decoration:none;padding:11px 4px">Open your Office</a></p>
<p style="color:#5E6A80;font-size:12px;margin:22px 0 0">You get this because you're a verified career specialist on Beat the Pile. Counts only: we never share student names in this email. <a href="${unsub}" style="color:#3D4A60">Unsubscribe</a> · <a href="${SITE}/advisors/" style="color:#3D4A60">Career specialist hub</a><br>${esc(FOOTER_ADDR())}</p>
</td></tr></table></td></tr></table></body>`;
  const text = [`Your week on Beat the Pile, ${d.schoolName}`, d.fields.length ? `New internships for ${who}: ${d.jobs.all} this week${d.st ? `, ${d.jobs.near} in ${d.st}` : ""}. ${jobsLink}` : "",
    ...d.fairs.map((f) => `${f.name}: ${md(f.date)}`), ...d.posts.map((p) => `${p.title}: ${p.rsvp ? p.going + " going, " : ""}${p.opens} opens`),
    `Post to your students: ${SITE}/advisors/#post`, `Unsubscribe: ${unsub}`].filter(Boolean).join("\n");
  return { subject, html, text, unsub };
}

const token = () => crypto.randomBytes(18).toString("base64url");

/** Monday run (from the daily cron). deps: { mutate }. */
export async function runAdvisorDigest(now = Date.now(), deps = {}) {
  if (!process.env.RESEND_API_KEY) return { skipped: "no RESEND_API_KEY", sent: 0 };
  if (!deps.force && !isMonday(now)) return { skipped: "not Monday", sent: 0 };
  const rows = await db.selectAllAsAdmin("user_jobs?select=clerk_user_id,remind_unsub,profile&order=clerk_user_id.asc").catch(() => []);
  const staff = rows.filter((r) => r.profile?.staffVerified?.schoolId && !r.profile?.advMail?.off);
  let sent = 0, noEmail = 0, failed = 0;
  for (const r of staff) {
    if (sent >= PER_RUN) break;
    const last = Date.parse(r.profile?.advMail?.last || "");
    if (last && now - last < GAP_DAYS * 864e5) continue;
    try {
      const out = await sendTo(r.clerk_user_id, r, now, deps);
      if (out === "noemail") noEmail++; else if (out) sent++;
    } catch (e) { failed++; console.warn("[career specialist mail]", e.message); }
  }
  return { advisors: staff.length, sent, noEmail, failed };
}
async function sendTo(uid, r, now, deps) {
  const d = await digestFor(r.profile || {}, now); if (!d) return null;
  const to = await emailFor(uid); if (!to) return "noemail";
  let tok = r.remind_unsub;
  if (!tok) { const m = await deps.mutate(uid, (x) => ({ remind_unsub: x.remind_unsub || token() })); tok = m?.row?.remind_unsub || m?.remind_unsub; }
  if (!tok) return null;
  await sendEmail(to, { ...buildDigest(d, tok), bulk: true });
  await deps.mutate(uid, (x) => ({ profile: { ...(x.profile || {}), advMail: { ...(x.profile?.advMail || {}), last: new Date(now).toISOString() } } }));
  return true;
}

/** Advisor hub: adv_mail {on} turns the Monday email on/off · adv_mail_test sends it to you now. deps: { loadRow, mutate } */
export async function advMailAction(uid, action, body, deps) {
  const row = await deps.loadRow(uid);
  if (!authorOf(row?.profile || {})) return { status: 403, body: { error: "For verified faculty and staff." } };
  if (action === "adv_mail") {
    const on = body.on !== false;
    await deps.mutate(uid, (x) => ({ profile: { ...(x.profile || {}), advMail: { ...(x.profile?.advMail || {}), off: !on } } }));
    return { status: 200, body: { on } };
  }
  if (!process.env.RESEND_API_KEY) return { status: 503, body: { error: "Email isn't set up right now." } };
  if (deps.rateOk && !(await deps.rateOk(`advmail-test:${uid}`, 3600, 3))) return { status: 429, body: { error: "You can send yourself 3 tests an hour." } };
  const d = await digestFor(row.profile || {}); if (!d) return { status: 403, body: { error: "For verified faculty and staff." } };
  const to = await emailFor(uid); if (!to) return { status: 400, body: { error: "Your sign-in email isn't verified yet." } };
  let tok = row.remind_unsub;
  if (!tok) { await deps.mutate(uid, (x) => ({ remind_unsub: x.remind_unsub || token() })); tok = (await deps.loadRow(uid))?.remind_unsub; }
  await sendEmail(to, buildDigest(d, tok || "none"));
  return { status: 200, body: { ok: true, to: to.replace(/^(.).*(@.*)$/, "$1…$2") } };
}
