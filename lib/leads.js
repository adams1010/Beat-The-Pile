// Fair leads + ATS (Nov 30 2026, Maddox: "when the companies scan the QR code, they're automatically in the system, and every
// scan goes into their ATS"; replaces the booth-QR flow from earlier the same day, whose table and saved shares are kept).
//
// A verified company's recruiter scans a STUDENT's QR: the Career Fair resume QR (/r/<token>, only while the student shares
// it) or the profile QR (/u/<handle>?qr=1). On a phone that uses the business side that opens /business/scan/ (api/me.js
// hands off), and lead_scan saves the student in fair_leads (one row per company + student + fair, `shared` = what the
// student's QR gives: name, school, major, grad, email, phone only if shown, links, resume link). If the company connected
// its ATS with "Send every scan" on, the lead goes straight in; otherwise Send to ATS on /business/leads/, or Export CSV.
// The booth QR works next to it (restored Nov 30, owners: "we want both"): the company's QR opens /co/<slug>?met=<fair>
// and the STUDENT chooses to share (lead_share, via "booth": shown exactly as shared, never refreshed, so nothing they
// didn't tick is added; lead_unshare only deletes their own booth row). leadsList also carries the booth slug and an
// after-fair report (real counts only). A student's Delete all my data / Delete account removes them from every list.
//
// ATS pushes (each vendor's own docs, Nov 30 2026):
//   Greenhouse Harvest v3: OAuth client credentials at https://auth.greenhouse.io/token → POST /v3/candidates with
//     application {prospect:true} (a prospect, no job) → POST /v3/attachments {application_id, type:"resume", url}
//   Lever: Basic auth (API key as username) → POST https://api.lever.co/v1/opportunities?perform_as=<user id>, multipart
//     with resumeFile when there's a resume; origin "university", sources ["Beat the Pile"], tags
//   Ashby: Basic auth → POST https://api.ashbyhq.com/candidate.create, then candidate.uploadResume (multipart "resume")
// Keys are sealed with AES-256-GCM (ATS_SECRET env, else derived from CLERK_SECRET_KEY) and never sent to the browser.
// Columns: supabase/leads.sql (table) + supabase/leads_ats.sql (via, rating, scans, ats_*; employers.ats).
//
// Also here: the owners' "Student interest in a company" lookup (adminInterest, /business/admin/), counts only, groups of 3+.
import crypto from "node:crypto";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { db } from "./db.js";
import { loadEmp, isAdmin, isBlocked, cleanBizProfile } from "./employer.js";
import { normName } from "./simplify.js";

const enc = encodeURIComponent;
const SITE = "https://www.beatthepile.com";
export const ATS = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby" };
export const MIN_GROUP = 3;
export const NOTE_MAX = 1000;
const t = (s, n) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
export class LeadsNotReady extends Error {}
const missing = (e) => /fair_leads|column|42P01|42703|PGRST20[45]|does not exist|Could not find/i.test(String(e?.message));
const guard = async (p) => { try { return await p; } catch (e) { if (missing(e)) throw new LeadsNotReady("Fair leads are being set up. Try again soon."); throw e; } };
/** Write with the scan/ATS columns; if supabase/leads_ats.sql hasn't run yet, write only the base columns. */
async function tolerant(write, full, base) { try { return await write(full); } catch (e) { if (!missing(e)) throw e; return guard(write(base)); } }

// ── sealed keys ──
const KEY = () => crypto.createHash("sha256").update("btp-ats:" + (process.env.ATS_SECRET || process.env.CLERK_SECRET_KEY || "")).digest();
export function seal(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", KEY(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}
export function unseal(s) {
  try { const [iv, tag, data] = String(s).split(".").map((x) => Buffer.from(x, "base64"));
    const d = crypto.createDecipheriv("aes-256-gcm", KEY(), iv); d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(data), d.final()]).toString("utf8")); } catch { return null; }
}
/** What the browser may see about a company's ATS connection. */
export const atsView = (a) => a && ATS[a.kind] ? { kind: a.kind, name: ATS[a.kind], last4: a.last4 || "", auto: a.auto !== false, at: a.at || null, lastError: a.lastError || null } : null;

// ── fairs (names for tags / CSV) ──
let FAIRS = null;
export function fairName(id) {
  if (!id) return "";
  try { FAIRS ||= new Map(JSON.parse(fs.readFileSync(fileURLToPath(new URL("../fair/fairs.json", import.meta.url)), "utf8")).fairs.map((f) => [f.id, f])); } catch { FAIRS = new Map(); }
  const f = FAIRS.get(id); return f ? [f.name, f.term].filter(Boolean).join(", ") : "";
}

// ── the company behind this sign-in (co-owners share one) ──
async function employerOf(uid) {
  const row = await loadEmp(uid);
  if (!row || isBlocked(row)) return { error: "Set up your company first.", status: 403 };
  if (row.status !== "verified") return { error: "Scanning opens once your company is verified. We usually check within a day.", status: 403, pending: true };
  return { row, key: row.clerk_user_id };
}

// ── the student a QR points to ──
const STUDENT_COLS = "clerk_user_id,handle,profile,profile_public,resume_path,resume_share,resume_token";
export async function studentFor({ token, handle }) {
  if (token && /^[A-Za-z0-9_-]{16,40}$/.test(token)) {
    const r = (await db.selectAsAdmin(`user_jobs?select=${STUDENT_COLS}&resume_token=eq.${enc(token)}&limit=1`))[0];
    return r && r.resume_share === true && r.resume_path ? { row: r, via: "resume_qr" } : null;
  }
  const h = String(handle || "").toLowerCase();
  if (/^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(h)) {
    const r = (await db.selectAsAdmin(`user_jobs?select=${STUDENT_COLS}&handle=eq.${enc(h)}&profile_public=eq.true&limit=1`))[0];
    return r && r.profile && !r.profile.staff ? { row: r, via: "profile_qr" } : null;
  }
  return null;
}
/** What a company keeps from a scan (refreshed from the live profile whenever the list loads). */
export function cardOf(row, accountEmail) {
  const p = row.profile || {}, c = p.contact || {};
  const email = (c.show !== false && c.email) || accountEmail || "";
  return {
    name: t(p.name, 80) || (row.handle ? "@" + row.handle : "Student"), school: t(p.school, 120), major: t(p.major, 100),
    grad: [p.gradTerm, p.gradYear].filter(Boolean).join(" "), gradYear: p.gradYear || null,
    email: t(email, 120), phone: c.show !== false && c.phone ? t(c.phone, 40) : "",
    linkedin: p.links?.linkedin || "", github: p.links?.github || "", portfolio: p.links?.portfolio || "",
    photo: typeof p.photo === "string" && p.photo.length < 90000 ? p.photo : null,
    profile: row.profile_public === true && row.handle ? `${SITE}/u/${row.handle}` : "",
    // straight to the file (?go=1): the plain /r/ QR link would open the recruiter's scanner again; dies when sharing is off
    resume: row.resume_share === true && row.resume_token ? `${SITE}/api/me?r=${row.resume_token}&go=1` : "",
  };
}
const goLink = (u) => { const m = String(u || "").match(/\/r\/([A-Za-z0-9_-]{16,40})$/); return m ? `${SITE}/api/me?r=${m[1]}&go=1` : u || ""; };

export function leadView(l) {
  if (!l) return null;
  const s = l.shared || {};
  return { id: l.id, ...s, resume: goLink(s.resume), fair: l.fair_id || null, fairName: fairName(l.fair_id), via: l.via || "booth",
    rating: l.rating || 0, note: l.note || "", scans: l.scans || 1, at: l.created_at, updated: l.updated_at || l.created_at,
    ats: l.ats_status ? { status: l.ats_status, kind: l.ats_kind, error: l.ats_error || null, at: l.ats_at } : null };
}

/** A recruiter scanned a QR. deps: { clerkUser, signedLink, rateOk } */
export async function leadScan(uid, body, deps) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error, pending: emp.pending } };
  if (deps.rateOk && !(await deps.rateOk(`lead-scan:${emp.key}`, 3600, 600))) return { status: 429, body: { error: "That's a lot of scans in an hour. Give it a minute." } };
  const s = await studentFor({ token: t(body.token, 60), handle: t(body.handle, 40) });
  if (!s) return { status: 404, body: { error: "This QR isn't shared right now. Ask the student to turn their QR link on in Career Fair Mode." } };
  if (s.row.clerk_user_id === uid) return { status: 400, body: { error: "That's your own QR." } };
  const u = deps.clerkUser ? await deps.clerkUser(s.row.clerk_user_id).catch(() => null) : null;
  const acct = (u?.email_addresses || []).find((e) => e.id === u.primary_email_address_id)?.email_address || (u?.email_addresses || [])[0]?.email_address || "";
  const card = cardOf(s.row, acct), fair = /^[a-z0-9-]{3,80}$/.test(body.fair || "") ? body.fair : "", now = new Date().toISOString();
  const where = `fair_leads?employer_key=eq.${enc(emp.key)}&student_id=eq.${enc(s.row.clerk_user_id)}&fair_id=eq.${enc(fair)}`;
  const was = (await guard(db.selectAsAdmin(`${where}&select=*&limit=1`)))[0];
  if (was) await tolerant((p) => db.update(`fair_leads?id=eq.${was.id}`, p), { shared: { ...card }, via: "scan", scans: (was.scans || 1) + 1, updated_at: now }, { shared: { ...card } });
  else await tolerant((p) => db.insert("fair_leads", [p]),
    { employer_key: emp.key, student_id: s.row.clerk_user_id, fair_id: fair, shared: card, via: "scan", scans: 1, updated_at: now },
    { employer_key: emp.key, student_id: s.row.clerk_user_id, fair_id: fair, shared: card });
  let lead = (await db.selectAsAdmin(`${where}&select=*&limit=1`))[0];
  // "Send every scan": push now (once per lead; a failed one can be retried from the list)
  const ats = emp.row.ats && emp.row.ats.auto !== false ? emp.row.ats : null;
  if (ats && lead && lead.ats_status !== "sent") lead = await pushOne(emp, lead, deps);
  return { status: 200, body: { lead: leadView(lead), again: !!was, ats: atsView(emp.row.ats), company: cleanBizProfile(emp.row.profile).company || "" } };
}

export async function leadsList(uid) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error, pending: emp.pending } };
  const rows = await guard(db.selectAllAsAdmin(`fair_leads?select=*&employer_key=eq.${enc(emp.key)}&order=id.desc`));
  // scanned leads: refresh what the student shows now (name, school, links, resume on/off); email/phone stay as captured.
  // booth leads: exactly what the student chose to share, never refreshed.
  const ids = [...new Set(rows.filter((r) => r.via === "scan").map((r) => r.student_id))], live = new Map();
  for (let i = 0; i < ids.length; i += 150) {
    for (const r of await db.selectAsAdmin(`user_jobs?select=${STUDENT_COLS}&clerk_user_id=in.(${ids.slice(i, i + 150).map((x) => `"${x}"`).join(",")})&limit=200`).catch(() => [])) live.set(r.clerk_user_id, r);
  }
  const leads = rows.map((l) => { const r = l.via === "scan" && live.get(l.student_id); if (!r) return leadView(l);
    const c = cardOf(r, l.shared?.email); return leadView({ ...l, shared: { ...l.shared, ...c, email: l.shared?.email || c.email, phone: l.shared?.phone || c.phone } }); });
  const fairs = Array.isArray(emp.row.fairs) ? emp.row.fairs : [];
  return { status: 200, body: { leads, ats: atsView(emp.row.ats), company: cleanBizProfile(emp.row.profile).company || "", fairs,
    slug: emp.row.slug || "", report: await leadReport(emp.row, rows, fairs) } };
}

// ── booth QR (restored Nov 30 next to scanning, owners: "we want both") ──
// The company's booth QR opens /co/<slug>?met=<fair id>. The STUDENT taps "Share my profile with <Company>": name, school,
// major, grad and (public) profile link always; email and resume link only when they tick them. Saved as via "booth" in the
// same fair_leads table; leadsList shows booth rows exactly as shared (never refreshed). Students can take it back, which
// only ever deletes their own booth row, never a lead a recruiter created by scanning.
export const FAIR_RE = /^[a-z0-9-]{3,80}$/;
/** What a student shares: only these fields, only email/resume when ticked. */
export function snapshot(row, home, opts = {}) {
  const p = row?.profile || {}, k = home?.profile || {};
  const contact = p.contact && typeof p.contact === "object" ? p.contact : {};
  const email = opts.email ? txt(contact.email || k.email, 120) : "";
  // straight to the file (?go=1): a plain /r/ link would open a recruiter's scanner and count a scan
  const resume = opts.resume && row?.resume_path && row?.resume_share === true && row?.resume_token ? `${SITE}/api/me?r=${row.resume_token}&go=1` : null;
  return {
    name: txt(p.name || k.name, 80), school: txt(p.school || k.school, 120), major: txt(p.major || k.major, 80),
    grad: txt([p.gradTerm, p.gradYear].filter(Boolean).join(" "), 20),
    profile: row?.profile_public === true && row?.handle ? `${SITE}/u/${row.handle}` : null,
    email: /^[^\s@]{1,64}@[^\s@]+\.[a-z]{2,}$/i.test(email) ? email : null,
    resume,
  };
}
async function pageBySlug(slug) {
  const s = String(slug || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 80);
  if (!s) return null;
  const row = (await db.selectAsAdmin(`employers?select=clerk_user_id,slug,status,profile,fairs&slug=eq.${enc(s)}&limit=1`).catch(() => []))[0];
  return row && row.status === "verified" && !isBlocked(row) ? row : null;
}
const BOOTH = "or=(via.eq.booth,via.is.null)";
/** Student actions: lead_share {slug, fair, email, resume} · lead_unshare {slug, fair} · lead_status {slug}. deps: { rateOk, loadRow } */
export async function leadAction(uid, action, body, deps) {
  const ok = (b) => ({ status: 200, body: b }), no = (error, status = 400) => ({ status, body: { error } });
  const page = await pageBySlug(body.slug);
  if (!page) return no("That company page isn't on Beat the Pile.", 404);
  if (page.clerk_user_id === uid) return no("That's your own page.");
  const fair = FAIR_RE.test(String(body.fair || "")) ? String(body.fair) : "";
  const where = `employer_key=eq.${enc(page.clerk_user_id)}&student_id=eq.${enc(uid)}`;
  if (action === "lead_status") {
    const rows = await guard(db.selectAsAdmin(`fair_leads?select=fair_id,via&${where}&limit=50`));
    return ok({ fairs: rows.filter((r) => !r.via || r.via === "booth").map((r) => r.fair_id) });
  }
  if (action === "lead_unshare") {   // only their own booth share; a scanned lead belongs to the company's list
    await guard(db.deleteRows(`fair_leads?${where}&fair_id=eq.${enc(fair)}&${BOOTH}`));
    return ok({ shared: false, fair });
  }
  if (action === "lead_share") {
    if (deps?.rateOk && !(await deps.rateOk(`lead:${uid}`, 3600, 60))) return no("Slow down a little and try again.", 429);
    const row = deps?.loadRow ? await deps.loadRow(uid) : null;
    const home = (await db.selectAsAdmin(`user_home?select=profile&clerk_user_id=eq.${enc(uid)}&limit=1`).catch(() => []))[0] || null;
    const shared = snapshot(row, home, { email: body.email === true, resume: body.resume === true });
    if (!shared.name) return no("Add your name to your profile first, so they know who you are.");
    const company = cleanBizProfile(page.profile).company || "";
    const was = (await guard(db.selectAsAdmin(`fair_leads?select=id,via&${where}&fair_id=eq.${enc(fair)}&limit=1`)))[0];
    if (was && was.via === "scan") return ok({ shared: true, scanned: true, fair, company });   // they already scanned you here
    await tolerant((r) => db.upsert("fair_leads", [r], "employer_key,student_id,fair_id"),
      { employer_key: page.clerk_user_id, student_id: uid, fair_id: fair, shared, via: "booth", updated_at: new Date().toISOString() },
      { employer_key: page.clerk_user_id, student_id: uid, fair_id: fair, shared });
    return ok({ shared: true, fair, what: shared, company });
  }
  return no("Unknown action");
}

/** After-fair report: real counts only. Per fair: students going (opted in), met (booth shares + scans), followers, saved roles. */
async function leadReport(row, leads, fairs) {
  const students = await studentRows();
  const going = {}; for (const r of students) if (r.orbit_fair_on === true && r.orbit_fair) going[r.orbit_fair] = (going[r.orbit_fair] || 0) + 1;
  const met = {}, booth = {}, scan = {};
  for (const l of leads) { const f = l.fair_id || ""; met[f] = (met[f] || 0) + 1; if (l.via === "scan") scan[f] = (scan[f] || 0) + 1; else booth[f] = (booth[f] || 0) + 1; }
  const ids = [...new Set([...fairs, ...leads.map((l) => l.fair_id).filter(Boolean)])];
  return { fairs: ids.map((f) => ({ fair: f, name: fairName(f), going: going[f] || 0, met: met[f] || 0, booth: booth[f] || 0, scanned: scan[f] || 0 })),
    metElsewhere: met[""] || 0,
    interest: interestFrom(students, row.company_id, [row.company_id, row.slug && "co-" + row.slug]) };
}

export async function leadUpdate(uid, body) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error } };
  const id = Number(body.id); if (!Number.isInteger(id) || id < 1) return { status: 400, body: { error: "Which lead?" } };
  const where = `fair_leads?id=eq.${id}&employer_key=eq.${enc(emp.key)}`;
  if (body.remove === true) { await guard(db.deleteRows(where)); return { status: 200, body: { ok: true, removed: true } }; }
  const patch = {};
  if (body.rating !== undefined) patch.rating = Math.max(0, Math.min(5, Math.round(Number(body.rating) || 0)));
  if (body.note !== undefined) patch.note = t(body.note, NOTE_MAX) || null;
  if (!Object.keys(patch).length) return { status: 400, body: { error: "Nothing to change." } };
  await guard(db.update(where, patch));
  const l = (await db.selectAsAdmin(`${where}&select=*&limit=1`))[0];
  return l ? { status: 200, body: { lead: leadView(l) } } : { status: 404, body: { error: "That lead is gone." } };
}

/** Send leads to the connected ATS (ids, or every lead not sent yet). */
export async function leadsPush(uid, body, deps) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error } };
  if (!emp.row.ats) return { status: 400, body: { error: "Connect your ATS first, or use Export CSV." } };
  if (deps.rateOk && !(await deps.rateOk(`lead-push:${emp.key}`, 3600, 40))) return { status: 429, body: { error: "Give it a few minutes before sending again." } };
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter((x) => Number.isInteger(x) && x > 0).slice(0, 200);
  let rows = await guard(db.selectAllAsAdmin(`fair_leads?select=*&employer_key=eq.${enc(emp.key)}&order=id.asc`));
  rows = ids.length ? rows.filter((r) => ids.includes(Number(r.id))) : rows.filter((r) => r.ats_status !== "sent");
  rows = rows.filter((r) => r.ats_status !== "sent" || body.again === true).slice(0, 25);   // ~25 per press keeps us inside Vercel's time limit
  const out = [];
  for (const r of rows) out.push(leadView(await pushOne(emp, r, deps)));
  const left = (await db.selectAllAsAdmin(`fair_leads?select=*&employer_key=eq.${enc(emp.key)}&order=id.asc`)).filter((r) => r.ats_status !== "sent").length;
  return { status: 200, body: { leads: out, sent: out.filter((l) => l.ats?.status === "sent").length, failed: out.filter((l) => l.ats?.status === "failed").length, left } };
}

async function pushOne(emp, lead, deps) {
  const a = emp.row.ats, creds = unseal(a?.sealed);
  let patch;
  if (!creds) patch = { ats_status: "failed", ats_error: "We couldn't read your saved ATS keys. Connect your ATS again.", ats_kind: a?.kind || null };
  else {
    try { const id = await PUSH[a.kind](creds, lead, deps); patch = { ats_status: "sent", ats_id: String(id || ""), ats_error: null, ats_kind: a.kind }; }
    catch (e) { patch = { ats_status: "failed", ats_error: t(e.plain || "Couldn't reach your ATS. Try again in a few minutes.", 300), ats_kind: a.kind }; }
  }
  patch.ats_at = new Date().toISOString();
  await guard(db.update(`fair_leads?id=eq.${lead.id}`, patch));
  return { ...lead, ...patch };
}

// ── vendors ──
const plain = (msg) => Object.assign(new Error(msg), { plain: msg });
const b64 = (s) => Buffer.from(s).toString("base64");
const go = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(12000) });
const splitName = (n) => { const w = String(n || "").replace(/^@/, "").trim().split(/\s+/).filter(Boolean); return [w[0] || "Student", w.slice(1).join(" ") || "-"]; };
const tagsOf = (lead) => ["Beat the Pile", fairName(lead.fair_id)].filter(Boolean).map((x) => x.slice(0, 60));
const headlineOf = (c) => [c.school, c.major, c.gradYear ? "Class of " + c.gradYear : c.grad].filter(Boolean).join(" · ");
/** Resume link, only while the student still shares it. */
async function resumeOf(lead, deps) {
  const tok = (String(lead.shared?.resume || "").match(/(?:\/r\/|[?&]r=)([A-Za-z0-9_-]{16,40})/) || [])[1]; if (!tok || !deps.signedLink) return null;
  const r = (await db.selectAsAdmin(`user_jobs?select=resume_path,resume_share&resume_token=eq.${enc(tok)}&limit=1`).catch(() => []))[0];
  if (!r?.resume_path || r.resume_share !== true) return null;
  return { url: await deps.signedLink(r.resume_path, 600), name: (lead.shared?.name || "Student").replace(/[^\w .-]+/g, "") + " - Resume.pdf" };
}
async function resumeBytes(res) {
  if (!res) return null;
  const r = await go(res.url).catch(() => null); if (!r || !r.ok) return null;
  return new Blob([await r.arrayBuffer()], { type: "application/pdf" });
}
const why = async (r, who) => {
  let detail = ""; try { const j = await r.json(); detail = j?.message || j?.error || j?.errors?.[0]?.message || (typeof j?.errors?.[0] === "string" ? j.errors[0] : ""); } catch {}
  if (r.status === 401 || r.status === 403) return plain(`${who} refused the key${detail ? `: ${String(detail).slice(0, 140)}` : ""}. Check it has permission to create candidates, then connect again.`);
  if (r.status === 429) return plain(`${who} asked us to slow down. Try again in a few minutes.`);
  return plain(`${who} answered ${r.status}${detail ? `: ${String(detail).slice(0, 160)}` : ""}.`);
};
async function ghToken(c) {
  const r = await go("https://auth.greenhouse.io/token", { method: "POST",
    headers: { Authorization: "Basic " + b64(`${c.clientId}:${c.secret}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials" + (c.userId ? `&sub=${enc(c.userId)}` : "") });
  if (!r.ok) throw await why(r, "Greenhouse");
  const j = await r.json(); if (!j.access_token) throw plain("Greenhouse didn't send a token back.");
  return j.access_token;
}
export const PUSH = {
  async greenhouse(c, lead, deps) {
    const tok = await ghToken(c), card = lead.shared || {}, [first_name, last_name] = splitName(card.name);
    const h = { Authorization: "Bearer " + tok, "Content-Type": "application/json" };
    const body = { first_name, last_name, company: card.school || undefined, title: card.major ? `${card.major} student` : undefined,
      email_addresses: card.email ? [{ value: card.email, type: "personal" }] : [], phone_numbers: card.phone ? [{ value: card.phone, type: "mobile" }] : [],
      website_addresses: [card.profile, card.portfolio, card.github].filter(Boolean).map((value) => ({ value, type: value === card.profile ? "portfolio" : "personal" })),
      social_media_addresses: card.linkedin ? [{ value: card.linkedin }] : [], tags: tagsOf(lead), application: { prospect: true } };
    let r = await go("https://harvest.greenhouse.io/v3/candidates", { method: "POST", headers: h, body: JSON.stringify(body) });
    if (r.status === 422) { delete body.tags; r = await go("https://harvest.greenhouse.io/v3/candidates", { method: "POST", headers: h, body: JSON.stringify(body) }); }   // new tag names need Site Admin
    if (!r.ok) throw await why(r, "Greenhouse");
    const j = await r.json(), cid = j?.candidate?.id ?? j?.id, appId = j?.application?.id ?? j?.candidate?.application_ids?.[0];
    const res = await resumeOf(lead, deps).catch(() => null);
    if (res && appId) await go("https://harvest.greenhouse.io/v3/attachments", { method: "POST", headers: h,
      body: JSON.stringify({ application_id: appId, filename: res.name, type: "resume", url: res.url }) }).catch(() => null);   // a missing resume never fails the lead
    return cid;
  },
  async lever(c, lead, deps) {
    const card = lead.shared || {}, url = `https://api.lever.co/v1/opportunities?perform_as=${enc(c.userId)}`;
    const h = { Authorization: "Basic " + b64(`${c.key}:`) };
    const links = [card.linkedin, card.github, card.portfolio, card.profile].filter(Boolean);
    const file = await resumeBytes(await resumeOf(lead, deps).catch(() => null));
    let r;
    if (file) {
      const f = new FormData();
      f.append("name", card.name || "Student"); f.append("headline", headlineOf(card)); f.append("origin", "university");
      if (card.email) f.append("emails[]", card.email);
      for (const l of links) f.append("links[]", l);
      for (const g of tagsOf(lead)) f.append("tags[]", g);
      f.append("sources[]", "Beat the Pile");
      f.append("resumeFile", file, (card.name || "Student") + " - Resume.pdf");
      r = await go(url, { method: "POST", headers: h, body: f });
    } else {
      r = await go(url, { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ name: card.name || "Student", headline: headlineOf(card),
        emails: card.email ? [card.email] : [], phones: card.phone ? [{ value: card.phone, type: "mobile" }] : [], links, tags: tagsOf(lead), sources: ["Beat the Pile"], origin: "university" }) });
    }
    if (!r.ok) throw await why(r, "Lever");
    const j = await r.json().catch(() => ({})); return j?.data?.id || j?.id || "";
  },
  async ashby(c, lead, deps) {
    const card = lead.shared || {}, h = { Authorization: "Basic " + b64(`${c.key}:`) };
    const body = { name: card.name || "Student" };
    if (card.email) body.email = card.email; if (card.phone) body.phoneNumber = card.phone;
    if (card.linkedin) body.linkedInUrl = card.linkedin; if (card.github) body.githubUrl = card.github;
    if (card.portfolio || card.profile) body.website = card.portfolio || card.profile;
    const r = await go("https://api.ashbyhq.com/candidate.create", { method: "POST", headers: { ...h, "Content-Type": "application/json", Accept: "application/json; version=1" }, body: JSON.stringify(body) });
    if (!r.ok) throw await why(r, "Ashby");
    const j = await r.json().catch(() => ({}));
    if (j.success === false) throw plain("Ashby: " + t(j.errors?.[0]?.message || j.errors?.[0] || "didn't accept the candidate", 200));
    const id = j?.results?.id;
    const file = id ? await resumeBytes(await resumeOf(lead, deps).catch(() => null)) : null;
    if (file) { const f = new FormData(); f.append("candidateId", id); f.append("resume", file, (card.name || "Student") + " - Resume.pdf");
      await go("https://api.ashbyhq.com/candidate.uploadResume", { method: "POST", headers: h, body: f }).catch(() => null); }
    return id;
  },
};

/** Connect / change / turn off the company's ATS. Checks the keys before saving when the vendor lets us. */
export async function atsSave(uid, body) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error } };
  const where = `employers?clerk_user_id=eq.${enc(emp.key)}`;
  if (body.off === true) { await guard(db.update(where, { ats: null, updated_at: new Date().toISOString() })); return { status: 200, body: { ats: null } }; }
  if (body.auto !== undefined && !body.kind) {
    if (!emp.row.ats) return { status: 400, body: { error: "Connect your ATS first." } };
    const ats = { ...emp.row.ats, auto: body.auto === true }; await guard(db.update(where, { ats, updated_at: new Date().toISOString() }));
    return { status: 200, body: { ats: atsView(ats) } };
  }
  const kind = String(body.kind || ""); if (!ATS[kind]) return { status: 400, body: { error: "Pick Greenhouse, Lever or Ashby." } };
  const s = (v, n = 200) => String(v ?? "").trim().slice(0, n);
  let creds, last4;
  if (kind === "greenhouse") {
    creds = { clientId: s(body.clientId), secret: s(body.secret), userId: /^\d{1,20}$/.test(s(body.userId)) ? s(body.userId) : "" };
    if (!creds.clientId || !creds.secret) return { status: 400, body: { error: "Paste the Client ID and Client Secret from Greenhouse (API Credentials → Harvest V3 (OAuth))." } };
    try { await ghToken(creds); } catch (e) { return { status: 400, body: { error: e.plain || "Couldn't reach Greenhouse to check the keys." } }; }
    last4 = creds.clientId.slice(-4);
  } else {
    creds = { key: s(body.key), userId: s(body.userId, 80) };
    if (!creds.key) return { status: 400, body: { error: `Paste your ${ATS[kind]} API key.` } };
    if (kind === "lever") {
      if (!/^[A-Za-z0-9-]{8,80}$/.test(creds.userId)) return { status: 400, body: { error: "Lever needs your Lever user ID too (new candidates are created as you)." } };
      const r = await go(`https://api.lever.co/v1/users/${enc(creds.userId)}`, { headers: { Authorization: "Basic " + b64(`${creds.key}:`) } }).catch(() => null);
      if (!r) return { status: 400, body: { error: "Couldn't reach Lever to check the key. Try again." } };
      if (r.status === 401 || r.status === 403) return { status: 400, body: { error: "Lever refused that API key." } };
      if (r.status === 404) return { status: 400, body: { error: "Lever doesn't know that user ID." } };
    }
    last4 = creds.key.slice(-4);
  }
  const ats = { kind, sealed: seal(creds), last4, auto: body.auto !== false, at: new Date().toISOString(), by: uid };
  await guard(db.update(where, { ats, updated_at: new Date().toISOString() }));
  return { status: 200, body: { ats: atsView(ats) } };
}

/** CSV columns every ATS import can map (one row per lead). Built in the browser; kept here so tests check the page matches. */
export const CSV_COLUMNS = ["First name", "Last name", "Email", "Phone", "School", "Major", "Graduation", "LinkedIn", "GitHub", "Portfolio",
  "Beat the Pile profile", "Resume link", "Career fair", "Rating (1-5)", "Notes", "Source", "Scanned"];

// ── owners: interest in ANY company we track (claimed or not), for outreach. Counts only, groups of 3+. (Nov 30, Adam) ──
const txt = (s, n) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
export function interestFrom(rows, companyId, followKeys) {
  const keys = new Set(followKeys.filter(Boolean)), pre = companyId ? companyId + ":" : null;
  let followers = 0, savers = 0, savedRoles = 0;
  const majors = {}, schools = {};
  for (const r of rows) {
    const f = (r.starred || []).some((k) => keys.has(k));
    const s = pre ? (r.saved || []).filter((id) => String(id).startsWith(pre)).length : 0;
    if (f) followers++;
    if (s) { savers++; savedRoles += s; }
    if (f || s) {
      const m = txt(r.profile?.major, 60), sc = txt(r.profile?.school, 90);
      if (m) majors[m] = (majors[m] || 0) + 1;
      if (sc) schools[sc] = (schools[sc] || 0) + 1;
    }
  }
  const top = (o) => Object.entries(o).filter(([, n]) => n >= MIN_GROUP).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, n]) => ({ name, n }));
  return { followers, savers, savedRoles, majors: top(majors), schools: top(schools) };
}
const studentRows = () => db.selectAllAsAdmin("user_jobs?select=starred,saved,profile,orbit_fair,orbit_fair_on&order=clerk_user_id.asc").catch(() => []);
export async function adminInterest(uid, body, deps) {
  if (!(await isAdmin(uid, deps))) return { status: 403, body: { error: "Owners only" } };
  const q = txt(body.q, 80); if (q.length < 2) return { status: 400, body: { error: "Type a company name" } };
  const cos = await db.selectAsAdmin(`company_candidates?select=id,company&status=eq.live&company=ilike.*${enc(q.replace(/[*,()]/g, " "))}*&limit=8`).catch(() => []);
  if (!cos.length) return { status: 200, body: { companies: [] } };
  const students = await studentRows(), k = normName(q);
  const out = cos.map((c) => ({ id: c.id, company: c.company, ...interestFrom(students, c.id, [c.id]) }))
    .sort((a, b) => (normName(b.company) === k) - (normName(a.company) === k) || b.followers + b.savers - (a.followers + a.savers));
  return { status: 200, body: { companies: out, students: students.length } };
}

/** A student deleted their data / account: they leave every company's list. A company page's own sign-in deleted: its list goes. */
export async function deleteLeads(uid) {
  await db.deleteRows(`fair_leads?student_id=eq.${enc(uid)}`).catch(() => {});
  await db.deleteRows(`fair_leads?employer_key=eq.${enc(uid)}`).catch(() => {});
}
