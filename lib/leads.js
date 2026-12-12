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
import { fairById } from "./fairmet.js";
import { loadEmp, isAdmin, isBlocked, cleanBizProfile, memberOf, upcomingEvents } from "./employer.js";
import { normName } from "./simplify.js";
import { shortSchool } from "./schools.js";
import { fairEnd } from "./advisors.js";
import { compareSchools } from "./bizschools.js";
import { spanOf, totalMonths } from "./timeline.js";
import { cleanScorecard, defaultScorecard, cleanAnswerPatch, applyPatch, overallOf, stageOf, noteOf, summaryText, cleanStrokes, INK_COLORS, rankOf, relevantWords, relevantXp, isInternship, INDUSTRY_WORDS, keywordHits } from "./scorecard.js";

const enc = encodeURIComponent;
const SITE = "https://www.beatthepile.com";
export const ATS = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby" };
export const MIN_GROUP = 3;
export const NOTE_MAX = 1000;
const t = (s, n) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
export class LeadsNotReady extends Error {}
const missing = (e) => /fair_leads|column|42P01|42703|PGRST20[45]|does not exist|Could not find/i.test(String(e?.message));
export const guard = async (p) => { try { return await p; } catch (e) { if (missing(e)) throw new LeadsNotReady("Fair leads are being set up. Try again soon."); throw e; } };
/** Write with the newest columns; if a column's SQL hasn't run yet, try the next (older) shape. The last one is the base table. */
export async function tolerant(write, ...shapes) {
  for (let i = 0; i < shapes.length; i++) {
    try { return await write(shapes[i]); } catch (e) { if (!missing(e) || i === shapes.length - 1) { if (missing(e)) throw new LeadsNotReady("Fair leads are being set up. Try again soon."); throw e; } }
  }
}
const noTeam = (o) => { const { by_user, ...r } = o; return r; };   // supabase/leads_team.sql adds by_user + stage

// ── Nov 30 (owners: "add all of it"): pipeline stages + one shared list per company team ──
export const STAGES = { new: "New", contacted: "Contacted", interview: "Interviewing", offer: "Offer", hired: "Hired", pass: "Not a fit" };
/** A company's team = every verified, not-blocked business sign-in at the same confirmed email domain (the company page and its
 *  recruiters). They share one lead list, one after-fair report and the company's ATS connection. Co-owner links count as the
 *  page they link to. Names are for "scanned by"; Clerk ids never reach the browser. */
export async function teamOf(emp) {
  const keys = new Set([emp.key]), names = new Map([[emp.key, nameOf(emp.row)]]);
  let ats = emp.row.ats || null;
  // Dec 6: the booth scorecard = this sign-in's own card, else the company page's, else the Quick stars template
  let card = emp.row.profile?.scorecard ? cleanScorecard(emp.row.profile.scorecard) : null, cardFrom = card ? "mine" : "default";
  // Dec 9 (HITT): the company page's industry (default "relevant experience" words) and its office list (rank questions)
  let co = cleanBizProfile(emp.row.profile).kind === "company" ? cleanBizProfile(emp.row.profile) : null;
  if (emp.row.domain) {
    const mates = await db.selectAsAdmin(`employers?select=clerk_user_id,profile,status,reviewed_by,ats&domain=eq.${enc(emp.row.domain)}&status=eq.verified&limit=100`).catch(() => []);
    for (const m of mates) {
      if (isBlocked(m)) continue;
      names.set(m.clerk_user_id, nameOf(m));
      if (memberOf(m)) continue;   // a co-owner's scans are saved under the page they share
      keys.add(m.clerk_user_id);
      if (!ats && m.ats && cleanBizProfile(m.profile).kind === "company") ats = m.ats;   // a recruiter uses the company page's ATS
      if (!card && m.profile?.scorecard && cleanBizProfile(m.profile).kind === "company") { card = cleanScorecard(m.profile.scorecard); cardFrom = "team"; }
      if (!co && cleanBizProfile(m.profile).kind === "company") co = cleanBizProfile(m.profile);
    }
  }
  const mine = cleanBizProfile(emp.row.profile), industry = (co || mine).industry || "";
  const offices = officeList((co || mine).hiring?.locations);
  card = card || defaultScorecard();
  return { keys: [...keys], names, ats, card, cardFrom, industry, offices, words: relevantWords(card, industry) };
}
/** "Falls Church, VA · Charleston, SC" (company page Locations) → ["Falls Church, VA", "Charleston, SC"] */
export const officeList = (s) => [...new Set(String(s || "").split(/\s*(?:·|;|\||\n)\s*/).map((x) => t(x, 40)).filter((x) => x && !/^remote$/i.test(x)))].slice(0, 11);
function nameOf(row) { const p = cleanBizProfile(row?.profile); return p.name || p.company || "Your team"; }
export const inKeys = (keys) => `employer_key=in.(${keys.map((k) => `"${String(k).replace(/"/g, "")}"`).join(",")})`;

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
function loadFairs() {
  try { FAIRS ||= new Map(JSON.parse(fs.readFileSync(fileURLToPath(new URL("../fair/fairs.json", import.meta.url)), "utf8")).fairs.map((f) => [f.id, f])); } catch { FAIRS = new Map(); }
  return FAIRS;
}
export function fairName(id) {
  if (!id) return "";
  const f = loadFairs().get(id); return f ? [f.name, f.term].filter(Boolean).join(", ") : "";
}

// ── "N students have you on their plan" before a fair (Dec 2, owner: the first number a recruiter wants) ──
// In Career Fair Mode the star is "Add to my plan" (it also follows the company). A student has this company on their plan
// for a fair when they starred it AND the fair is theirs: they said they're going to it, or it's at their school and the
// company is on that fair's list (or picked the fair on Career Fairs). Counts only; majors and class years in groups of 3+.
export function planToVisit(rows, keys, fair, attending = false) {
  const K = new Set((keys || []).filter(Boolean)), majors = {}, years = {};
  let n = 0;
  if (!fair || !K.size) return { n, majors: [], years: [] };
  const listed = attending || (fair.companies || []).some((c) => K.has(c.id));
  for (const r of rows) {
    if (!(r.starred || []).some((k) => K.has(k))) continue;
    const going = r.orbit_fair_on === true && r.orbit_fair === fair.id;
    const here = listed && fair.unitid && Number(r.profile?.schoolId) === Number(fair.unitid);
    if (!going && !here) continue;
    n++;
    const m = txt(r.profile?.major, 60), y = Number(r.profile?.gradYear) || 0;
    if (m) majors[m] = (majors[m] || 0) + 1;
    if (y >= 2020 && y <= 2040) years[y] = (years[y] || 0) + 1;
  }
  const top = (o) => Object.entries(o).filter(([, c]) => c >= MIN_GROUP).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, c]) => ({ name, n: c }));
  return { n, majors: top(majors), years: top(years).sort((a, b) => a.name.localeCompare(b.name)) };
}
/** Upcoming fairs this company is on (listed by the school, or picked on Career Fairs), soonest first, with plan counts. */
export function boothPlans(rows, keys, picked = [], max = 6, today = new Date().toISOString().slice(0, 10)) {
  const K = new Set((keys || []).filter(Boolean)); if (!K.size) return [];
  const mine = new Set(Array.isArray(picked) ? picked : []);
  return [...loadFairs().values()]
    .filter((f) => { const end = fairEnd(f); return end && end >= today && (mine.has(f.id) || (f.companies || []).some((c) => K.has(c.id))); })
    .sort((a, b) => String(fairEnd(a, true)).localeCompare(String(fairEnd(b, true))))
    .slice(0, max)
    .map((f) => ({ fair: f.id, name: f.name, school: f.school || "", term: f.term || "", date: fairEnd(f, true), ...planToVisit(rows, [...K], f, mine.has(f.id)) }));
}
export const allStudentRows = () => studentRows();

// ── the company behind this sign-in (co-owners share one) ──
export async function employerOf(uid) {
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
export function cardOf(row, accountEmail, opts = {}) {
  const p = row.profile || {}, c = p.contact || {};
  // Dec 10 (security): a profile QR is just a public handle, so anyone with a verified company page could "scan" any public
  // student and get their sign-in email. Now: a resume QR (a secret token the student chose to share; the resume carries the
  // email anyway) keeps the sign-in email; anything else gets the profile's own contact email when shown, else the sign-in email
  // only for students who said "Let employers find me" and didn't hide their contact info.
  const shown = c.show !== false;
  const email = (shown && c.email) || (opts.via === "resume_qr" || (shown && p.openToEmployers === true) ? accountEmail || "" : "");
  return {
    name: t(p.name, 80) || (row.handle ? "@" + row.handle : "Student"), school: t(p.school, 120), major: t(p.major, 100),
    grad: [p.gradTerm, p.gradYear].filter(Boolean).join(" "), gradYear: p.gradYear || null,
    email: t(email, 120), phone: c.show !== false && c.phone ? t(c.phone, 40) : "",
    linkedin: p.links?.linkedin || "", github: p.links?.github || "", portfolio: p.links?.portfolio || "",
    photo: typeof p.photo === "string" && p.photo.length < 90000 ? p.photo : null,
    profile: row.profile_public === true && row.handle ? `${SITE}/u/${row.handle}` : "",
    // straight to the file (?go=1): the plain /r/ QR link would open the recruiter's scanner again; dies when sharing is off
    // Dec 12 (re-audit): the resume follows the same consent as the email. A resume QR (a secret the student showed) or a
    // public profile that shows the resume hands it over; a profile QR (only a public @handle, so any verified company can
    // "scan" it from home) no longer does, unless the profile itself shows it. hadResume keeps leads scanned before this rule.
    resume: row.resume_share === true && row.resume_token && (opts.via === "resume_qr" || p.showResume === true || opts.hadResume === true) ? `${SITE}/api/me?r=${row.resume_token}&go=1` : "",
    qr: opts.via === "resume_qr" ? "resume" : opts.via === "profile_qr" ? "profile" : undefined,
    xp: xpOf(p),
  };
}
/** Dec 9: where a Fair Pass resume is stored: guest/<pass>/resume.pdf until it's claimed, then <account>/pass.pdf. */
export const passFile = (sid) => { const s = String(sid || ""); return /^g:[a-f0-9]{32}$/.test(s) ? `guest/${s.slice(2)}/resume.pdf` : s && !s.startsWith("g:") ? `${s}/pass.pdf` : null; };
/** Dec 9 (HITT: "if they have any prior internships … relevant work"): the experience on a scanned student's profile (the
 *  same things their resume and public profile show), newest first, for the lead list's tags and filters. */
export function xpOf(p) {
  const when = (x) => t(x.when || [x.start, x.end === "present" ? "Present" : x.end].filter(Boolean).join(" – "), 40);
  return (Array.isArray(p?.experience) ? p.experience : []).slice(0, 8).map((x) => ({ title: t(x?.title, 80), org: t(x?.org, 80), type: t(x?.type, 20), when: when(x || {}), desc: t(x?.desc, 300) }))
    .filter((x) => x.title || x.org);
}
const goLink = (u) => { const m = String(u || "").match(/\/r\/([A-Za-z0-9_-]{16,40})$/); return m ? `${SITE}/api/me?r=${m[1]}&go=1` : u || ""; };

export function leadView(l, ctx = {}) {
  if (!l) return null;
  const s = l.shared || {}, who = l.by_user || l.employer_key;
  return { id: l.id, ...s, resume: s.resume === "pass" ? `${SITE}/business/scan/?lead=${l.id}` : goLink(s.resume), guest: String(l.student_id || "").startsWith("g:"), fair: l.fair_id || null, fairName: (ctx.events && ctx.events.get(l.fair_id)) || fairName(l.fair_id), via: l.via || "booth",
    stage: STAGES[l.stage] ? l.stage : "new", by: l.via === "scan" && ctx.names ? ctx.names.get(who) || "" : "", mine: !!ctx.uid && who === ctx.uid,
    rating: l.rating || 0, note: l.note || "", scans: l.scans || 1, at: l.created_at, updated: l.updated_at || l.created_at,
    ...cardView(l.marks?.card, ctx.card), ...xpView(s.xp, ctx.words), iv: ivView(l.marks?.iv),
    ats: l.ats_status ? { status: l.ats_status, kind: l.ats_kind, error: l.ats_error || null, at: l.ats_at } : null };
}

/** Dec 9: experience without the description text (that was only for matching), which of it is relevant, any internship. */
export function xpView(xp, words) {
  if (!Array.isArray(xp) || !xp.length) return { xp: [] };
  const rel = new Set(relevantXp(xp, words || []));
  // Dec 10 (HITT: "months of construction work", "sort by keywords"): months per item, months of relevant work (overlaps
  // counted once), and which of the company's words their experience names, with counts (descriptions still stay here).
  const mo = (x) => { const sp = spanOf(x); return sp ? sp.b - sp.a + 1 : 0; };
  const kw = keywordHits(xp.map((x) => [x.title, x.org, x.desc].join(" \u00b7 ")).join("\n"), words || []);
  return { xp: xp.map((x) => ({ title: x.title, org: x.org, type: x.type, when: x.when, ...(mo(x) ? { mo: mo(x) } : {}), ...(rel.has(x) ? { rel: true } : {}) })),
    relevant: rel.size, interned: xp.some(isInternship), relMo: totalMonths([...rel]), xpMo: totalMonths(xp), ...(kw.length ? { kw } : {}) };
}
/** Dec 9: interview invite / booking on a lead (lib/interviews.js), without the server-only parts. */
export const ivView = (iv) => iv && iv.set ? { set: iv.set, invited: iv.inv || null, at: iv.at || null, title: iv.title || "", tz: iv.tz || "America/New_York", len: iv.len || 30 } : null;
/** Dec 6: the scorecard answers on a lead, for lists and the scan page. Handwriting is marked {ink:true} here (its strokes come
 *  with lead_resume) so a list of 300 leads stays small. */
export function cardView(ans, def) {
  if (!ans || typeof ans !== "object" || !Object.keys(ans).length) return {};
  const answers = {}; for (const [k, v] of Object.entries(ans)) answers[k] = v && typeof v === "object" && Array.isArray(v.p) ? { ink: true } : v;
  const ov = def ? overallOf(def, ans) : null;
  const rk = def ? rankOf(def, ans) : null;
  return { answers, ...(ov ? { overall: { label: ov.label, tone: ov.tone, scale: ov.scale } } : {}), ...(def ? { cardText: summaryText(def, ans) } : {}), ...(rk && rk.picks.length ? { prefs: rk.picks } : {}) };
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
  let card = cardOf(s.row, acct, { via: s.via }); const fair = /^[a-z0-9-]{3,80}$/.test(body.fair || "") ? body.fair : "", now = new Date().toISOString();
  // one row per TEAM + student + fair: a teammate who scans the same student at the same fair adds a scan to the same lead
  const team = await teamOf(emp); emp.ats = team.ats; emp.teamKeys = team.keys;
  const where = `fair_leads?${inKeys(team.keys)}&student_id=eq.${enc(s.row.clerk_user_id)}&fair_id=eq.${enc(fair)}`;
  const was = (await guard(db.selectAsAdmin(`${where}&select=*&order=id.asc&limit=1`)))[0];
  if (was && s.via !== "resume_qr" && (was.shared?.qr === "resume" || (!was.shared?.qr && was.shared?.resume))) card = cardOf(s.row, acct, { via: was.shared?.qr === "resume" ? "resume_qr" : s.via, hadResume: true });   // a later profile scan never takes back what the resume QR gave
  if (was) await tolerant((p) => db.update(`fair_leads?id=eq.${was.id}`, p), { shared: { ...card }, via: "scan", scans: (was.scans || 1) + 1, updated_at: now, ...(was.by_user ? {} : { by_user: uid }) },
    { shared: { ...card }, via: "scan", scans: (was.scans || 1) + 1, updated_at: now }, { shared: { ...card } });
  else { const full = { employer_key: emp.key, student_id: s.row.clerk_user_id, fair_id: fair, shared: card, via: "scan", scans: 1, updated_at: now, by_user: uid };
    await tolerant((p) => db.insert("fair_leads", [p]), full, noTeam(full), { employer_key: emp.key, student_id: s.row.clerk_user_id, fair_id: fair, shared: card }); }
  let lead = (await db.selectAsAdmin(`${was ? `fair_leads?id=eq.${was.id}` : where}&select=*&order=id.asc&limit=1`))[0];
  // Dec 10: two teammates scanning the same student in the same second both see "no lead yet" and both insert. Keep the
  // oldest row; a newer twin that nobody has touched yet (no rating, note, card, ATS) is folded into it.
  if (!was && lead) {
    const twins = (await db.selectAsAdmin(`${where}&select=id,rating,note,marks,ats_status,scans&order=id.asc&limit=5`).catch(() => [])).slice(1).filter((x) => !x.rating && !x.note && !x.marks && !x.ats_status);
    if (twins.length) { await db.deleteRows(`fair_leads?id=in.(${twins.map((x) => x.id).join(",")})`).catch(() => {});
      await db.update(`fair_leads?id=eq.${lead.id}`, { scans: (lead.scans || 1) + twins.length }).catch(() => {}); lead = { ...lead, scans: (lead.scans || 1) + twins.length }; }
  }
  // Dec 10: the student's side: "You talked to <Company>" in their Career Fair follow-ups + My Season, and a nudge (lib/fairmet.js)
  if (!was && lead && deps.onMet) await deps.onMet(s.row.clerk_user_id, { leadId: lead.id, company: cleanBizProfile(emp.row.profile).company || "", companyId: emp.row.company_id || null, fair: fair ? fairById(fair) : null });
  // "Send every scan": push now (once per lead; a failed one can be retried from the list)
  const ats = team.ats && team.ats.auto !== false ? team.ats : null;
  if (ats && lead && lead.ats_status !== "sent") lead = await pushOne(emp, lead, deps);
  return { status: 200, body: { lead: leadView(lead, { names: team.names, uid, card: team.card, words: team.words }), again: !!was, ats: atsView(team.ats), company: cleanBizProfile(emp.row.profile).company || "", scorecard: team.card } };
}

export async function leadsList(uid) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error, pending: emp.pending } };
  const team = await teamOf(emp);
  const rows = await guard(db.selectAllAsAdmin(`fair_leads?select=*&${inKeys(team.keys)}&order=id.desc`));
  const events = eventNames(emp.row), ctx = { names: team.names, uid, events, card: team.card, words: team.words };
  // scanned leads: refresh what the student shows now (name, school, links, resume on/off); email/phone stay as captured.
  // booth leads: exactly what the student chose to share, never refreshed.
  const ids = [...new Set(rows.filter((r) => r.via === "scan").map((r) => r.student_id))], live = new Map();
  for (let i = 0; i < ids.length; i += 150) {
    for (const r of await db.selectAsAdmin(`user_jobs?select=${STUDENT_COLS}&clerk_user_id=in.(${ids.slice(i, i + 150).map((x) => `"${x}"`).join(",")})&limit=200`).catch(() => [])) live.set(r.clerk_user_id, r);
  }
  const leads = rows.map((l) => { const r = l.via === "scan" && live.get(l.student_id); if (!r) return leadView(l, ctx);
    const c = cardOf(r, l.shared?.email, { via: l.shared?.qr === "resume" ? "resume_qr" : "profile_qr", hadResume: !l.shared?.qr && !!l.shared?.resume });
    if (l.shared?.qr) c.qr = l.shared.qr; return leadView({ ...l, shared: { ...l.shared, ...c, email: l.shared?.email || c.email, phone: l.shared?.phone || c.phone } }, ctx); });
  const fairs = Array.isArray(emp.row.fairs) ? emp.row.fairs : [];
  return { status: 200, body: { leads, ats: atsView(team.ats), atsMine: !!emp.row.ats, company: cleanBizProfile(emp.row.profile).company || "", fairs,
    slug: emp.row.slug || "", team: [...new Set([...team.names.values()])].length, stages: STAGES, scorecard: team.card, scorecardFrom: team.cardFrom,
    rank: rankOf(team.card, {}), words: team.words, wordsFrom: team.card.relevant?.length ? "card" : team.words.length ? "industry" : "none", industry: team.industry,
    interviews: await (await import("./interviews.js")).setsFor(team, rows),
    report: await leadReport(emp.row, rows.filter((l) => !String(l.fair_id || "").startsWith("ev-")), fairs, rows) } };
}
/** Event ids → "Info session: summer roles · Dec 4" for the lead list and CSV. */
export function eventNames(row) {
  const m = new Map();
  for (const e of cleanBizProfile(row?.profile).events) m.set("ev-" + e.id, `${e.title} · ${new Date(e.date + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`);
  return m;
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
export async function pageBySlug(slug) {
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
    return ok({ fairs: rows.filter((r) => !r.via || r.via === "booth").map((r) => r.fair_id), rsvps: rows.filter((r) => r.via === "rsvp").map((r) => r.fair_id.slice(3)) });
  }
  // Nov 30: RSVP to a company's info session. The company sees name, school, major, grad (+ email when ticked) in its leads,
  // with the event as the "fair"; we email a reminder the day before (runRsvpReminders). Cancel deletes only the RSVP row.
  if (action === "event_rsvp") {
    const ev = upcomingEvents(cleanBizProfile(page.profile).events).find((e) => e.id === String(body.event || ""));
    const fid = "ev-" + String(body.event || "").replace(/[^a-z0-9]/g, "").slice(0, 16);
    if (body.off === true) { await guard(db.deleteRows(`fair_leads?${where}&fair_id=eq.${enc(fid)}&via=eq.rsvp`)); return ok({ going: false, event: body.event }); }
    if (!ev) return no("That event has already happened or was removed.", 404);
    if (deps?.rateOk && !(await deps.rateOk(`lead:${uid}`, 3600, 60))) return no("Slow down a little and try again.", 429);
    const row = deps?.loadRow ? await deps.loadRow(uid) : null;
    const home = (await db.selectAsAdmin(`user_home?select=profile&clerk_user_id=eq.${enc(uid)}&limit=1`).catch(() => []))[0] || null;
    const shared = snapshot(row, home, { email: body.email !== false, resume: false });
    if (!shared.name) return no("Add your name to your profile first, so they know who's coming.");
    const r = { employer_key: page.clerk_user_id, student_id: uid, fair_id: fid, shared, via: "rsvp", updated_at: new Date().toISOString() };
    await tolerant((x) => db.upsert("fair_leads", [x], "employer_key,student_id,fair_id"), r);
    return ok({ going: true, event: ev.id, what: shared });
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
async function leadReport(row, leads, fairs, all = leads) {
  const students = await studentRows();
  const going = {}; for (const r of students) if (r.orbit_fair_on === true && r.orbit_fair) going[r.orbit_fair] = (going[r.orbit_fair] || 0) + 1;
  const met = {}, booth = {}, scan = {};
  for (const l of leads) { const f = l.fair_id || ""; met[f] = (met[f] || 0) + 1; if (l.via === "scan") scan[f] = (scan[f] || 0) + 1; else booth[f] = (booth[f] || 0) + 1; }
  const ids = [...new Set([...fairs, ...leads.map((l) => l.fair_id).filter(Boolean)])];
  const rsvp = {}; for (const l of all) if (l.via === "rsvp") rsvp[l.fair_id] = (rsvp[l.fair_id] || 0) + 1;
  return { fairs: ids.map((f) => ({ fair: f, name: fairName(f), going: going[f] || 0, met: met[f] || 0, booth: booth[f] || 0, scanned: scan[f] || 0 })),
    metElsewhere: met[""] || 0,
    events: cleanBizProfile(row.profile).events.map((e) => ({ id: "ev-" + e.id, title: e.title, date: e.date, time: e.time, place: e.place, rsvps: rsvp["ev-" + e.id] || 0 })).sort((a, b) => b.date.localeCompare(a.date)),
    interest: interestFrom(students, row.company_id, [row.company_id, row.slug && "co-" + row.slug]),
    plans: boothPlans(students, [row.company_id, row.slug && "co-" + row.slug], row.fairs) };
}

export async function leadUpdate(uid, body) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error } };
  if (Array.isArray(body.ids)) return leadsBulk(uid, emp, body);
  const id = Number(body.id); if (!Number.isInteger(id) || id < 1) return { status: 400, body: { error: "Which lead?" } };
  const team = await teamOf(emp);
  const where = `fair_leads?id=eq.${id}&${inKeys(team.keys)}`;
  if (body.remove === true) {   // Dec 12 (re-audit): say "gone" for a lead that isn't this team's, instead of a false "removed"
    if (!(await guard(db.selectAsAdmin(`${where}&select=id&limit=1`))).length) return { status: 404, body: { error: "That lead is gone." } };
    await guard(db.deleteRows(where)); return { status: 200, body: { ok: true, removed: true } }; }
  const patch = {};
  if (body.rating !== undefined) patch.rating = Math.max(0, Math.min(5, Math.round(Number(body.rating) || 0)));
  if (body.note !== undefined) patch.note = t(body.note, NOTE_MAX) || null;
  if (body.stage !== undefined) { if (!STAGES[body.stage]) return { status: 400, body: { error: "Pick a stage." } }; patch.stage = body.stage; }
  // ink (marks.pages) and scorecard answers (marks.card) share one column: read it, change only the part sent, keep the other.
  // Dec 10 (Adam: "make sure all their data saves"): the write only lands if nobody else saved this lead since we read it
  // (updated_at check); otherwise it reads again and re-applies. Two teammates (or a tablet and a phone, or a student booking
  // an interview) saving the same lead at once used to let the later write erase the earlier one.
  if (body.marks !== undefined || (body.card && typeof body.card === "object")) {
    const base = { ...patch };
    let tooBig = false;
    const build = (cur) => {
      const out = { ...base };
      const old = cur.marks && typeof cur.marks === "object" ? cur.marks : {};
      const next = { ...old, v: 1, pages: old.pages && typeof old.pages === "object" ? old.pages : {} };   // keeps marks.iv (interviews) too
      if (body.marks !== undefined) next.pages = cleanMarks(body.marks).pages;
      if (body.card && typeof body.card === "object") {
        const ap = cleanAnswerPatch(team.card, body.card), answers = applyPatch(old.card, ap);
        if (Object.keys(answers).length) next.card = answers; else delete next.card;
        // the card drives the columns lists, exports and the ATS already use: rating (1-5), stage, notes
        const touched = (f) => f && Object.prototype.hasOwnProperty.call(ap, f.id);
        const ovf = team.card.fields.find((f) => f.type === "rating" && f.overall), nxf = team.card.fields.find((f) => f.type === "next"), ntf = team.card.fields.find((f) => f.type === "note");
        if (touched(ovf) && out.rating === undefined) { const ov = overallOf(team.card, answers); out.rating = ov ? ov.rating : 0; }
        if (touched(nxf) && out.stage === undefined) { const st = stageOf(team.card, answers); out.stage = st || "new"; }
        if (touched(ntf) && out.note === undefined) out.note = t(noteOf(team.card, answers), NOTE_MAX) || null;
      }
      if (JSON.stringify(next).length > MARKS_MAX) { tooBig = true; return null; }
      out.marks = Object.keys(next.pages).length || next.card || next.iv ? next : null;
      return out;
    };
    let done;
    try { done = await patchLead(where, build); }
    catch (e) { if (e.busy) return { status: 409, body: { error: e.message, retry: true } };
      if (missing(e)) return { status: 503, body: { error: "Drawing on resumes switches on after one quick database update. Your rating and notes still save." } }; await guard(Promise.reject(e)); }
    if (tooBig) return { status: 400, body: { error: "That's a lot of drawing. Clear a page and try again." } };
    if (!done) return { status: 404, body: { error: "That lead is gone." } };
    const l = done.row || (await db.selectAsAdmin(`${where}&select=*&limit=1`))[0];
    return l ? { status: 200, body: { lead: leadView(l, { names: team.names, uid, events: eventNames(emp.row), card: team.card, words: team.words }) } } : { status: 404, body: { error: "That lead is gone." } };
  }
  if (!Object.keys(patch).length) return { status: 400, body: { error: "Nothing to change." } };
  try { await db.update(where, patch); }
  catch (e) { if (missing(e) && patch.stage) return { status: 503, body: { error: "Stages switch on after one quick database update. Your rating and notes still save." } }; await guard(Promise.reject(e)); }
  const l = (await db.selectAsAdmin(`${where}&select=*&limit=1`))[0];
  return l ? { status: 200, body: { lead: leadView(l, { names: team.names, uid, events: eventNames(emp.row), card: team.card, words: team.words }) } } : { status: 404, body: { error: "That lead is gone." } };
}

/** Dec 10 (Adam: "everything has to go through cleanly"): one request for a whole selection on /business/leads/: Move to
 *  stage, or Remove. Only the team's own leads change (others in ids are ignored); all or nothing in one PATCH/DELETE. */
export const BULK_IDS = 500;
async function leadsBulk(uid, emp, body) {
  const ids = [...new Set(body.ids.map(Number).filter((x) => Number.isInteger(x) && x > 0))].slice(0, BULK_IDS);
  if (!ids.length) return { status: 400, body: { error: "Pick at least one student." } };
  const team = await teamOf(emp);
  const where = `fair_leads?id=in.(${ids.join(",")})&${inKeys(team.keys)}`;
  const mine = await guard(db.selectAsAdmin(`${where}&select=id&limit=${BULK_IDS}`));
  if (!mine.length) return { status: 404, body: { error: "Those leads are gone." } };
  if (body.remove === true) { await guard(db.deleteRows(where)); return { status: 200, body: { ok: true, removed: true, changed: mine.length } }; }
  if (body.stage === undefined) return { status: 400, body: { error: "Nothing to change." } };
  if (!STAGES[body.stage]) return { status: 400, body: { error: "Pick a stage." } };
  try { await db.update(where, { stage: body.stage, updated_at: new Date().toISOString() }); }
  catch (e) { if (missing(e)) return { status: 503, body: { error: "Stages switch on after one quick database update." } }; throw e; }
  const rows = await db.selectAsAdmin(`${where}&select=*&limit=${BULK_IDS}`);
  const ctx = { names: team.names, uid, events: eventNames(emp.row), card: team.card, words: team.words };
  return { status: 200, body: { ok: true, changed: rows.length, leads: rows.map((l) => leadView(l, ctx)) } };
}

// ── Dec 4 (owner): the resume opens first after a scan, and the recruiter can mark it up with a finger. Marks are strokes in
// page-relative coordinates (0–1), saved on the lead (column fair_leads.marks, supabase/leads_marks.sql) and shared with the
// team; the student's file itself never changes. ──
export const MARK_COLORS = INK_COLORS;
// Dec 6: stylus strokes carry pressure ([x,y,p]) and many more points than finger strokes, plus the "b" page (the back of the
// page, a blank sheet for handwritten notes) and the scorecard answers (card) share the column.
export const MARKS_MAX = 900000;   // characters of JSON
/** Clean strokes: {v:1, pages:{"1"…"20" | "b": [{c, w, h?, p:[[x,y] | [x,y,pressure],…]}]}, card?}. Anything else is dropped.
 *  card (scorecard answers) is cleaned when it's saved (leadUpdate) and passed through here as it is. */
export function cleanMarks(m) {
  const out = { v: 1, pages: {} };
  const pages = m && typeof m === "object" && m.pages && typeof m.pages === "object" ? m.pages : {};
  let n = 0;
  for (const [k, list] of Object.entries(pages).slice(0, 40)) {
    if (!/^([1-9]\d?|b)$/.test(k) || !Array.isArray(list)) continue;
    if (k !== "b" && ++n > 20) continue;   // 20 resume pages + the back page
    const strokes = cleanStrokes(list, 600, 2000);
    if (strokes.length) out.pages[k] = strokes;
  }
  if (m && m.card && typeof m.card === "object" && !Array.isArray(m.card)) out.card = m.card;
  return out;
}
/** Dec 6: the booth scorecard editor (/business/scorecard/). get = the card this sign-in uses and where it comes from;
 *  save = this sign-in's own card ({reset:true} goes back to the team's / the default). Verified companies only. */
export async function scorecardAction(uid, action, body = {}) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error, pending: emp.pending } };
  if (action === "scorecard_save") {
    const card = body.reset === true ? null : cleanScorecard(body.scorecard);
    if (card && JSON.stringify(card).length > 40000) return { status: 400, body: { error: "That card is too long. Remove a few questions." } };
    // Dec 10: the card lives inside employers.profile, which the company editor also saves. Re-read the row and write only if
    // nobody saved it in between (updated_at), so a company page save and a scorecard save never erase each other.
    const at = `employers?clerk_user_id=eq.${enc(emp.row.clerk_user_id)}`;
    let saved = null;
    for (let i = 0; i < 6 && !saved; i++) {
      const cur = i ? (await guard(db.selectAsAdmin(`${at}&select=*&limit=1`)))[0] : emp.row;
      if (!cur) return { status: 404, body: { error: "Set up your company first." } };
      const prof = { ...(cur.profile || {}) };
      if (!card) delete prof.scorecard; else prof.scorecard = { ...card, at: new Date().toISOString() };
      const now = new Date(Math.max(Date.now(), cur.updated_at ? Date.parse(cur.updated_at) + 1 : 0)).toISOString();
      const q = cur.updated_at ? `${at}&updated_at=eq.${enc(cur.updated_at)}` : `${at}&updated_at=is.null`;
      const out = await guard(db.updateReturning(q, { profile: prof, updated_at: now }));
      if (Array.isArray(out) && out.length) saved = out[0];
      else await new Promise((r) => setTimeout(r, 40 + Math.random() * 120 * (i + 1)));
    }
    if (!saved) return { status: 409, body: { error: "Your company page was being saved at the same moment. Press Save again.", retry: true } };
    emp.row = { ...emp.row, ...saved };
  }
  const team = await teamOf(emp);
  const kind = cleanBizProfile(emp.row.profile).kind || "company";
  return { status: 200, body: { scorecard: team.card, from: team.cardFrom, kind, savedAt: emp.row.profile?.scorecard?.at || null,
    offices: team.offices, industry: team.industry, industryWords: INDUSTRY_WORDS[team.industry] || [] } };
}
/** Dec 10: read one lead, build the change from what is there NOW, and write it only if nobody saved the lead in between
 *  (fair_leads.updated_at). On a clash it reads again and rebuilds, up to 6 times. build(cur) returns the patch, or null to
 *  stop. Returns { row } (the saved lead) or null when the lead isn't there. Rows from before updated_at existed fall back to
 *  a plain write. */
export async function patchLead(where, build, tries = 6) {
  for (let i = 0; i < tries; i++) {
    const cur = (await db.selectAsAdmin(`${where}&select=*&limit=1`))[0];
    if (!cur) return null;
    const p = build(cur); if (!p) return { row: cur, skipped: true };
    if (!("updated_at" in cur)) { await db.update(`fair_leads?id=eq.${cur.id}`, p); return { row: null }; }
    const stamp = new Date(Math.max(Date.now(), cur.updated_at ? Date.parse(cur.updated_at) + 1 : 0)).toISOString();
    const guardQ = cur.updated_at ? `updated_at=eq.${enc(cur.updated_at)}` : "updated_at=is.null";
    const out = await db.updateReturning(`fair_leads?id=eq.${cur.id}&${guardQ}`, { ...p, updated_at: stamp });
    if (Array.isArray(out) && out.length) return { row: out[0] };
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 120 * (i + 1)));
  }
  throw Object.assign(new Error("This lead is being saved from another screen. Try again in a second."), { busy: true });
}
/** The resume of a lead on this team's list, as bytes (base64), plus the team's marks on it. */
export async function leadResume(uid, body, deps) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error } };
  const id = Number(body.id); if (!Number.isInteger(id) || id < 1) return { status: 400, body: { error: "Which lead?" } };
  if (deps.rateOk && !(await deps.rateOk(`lead-resume:${emp.key}`, 3600, 400))) return { status: 429, body: { error: "Give it a minute." } };
  const team = await teamOf(emp);
  const l = (await guard(db.selectAsAdmin(`fair_leads?id=eq.${id}&${inKeys(team.keys)}&select=*&limit=1`)))[0];
  if (!l) return { status: 404, body: { error: "That lead is gone." } };
  const marks = l.marks ? cleanMarks(l.marks) : null, hasCol = "marks" in l;
  const r = await resumeOf(l, deps);
  if (!r) return { status: 200, body: { ok: false, reason: "The student isn't sharing a resume right now.", marks, canMark: hasCol } };
  const res = await go(r.url).catch(() => null);
  if (!res || !res.ok) return { status: 200, body: { ok: false, reason: "Couldn't open the resume right now. Try again in a minute.", marks, canMark: hasCol } };
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.subarray(0, 5).toString() !== "%PDF-") return { status: 200, body: { ok: false, reason: "That file isn't a PDF.", marks, canMark: hasCol } };
  return { status: 200, body: { ok: true, name: r.name, pdf: buf.toString("base64"), marks, canMark: hasCol } };
}

/** Send leads to the connected ATS (ids, or every lead not sent yet). */
export async function leadsPush(uid, body, deps) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error } };
  const team = await teamOf(emp); emp.ats = team.ats; emp.teamKeys = team.keys;
  if (!team.ats) return { status: 400, body: { error: "Connect your ATS first, or use Export CSV." } };
  if (deps.rateOk && !(await deps.rateOk(`lead-push:${emp.key}`, 3600, 40))) return { status: 429, body: { error: "Give it a few minutes before sending again." } };
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter((x) => Number.isInteger(x) && x > 0).slice(0, 200);
  let rows = await guard(db.selectAllAsAdmin(`fair_leads?select=*&${inKeys(team.keys)}&order=id.asc`));
  // Dec 10: "Send all" loops ~25 at a time. A lead that already failed during THIS press (ats_at ≥ since) is skipped, so the
  // loop moves on to the rest instead of retrying the same 25 failures 8 times. In-flight ("sending") leads are left alone.
  const since = Date.parse(body.since || "") || 0, failedNow = (r) => r.ats_status === "failed" && since && Date.parse(r.ats_at || 0) >= since;
  const busy = (r) => r.ats_status === "sending" && Date.parse(r.ats_at || 0) > Date.now() - SENDING_STALE_MS;
  rows = ids.length ? rows.filter((r) => ids.includes(Number(r.id))) : rows.filter((r) => r.ats_status !== "sent" && !failedNow(r));
  rows = rows.filter((r) => (r.ats_status !== "sent" || body.again === true) && !busy(r)).slice(0, 25);   // ~25 per press keeps us inside Vercel's time limit
  const out = [];
  const ctx = { names: team.names, uid, events: eventNames(emp.row), card: team.card };
  for (const r of rows) out.push(leadView(await pushOne(emp, r, deps, body.again === true), ctx));
  const all = await db.selectAllAsAdmin(`fair_leads?select=id,ats_status,ats_at&${inKeys(team.keys)}&order=id.asc`);
  const left = all.filter((r) => r.ats_status !== "sent" && !failedNow(r)).length;
  return { status: 200, body: { leads: out, sent: out.filter((l) => l.ats?.status === "sent").length, failed: out.filter((l) => l.ats?.status === "failed").length, left } };
}

export const SENDING_STALE_MS = 3 * 60e3;
async function pushOne(emp, lead, deps, again = false) {
  const a = emp.ats !== undefined ? emp.ats : emp.row.ats, creds = unseal(a?.sealed);
  // Dec 10: claim the lead first, so two teammates scanning the same student, auto-send racing the Send button, or a double
  // tap never put the student in the ATS twice. Only a row that isn't sent (or a resend someone asked for) is claimed;
  // a "sending" left behind by a crash frees itself after 3 minutes.
  const stale = new Date(Date.now() - SENDING_STALE_MS).toISOString();
  const open = again ? `or=(ats_status.is.null,ats_status.neq.sending,ats_at.lt.${stale})` : `or=(ats_status.is.null,ats_status.eq.failed,and(ats_status.eq.sending,ats_at.lt.${stale}))`;
  let claimed = null;
  try { claimed = await db.updateReturning(`fair_leads?id=eq.${lead.id}&${open}`, { ats_status: "sending", ats_at: new Date().toISOString() }); } catch { claimed = null; }
  if (Array.isArray(claimed) && !claimed.length) { const now = (await db.selectAsAdmin(`fair_leads?id=eq.${lead.id}&select=*&limit=1`).catch(() => []))[0]; return now || lead; }
  let patch;
  // the same student met at two fairs (or scanned by two teammates before the merge) goes into the ATS once: a later lead
  // points at the record that's already there instead of making a second candidate. A resend someone asked for still sends.
  const prior = !again && emp.teamKeys && lead.student_id ? (await db.selectAsAdmin(`fair_leads?${inKeys(emp.teamKeys)}&student_id=eq.${enc(lead.student_id)}&ats_status=eq.sent&id=neq.${lead.id}&select=id,ats_id,ats_kind,ats_at&order=id.asc&limit=1`).catch(() => []))[0] : null;
  if (prior && a && prior.ats_kind === a.kind) patch = { ats_status: "sent", ats_id: prior.ats_id || "", ats_error: "Already in your ATS from an earlier lead, so it wasn't added twice.", ats_kind: a.kind };
  else if (!creds) patch = { ats_status: "failed", ats_error: "We couldn't read your saved ATS keys. Connect your ATS again.", ats_kind: a?.kind || null };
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
  // Dec 9: a Fair Pass resume (shared at a booth without an account, lib/fairpass.js) lives in storage, not behind a /r/ token
  if (lead.shared?.resume === "pass" && deps.signedLink) { const path = passFile(lead.student_id); if (!path) return null;
    return { url: await deps.signedLink(path, 600), name: (lead.shared?.name || "Student").replace(/[^\w .-]+/g, "") + " - Resume.pdf" }; }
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

/** Dec 1: "Send a test lead" — one made-up candidate, so a company sees its own connection work end to end.
 *  Nothing is saved on our side; the candidate is named so it's obvious to delete. 5 tests an hour per company. */
export const TEST_LEAD = { name: "Beat the Pile Test", school: "Connection test (safe to delete)", major: "", email: "connection-test@beatthepile.com" };
export async function atsTest(uid, deps) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error } };
  const team = await teamOf(emp), a = team.ats;
  if (!a) return { status: 400, body: { error: "Connect your ATS first." } };
  if (deps.rateOk && !(await deps.rateOk(`ats-test:${emp.key}`, 3600, 5))) return { status: 429, body: { error: "That's a few tests this hour. Try again later." } };
  const creds = unseal(a.sealed);
  if (!creds) return { status: 400, body: { error: "We couldn't read your saved ATS keys. Connect your ATS again." } };
  try {
    const id = await PUSH[a.kind](creds, { id: 0, fair_id: null, shared: { ...TEST_LEAD } }, { ...deps, signedLink: null });
    return { status: 200, body: { ok: true, kind: a.kind, name: ATS[a.kind], id: String(id || "") } };
  } catch (e) {
    return { status: 200, body: { ok: false, kind: a.kind, name: ATS[a.kind], error: t(e.plain || "Couldn't reach your ATS. Try again in a few minutes.", 300) } };
  }
}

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

// ── Nov 30: message the students you met (they shared with you, or you scanned their QR) ──
// One message, sent to each selected lead's Beat the Pile Messages (they can reply). {first} becomes their first name.
// Blocked pairs are skipped. A company can send 3 of these a day; each one reaches up to 300 students.
export const BULK_PER_DAY = 3, BULK_MAX = 300;
export async function leadsMessage(uid, body, deps) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error } };
  const { cleanBody, blocksOf } = await import("./orbitnet.js");
  const text = cleanBody(body.text);
  if (text.length < 10) return { status: 400, body: { error: "Write a message first (at least a sentence)." } };
  const ids = new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter((x) => Number.isInteger(x) && x > 0));
  if (!ids.size) return { status: 400, body: { error: "Pick who to message." } };
  const team = await teamOf(emp);
  const rows = (await guard(db.selectAllAsAdmin(`fair_leads?select=id,student_id,shared&${inKeys(team.keys)}&order=id.asc`))).filter((r) => ids.has(Number(r.id)));
  const blocked = await blocksOf(uid), seen = new Set(), to = [];
  let skipped = 0;
  for (const r of rows) {
    if (seen.has(r.student_id) || r.student_id === uid) continue; seen.add(r.student_id);
    if (blocked.has(r.student_id)) { skipped++; continue; }
    to.push(r);
  }
  if (!to.length) return { status: 400, body: { error: "None of those students can get a message right now." } };
  if (to.length > BULK_MAX) return { status: 400, body: { error: `Pick ${BULK_MAX} or fewer at a time.` } };
  if (deps.rateOk && !(await deps.rateOk(`lead-msg:${emp.row.domain || emp.key}`, 86400, BULK_PER_DAY))) return { status: 429, body: { error: `Your team can message leads ${BULK_PER_DAY} times a day. Try again tomorrow.` } };
  const first = (n) => String(n || "").replace(/^@/, "").trim().split(/\s+/)[0] || "there";
  const msgs = to.map((r) => ({ sender: uid, recipient: r.student_id, body: text.replace(/\{first\}/gi, first(r.shared?.name)) }));
  for (let i = 0; i < msgs.length; i += 100) await db.insert("orbit_messages", msgs.slice(i, i + 100));
  return { status: 200, body: { sent: msgs.length, skipped } };
}

// ── Nov 30: live fair-day counter (Scan page): scans today at this fair, per teammate. Small on purpose: the scan page asks every 30 s.
export async function leadsToday(uid, body) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error } };
  const team = await teamOf(emp);
  const since = typeof body.since === "string" && !isNaN(Date.parse(body.since)) && Date.now() - Date.parse(body.since) < 36 * 36e5 ? new Date(body.since).toISOString() : new Date(Date.now() - 16 * 36e5).toISOString();
  const fair = FAIR_RE.test(String(body.fair || "")) ? `&fair_id=eq.${enc(body.fair)}` : "";
  // Dec 9: the station screen (/business/station/) also counts booth shares (Fair Pass + signed-in) and lists the newest few
  const all = await guard(db.selectAllAsAdmin(`fair_leads?select=*&${inKeys(team.keys)}&${body.shares === true ? "via=in.(scan,booth)" : "via=eq.scan"}&created_at=gte.${enc(since)}${fair}&order=id.asc`));
  const rows = all.filter((r) => r.via === "scan");
  const recent = body.shares === true ? all.slice(-12).reverse().map((r) => ({ first: String(r.shared?.name || "").split(" ")[0] || "A student", major: r.shared?.major || "",
    via: r.via, guest: String(r.student_id || "").startsWith("g:"), resume: !!r.shared?.resume, at: r.created_at })) : undefined;
  const by = new Map();
  for (const r of rows) { const who = r.by_user || r.employer_key, k = team.names.get(who) || "Your team"; const x = by.get(k) || { name: k, n: 0, you: false }; x.n++; if (who === uid) x.you = true; by.set(k, x); }
  return { status: 200, body: { total: rows.length, people: [...by.values()].sort((a, b) => b.n - a.n), ...(recent ? { shares: all.length - rows.length, recent } : {}) } };
}

// ── Nov 30: RSVP reminders, the day before an info session (inside the daily reminders cron) ──
const escH = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export function rsvpEmail(company, e, slug) {
  const when = [new Date(e.date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }), e.time].filter(Boolean).join(", ");
  const page = `${SITE}/co/${encodeURIComponent(slug || "")}`;
  const subject = `Tomorrow: ${e.title}${company ? ` with ${company}` : ""}`;
  const html = `<!doctype html><body style="margin:0;background:#EEF1F6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#060A2C">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border:1px solid #DCE2EC;border-radius:12px" cellpadding="0" cellspacing="0"><tr><td style="padding:22px 24px">
<div style="font-weight:700;color:#4A7000;font-size:14px">Beat the Pile</div>
<h1 style="font-size:20px;margin:10px 0 6px">${escH(subject)}</h1>
<p style="margin:0 0 6px;font-size:15px;line-height:1.5"><b>${escH(when)}</b>${e.place ? `<br>${escH(e.place)}` : ""}</p>
${e.link ? `<p style="margin:14px 0 6px"><a href="${escH(e.link)}" style="background:#4A7000;color:#fff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:999px;display:inline-block">Event details</a></p>` : ""}
<p style="margin:14px 0 0;color:#1A2230;font-size:14.5px;line-height:1.5">Bring a question or two about the roles. Recruiters remember the students who ask.</p>
</td></tr></table>
<p style="color:#5E6A80;font-size:12px;margin:14px 0 0">You RSVP'd on Beat the Pile, so we're reminding you once. Can't make it? <a href="${page}" style="color:#3D4A60">Cancel your RSVP</a><br>Beat the Pile, a service of CuzzoCore LLC${process.env.MAIL_ADDRESS ? " · " + process.env.MAIL_ADDRESS : ""}</p>
</td></tr></table></body>`;
  const text = `${subject}\n\n${when}${e.place ? "\n" + e.place : ""}${e.link ? "\n" + e.link : ""}\n\nCan't make it? Cancel your RSVP: ${page}\n`;
  return { subject, html, text };
}
export async function runRsvpReminders(now = Date.now(), deps = {}) {
  if (!process.env.RESEND_API_KEY) return { skipped: "no RESEND_API_KEY", sent: 0 };
  const { emailFor, sendEmail } = await import("./remind.js");
  const tomorrow = new Date(now + 864e5).toLocaleDateString("en-CA", { timeZone: "America/New_York" });   // YYYY-MM-DD, US Eastern
  const pages = await db.selectAllAsAdmin("employers?select=clerk_user_id,slug,profile,status,reviewed_by&status=eq.verified&order=clerk_user_id.asc").catch(() => []);
  let sent = 0, failed = 0, events = 0;
  for (const pg of pages) {
    if (isBlocked(pg) || memberOf(pg)) continue;
    const p = cleanBizProfile(pg.profile);
    for (const e of p.events.filter((x) => x.date === tomorrow)) {
      events++;
      const rows = await db.selectAllAsAdmin(`fair_leads?select=id,student_id&employer_key=eq.${enc(pg.clerk_user_id)}&fair_id=eq.${enc("ev-" + e.id)}&via=eq.rsvp&order=id.asc`).catch(() => []);
      for (const r of rows) {
        if (sent >= 300) break;
        if (deps.rateOk && !(await deps.rateOk(`rsvp-remind:${r.id}`, 4 * 86400, 1))) continue;   // once per RSVP
        try { const to = await emailFor(r.student_id); if (!to) continue; await sendEmail(to, rsvpEmail(p.company, e, pg.slug)); sent++; }
        catch (er) { failed++; console.warn("[rsvp]", er.message); }
      }
    }
  }
  return { events, sent, failed };
}

// ── Nov 30: "Claim your page" (/business/claim/?c=<id>): what a company already has on Beat the Pile, for owner outreach and
// for recruiters who find themselves on /jobs. Public, counts only: open jobs by type from their own job board, students who
// follow them or saved a role (totals, plus majors/schools only in groups of 3+), and whether a verified page exists.
export async function claimInfo(id) {
  if (!/^[a-z0-9][a-z0-9_.:-]{0,80}$/i.test(String(id || ""))) return null;
  const c = (await db.selectAsAdmin(`company_candidates?select=id,company,status&id=eq.${enc(id)}&limit=1`).catch(() => []))[0];
  if (!c || c.status !== "live") return null;
  const base = `company_id=eq.${enc(id)}&closed_at=is.null&or=(link_ok.is.null,link_ok.eq.true)`;
  const KINDS = ["intern", "fulltime", "hourly", "shadow"];
  const [counts, recent, pages, students] = await Promise.all([
    Promise.all(KINDS.map((k) => db.count(`listings?${base}&kind=eq.${k}`).catch(() => 0))),
    db.selectAsAdmin(`listings?select=title,location,kind,first_seen&${base}&order=first_seen.desc&limit=6`).catch(() => []),
    db.selectAsAdmin(`employers?select=slug,profile,status,reviewed_by,fairs&company_id=eq.${enc(id)}&status=eq.verified&limit=20`).catch(() => []),
    studentRows(),
  ]);
  const page = pages.find((r) => r.slug && !isBlocked(r) && cleanBizProfile(r.profile).kind === "company");
  const jobs = Object.fromEntries(KINDS.map((k, i) => [k, counts[i] || 0]));
  return { id: c.id, company: c.company, jobs, total: KINDS.reduce((n, k) => n + jobs[k], 0),
    recent: recent.map((r) => ({ title: txt(r.title, 120), location: txt(r.location, 80), kind: r.kind || "intern" })),
    ...interestFrom(students, c.id, [c.id, page && "co-" + page.slug]), students: students.length, claimed: page ? page.slug : null,
    plans: boothPlans(students, [c.id, page && "co-" + page.slug], page?.fairs || [], 4) };
}

/** CSV columns every ATS import can map (one row per lead). Built in the browser; kept here so tests check the page matches. */
export const CSV_COLUMNS = ["First name", "Last name", "Email", "Phone", "School", "Major", "Graduation", "LinkedIn", "GitHub", "Portfolio",
  "Beat the Pile profile", "Resume link", "Career fair", "Rating (1-5)", "Stage", "Notes", "Scorecard", "Office preference", "Relevant experience", "Interview", "Source", "Scanned"];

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
      const m = txt(r.profile?.major, 60), sc = txt(r.profile?.school && shortSchool(r.profile.schoolId || r.profile.school), 90);   // Dec 1: one school = one row, short name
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

// ── Results page (Dec 2, owner: "something they forward to their boss"): what Beat the Pile did for this company, by week ──
// Apply clicks on its jobs (apply_clicks, totals only), students met (booth / scan / RSVP), follows and saved roles, and the
// booth plans for its next fairs. Real counts only; nothing is estimated. Weeks start Monday (UTC), the last 12.
export function weekOf(day) { const d = new Date(String(day).slice(0, 10) + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); }
export async function bizResults(uid, now = Date.now()) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error, pending: !!emp.pending } };
  const row = emp.row, team = await teamOf(emp), p = cleanBizProfile(row.profile);
  const keys = [row.company_id, row.slug && "co-" + row.slug].filter(Boolean);
  const weeks = []; const start = weekOf(new Date(now).toISOString());
  for (let i = 11; i >= 0; i--) { const d = new Date(start + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - 7 * i); weeks.push({ week: d.toISOString().slice(0, 10), clicks: 0, scanned: 0, booth: 0, rsvp: 0 }); }
  const first = weeks[0].week, at = new Map(weeks.map((w) => [w.week, w]));
  const KINDS = ["intern", "fulltime", "hourly", "shadow"], base = row.company_id ? `company_id=eq.${enc(row.company_id)}&closed_at=is.null&or=(link_ok.is.null,link_ok.eq.true)` : null;
  const [clicks, leads, students, live] = await Promise.all([
    row.company_id ? db.selectAllAsAdmin(`apply_clicks?select=day,kind,n&company_id=eq.${enc(row.company_id)}&day=gte.${first}&order=day.asc`).catch(() => null) : [],
    db.selectAllAsAdmin(`fair_leads?select=id,via,fair_id,created_at&${inKeys(team.keys)}&order=id.asc`).catch(() => []),
    studentRows(),
    base ? Promise.all(KINDS.map((k) => db.count(`listings?${base}&kind=eq.${k}`).catch(() => 0))) : KINDS.map(() => 0),
  ]);
  const byKind = {};
  for (const c of clicks || []) { const w = at.get(weekOf(c.day)); if (w) w.clicks += c.n || 0; byKind[c.kind] = (byKind[c.kind] || 0) + (c.n || 0); }
  const fairs = {};
  for (const l of leads) {
    const via = l.via === "scan" ? "scanned" : l.via === "rsvp" ? "rsvp" : "booth", w = at.get(weekOf(l.created_at || ""));
    if (w) w[via]++;
    if (via !== "rsvp" && l.fair_id) fairs[l.fair_id] = (fairs[l.fair_id] || 0) + 1;
  }
  // leading weeks with nothing at all are dropped (click counting began Dec 1, 2026), but at least the last 4 weeks show
  const busy = weeks.findIndex((w) => w.clicks + w.scanned + w.booth + w.rsvp > 0);
  const shown = weeks.slice(Math.min(busy < 0 ? 8 : busy, 8));
  const sum = (k) => shown.reduce((n, w) => n + w[k], 0);
  return { status: 200, body: {
    company: p.company, slug: row.slug || null, since: shown[0].week, weeks: shown,
    totals: { clicks: sum("clicks"), scanned: sum("scanned"), booth: sum("booth"), rsvp: sum("rsvp"), leadsAllTime: leads.filter((l) => l.via !== "rsvp").length },
    clicksReady: clicks !== null, clicksByKind: byKind,
    liveJobs: Object.fromEntries(KINDS.map((k, i) => [k, live[i] || 0])),
    interest: interestFrom(students, row.company_id, keys), students: students.length,
    fairs: Object.entries(fairs).map(([fair, n]) => ({ fair, name: fairName(fair), n })).sort((a, b) => b.n - a.n).slice(0, 8),
    plans: boothPlans(students, keys, row.fairs) } };
}

/** A student deleted their data / account: they leave every company's list. A company page's own sign-in deleted: its list goes. */
export async function deleteLeads(uid) {
  await db.deleteRows(`fair_leads?student_id=eq.${enc(uid)}`).catch(() => {});
  await db.deleteRows(`fair_leads?employer_key=eq.${enc(uid)}`).catch(() => {});
}

// ── Compare schools (Dec 5, owner: employers like that we split everything by school) → lib/bizschools.js ──
const SCHOOL_COLS = "starred,orbit_fair,orbit_fair_on,profile_public,sid:profile->>schoolId,school:profile->>school,major:profile->>major,gy:profile->>gradYear,open:profile->>openToEmployers,staff:profile->>staff";
export async function bizSchools(uid, now = Date.now(), opts = {}) {
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error, pending: !!emp.pending } };
  const row = emp.row, p = cleanBizProfile(row.profile);
  const raw = await db.selectAllAsAdmin(`user_jobs?select=${SCHOOL_COLS}&order=clerk_user_id.asc`).catch(() => null);
  if (!raw) return { status: 503, body: { error: "Couldn't load the school counts. Try again in a minute." } };
  const rows = raw.map((r) => ({ starred: r.starred, orbit_fair: r.orbit_fair, orbit_fair_on: r.orbit_fair_on, profile_public: r.profile_public,
    profile: { schoolId: r.sid, school: r.school, major: r.major, gradYear: r.gy, openToEmployers: r.open === "true", staff: !!r.staff && r.staff !== "null" && r.staff !== "false" } }));
  const keys = [row.company_id, row.slug && "co-" + row.slug].filter(Boolean);
  const out = compareSchools(rows, { keys, hireMajors: p.hiring?.majors || [], myFairs: Array.isArray(row.fairs) ? row.fairs : [],
    fairs: [...loadFairs().values()], fairEnd, planToVisit, today: new Date(now).toISOString().slice(0, 10), all: opts.all === true });
  return { status: 200, body: { company: p.company, ...out } };
}
