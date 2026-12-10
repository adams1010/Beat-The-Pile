// Fair Pass (Dec 9 2026, owner: "students can scan it without having to make an account, but then make an account after,
// because you don't want to delay the process … quickly import your resume … it needs to be a fast transaction" and
// "dont make students do the 6 digit code until after. I want it to be a seamless process but still gets them on the app").
//
// A student with no account scans a company's booth QR (/co/<slug>?met=<fair> or the station QR /pass/?co=<slug>&met=<fair>),
// types name, email, major and class year, adds a resume (a file, or a photo of the paper one turned into a PDF in the browser)
// and taps Share. No sign-in, no code. That makes a Fair Pass: a random token kept on the phone (localStorage), so every
// other booth is one tap. The server only ever stores sha256(token): the lead's student_id is "g:<hash>" in fair_leads,
// the resume is guest/<hash>/resume.pdf in the private resumes bucket, and the recruiter's list tags it "Guest".
//
// Claim (the account comes AFTER): the morning after, one email per pass ("Your resume is with 3 companies"), with a link
// /pass/?c=<hash>.<signature>. Opening it (or "Save my pass" on the same phone) → Clerk sign-up (the 6-digit code lives
// here, after the fair) → pass_claim moves every guest lead to the account, keeps the shared resume as <uid>/pass.pdf,
// copies it as their Career Fair resume if they have none (private until they turn it on) and fills empty profile fields.
//
// Recruiters can make a pass too (lead_paper, /business/scan/): a student without a phone hands over a paper resume, the
// recruiter snaps it; if an email was given, the same claim email goes out the next morning.
// Unclaimed passes are deleted 30 days after their last share (rows + file), in the daily cron.
import crypto from "node:crypto";
import { db } from "./db.js";
import { cleanBizProfile } from "./employer.js";
import { addMet, metNote, fairById } from "./fairmet.js";
import { guard, tolerant, pageBySlug, employerOf, FAIR_RE, passFile } from "./leads.js";

const SITE = "https://www.beatthepile.com";
const enc = encodeURIComponent;
export const MAX_PDF = 3 * 1024 * 1024;
export const KEEP_DAYS = 30;
const TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;
const txt = (s, n) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[a-z]{2,}$/i;

export const passHash = (token) => crypto.createHash("sha256").update("btp-fairpass:" + token).digest("hex").slice(0, 32);
export const newToken = () => crypto.randomBytes(24).toString("base64url");
const sigKey = () => crypto.createHash("sha256").update("fairpass-claim:" + (process.env.CLERK_SECRET_KEY || process.env.CRON_SECRET || "dev-only")).digest();
/** The claim link in the email: <hash>.<signature>, so the token itself never leaves the phone. */
export const claimCode = (hash) => `${hash}.${crypto.createHmac("sha256", sigKey()).update(hash).digest("base64url").slice(0, 22)}`;
/** token (same phone) or claim code (email link) → hash, or null. */
export function hashFrom(body) {
  if (TOKEN_RE.test(String(body?.token || ""))) return passHash(String(body.token));
  const [h, sig] = String(body?.c || "").split(".");
  if (!/^[a-f0-9]{32}$/.test(h || "") || !sig) return null;
  const want = claimCode(h).split(".")[1];
  return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want)) ? h : null;
}

/** What a guest shares: name + email required; school, major, class year optional. */
export function cleanGuest(w = {}) {
  const name = txt(w.name, 80), email = txt(w.email, 120).toLowerCase();
  const y = Number(w.grad); const grad = Number.isInteger(y) && y >= 2024 && y <= 2034 ? String(y) : "";
  if (name.length < 2) return { error: "Add your name, so they know who you are." };
  if (!EMAIL_RE.test(email)) return { error: "Add an email they can reach you at." };
  return { shared: { name, email, school: txt(w.school, 120), major: txt(w.major, 80), grad, gradYear: grad, profile: null } };
}
/** base64 PDF → Buffer, or an error. */
export function pdfFrom(data) {
  const buf = Buffer.from(String(data || "").replace(/^data:[^,]*,/, ""), "base64");
  if (!buf.length) return { error: "No file received." };
  if (buf.length > MAX_PDF) return { error: "That resume is over 3 MB. Try a photo instead, or a smaller PDF." };
  if (buf.subarray(0, 5).toString() !== "%PDF-") return { error: "That file isn't a PDF. Pick a PDF, or take a photo of your resume." };
  return { buf };
}

const ok = (b) => ({ status: 200, body: b }), no = (error, status = 400) => ({ status, body: { error } });

/** Public (no sign-in). pass_setup {token?, resume?} → night-before setup: makes the pass and stores the resume.
 *  pass_share {token?, slug, fair, who, resume?, hasResume, age} → share with one company at one fair.
 *  deps: { rateOk, putPdf } */
export async function passPublic(action, body, ip, deps) {
  if (body?.website) return ok({ shared: true, token: newToken() });   // honeypot: bots fill every field
  if (body?.age !== true) return no("Tick that you're 16 or older to share.");
  if (deps.rateOk && !(await deps.rateOk(`pass-ip:${ip}`, 3600, 80))) return no("Lots of shares from this network. Give it a minute.", 429);
  const fresh = !TOKEN_RE.test(String(body.token || "")), token = fresh ? newToken() : String(body.token), hash = passHash(token);
  if (deps.rateOk && !(await deps.rateOk(`pass:${hash}`, 3600, 40))) return no("Slow down a little and try again.", 429);
  let hasResume = body.hasResume === true && !fresh;
  if (body.resume) {
    const p = pdfFrom(body.resume); if (p.error) return no(p.error);
    await deps.putPdf(passFile("g:" + hash), p.buf); hasResume = true;
  }
  if (action === "pass_setup") return ok({ token, hasResume });

  const g = cleanGuest(body.who); if (g.error) return no(g.error);
  const page = await pageBySlug(body.slug);
  if (!page) return no("That company page isn't on Beat the Pile.", 404);
  const fair = FAIR_RE.test(String(body.fair || "")) ? String(body.fair) : "";
  const shared = { ...g.shared, resume: hasResume ? "pass" : null };
  const sid = "g:" + hash, now = new Date().toISOString();
  const was = (await guard(db.selectAsAdmin(`fair_leads?select=id&employer_key=eq.${enc(page.clerk_user_id)}&student_id=eq.${enc(sid)}&fair_id=eq.${enc(fair)}&limit=1`)))[0];
  if (was) await tolerant((r) => db.update(`fair_leads?id=eq.${was.id}`, r), { shared, updated_at: now }, { shared });
  else await tolerant((r) => db.insert("fair_leads", [r]), { employer_key: page.clerk_user_id, student_id: sid, fair_id: fair, shared, via: "booth", updated_at: now },
    { employer_key: page.clerk_user_id, student_id: sid, fair_id: fair, shared });
  return ok({ shared: true, token, hasResume, again: !!was, company: cleanBizProfile(page.profile).company || "", fair });
}

/** Public: pass_status {token | c} → which companies have this pass (for the claim page and "Your pass" on the phone). */
export async function passStatus(body, ip, deps) {
  if (deps.rateOk && !(await deps.rateOk(`pass-st:${ip}`, 600, 120))) return no("Give it a minute.", 429);
  const hash = hashFrom(body); if (!hash) return no("That Fair Pass link isn't working.", 404);
  const rows = await guard(db.selectAsAdmin(`fair_leads?select=employer_key,fair_id,created_at,shared&student_id=eq.${enc("g:" + hash)}&order=id.asc&limit=100`));
  const names = await companyNames([...new Set(rows.map((r) => r.employer_key))]);
  const last = rows[rows.length - 1];
  return ok({ count: names.length, companies: names.map((n) => n.name), first: (last?.shared?.name || "").split(" ")[0] || "",
    resume: rows.some((r) => r.shared?.resume === "pass"), claimed: !rows.length });
}
async function companyNames(keys) {
  const out = [];
  for (let i = 0; i < keys.length; i += 100) {
    const rows = await db.selectAsAdmin(`employers?select=clerk_user_id,profile&clerk_user_id=in.(${keys.slice(i, i + 100).map((k) => `"${k}"`).join(",")})`).catch(() => []);
    for (const r of rows) out.push({ key: r.clerk_user_id, name: cleanBizProfile(r.profile).company || "A company" });
  }
  return out;
}

/** Signed in: pass_claim {token | c} → move the guest leads to this account. deps: { mutate, loadRow, getPdf, putPdf, deletePdf, rateOk } */
export async function passClaim(uid, body, deps) {
  if (deps.rateOk && !(await deps.rateOk(`pass-claim:${uid}`, 3600, 20))) return no("Give it a minute.", 429);
  const hash = hashFrom(body); if (!hash) return no("That Fair Pass link isn't working.", 404);
  const sid = "g:" + hash;
  const rows = await guard(db.selectAllAsAdmin(`fair_leads?select=*&student_id=eq.${enc(sid)}&order=id.asc`));
  if (!rows.length) return ok({ moved: 0, companies: [], already: true });
  // the resume first: guest/<hash>/resume.pdf → <uid>/pass.pdf (what those companies were given), and their Career Fair resume if they have none
  let pdf = null;
  if (rows.some((r) => r.shared?.resume === "pass")) pdf = await deps.getPdf(passFile(sid)).catch(() => null);
  if (pdf) await deps.putPdf(passFile(uid), pdf);
  const mine = await guard(db.selectAsAdmin(`fair_leads?select=employer_key,fair_id&student_id=eq.${enc(uid)}&limit=500`));
  const have = new Set(mine.map((r) => r.employer_key + "|" + r.fair_id));
  let moved = 0; const movedRows = [];
  for (const r of rows) {
    if (r.employer_key === uid) { await db.deleteRows(`fair_leads?id=eq.${r.id}`); continue; }
    if (have.has(r.employer_key + "|" + r.fair_id)) { await db.deleteRows(`fair_leads?id=eq.${r.id}`); continue; }   // they already have you there
    const shared = { ...(r.shared || {}), resume: r.shared?.resume === "pass" && !pdf ? null : r.shared?.resume || null };
    await db.update(`fair_leads?id=eq.${r.id}`, { student_id: uid, shared }); moved++; movedRows.push(r);
  }
  if (pdf) await deps.deletePdf(passFile(sid)).catch(() => {});
  // fill what's empty on their profile from what they typed at the booth (never overwrite)
  const last = rows[rows.length - 1].shared || {};
  let resumeAdded = false;
  // Dec 10: every company they met lands in Career Fair follow-ups + My Season, waiting for their notes (lib/fairmet.js)
  const coName = new Map((await companyNames([...new Set(movedRows.map((r) => r.employer_key))])).map((c) => [c.key, c.name]));
  await deps.mutate(uid, (row) => {
    const p = { ...(row.profile || {}) }, patch = {};
    if (!p.name && last.name) p.name = last.name;
    if (!p.major && last.major) p.major = last.major;
    if (!p.school && last.school) p.school = last.school;
    if (!p.gradYear && last.grad) p.gradYear = last.grad;
    patch.profile = p;
    let notes = row.fair_notes;
    for (const r of movedRows) notes = addMet(notes, metNote({ leadId: r.id, company: coName.get(r.employer_key), fair: fairById(r.fair_id), at: r.updated_at || r.created_at })) || notes;
    if (notes !== row.fair_notes) patch.fair_notes = notes;
    if (pdf && !row.resume_path) {   // private until they turn the resume QR on in Career Fair
      resumeAdded = true;
      Object.assign(patch, { resume_path: `${uid}/resume.pdf`, resume_name: `${(last.name || "Resume").replace(/[^\w .-]+/g, "")} - Resume.pdf`,
        resume_token: row.resume_token || crypto.randomBytes(18).toString("base64url"), resume_share: false, resume_uploaded_at: new Date().toISOString() });
    }
    return patch;
  });
  if (resumeAdded) await deps.putPdf(`${uid}/resume.pdf`, pdf).catch(() => {});
  const names = await companyNames([...new Set(rows.map((r) => r.employer_key))]);
  return ok({ moved, companies: names.map((n) => n.name), resume: resumeAdded });
}

/** Recruiter side: lead_paper {fair, who, pdf} → a student without a phone; the recruiter snaps their paper resume. */
export async function leadPaper(uid, body, deps) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error } };
  if (deps.rateOk && !(await deps.rateOk(`lead-paper:${emp.key}`, 3600, 200))) return no("That's a lot in an hour. Give it a minute.", 429);
  const name = txt(body?.who?.name, 80); if (name.length < 2) return no("Add the student's name.");
  const email = txt(body?.who?.email, 120).toLowerCase();
  if (email && !EMAIL_RE.test(email)) return no("That email doesn't look right. Fix it or leave it empty.");
  const p = pdfFrom(body.pdf); if (p.error) return no(p.error);
  const hash = passHash(newToken()), sid = "g:" + hash;
  await deps.putPdf(passFile(sid), p.buf);
  const y = Number(body?.who?.grad);
  const shared = { name, email: email || null, school: txt(body?.who?.school, 120), major: txt(body?.who?.major, 80),
    grad: Number.isInteger(y) && y >= 2024 && y <= 2034 ? String(y) : "", resume: "pass", paper: true };
  const fair = FAIR_RE.test(String(body.fair || "")) ? String(body.fair) : "", now = new Date().toISOString();
  await tolerant((r) => db.insert("fair_leads", [r]), { employer_key: emp.key, student_id: sid, fair_id: fair, shared, via: "scan", scans: 1, updated_at: now, by_user: uid },
    { employer_key: emp.key, student_id: sid, fair_id: fair, shared });
  return ok({ saved: true, name, emailed: !!email });
}

// ── daily cron (inside ?cron=remind) ──
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export function claimEmail(first, companies, code) {
  const n = companies.length, link = `${SITE}/pass/?c=${enc(code)}`;
  const subject = `Your resume is with ${n} ${n === 1 ? "company" : "companies"}`;
  const list = companies.slice(0, 12).map((c) => `<li style="margin:4px 0">${esc(c)}</li>`).join("");
  const html = `<!doctype html><body style="margin:0;background:#EEF1F6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#060A2C">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border:1px solid #DCE2EC;border-radius:12px" cellpadding="0" cellspacing="0"><tr><td style="padding:22px 24px">
<div style="font-weight:700;color:#4A7000;font-size:14px">Beat the Pile</div>
<h1 style="font-size:22px;margin:10px 0 6px">${first ? esc(first) + ", your" : "Your"} resume is with ${n} ${n === 1 ? "company" : "companies"}</h1>
<p style="margin:0 0 10px;color:#55627A">From the career fair, with your Fair Pass:</p><ul style="margin:0 0 16px;padding-left:20px">${list}</ul>
<p style="margin:0 0 18px">Save your pass to see who has it, follow those companies and get a reminder to follow up. It takes a minute.</p>
<a href="${link}" style="display:inline-block;background:#4A7000;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:999px">Save my Fair Pass</a>
<p style="margin:18px 0 0;font-size:12.5px;color:#55627A">Not saving it? Nothing to do: your pass and resume are deleted ${KEEP_DAYS} days after your last share. The companies keep what you gave them at their booth.</p>
</td></tr></table></td></tr></table></body>`;
  const text = `${first ? first + ", your" : "Your"} resume is with ${n} ${n === 1 ? "company" : "companies"}: ${companies.join(", ")}.\n\nSave your Fair Pass: ${link}\n\nNot saving it? Your pass and resume are deleted ${KEEP_DAYS} days after your last share.`;
  return { subject, html, text };
}
/** The morning after: one email per pass whose last share is 10+ hours old (the fair is over), sent once. */
export async function runPassMail(now, deps) {
  if (!process.env.RESEND_API_KEY) return { sent: 0, skipped: true };
  const since = new Date(now - 4 * 864e5).toISOString();
  const rows = await db.selectAllAsAdmin(`fair_leads?select=student_id,employer_key,created_at,shared&student_id=like.g:*&created_at=gte.${enc(since)}&order=id.asc`).catch(() => []);
  const by = new Map(); for (const r of rows) { const x = by.get(r.student_id) || []; x.push(r); by.set(r.student_id, x); }
  let sent = 0, failed = 0;
  for (const [sid, list] of by) {
    const last = list[list.length - 1];
    if (now - Date.parse(last.created_at) < 10 * 36e5) continue;
    const email = [...list].reverse().map((r) => r.shared?.email).find((e) => EMAIL_RE.test(String(e || "")));
    if (!email) continue;
    if (deps.rateOk && !(await deps.rateOk(`passmail:${sid}`, 14 * 86400, 1))) continue;
    const names = (await companyNames([...new Set(list.map((r) => r.employer_key))])).map((n) => n.name);
    try { await deps.sendEmail(email, claimEmail((last.shared?.name || "").split(" ")[0], names, claimCode(sid.slice(2)))); sent++; } catch { failed++; }
  }
  return { sent, passes: by.size, ...(failed ? { failed } : {}) };
}
/** Delete unclaimed passes 30 days after their last share: the rows and the resume file. */
export async function runPassCleanup(now, deps) {
  const rows = await db.selectAllAsAdmin(`fair_leads?select=student_id,created_at&student_id=like.g:*&order=id.asc`).catch(() => []);
  const lastAt = new Map(); for (const r of rows) lastAt.set(r.student_id, Math.max(lastAt.get(r.student_id) || 0, Date.parse(r.created_at)));
  let removed = 0;
  for (const [sid, at] of lastAt) {
    if (now - at < KEEP_DAYS * 864e5) continue;
    await db.deleteRows(`fair_leads?student_id=eq.${enc(sid)}`).catch(() => {});
    await deps.deletePdf(passFile(sid)).catch(() => {}); removed++;
  }
  return { removed };
}
