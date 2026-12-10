// lib/bizmail.js — the employer Monday recap (Dec 5 2026, owner: "reasons to come back" for employers; research: early-talent
// teams' top asks are proving ROI to their boss and less admin). OPT-IN ONLY: a verified company turns it on from Business home
// ("Email me a Monday recap"), nothing is sent until they do. One short email on Monday mornings (US Eastern, daily reminders
// cron): last week's Apply clicks + students met (the Results page numbers), live jobs, the next fair with "on their plan",
// and the top schools from Compare schools. Counts only, never a student's name. One-click unsubscribe (k=bizrecap).
// State lives raw on the employers row as profile.recap {on, tok, last}: outside cleanBizProfile so it never reaches a public page;
// biz_save keeps it (lib/employer.js).
import crypto from "node:crypto";
import { db } from "./db.js";
import { bizResults, bizSchools } from "./leads.js";
import { sendEmail } from "./remind.js";
import { isMonday } from "./advisormail.js";

const SITE = "https://www.beatthepile.com";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const FOOTER_ADDR = () => `Beat the Pile, a service of CuzzoCore LLC${process.env.MAIL_ADDRESS ? " · " + process.env.MAIL_ADDRESS : ""}`;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (iso) => { const m = String(iso || "").match(/^\d{4}-(\d{2})-(\d{2})/); return m ? `${MON[+m[1] - 1]} ${+m[2]}` : ""; };
const n = (x) => Number(x || 0).toLocaleString("en-US");
export const GAP_DAYS = 6, PER_RUN = 150;
export const newToken = () => crypto.randomBytes(18).toString("base64url");

/** Pure: what the recap says, from bizResults + bizSchools bodies. Last week = the last FULL week in results.weeks. */
export function recapData(results, schools) {
  const w = results.weeks || [], last = w.length >= 2 ? w[w.length - 2] : w[w.length - 1] || { clicks: 0, scanned: 0, booth: 0, rsvp: 0, week: "" };
  const jobs = Object.values(results.liveJobs || {}).reduce((a, b) => a + (b || 0), 0);
  const plan = (results.plans || [])[0] || null;
  const top = ((schools && schools.schools) || []).filter((s) => s.open > 0).slice(0, 3).map((s) => ({ name: s.name, open: s.open, inFields: s.inFields }));
  return { company: results.company || "your company", week: last.week, clicks: last.clicks || 0, met: (last.scanned || 0) + (last.booth || 0), rsvp: last.rsvp || 0,
    jobs, followers: results.interest?.followers || 0, plan: plan ? { name: plan.name, school: plan.school, date: plan.date, n: plan.n || 0 } : null, schools: top };
}

export function buildRecap(d, tok) {
  const unsub = `${SITE}/api/me?unsub=${encodeURIComponent(tok)}&k=bizrecap`;
  const subject = d.clicks ? `${n(d.clicks)} Apply click${d.clicks === 1 ? "" : "s"} for ${d.company} last week` : `Your week on Beat the Pile, ${d.company}`;
  const row = (l, r) => `<tr><td style="padding:8px 0;border-top:1px solid #E3E7ED">${l}</td><td style="padding:8px 0;border-top:1px solid #E3E7ED;text-align:right;white-space:nowrap;font-weight:700">${r}</td></tr>`;
  const h2 = (t) => `<h2 style="font-size:16px;margin:20px 0 6px;color:#060A2C">${esc(t)}</h2>`;
  const html = `<!doctype html><body style="margin:0;background:#F6F7F9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#060A2C">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:560px;background:#fff;border:1px solid #E3E7ED;border-radius:12px" cellpadding="0" cellspacing="0"><tr><td style="padding:22px 24px">
<div style="font-weight:700;color:#4A7000;font-size:14px">Beat the Pile · Business</div>
<h1 style="font-size:20px;margin:10px 0 6px">Your week, ${esc(d.company)}</h1>
<p style="margin:0;font-size:15px;line-height:1.5;color:#1A2230">Live counts from Beat the Pile${d.week ? ` for the week of ${esc(md(d.week))}` : ""}. Nothing estimated.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;margin-top:12px">
${row("Apply clicks to your own job postings", n(d.clicks))}${row("Students met (scans, booth QR)", n(d.met))}${d.rsvp ? row("Info session RSVPs", n(d.rsvp)) : ""}${row("Your jobs students can see now", n(d.jobs))}${row("Students who follow you", n(d.followers))}</table>
${d.plan ? `${h2(`Next fair: ${d.plan.name}`)}<p style="margin:0;font-size:15px;line-height:1.5">${esc([d.plan.school, md(d.plan.date)].filter(Boolean).join(" · "))}. <b>${n(d.plan.n)}</b> student${d.plan.n === 1 ? " has" : "s have"} you on their plan.</p>` : ""}
${d.schools.length ? `${h2("Where your students are")}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">${d.schools.map((s) => row(esc(s.name), `${n(s.open)} open to employers${s.inFields != null ? ` · ${n(s.inFields)} in what you hire` : ""}`)).join("")}</table>` : ""}
<p style="margin:22px 0 0"><a href="${SITE}/business/results/" style="display:inline-block;background:#4A7000;color:#fff;text-decoration:none;font-weight:700;border-radius:999px;padding:11px 20px">See your results</a>
<a href="${SITE}/business/schools/" style="display:inline-block;margin-left:10px;color:#3A5A00;font-weight:600;text-decoration:none;padding:11px 4px">Compare schools</a></p>
<p style="color:#5E6A80;font-size:12px;margin:22px 0 0">You get this because you turned on the Monday recap for your company page. Counts only: we never share student names in this email. <a href="${unsub}" style="color:#3D4A60">Unsubscribe</a> · <a href="${SITE}/business/home/" style="color:#3D4A60">Business home</a><br>${esc(FOOTER_ADDR())}</p>
</td></tr></table></td></tr></table></body>`;
  const text = [`Your week on Beat the Pile, ${d.company}`, `Apply clicks: ${d.clicks}`, `Students met: ${d.met}`, d.rsvp ? `RSVPs: ${d.rsvp}` : "", `Jobs students see: ${d.jobs}`, `Followers: ${d.followers}`,
    d.plan ? `Next fair: ${d.plan.name} (${md(d.plan.date)}), ${d.plan.n} on their plan` : "", ...d.schools.map((s) => `${s.name}: ${s.open} open to employers`),
    `Results: ${SITE}/business/results/`, `Unsubscribe: ${unsub}`].filter(Boolean).join("\n");
  return { subject, html, text, unsub };
}

async function digest(uid) {
  const [r, s] = await Promise.all([bizResults(uid), bizSchools(uid).catch(() => ({ status: 500 }))]);
  if (r.status !== 200) return null;
  return recapData(r.body, s.status === 200 ? s.body : null);
}
const setRecap = (uid, row, patch) => db.update(`employers?clerk_user_id=eq.${encodeURIComponent(uid)}`, { profile: { ...(row.profile || {}), recap: { ...(row.profile?.recap || {}), ...patch } } });

/** Monday run (daily cron). Only rows that turned it on; verified, not removed. */
export async function runBizRecap(now = Date.now(), deps = {}) {
  if (!process.env.RESEND_API_KEY) return { skipped: "no RESEND_API_KEY", sent: 0 };
  if (!deps.force && !isMonday(now)) return { skipped: "not Monday", sent: 0 };
  const rows = await db.selectAllAsAdmin("employers?select=clerk_user_id,status,reviewed_by,work_email,profile&order=clerk_user_id.asc").catch(() => []);
  const on = rows.filter((r) => r.profile?.recap?.on === true && r.status === "verified" && r.work_email && r.profile?.recap?.tok);
  let sent = 0, failed = 0;
  for (const r of on) {
    if (sent >= PER_RUN) break;
    const last = Date.parse(r.profile.recap.last || "");
    if (last && now - last < GAP_DAYS * 864e5) continue;
    try {
      const d = await digest(r.clerk_user_id); if (!d) continue;
      await sendEmail(r.work_email, { ...buildRecap(d, r.profile.recap.tok), bulk: true });
      await setRecap(r.clerk_user_id, r, { last: new Date(now).toISOString() });
      sent++;
    } catch (e) { failed++; console.warn("[biz recap]", e.message); }
  }
  return { optedIn: on.length, sent, failed };
}

/** Business home: biz_recap {on} · biz_recap_test (sends it to your work email now, 3 an hour). deps: { loadEmp, rateOk } */
export async function bizRecapAction(uid, action, body, deps) {
  const row = await deps.loadEmp(uid);
  if (!row || row.status !== "verified" || row.reviewed_by === "removed") return { status: 403, body: { error: "The Monday recap opens once your company is verified." } };
  if (action === "biz_recap") {
    const on = body.on === true;
    await setRecap(uid, row, { on, tok: row.profile?.recap?.tok || newToken() });
    return { status: 200, body: { on } };
  }
  if (!process.env.RESEND_API_KEY) return { status: 503, body: { error: "Email isn't set up right now." } };
  if (!row.work_email) return { status: 400, body: { error: "Confirm your work email first." } };
  if (deps.rateOk && !(await deps.rateOk(`bizrecap-test:${uid}`, 3600, 3))) return { status: 429, body: { error: "You can send yourself 3 a hour." } };
  const d = await digest(uid); if (!d) return { status: 403, body: { error: "The Monday recap opens once your company is verified." } };
  const tok = row.profile?.recap?.tok || newToken();
  if (!row.profile?.recap?.tok) await setRecap(uid, row, { tok, on: row.profile?.recap?.on === true });
  await sendEmail(row.work_email, buildRecap(d, tok));
  return { status: 200, body: { ok: true, to: row.work_email.replace(/^(.).*(@.*)$/, "$1…$2") } };
}
