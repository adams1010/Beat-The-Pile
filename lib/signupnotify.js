// lib/signupnotify.js — Dec 10 2026 (Adam: "I want Maddox and I to be notified every single time a new person joins…
// every company, every person"). One short email to the owners for every first sign-up: students and school staff at the
// end of /start/ step 3 (action onboard, no profile yet), companies and recruiters on their first business save (biz_save,
// no company yet). Owners = lib/admins.js ownerEmails (ADMIN_EMAILS, else the owners' own Clerk emails), never in the repo.
// The owners' own sign-ups are skipped. Never throws and never slows a sign-up by more than TIMEOUT_MS.
// PUSH: no app yet. When it exists, push `PUSH_SENDERS.push(async (msg) => …)` (APNs/FCM to the owners' devices);
// every message already carries a short title, body and url a push needs.

const SITE = "https://www.beatthepile.com";
export const TIMEOUT_MS = 4000;
export const PUSH_SENDERS = [];

const clean = (s, n = 120) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const escH = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const KINDS = {
  student: "Student",
  staff: "School staff",
  company: "Company page",
  recruiter: "Recruiter",
};

/**
 * Build the owners' message. info: { name, email, school, major, grad, staffRole, company, title, website, heard, ref, total }
 * Returns { subject, text, html, push: {title, body, url} }.
 */
export function buildSignupMessage(kind, info = {}) {
  const i = Object.fromEntries(Object.entries(info || {}).map(([k, v]) => [k, typeof v === "number" ? v : clean(v)]));
  const name = i.name || "Someone";
  const role = kind === "staff" ? (i.staffRole === "Academic advisor" ? "Career specialist" : i.staffRole || KINDS.staff)
    : kind === "recruiter" ? (i.title ? `${i.title} (recruiter)` : KINDS.recruiter)
    : kind === "company" ? (i.title || "Company page") : KINDS.student;
  const where = kind === "company" || kind === "recruiter" ? i.company : i.school;
  const headline = `${name}, ${role}${where ? ` at ${where}` : ""}`;
  const who = kind === "company" || kind === "recruiter" ? "business" : kind === "staff" ? "school staff" : "student";
  const subject = `New ${who} on Beat the Pile: ${headline}`.slice(0, 150);
  const rows = [
    ["Name", i.name], ["Role", role],
    ...(kind === "company" || kind === "recruiter" ? [["Company", i.company], ["Website", i.website]] : [["School", i.school]]),
    ...(kind === "student" ? [["Major", i.major], ["Graduates", i.grad]] : kind === "staff" ? [["Department / major", i.major]] : []),
    ["Email", i.email], ["Heard about us", i.heard], ["Invited by", i.ref ? `@${i.ref}` : ""],
    ...(typeof i.total === "number" ? [[who === "business" ? "Business accounts now" : "Accounts now", String(i.total)]] : []),
  ].filter(([, v]) => v);
  const url = kind === "company" || kind === "recruiter" ? `${SITE}/business/admin/#emp` : `${SITE}/bots/`;
  const text = `${headline} just joined Beat the Pile.\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${url}`;
  const P = (s) => `<p style="font:15px/1.5 -apple-system,Segoe UI,sans-serif;color:#060A2C;margin:0 0 12px">${s}</p>`;
  const html = P(`<b>${escH(headline)}</b> just joined Beat the Pile.`)
    + `<table style="font:14px/1.5 -apple-system,Segoe UI,sans-serif;color:#060A2C;border-collapse:collapse;margin:0 0 14px">`
    + rows.map(([k, v]) => `<tr><td style="padding:3px 14px 3px 0;color:#55627A">${escH(k)}</td><td style="padding:3px 0">${escH(v)}</td></tr>`).join("")
    + `</table>` + P(`<a href="${url}" style="color:#4A7000">${kind === "company" || kind === "recruiter" ? "Open Admin" : "Open the Bot Control Room"}</a>`);
  return { subject, text, html, push: { title: `New ${who}`, body: headline, url } };
}

/**
 * Tell the owners someone joined. info = an object or an async function returning one. deps: { ownerEmails, sendEmail, isAdminEmail }.
 * Returns { sent, push, skipped } and never throws.
 */
export async function notifySignup(kind, info, deps = {}) {
  const out = { sent: 0, push: 0, skipped: null };
  const work = (async () => {
    if (!KINDS[kind]) { out.skipped = "kind"; return; }
    if (typeof info === "function") info = await info();   // lazy: the Clerk email + counts are fetched inside the time limit
    if (info?.email && deps.isAdminEmail && deps.isAdminEmail(info.email)) { out.skipped = "owner"; return; }
    const msg = buildSignupMessage(kind, info);
    const to = deps.ownerEmails ? await Promise.resolve().then(() => deps.ownerEmails()).catch(() => []) : [];
    if (deps.sendEmail) {
      for (const e of (to || []).slice(0, 4)) {
        try { await deps.sendEmail(e, { subject: msg.subject, text: msg.text, html: msg.html }); out.sent++; } catch (err) { console.warn("[signup-notify]", err?.message); }
      }
    }
    for (const send of PUSH_SENDERS) { try { await send(msg.push); out.push++; } catch {} }
  })().catch((e) => console.warn("[signup-notify]", e?.message));
  await Promise.race([work, new Promise((r) => setTimeout(r, deps.timeoutMs ?? TIMEOUT_MS))]);
  return out;
}
