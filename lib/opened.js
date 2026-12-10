// lib/opened.js: "We just opened" emails (Nov 30 2026, owners: build everything that makes employers want to be on it).
// When a company a student FOLLOWS opens its internships, the student hears that day: "Boeing just opened internships".
// That's the line we can give employers: "the day your internships open, every student following you gets an email".
//
// An opening = a company with internships first seen in the last day (from their own job board) and none in the 30 days
// before, that we've been reading for at least a week (so a company we just started tracking doesn't look like it "opened").
// Jobs a verified company posts on Beat the Pile count too (a new internship or co-op post, none in the 30 days before).
// Each opening is announced once (durable rate key `opened:<company>` for 25 days). Students: only those who follow the
// company and kept weekly job alerts on (same unsubscribe), at most one of these emails a day. Runs in the daily reminders cron.
import { db } from "./db.js";
import { emailFor, sendEmail } from "./remind.js";
import { cleanBizProfile, isBlocked } from "./employer.js";
import "./srctag.js";

const SITE = "https://www.beatthepile.com";
const DAY = 864e5, PER_RUN = 300;
const enc = encodeURIComponent;
const tag = (u) => (globalThis.btpSrc ? globalThis.btpSrc(u) : u);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** Pure: which followed companies opened. fresh = new internships (last day) grouped by company; earlier(id) / tracked(id)
 *  answer "any internship in the 30 days before?" and "read for a week+?". Tested offline. */
export async function findOpenings(fresh, followed, { earlier, tracked }) {
  const out = [];
  for (const [id, rows] of fresh) {
    if (!followed.has(id)) continue;
    if (await earlier(id)) continue;
    if (!(await tracked(id))) continue;
    out.push({ key: id, follow: [id], company: rows[0].company, roles: rows.slice(0, 4).map((r) => ({ title: r.title, location: r.location || "", url: r.url })), n: rows.length });
  }
  return out;
}
/** Pure: a verified company's own posts that open its season (a new internship/co-op post, none in the 30 days before). */
export function postOpenings(pages, now = Date.now()) {
  const out = [];
  for (const pg of pages) {
    if (isBlocked(pg) || pg.status !== "verified" || !pg.slug) continue;
    const p = cleanBizProfile(pg.profile), posts = p.posts.filter((j) => (j.type === "intern" || j.type === "coop") && j.status === "open");
    const fresh = posts.filter((j) => now - Date.parse(j.posted) < DAY + 2 * 36e5);
    if (!fresh.length || posts.some((j) => !fresh.includes(j) && now - Date.parse(j.posted) < 31 * DAY)) continue;
    out.push({ key: "co-" + pg.slug, follow: [pg.company_id, "co-" + pg.slug].filter(Boolean), company: p.company, n: fresh.length,
      roles: fresh.slice(0, 4).map((j) => ({ title: j.title, location: j.location || "", url: `${SITE}/co/${enc(pg.slug)}` })) });
  }
  return out;
}

export function buildOpened(list, unsubToken) {
  const unsub = `${SITE}/api/me?unsub=${enc(unsubToken)}&k=alerts`;
  const subject = list.length === 1 ? `${list[0].company} just opened internships` : `${list[0].company} and ${list.length - 1} more just opened internships`;
  const block = (o) => `<tr><td style="padding:12px 0;border-top:1px solid #E3E7ED"><b style="font-size:15.5px">${esc(o.company)}</b> <span style="color:#55627A">· ${o.n} new internship${o.n === 1 ? "" : "s"}</span>
    ${o.roles.map((r) => `<br><a href="${esc(tag(r.url))}" style="color:#3A5A00;font-weight:600;text-decoration:none">${esc(r.title)}</a>${r.location ? ` <span style="color:#55627A">· ${esc(r.location)}</span>` : ""}`).join("")}</td></tr>`;
  const html = `<!doctype html><body style="margin:0;background:#EEF1F6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#060A2C">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border:1px solid #DCE2EC;border-radius:12px" cellpadding="0" cellspacing="0"><tr><td style="padding:22px 24px">
<div style="font-weight:700;color:#4A7000;font-size:14px">Beat the Pile</div>
<h1 style="font-size:20px;margin:10px 0 6px">${esc(subject)}</h1>
<p style="margin:0 0 8px;color:#1A2230;font-size:15px;line-height:1.5">You follow ${list.length === 1 ? "them" : "these companies"}, so you're hearing it the day it happens. Early applications get read first.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14.5px;line-height:1.5">${list.slice(0, 5).map(block).join("")}</table>
<p style="margin:18px 0 6px"><a href="${SITE}/jobs/?view=following" style="background:#4A7000;color:#fff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:999px;display:inline-block">See companies you follow</a></p>
</td></tr></table>
<p style="color:#5E6A80;font-size:12px;margin:14px 0 0">You get this because you follow ${list.length === 1 ? esc(list[0].company) : "these companies"} and kept job alerts on. <a href="${unsub}" style="color:#3D4A60">Unsubscribe from job alerts</a> · <a href="${SITE}/u/#settings" style="color:#3D4A60">Email settings</a><br>Beat the Pile, a service of CuzzoCore LLC${process.env.MAIL_ADDRESS ? " · " + process.env.MAIL_ADDRESS : ""}</p>
</td></tr></table></body>`;
  const text = `${subject}\n\n${list.slice(0, 5).map((o) => `${o.company} (${o.n} new)\n${o.roles.map((r) => `- ${r.title}${r.location ? ", " + r.location : ""}\n  ${tag(r.url)}`).join("\n")}`).join("\n\n")}\n\nSee companies you follow: ${SITE}/jobs/?view=following\n\nUnsubscribe: ${unsub}\n`;
  return { subject, html, text, unsub };
}

/** The daily pass. deps: { rateOk } (durable keys, so each opening is announced once and a student gets one of these a day). */
export async function runOpenings(now = Date.now(), deps = {}) {
  if (!process.env.RESEND_API_KEY) return { skipped: "no RESEND_API_KEY", sent: 0 };
  const students = (await db.selectAllAsAdmin("user_jobs?select=clerk_user_id,starred,remind_unsub,alert_on&alert_on=eq.true&order=clerk_user_id.asc").catch(() => []))
    .filter((r) => r.remind_unsub && Array.isArray(r.starred) && r.starred.length);
  if (!students.length) return { followers: 0, openings: 0, sent: 0 };
  const followed = new Set(students.flatMap((r) => r.starred));
  const since = new Date(now - DAY - 2 * 36e5).toISOString(), before = new Date(now - 31 * DAY).toISOString(), week = new Date(now - 7 * DAY).toISOString();
  const rows = await db.selectAllAsAdmin(`listings?select=id,company_id,company,title,location,url,first_seen&kind=eq.intern&closed_at=is.null&first_seen=gte.${enc(since)}&order=id.asc`).catch(() => []);
  const fresh = new Map(); for (const r of rows) { if (!r.company_id) continue; if (!fresh.has(r.company_id)) fresh.set(r.company_id, []); fresh.get(r.company_id).push(r); }
  const board = await findOpenings(fresh, followed, {
    earlier: async (id) => (await db.selectAsAdmin(`listings?select=id&company_id=eq.${enc(id)}&kind=eq.intern&first_seen=lt.${enc(since)}&first_seen=gte.${enc(before)}&limit=1`).catch(() => [1])).length > 0,
    tracked: async (id) => (await db.selectAsAdmin(`listings?select=id&company_id=eq.${enc(id)}&first_seen=lt.${enc(week)}&limit=1`).catch(() => [])).length > 0,
  });
  const pages = await db.selectAsAdmin("employers?select=slug,company_id,profile,status,reviewed_by&status=eq.verified&limit=1000").catch(() => []);
  const all = [...board, ...postOpenings(pages, now)];
  const openings = [];
  for (const o of all) if (!deps.rateOk || (await deps.rateOk(`opened:${o.key}`, 25 * 86400, 1))) openings.push(o);   // announce each once
  let sent = 0, failed = 0, noEmail = 0;
  const reached = {};
  for (const s of students) {
    if (sent >= PER_RUN) break;
    const mine = openings.filter((o) => o.follow.some((k) => s.starred.includes(k)));
    if (!mine.length) continue;
    if (deps.rateOk && !(await deps.rateOk(`opened-mail:${s.clerk_user_id}`, 20 * 3600, 1))) continue;
    try {
      const to = await emailFor(s.clerk_user_id); if (!to) { noEmail++; continue; }
      await sendEmail(to, { ...buildOpened(mine, s.remind_unsub), bulk: true }); sent++;
      for (const o of mine) reached[o.company] = (reached[o.company] || 0) + 1;
    } catch (e) { failed++; console.warn("[opened]", e.message); }
  }
  return { followers: students.length, openings: openings.length, sent, noEmail, failed, reached };
}
