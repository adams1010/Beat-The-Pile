// lib/alerts.js — weekly "new internships for you" emails (Resend). Opt-in only (user_jobs.alert_on), at most one
// email every ALERT_DAYS per student, nothing sent when there's nothing new, one-click unsubscribe in every email.
// What counts as "for you": the major + states the student picked on /jobs when they turned alerts on, plus any
// company they follow. Runs inside the daily Follow-up Emails cron (api/me.js?cron=remind) — no new function file.
import { db } from "./db.js";
import { emailFor, sendEmail } from "./remind.js";
import { FIELD_LABELS } from "./fields.js";
import { fieldsForMajor } from "./geo.js";
import "./srctag.js";   // Nov 30: globalThis.btpSrc, Apply links carry utm_source=beatthepile
const tag = (u) => (globalThis.btpSrc ? globalThis.btpSrc(u) : u);

export const ALERT_DAYS = 7;
const PER_RUN = 300, MAX_ROWS = 12;
const SITE = "https://www.beatthepile.com";
const KEY_OK = /^(all|eng|[a-z_]{2,20})$/;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function cleanMajor(v) { const m = String(v || "all").toLowerCase(); return KEY_OK.test(m) && (m === "all" || m === "eng" || FIELD_LABELS[m]) ? m : "all"; }
export function cleanStates(v) {
  const list = (Array.isArray(v) ? v : String(v || "").split(",")).map((s) => String(s).trim().toUpperCase()).filter((s) => /^[A-Z]{2}$/.test(s));
  return [...new Set(list)].slice(0, 12).join(",");
}
/** Nov 16: alerts start on at sign-up — the profile major's first job area, else every major. */
export function defaultAlertMajor(major) { const fs = (fieldsForMajor(major) || []).filter((k) => FIELD_LABELS[k]); return cleanMajor(fs.length && fs.length <= 2 ? fs[0] : "all"); }   // 3+ areas (psychology…) → every major
export function majorLabel(m) { return m === "all" ? "every major" : m === "eng" ? "engineering" : FIELD_LABELS[m] || "your major"; }

/** Which of `listings` this student should hear about (newest first). Pure — tested offline. */
export function matchesFor(row, listings, now = Date.now()) {
  const since = Math.max(row.alert_last_sent ? Date.parse(row.alert_last_sent) : 0, now - ALERT_DAYS * 864e5);
  const major = cleanMajor(row.alert_major), states = row.alert_states ? row.alert_states.split(",") : [];
  const follow = new Set(row.starred || []);
  const fresh = listings.filter((l) => Date.parse(l.first_seen) > since);
  const inPlace = (l) => !states.length || String(l.state || "").split(",").some((s) => states.includes(s));
  const inMajor = (l) => major === "all" || (major === "eng" ? !!l.match : l.field === major);
  const out = fresh.filter((l) => follow.has(l.company_id) || (inMajor(l) && inPlace(l)));
  return out.sort((a, b) => Date.parse(b.first_seen) - Date.parse(a.first_seen) || String(a.id).localeCompare(String(b.id)));
}

export function jobsLink(row) {
  const q = new URLSearchParams(); const m = cleanMajor(row.alert_major);
  if (m !== "all") q.set("major", m); if (row.alert_states) q.set("state", row.alert_states);
  return `${SITE}/jobs/${q.toString() ? "?" + q : ""}`;
}

const FOOTER_ADDR = `Beat the Pile, a service of CuzzoCore LLC${process.env.MAIL_ADDRESS ? " · " + process.env.MAIL_ADDRESS : ""}`;   // Nov 21: CAN-SPAM wants a postal address (MAIL_ADDRESS in Vercel)
const advWhen = (p) => [p.date ? new Date(p.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : p.deadline ? "Due " + new Date(p.deadline + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "", p.time, p.place].filter(Boolean).join(" · ");
/** Dec 2: "From your advisors" = posts an advisor sent to this student's major/class year since the last email (lib/picks.js). */
export function buildAlert(row, matches, unsubToken, adv = []) {
  const unsub = `${SITE}/api/me?unsub=${encodeURIComponent(unsubToken)}&k=alerts`;
  const n = matches.length, label = majorLabel(cleanMajor(row.alert_major));
  const where = row.alert_states ? row.alert_states.split(",").join(", ") : "the US";
  const subject = (n ? `${n} new ${label === "every major" ? "" : label + " "}internship${n === 1 ? "" : "s"} this week${adv.length ? " + new outreach opportunities" : ""}`
    : `From your advisors: ${adv[0]?.title || "new events"}`).replace(/\s+/g, " ").slice(0, 120);
  const all = jobsLink(row);
  const rows = matches.slice(0, MAX_ROWS).map((l) => `<tr><td style="padding:10px 0;border-top:1px solid #E3E7ED"><a href="${esc(tag(l.url))}" style="color:#060A2C;font-weight:600;text-decoration:none">${esc(l.title)}</a><br><span style="color:#55627A">${esc(l.company)}${l.location ? " · " + esc(l.location) : ""}</span></td></tr>`).join("");
  const html = `<!doctype html><body style="margin:0;background:#EEF1F6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#060A2C">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border:1px solid #DCE2EC;border-radius:12px" cellpadding="0" cellspacing="0"><tr><td style="padding:22px 24px">
<div style="font-weight:700;color:#4A7000;font-size:14px">Beat the Pile</div>
<h1 style="font-size:20px;margin:10px 0 6px">${esc(subject)}</h1>
<p style="margin:0 0 8px;color:#1A2230;font-size:15px;line-height:1.5">Found on company job boards this week, for ${esc(label)} in ${esc(where)}${(row.starred || []).length ? ", plus companies you follow" : ""}. Early applications get read first.</p>
${adv.length ? `<h2 style="font-size:16px;margin:16px 0 4px">Outreach opportunities</h2><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14.5px;line-height:1.45">${adv.map((p) => `<tr><td style="padding:10px 0;border-top:1px solid #E3E7ED"><a href="${SITE}/picks/?school=${esc(p.school)}#p-${esc(p.id)}" style="color:#060A2C;font-weight:600;text-decoration:none">${esc(p.title)}</a><br><span style="color:#55627A">${esc([advWhen(p), p.by?.name ? "from " + p.by.name : ""].filter(Boolean).join(" · "))}</span></td></tr>`).join("")}</table>` : ""}
${n ? `${adv.length ? `<h2 style="font-size:16px;margin:16px 0 4px">New internships</h2>` : ""}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14.5px;line-height:1.45">${rows}</table>` : ""}
${n > MAX_ROWS ? `<p style="color:#55627A;font-size:13.5px">…and ${n - MAX_ROWS} more.</p>` : ""}
<p style="margin:18px 0 6px"><a href="${all}" style="background:#4A7000;color:#fff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:999px;display:inline-block">See all on Beat the Pile</a></p>
</td></tr></table>
<p style="color:#5E6A80;font-size:12px;margin:14px 0 0">You get weekly job alerts from Beat the Pile because you kept them on at sign-up. <a href="${unsub}" style="color:#3D4A60">Unsubscribe</a> · <a href="${SITE}/u/#settings" style="color:#3D4A60">Email settings</a><br>${FOOTER_ADDR}</p>
</td></tr></table></body>`;
  const text = `${subject}\n\n${adv.length ? `From your advisors:\n${adv.map((p) => `- ${p.title}${advWhen(p) ? ", " + advWhen(p) : ""}\n  ${SITE}/picks/?school=${p.school}#p-${p.id}`).join("\n")}\n\n` : ""}${matches.slice(0, MAX_ROWS).map((l) => `- ${l.title}, ${l.company}${l.location ? ", " + l.location : ""}\n  ${tag(l.url)}`).join("\n")}\n\nSee all: ${all}\n\nUnsubscribe: ${unsub}\n`;
  return { subject, html, text, unsub };
}

/** Listings first seen in the last ALERT_DAYS (+1 day slack), open only. Paged: PostgREST gives ≤1000 rows per request. */
export async function freshListings(now = Date.now()) {
  const since = new Date(now - (ALERT_DAYS + 1) * 864e5).toISOString();
  const q = `listings?select=id,company_id,company,title,location,state,url,match,field,first_seen&closed_at=is.null&or=(link_ok.is.null,link_ok.eq.true)&first_seen=gte.${since}&order=first_seen.desc,id.asc`;
  const out = [];
  // Nov 17: the first weekly run timed out (anon role's short statement timeout + deep offsets over ~50k rows). Service role,
  // index listings_open_first_seen (first_seen desc, id) where closed_at is null, and one retry per page.
  // Keyset paging (offsets past ~20k took 6 s each on the Nano database): next page = rows after the last (first_seen, id).
  let after = "";
  for (let i = 0; i < 80; i++) {
    const url = `${q}${after}&limit=1000`;
    let page; try { page = await db.selectAsAdmin(url); } catch { page = await db.selectAsAdmin(url); }
    out.push(...page); if (page.length < 1000) break;
    const last = page[page.length - 1], fs = encodeURIComponent(last.first_seen), id = encodeURIComponent(`"${String(last.id).replace(/"/g, "")}"`);
    after = `&and=(or(first_seen.lt.${fs},and(first_seen.eq.${fs},id.gt.${id})))`; }
  return out;
}

/** The daily pass. Each student gets at most one email every ALERT_DAYS, and only when something new matched. */
export async function runAlerts(now = Date.now()) {
  if (!process.env.RESEND_API_KEY) return { skipped: "no RESEND_API_KEY", sent: 0 };
  const rows = await db.selectAsAdmin(`user_jobs?select=clerk_user_id,alert_major,alert_states,alert_last_sent,starred,remind_unsub,sid:profile->>schoolId,major:profile->>major,grad:profile->>gradYear&alert_on=eq.true&limit=1000`);
  const due = rows.filter((r) => !r.alert_last_sent || now - Date.parse(r.alert_last_sent) >= ALERT_DAYS * 864e5 - 36e5);
  let sent = 0, empty = 0, noEmail = 0, failed = 0;
  if (!due.length) return { optedIn: rows.length, due: 0, sent };
  const listings = await freshListings(now);
  const { allPicks, picksForEmail } = await import("./picks.js");
  const posts = await allPicks().catch(() => []);
  for (const row of due) {
    if (sent >= PER_RUN) break;
    if (!row.remind_unsub) continue;
    const m = matchesFor(row, listings, now);
    const adv = row.sid ? await picksForEmail({ schoolId: row.sid, major: row.major || "", grad: row.grad || "" }, row.alert_last_sent || new Date(now - ALERT_DAYS * 864e5).toISOString(), posts).catch(() => []) : [];
    if (!m.length && !adv.length) { empty++; continue; }   // nothing new → no email (and the week keeps counting)
    try {
      const to = await emailFor(row.clerk_user_id);
      if (!to) { noEmail++; continue; }
      await sendEmail(to, { ...buildAlert(row, m, row.remind_unsub, adv), bulk: true });
      await db.updateReturning(`user_jobs?clerk_user_id=eq.${encodeURIComponent(row.clerk_user_id)}`, { alert_last_sent: new Date(now).toISOString() });
      sent++;
    } catch (e) { failed++; console.warn("[alerts]", e.message); }
  }
  return { optedIn: rows.length, due: due.length, sent, empty, noEmail, failed };
}
