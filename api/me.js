// /api/me.js — everything that belongs to one signed-in student.
// (One file on purpose: Vercel's free plan allows 12 backend files and we're at the limit.)
//
//   GET  /api/me                                   → { saved, applied, resume, notes }
//   POST /api/me { list, id, on }                  → save / mark-applied toggle for a listing
//   POST /api/me { action:"resume", name, data }   → upload resume PDF (base64) → gets a private QR link
//   POST /api/me { action:"share", on }            → turn the QR link on/off (new uploads start OFF)
//   POST /api/me { action:"rotate" }               → new QR link; the old QR/link stops working
//   POST /api/me { action:"resume_delete" }        → delete the resume file and the link
//   POST /api/me { action:"delete_all", confirm:"DELETE" } → delete EVERYTHING we store for you (your sign-in itself lives at Clerk)
//   POST /api/me { action:"delete_account", confirm:"DELETE" } → the same + business page/badge + the Clerk sign-in (/u/ "Delete account")
//   POST /api/me { action:"note", note }           → add/update a career-fair conversation note
//   POST /api/me { action:"note_delete", id }
//   POST /api/me { action:"star", company, on }     → follow a company (fair game plan + new-job alerts)
//   POST /api/me { action:"seen" }                 → mark "new internships" as seen (jobs page)
//   POST /api/me { action:"brief", companyId }     → AI company brief (cached for everyone, 30 days)
//   POST /api/me { action:"polish", note }         → AI-written follow-up email from your notes
//   POST /api/me { action:"app", app }              → add/update an application on My Season (stage, dates)
//   POST /api/me { action:"app_delete", id }
//   POST /api/me { action:"goal", goal }            → weekly application goal
//   POST /api/me { action:"profile", profile, handle, public } → your profile (public page /u/<handle> only if public:true)
//   POST /api/me { action:"remind", on }            → email me when a follow-up is due (needs RESEND_API_KEY on the server)
//   POST /api/me { action:"alerts", on, major, states } → weekly email of new internships for that major/places (+ followed companies)
//   POST /api/me { action:"alerts_test" }          → send yourself this week's alert now (3 a day)
//   POST /api/me { action:"orbit" }               → Orbit: classmates, people at companies you follow, activity (public profiles only)
//                                                   + your connections, requests, same-fair people, unread count
//   POST /api/me { action:"orbit_connect"|"orbit_accept"|"orbit_remove", to }  → two-way Connect (to = /u/ handle or peer key)
//   POST /api/me { action:"orbit_inbox" } / { action:"orbit_thread", to } / { action:"orbit_send", to, body }  → messages
//   POST /api/me { action:"orbit_fair", fair, on }  → "going to the same fair" (opt-in)
//   POST /api/me { action:"talent", q, major, school, gradYear } → employers only: opted-in student profiles
//   POST /api/me { action:"lead_scan", token|handle, fair } / "leads" / "lead_update" (+ marks) / "lead_resume" {id} / "scorecard_get|scorecard_save" (booth scorecard, lib/scorecard.js) / "leads_push" / "ats_save" / "ats_test" → fair leads + ATS (lib/leads.js)
//   POST /api/me { action:"lead_share"|"lead_unshare"|"lead_status", slug, fair, email, resume } → booth QR, student side (lib/leads.js)
//   POST /api/me { action:"event_rsvp", slug, event, email, off } → RSVP to a company's info session (lib/leads.js)
//   POST /api/me?pass=1 { action:"pass_share"|"pass_setup"|"pass_status" } → Fair Pass, NO sign-in (lib/fairpass.js); signed in: "pass_claim" {token|c}, company: "lead_paper"
//   POST /api/me { action:"co_invite_stats" } → companies that joined from your company invite link (/invite-co.js)
//   POST /api/me { action:"leads_message", ids, text } / "leads_today" { fair, since } → message your leads · live fair-day counter
//   POST /api/me { action:"iv_create", ids, title, where, len, tz, slots, note } / "iv_close" { set, open } → interview invites (lib/interviews.js)
//   GET|POST /api/me?book=<token> (no sign-in)     → the student's interview link (/book/): GET = invite + open times, POST {at} | {cancel:true}
//   POST /api/me { action:"biz_schools" } → Compare schools for employers (lib/bizschools.js): counts per school, never names
//   POST /api/me { action:"biz_results" } → the employer results page: Apply clicks, students met, follows, booth plans by week
//   POST /api/me { action:"biz_pay_info"|"biz_checkout"|"biz_invoice"|"biz_pay_check" } → career fair packages paid with Stripe (lib/payments.js)
//   GET  /api/me?placements=1 (no sign-in)          → live paid placements for /fair (fair/featured.json + paid orders)
//   GET  /api/me?claim=<company id> (no sign-in)    → "Claim your page": jobs + student interest, counts only
//   GET  /api/me?u=<handle>  (no sign-in)          → a PUBLIC profile (404 unless the student turned it on)
//   GET  /api/me?unsub=<token> (no sign-in)        → one-click unsubscribe from reminder emails
//   GET|POST /api/me?heard=<token> (no sign-in)    → the one-time "How did you find us?" email link (/heard/): GET = valid?, POST {src, detail} records it
//   POST /api/me?clerkmail=1 (Svix-signed)          → Clerk email.created webhook: sign-in codes sent by Postmark/Resend (lib/maildeliver.js)
//   GET  /api/me?r=<token>   (no sign-in)          → the QR target: redirects to the resume if sharing is on
//                                                    (vercel.json maps /r/<token> here)
// Requires a genuine Clerk session token (signature-checked in lib/auth.js) for everything except ?r=.
// Every write goes through lib/userdata.js mutate(): versioned, so two tabs saving at once can't erase each other.
import { achievementsFrom } from "../lib/achievements.js";
import crypto from "node:crypto";
import { verifyClerkJWT, bearer } from "../lib/auth.js";
import { registerPush, unregisterPush } from "../lib/push.js";
import { db } from "../lib/db.js";
import { callClaude, rateOk, AIError } from "../lib/aiusage.js";
import { mutate, loadRow, Conflict } from "../lib/userdata.js";
import { picksAction, schoolPicks, pickClick, keepPicks } from "../lib/picks.js";
import { advFairs } from "../lib/advisors.js";
import { officeAction, OFFICE_ACTIONS, checkinInfo, checkinDo, deleteCheckins } from "../lib/office.js";
import { runAdvisorDigest, advMailAction } from "../lib/advisormail.js";
import { runBizRecap, bizRecapAction } from "../lib/bizmail.js";
import { postedInfo } from "../lib/dates.js";
import { clerkMailHook } from "../lib/maildeliver.js";
import { isAuthorizedCron } from "../lib/db.js";
import { runReminders, emailFor, sendEmail, buildEmail } from "../lib/remind.js";
import { notifyMet } from "../lib/fairmet.js";
import { runAlerts, cleanMajor, cleanStates, buildAlert, freshListings, matchesFor, defaultAlertMajor } from "../lib/alerts.js";
import { dueFollowUps } from "../lib/followups.js";
import { botOn, logRun } from "../lib/bots.js";
import { orbitFor, schoolKey, majorKey, sameSchool, sameMajor } from "../lib/orbit.js";
import { orbitExtras, orbitAction, deleteOrbitData, blockedList, orbitExport } from "../lib/orbitnet.js";
import { bizAction, publicCompany, isVerifiedEmployer, isAdmin } from "../lib/employer.js";
import { passPublic, passStatus, passClaim, leadPaper, runPassMail, runPassCleanup } from "../lib/fairpass.js";
import { leadScan, leadsList, leadUpdate, leadsPush, atsSave, LeadsNotReady, adminInterest, deleteLeads, leadAction, leadsMessage, leadsToday, claimInfo, runRsvpReminders, atsTest, bizResults, bizSchools, leadResume, scorecardAction } from "../lib/leads.js";
import { runOpenings } from "../lib/opened.js";
import { interviewAction, bookLink } from "../lib/interviews.js";
import { cleanInternship, internPeers } from "../lib/internship.js";
import { cleanGrad } from "../lib/gradpaths.js";
import { foundingCount, foundingFor, allUsers, holdsSpot, roleAccounts, FOUNDING_CAP } from "../lib/founding.js";
import { schoolIdFor, shortSchool, officialSchool } from "../lib/schools.js";
import { talentFor, roleOf } from "../lib/talent.js";
import { staffAction, staffAdmin, keepStaffVerified, shownStaff } from "../lib/staffcheck.js";
import { loadRecruiters, badgesOf } from "../lib/badges.js";
import { cleanHeard, tally, labelOf as heardLabel } from "../lib/heard.js";
import { buildHeardEmail } from "../lib/heardmail.js";
import { isAdminEmail, ownerEmails, ownerOf, ownerMfaRequired } from "../lib/admins.js";
import { notifySignup } from "../lib/signupnotify.js";
import { isAdminAction, logAdmin } from "../lib/adminlog.js";
import { checkout as payCheckout, invoice as payInvoice, payCheck, payInfo, placements, reconcile as payReconcile, PayError } from "../lib/payments.js";
import { recordLegal } from "../lib/legal.js";

const LISTS = ["saved", "applied"];
const MAX = 500;
const MAX_NOTES = 400;
const MAX_PDF = 3 * 1024 * 1024;             // 3 MB (Vercel caps request bodies at ~4.5 MB; base64 adds 33%)
const ID_OK = /^[a-z0-9-]+:.{1,200}$/;
const TOKEN_OK = /^[A-Za-z0-9_-]{16,64}$/;
const BUCKET = "resumes";
const CO_OK = /^[a-z0-9-]{1,80}$/;
const MAX_STARS = 300;
const MAX_APPS = 500;
const STAGES = ["applied", "interview", "offer", "rejected"];
function cleanApp(a) {
  const iso = (v) => { if (v == null || v === "") return null; const d = new Date(v); return isNaN(d) ? null : d.toISOString(); };
  const id = String(a?.id || "");
  return {
    id: ID_OK.test(id) ? id : "m:" + crypto.randomUUID(),           // listing id, or m:<uuid> for one added by hand
    company: clean(a?.company, 100), title: clean(a?.title, 160),
    url: /^https?:\/\//.test(String(a?.url || "")) ? clean(a.url, 400) : null,
    stage: STAGES.includes(a?.stage) ? a.stage : "applied",
    appliedAt: iso(a?.appliedAt) || new Date().toISOString(),
    postedAt: iso(a?.postedAt),                                    // the employer's posting date (null if unknown)
    postedEstimate: a?.postedEstimate === true,                    // true = worked out from "posted N days ago"
    firstSeenAt: iso(a?.firstSeenAt),                              // when our robot first saw it on their board
    followedUpAt: iso(a?.followedUpAt),                            // student said they followed up (stops reminders)
    // Nov 12 — Tracker tab (/tracker/): the spreadsheet columns, same record as My Season
    kind: a?.kind === "fulltime" ? "fulltime" : a?.kind === "intern" ? "intern" : null,
    pay: Number.isFinite(+a?.pay) && a?.pay !== "" && a?.pay != null && +a.pay >= 0 && +a.pay <= 10000000 ? Math.round(+a.pay * 100) / 100 : null,
    payUnit: ["hour", "week", "month", "year", "total"].includes(a?.payUnit) ? a.payUnit : null,
    location: clean(a?.location, 120) || null,
    deadline: iso(a?.deadline),
    contact: clean(a?.contact, 120) || null,
    notes: clean(a?.notes, 1000) || null,
    checks: Object.fromEntries(["submitted", "interviewed", "offered", "accepted", "thankyou"].map((k) => [k, k === "submitted" ? a?.checks?.[k] !== false : a?.checks?.[k] === true])),   // an entry counts as applied unless unticked
    updatedAt: new Date().toISOString(),
  };
}
const BRIEF_DAYS = 30;
const AI_PER_HOUR = 30;                 // per student, shared across all servers (Postgres rate_take)
const aiLimited = async (uid) => !(await rateOk(`me-ai:${uid}`, 3600, AI_PER_HOUR));
const claude = (prompt, maxTokens = 700, feature = "other") => callClaude({ feature, prompt, maxTokens, temperature: 0.3 });
function parseJson(text) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) throw new AIError("AI gave an unreadable answer, try again", 502);
  try { return JSON.parse(m[0]); } catch { throw new AIError("AI gave an unreadable answer, try again", 502); }
}
const strArr = (a, n, len) => (Array.isArray(a) ? a : []).map((x) => clean(x, len)).filter(Boolean).slice(0, n);

async function companyBrief(companyId) {
  const cached = await db.selectAsAdmin(`company_briefs?select=brief,created_at&company_id=eq.${encodeURIComponent(companyId)}&limit=1`);
  if (cached[0] && Date.now() - new Date(cached[0].created_at) < BRIEF_DAYS * 864e5) return { ...cached[0].brief, cached: true };
  const [cand, jobs] = await Promise.all([
    db.selectAsAdmin(`company_candidates?select=company,domain&id=eq.${encodeURIComponent(companyId)}&limit=1`),
    db.selectAsAdmin(`listings?select=company,title,location&company_id=eq.${encodeURIComponent(companyId)}&limit=20`),
  ]);
  const name = cand[0]?.company || jobs[0]?.company;
  if (!name) return null;
  const domain = cand[0]?.domain || "";
  const titles = [...new Set(jobs.map((j) => j.title))].slice(0, 12);
  const prompt = `You write short, factual company briefs for college students (any major) about to talk to a recruiter at a career fair.

Company: ${name}${domain ? `\nWebsite: ${domain}` : ""}
${titles.length ? `Internships they have open right now:\n- ${titles.join("\n- ")}` : "They have no internships posted right now."}

Reply with ONLY this JSON:
{"known": true|false, "about": "1-2 sentences: what the company does and who its customers are", "engineers": "1-2 sentences: what interns typically work on there, based on the internships listed (name the teams or kinds of work)", "ask": ["3 specific, smart questions a student could ask their recruiter"]}

Rules: be factual and plain. If you are not confident you know this specific company (common for small or local firms), set "known": false, keep "about" to what the website domain and job titles clearly show, and do not invent facts like size, revenue, or projects.`;
  const j = parseJson(await claude(prompt, 700, "brief"));
  const brief = { known: j.known !== false, about: clean(j.about, 400), engineers: clean(j.engineers, 400), ask: strArr(j.ask, 3, 200) };
  if (!brief.about) throw new AIError("AI gave an empty answer, try again", 502);
  await db.upsert("company_briefs", [{ company_id: companyId, brief, created_at: new Date().toISOString() }], "company_id");
  return brief;
}

// ── Supabase Storage (private bucket; files are only ever handed out as short-lived signed links) ──
function storageHeaders(extra = {}) {
  const key = process.env.INTERNIQ_DB_SERVICE_KEY;
  const h = { apikey: key, ...extra };
  if (!String(key).startsWith("sb_")) h.Authorization = `Bearer ${key}`;
  return h;
}
const storageUrl = (p) => `${process.env.INTERNIQ_DB_URL}/storage/v1/${p}`;

async function putPdf(path, buf) {
  const r = await fetch(storageUrl(`object/${BUCKET}/${path}`), {
    method: "POST", headers: storageHeaders({ "Content-Type": "application/pdf", "x-upsert": "true", "Cache-Control": "no-store" }), body: buf,
  });
  if (!r.ok) throw new Error(`storage upload ${r.status}: ${(await r.text()).slice(0, 160)}`);
}
async function dbDelete(path) {
  const key = process.env.INTERNIQ_DB_SERVICE_KEY;
  const h = { apikey: key, Prefer: "return=minimal" }; if (!String(key).startsWith("sb_")) h.Authorization = `Bearer ${key}`;
  const r = await fetch(`${process.env.INTERNIQ_DB_URL}/rest/v1/${path}`, { method: "DELETE", headers: h });
  if (!r.ok) throw new Error(`delete ${r.status}`);
}
async function deletePdf(path) {
  const r = await fetch(storageUrl(`object/${BUCKET}/${path}`), { method: "DELETE", headers: storageHeaders() });
  if (!r.ok && r.status !== 404 && r.status !== 400) throw new Error(`storage delete ${r.status}`);
}
async function getPdf(path) {   // Dec 9: Fair Pass claim copies the shared resume to the new account
  const r = await fetch(storageUrl(`object/authenticated/${BUCKET}/${path}`), { headers: storageHeaders() });
  if (!r.ok) throw new Error(`storage read ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.subarray(0, 5).toString() !== "%PDF-") throw new Error("not a pdf");
  return buf;
}
// QR links hand out a 2-minute signed file link, so turning sharing off (or a new link) takes effect within 2 minutes.
async function signedLink(path, seconds = 120) {
  const r = await fetch(storageUrl(`object/sign/${BUCKET}/${path}`), {
    method: "POST", headers: storageHeaders({ "Content-Type": "application/json" }), body: JSON.stringify({ expiresIn: seconds }),
  });
  if (!r.ok) throw new Error(`storage sign ${r.status}`);
  const d = await r.json();
  const rel = d.signedURL || d.signedUrl;
  return rel.startsWith("http") ? rel : storageUrl(rel.replace(/^\/+/, ""));
}

const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
function cleanNote(n) {
  const iso = (v) => { if (v == null || v === "") return null; const d = new Date(v); return isNaN(d) ? null : d.toISOString(); };
  return {
    id: /^[a-z0-9-]{6,40}$/i.test(n?.id || "") || /^met-[a-z0-9-]{1,30}$/i.test(n?.id || "") ? n.id : crypto.randomUUID(),
    company: clean(n?.company, 100),
    companyId: clean(n?.companyId, 80) || null,
    fair: clean(n?.fair, 80) || null,
    contact: clean(n?.contact, 100),
    contactEmail: clean(n?.contactEmail, 120),
    said: clean(n?.said, 2000),
    feel: ["great", "good", "meh"].includes(n?.feel) ? n.feel : "good",
    roles: clean(n?.roles, 200),
    talkedAt: iso(n?.talkedAt) || new Date().toISOString(),
    followUpAt: iso(n?.followUpAt),
    done: n?.done === true,
    // Dec 10: a conversation a recruiter's scan added (lib/fairmet.js). Kept through the student's edits.
    ...(n?.src === "scan" ? { src: "scan", seen: n?.seen === true } : {}),
    ...(n?.scanned === true ? { scanned: true } : {}),
  };
}

function publicResume(row) {
  if (!row?.resume_path) return null;
  return { name: row.resume_name || "resume.pdf", token: row.resume_token, share: row.resume_share === true, uploadedAt: row.resume_uploaded_at };
}

// ── Profiles ──
const HANDLE_OK = /^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$/;
const RESERVED = new Set(["admin", "api", "bots", "discovery", "jobs", "fair", "season", "radar", "demo", "privacy", "edit", "me", "new", "settings", "help", "support", "beatthepile", "beat-the-pile", "staff", "team", "official", "recruiter", "employer"]);
const httpsUrl = (v) => { try { const u = new URL(String(v || "").trim()); return u.protocol === "https:" && u.hostname.includes(".") ? u.toString().slice(0, 300) : ""; } catch { return ""; } };
const txt = (v, n) => clean(v, n);
// Profile photo: a small image the browser already resized (≤ ~65 KB), stored with the profile.
// Only real JPEG/PNG/WebP bytes pass (checked by magic number, not just the label) — never SVG or anything scriptable.
const PHOTO_MAX = 90000;   // characters of base64 (~65 KB)
const EXP_TYPES = ["internship", "job", "parttime", "research", "leadership", "volunteer", "project"];
const YM = (v) => { const m = /^(\d{4})-(\d{2})$/.exec(String(v || "")); return m && +m[1] >= 1970 && +m[1] <= 2100 && +m[2] >= 1 && +m[2] <= 12 ? v : ""; };
export function cleanPhoto(v) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(typeof v === "string" ? v : "");
  if (!m || v.length > PHOTO_MAX) return null;
  let b; try { b = Buffer.from(m[2], "base64"); } catch { return null; }
  const magic = { jpeg: b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, png: b.slice(0, 8).toString("hex") === "89504e470d0a1a0a",
    webp: b.slice(0, 4).toString("ascii") === "RIFF" && b.slice(8, 12).toString("ascii") === "WEBP" };
  return magic[m[1]] ? v : null;
}
/** A free link name from the person's name: jordan-lee, jordan-lee-2, … (Nov 9/10). */
async function autoHandle(uid, profile) {
  const stem = (String(profile.name || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || (profile.staff ? "staff" : "student")).padEnd(3, "0");
  for (let i = 0; i < 40; i++) {
    const h = i ? `${stem}-${i + 1}` : stem;
    if (!HANDLE_OK.test(h) || RESERVED.has(h)) continue;
    const taken = await db.selectAsAdmin(`user_jobs?select=clerk_user_id&handle=eq.${encodeURIComponent(h)}&limit=1`);
    if (!taken[0] || taken[0].clerk_user_id === uid) return h;
  }
  return `student-${crypto.randomBytes(3).toString("hex")}`;
}
// Nov 15: "Get to know me" prompts (fixed list so profiles stay comparable and nothing free-form becomes a heading)
export const PROMPTS = ["How I got my first internship", "Best recruiting advice I ever got", "What I wish I knew as a freshman", "A project I'm proud of, and why",
  "Something I'm working on right now", "Why I picked my major", "My go-to interview tip", "Outside of class, you'll find me"];
// Dec 10: owners' "someone new joined" email (lib/signupnotify.js); only when Resend is set up
const signupDeps = () => ({ ownerEmails: () => ownerEmails(), isAdminEmail, sendEmail: process.env.RESEND_API_KEY ? sendEmail : null });
const STAFF_ROLES = ["Professor", "Lecturer or instructor", "Academic advisor", "Career center", "Department staff", "Other school staff"];
/** "3.6", "3.62", "3.6/4.0", "3.62 / 4.00" (scales up to 5 or 10); anything else is dropped. */
export function gpaTxt(v) {
  const m = /^(\d{1,2}(?:\.\d{1,3})?)(?:\s*\/\s*(\d{1,2}(?:\.\d{1,2})?))?$/.exec(String(v ?? "").trim());
  if (!m) return "";
  const g = +m[1], sc = m[2] ? +m[2] : null;
  if (sc != null ? !(sc >= 4 && sc <= 10 && g <= sc) : !(g > 0 && g <= 5)) return "";
  return sc != null ? `${m[1]} / ${m[2]}` : m[1];
}
function cleanProfile(p) {
  p = p && typeof p === "object" ? p : {};
  const arr = (a, n) => (Array.isArray(a) ? a : []).slice(0, n);
  const tags = (a, n, len) => { const seen = new Set(); return arr(a, n * 2).map((x) => txt(x, len)).filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase())).slice(0, n); };
  const year = Number(p.gradYear); 
  // Dec 1: a typed alias ("Virginia Tech", "VT") is saved as the official name, so one school is one name everywhere
  const typedId = schoolIdFor(p.school), official = typedId && (!p.schoolId || +p.schoolId === typedId) ? officialSchool(typedId) : null;
  return {
    name: txt(p.name, 80), headline: txt(p.headline, 140), school: txt(official || p.school, 100), major: txt(p.major, 80),
    gradYear: Number.isInteger(year) && year >= 2020 && year <= 2040 ? year : null,
    gradTerm: ["Spring", "Summer", "Fall", "Winter"].includes(p.gradTerm) ? p.gradTerm : null,    // Nov 9: December grads pick Winter/Fall
    schoolId: Number.isInteger(+p.schoolId) && +p.schoolId >= 100000 && +p.schoolId <= 999999 ? +p.schoolId : schoolIdFor(p.school),   // IPEDS id (schools/index.json); typed names/aliases resolve too
    // Nov 24: more education detail (main school + each extra school): degree, minor, GPA (public only if typed), honors, activities
    degree: txt(p.degree, 60), minor: txt(p.minor, 80), gpa: gpaTxt(p.gpa), honors: txt(p.honors, 160), activities: txt(p.activities, 200),
    education: arr(p.education, 20).map((x) => ({ school: txt(x?.school, 100), degree: txt(x?.degree, 60), major: txt(x?.major, 80), when: txt(x?.when, 40),
      minor: txt(x?.minor, 80), gpa: gpaTxt(x?.gpa), honors: txt(x?.honors, 160), activities: txt(x?.activities, 200) })).filter((x) => x.school).slice(0, 5),
    location: txt(p.location, 80), lookingFor: txt(p.lookingFor, 140), about: txt(p.about, 1200),
    skills: [...new Set(arr(p.skills, 30).map((x) => txt(x, 40)).filter(Boolean))],
    // Nov 15: the personal side (Orbit, coffee chats): hometown, "ask me about", "I can help with", interests, courses, prompts
    hometown: txt(p.hometown, 80), coffee: p.coffee === true, hideAchievements: p.hideAchievements === true,
    askMe: tags(p.askMe, 6, 40), canHelp: tags(p.canHelp, 6, 40), interests: tags(p.interests, 10, 30), courses: tags(p.courses, 12, 60),
    prompts: arr(p.prompts, 6).map((x) => ({ q: PROMPTS.includes(x?.q) ? x.q : "", a: txt(x?.a, 300) })).filter((x) => x.q && x.a)
      .filter((x, i, a) => a.findIndex((y) => y.q === x.q) === i).slice(0, 3),
    // Nov 14: experience timeline — real dates ("YYYY-MM", end may be "present"), a type and a place; `when` stays for old profiles
    experience: arr(p.experience, 12).map((x) => ({ title: txt(x?.title, 100), org: txt(x?.org, 100), when: txt(x?.when, 40), desc: txt(x?.desc, 600), story: txt(x?.story, 600),
      start: YM(x?.start), end: x?.end === "present" ? "present" : YM(x?.end), type: EXP_TYPES.includes(x?.type) ? x.type : "", location: txt(x?.location, 80),
      orgId: /^[a-z0-9-]{1,80}$/.test(String(x?.orgId || "")) ? x.orgId : "" })).filter((x) => x.title || x.org),   // Nov 15: picked from the company list (verified)
    projects: arr(p.projects, 8).map((x) => ({ name: txt(x?.name, 100), desc: txt(x?.desc, 600), link: httpsUrl(x?.link) })).filter((x) => x.name),
    links: { linkedin: httpsUrl(p.links?.linkedin), github: httpsUrl(p.links?.github), portfolio: httpsUrl(p.links?.portfolio) },
    // Nov 10: contact on the profile — shown (clickable) to signed-in Beat the Pile users only, never to anonymous visitors
    contact: (() => { const c = p.contact || {}; const email = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,180}\.[a-z]{2,}$/i.test(String(c.email || "").trim()) ? String(c.email).trim().slice(0, 120) : null;
      const phone = /^[+()\d][\d\s().+-]{6,22}$/.test(String(c.phone || "").trim()) ? String(c.phone).trim() : null;
      return email || phone ? { email, phone, show: c.show !== false } : null; })(),
    showResume: p.showResume === true,
    openToEmployers: p.openToEmployers === true,
    openTo: (Array.isArray(p.openTo) ? p.openTo : []).filter((x) => x === "intern" || x === "fulltime").slice(0, 2),   // "Open to" badges          // "Let employers find me" (Find talent); off unless the student turns it on
    photo: cleanPhoto(p.photo),
    staff: STAFF_ROLES.includes(p.staff) ? p.staff : null,   // Nov 9: faculty & staff (professor, advisor, career center…) — shown as a tag, never in Find talent
  };
}
// Dec 9: deleted accounts, for the owners' "Founding spots" list. Only what the counter needs: no name or email (the
// person asked to be erased). Read before the sign-in is removed, written once Clerk confirms it's gone.
async function deletedInfo(id) {
  const u = await clerkUser(id).catch(() => null);
  const r = u?.unsafe_metadata?.role;
  return { role: r === "employer" ? "Business" : r === "educator" ? "School staff" : "Student", founding: +u?.public_metadata?.founding || null,
    created: u?.created_at ? new Date(u.created_at).toISOString().slice(0, 10) : null };
}
async function logDeleted(info, by) {
  try { await db.insert("feedback", [{ page: "account", kind: "account_deleted", message: JSON.stringify({ ...info, by }), handled_at: new Date().toISOString() }]); } catch {}
}
// Clerk private_metadata (server-only). Dec 12: used by the staff check and the legal-agreement record (lib/legal.js).
async function setPrivate(id, obj) {
  const r = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(id)}/metadata`, { method: "PATCH",
    headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ private_metadata: obj }) });
  if (!r.ok) throw new Error("couldn't save private metadata");
}
async function clerkUser(uid) {
  if (!process.env.CLERK_SECRET_KEY) return null;
  const r = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(uid)}`, { headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` } });
  return r.ok ? r.json() : null;
}
export const PROFILE_PER_10MIN = 300, PROFILE_CONTACT_PER_DAY = 200;
async function publicProfile(req, res) {
  const h = String(req.query.u || "").toLowerCase();
  if (!HANDLE_OK.test(h)) return res.status(404).json({ error: "No profile here" });
  // Dec 12 (security directive, anti-scraping): handles are readable names (jordan-lee), so cap lookups. Signed-in viewers are
  // counted per account (a campus or fair Wi-Fi shares one network), visitors per network. A person browsing never gets near
  // these; a script walking name lists does. Fails closed like every rateOk.
  let viewer = null; try { viewer = bearer(req) ? await verifyClerkJWT(bearer(req)) : null; } catch {}
  const ip = String(req.headers?.["x-forwarded-for"] || "").split(",")[0].trim() || "x";
  if (!(await rateOk(viewer ? `profile-u:${viewer}` : `profile-ip:${ip}`, 600, PROFILE_PER_10MIN))) return res.status(429).json({ error: "Too many profiles too fast. Try again in a few minutes." });
  const rows = await db.selectAsAdmin(`user_jobs?select=clerk_user_id,profile,handle,profile_public,resume_token,resume_share,resume_path,apps&handle=eq.${encodeURIComponent(h)}&limit=1`);
  const r = rows[0];
  if (!r || r.profile_public !== true || !r.profile) return res.status(404).json({ error: "No profile here" });
  const p = cleanProfile(r.profile);          // re-cleaned on the way out, too
  p.staff = shownStaff(r.profile);            // Nov 15: the Faculty & staff tag only once an owner verified it
  const resume = p.showResume && r.resume_path && r.resume_share === true && r.resume_token ? `/r/${r.resume_token}` : null;
  delete p.showResume; delete p.openToEmployers;
  // Contact info only for signed-in members (keeps emails/phones away from scrapers), and only if the student shows it
  // contact details: signed-in members only, at most PROFILE_CONTACT_PER_DAY such views a day per account (a free account can't harvest emails)
  const member = !!viewer && !!(p.contact && p.contact.show) && (await rateOk(`profile-contact:${viewer}`, 86400, PROFILE_CONTACT_PER_DAY));
  if (!member || !p.contact || !p.contact.show) delete p.contact; else delete p.contact.show;
  res.setHeader("Cache-Control", member ? "private, no-store" : "public, max-age=60"); res.setHeader("Vary", "Authorization");
  const founding = await foundingFor(r.clerk_user_id).catch(() => null);
  // Nov 15: stacking badges (tiers only, never exact counts), unless the student hid them
  const achievements = p.hideAchievements ? [] : achievementsFrom(r.apps); delete p.hideAchievements;
  await loadRecruiters().catch(() => null);   // Nov 16: earned badges (Recruiter · Company, Professor · School), never self-declared
  const badges = badgesOf(r.clerk_user_id, r.profile).map((b) => ({ ...b, org: b.kind === "staff" ? shortSchool(r.profile?.staffVerified?.schoolId || b.org) || b.org : b.org }));
  return res.status(200).json({ handle: r.handle, profile: p && p.school ? { ...p, schoolShort: shortSchool(p.schoolId || p.school) } : p, resume, founding, achievements, badges });
}
async function unsubscribe(req, res) {
  const t = String(req.query.unsub || "");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  const alerts = req.query.k === "alerts", advisor = req.query.k === "advisor", bizrecap = req.query.k === "bizrecap";
  const what = bizrecap ? "the Monday recap email" : advisor ? "the Monday advisor email" : alerts ? "weekly job alert emails" : "follow-up reminder emails";
  // Nov 17 audit: a plain visit only ASKS. Email link scanners (Outlook Safe Links, school mail filters) open every link in an
  // email, which used to unsubscribe students silently. The button (and Gmail's one-click List-Unsubscribe-Post) is a POST.
  if (req.method !== "POST") {
    if (!TOKEN_OK.test(t)) return res.status(404).send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Link expired</title><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;padding:40px;text-align:center;color:#060A2C">This unsubscribe link isn't valid.`);
    const action = `/api/me?unsub=${encodeURIComponent(t)}${alerts ? "&k=alerts" : advisor ? "&k=advisor" : bizrecap ? "&k=bizrecap" : ""}`;
    return res.status(200).send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Unsubscribe | Beat the Pile</title>
<body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;background:#FBFBFC;color:#060A2C">
<form method="post" action="${action}" style="text-align:center;padding:24px"><div style="color:#4A7000;font-weight:700">Beat the Pile</div><h1 style="font-size:22px">Stop ${what}?</h1>
<button type="submit" style="font:inherit;font-weight:700;background:#4A7000;color:#fff;border:0;border-radius:999px;padding:12px 22px;cursor:pointer">Unsubscribe</button></form>`);
  }
  if (TOKEN_OK.test(t) && bizrecap) {   // Dec 5: the employer recap setting lives raw on the employers row (profile.recap)
    const r = (await db.selectAsAdmin(`employers?select=clerk_user_id,profile&profile->recap->>tok=eq.${encodeURIComponent(t)}&limit=1`).catch(() => []))[0];
    if (r) await db.update(`employers?clerk_user_id=eq.${encodeURIComponent(r.clerk_user_id)}`, { profile: { ...(r.profile || {}), recap: { ...(r.profile?.recap || {}), on: false } } });
  } else if (TOKEN_OK.test(t) && advisor) {   // Dec 2: the advisor setting lives in the profile (kept by keepPicks)
    const r = (await db.selectAsAdmin(`user_jobs?select=clerk_user_id&remind_unsub=eq.${encodeURIComponent(t)}&limit=1`).catch(() => []))[0];
    if (r) await mutate(r.clerk_user_id, (x) => ({ profile: { ...(x.profile || {}), advMail: { ...(x.profile?.advMail || {}), off: true } } }));
  } else if (TOKEN_OK.test(t)) await db.updateReturning(`user_jobs?remind_unsub=eq.${encodeURIComponent(t)}`, alerts ? { alert_on: false } : { remind_email: false });
  return res.status(200).send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribed</title>
<body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;background:#FBFBFC;color:#060A2C">
<div style="text-align:center;padding:24px"><div style="color:#4A7000;font-weight:700">Beat the Pile</div><h1 style="font-size:22px">You're unsubscribed</h1>
<p style="color:#5B6675">${bizrecap ? `No more Monday recap emails. Turn it back on anytime on <a href="/business/home/" style="color:#3A5A00">Business home</a>.` : advisor ? `No more Monday advisor emails. Turn it back on anytime in the <a href="/advisors/" style="color:#3A5A00">Advisor hub</a>.` : alerts ? `No more weekly job alert emails. Turn them back on anytime on <a href="/jobs/" style="color:#3A5A00">Jobs</a>.` : `No more follow-up reminder emails. Turn them back on anytime in <a href="/season/" style="color:#3A5A00">My Season</a>.`}</p></div>`);
}

// Nov 23: "How did you hear about Beat the Pile?" from the one-time email. The token is random (user_jobs.heard_token, set
// when the email goes out), never a Clerk id. Opening the page only checks the link; the student's Send (POST) records it,
// so email link scanners can't answer for them. First answer wins.
async function heardLink(req, res) {
  const t = String(req.query.heard || "");
  if (!TOKEN_OK.test(t)) return res.status(404).json({ error: "This link isn't valid." });
  const r = (await db.selectAsAdmin(`user_jobs?select=clerk_user_id,heard_from&heard_token=eq.${encodeURIComponent(t)}&limit=1`))[0];
  if (!r) return res.status(404).json({ error: "This link isn't valid anymore." });
  if (req.method === "GET") return res.status(200).json({ answered: !!r.heard_from });
  if (req.method !== "POST") return res.status(405).json({ error: "GET or POST" });
  if (r.heard_from) return res.status(200).json({ answered: true, already: true });
  if (!(await rateOk(`heard:${t}`, 3600, 10))) return res.status(429).json({ error: "Try again in a bit." });
  let body = req.body; if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  const h = cleanHeard(body, "student");
  if (!h) return res.status(400).json({ error: "Pick one." });
  await db.update(`user_jobs?clerk_user_id=eq.${encodeURIComponent(r.clerk_user_id)}&heard_from=is.null`, { heard_from: { ...h, via: "email" } });
  return res.status(200).json({ answered: true });
}

async function resumeRedirect(req, res) {
  const t = String(req.query?.r || "");
  const notShared = () => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(404).send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Resume not shared</title>
<body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;background:#F8FFFE;color:#1E293B">
<div style="text-align:center;padding:24px"><div style="color:#4A7000;font-weight:800">Beat the Pile</div><h1 style="font-size:22px">This resume isn't shared right now</h1>
<p style="color:#64748B">The student turned off this link or replaced it with a new one.</p></div>`);
  };
  if (!TOKEN_OK.test(t)) return notShared();
  const rows = await db.selectAsAdmin(`user_jobs?select=resume_path,resume_share&resume_token=eq.${encodeURIComponent(t)}&limit=1`);
  const row = rows[0];
  if (!row?.resume_path || row.resume_share !== true) return notShared();
  // Nov 30 (fair leads): a recruiter's phone that uses the business side opens the Beat the Pile scanner, which saves the
  // student to their leads (and their ATS). Everyone else goes straight on to the resume (?go=1), as before.
  if (req.query?.go !== "1") {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Referrer-Policy", "no-referrer");
    const go = `/api/me?r=${encodeURIComponent(t)}&go=1`, scan = `/business/scan/?t=${encodeURIComponent(t)}`;
    return res.status(200).send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Resume</title>
<noscript><meta http-equiv="refresh" content="0;url=${go}"></noscript><body style="margin:0;background:#060A2C">
<script>try{var b=localStorage.getItem("btp_role")==="employer"||localStorage.getItem("btp_scanner")==="1";location.replace(b?${JSON.stringify(scan)}:${JSON.stringify(go)});}catch(e){location.replace(${JSON.stringify(go)});}</script>`);
  }
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Location", await signedLink(row.resume_path));
  return res.status(302).end();
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  // Dec 10: Clerk's email.created webhook (sign-in codes through our own sender, lib/maildeliver.js). First, before anything reads the body.
  if (req.method === "POST" && req.query?.clerkmail !== undefined) {
    try { return await clerkMailHook(req, res); } catch (e) { console.warn("[clerkmail]", e.message); return res.status(500).json({ error: "Failed" }); }
  }
  if (req.method === "GET" && req.query?.r !== undefined) {
    try { return await resumeRedirect(req, res); } catch { return res.status(503).send("Resume temporarily unavailable"); }
  }
  // Public company page data (/co/<slug>): verified companies only
  if (req.method === "GET" && req.query?.co !== undefined) {
    try { const c = await publicCompany(String(req.query.co || ""));
      if (!c) return res.status(404).json({ error: "No company page here" });
      res.setHeader("Cache-Control", "public, max-age=120"); return res.status(200).json(c);
    } catch { return res.status(503).json({ error: "Company pages are temporarily unavailable" }); }
  }
  // Dec 11: paid career fair placements (lib/payments.js): fair/featured.json + paid Stripe orders. Public: slugs only.
  if (req.method === "GET" && req.query?.placements !== undefined) {
    try { res.setHeader("Cache-Control", "public, max-age=60"); return res.status(200).json({ featured: await placements() }); }
    catch (e) { console.error("[placements]", e?.message); return res.status(503).json({ error: "Couldn't load featured companies" }); }
  }
  // Nov 30: "Claim your page" (/business/claim/?c=<company id>): what a company already has here. Public, counts only.
  if (req.method === "GET" && req.query?.claim !== undefined) {
    try {
      const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "?";
      if (!(await rateOk(`claim:${ip}`, 600, 60))) return res.status(429).json({ error: "Slow down a little and try again" });
      const c = await claimInfo(String(req.query.claim || ""));
      if (!c) return res.status(404).json({ error: "We don't track that company yet" });
      res.setHeader("Cache-Control", "public, max-age=300, s-maxage=900"); return res.status(200).json(c);
    } catch { return res.status(503).json({ error: "This page is temporarily unavailable" }); }
  }
  // Nov 15: company search (any company: tracked, business pages, or new to us) + names for followed keys (/companies/)
  if (req.method === "GET" && (req.query?.cosearch !== undefined || req.query?.cokeys !== undefined || req.query?.conames !== undefined)) {
    try {
      const { searchCompanies, namesForKeys } = await import("../lib/cosearch.js");
      res.setHeader("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=900");
      if (req.query.cosearch !== undefined) return res.status(200).json({ companies: await searchCompanies(String(req.query.cosearch || "")) });
      if (req.query.conames !== undefined) { const { matchNames } = await import("../lib/cosearch.js"); return res.status(200).json({ companies: await matchNames(String(req.query.conames || "").split("|")) }); }
      return res.status(200).json({ companies: await namesForKeys(String(req.query.cokeys || "").split(",")) });
    } catch (e) { console.error("[cosearch]", e?.message); return res.status(503).json({ error: "Company search is temporarily unavailable" }); }
  }
  // Dec 1: Advisor picks (lib/picks.js). Public list for one school (+ which fit a major), and a click counter (totals only).
  if (req.method === "GET" && req.query?.picks !== undefined) {
    try {
      // Dec 2: signed in = your own major + class year decide what you see (advisors can send to only some majors); never cached
      let vuid = null; if (bearer(req)) { try { vuid = await verifyClerkJWT(bearer(req)); } catch {} }
      if (vuid) {
        res.setHeader("Cache-Control", "private, no-store"); res.setHeader("Vary", "Authorization");
        const pr = (await loadRow(vuid))?.profile || {};
        return res.status(200).json({ ...(await schoolPicks(String(req.query.picks || pr.schoolId || ""), { major: pr.major || "", grad: pr.gradYear || "", trusted: true }, vuid)), you: { major: pr.major || "", grad: Number(pr.gradYear) || null } });
      }
      res.setHeader("Cache-Control", "public, max-age=60, s-maxage=120, stale-while-revalidate=600"); res.setHeader("Vary", "Authorization");
      return res.status(200).json(await schoolPicks(String(req.query.picks || ""), String(req.query.major || "").slice(0, 120))); }
    catch (e) { console.error("[picks]", e?.message); return res.status(503).json({ error: "Advisor picks are temporarily unavailable" }); }
  }
  if (req.method === "GET" && req.query?.pickclick !== undefined) {
    try { const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "?";
      if (await rateOk(`pickclick:${ip}`, 3600, 120)) await pickClick(String(req.query.pickclick)); } catch (e) { console.error("[pickclick]", e?.message); }
    return res.status(204).end();
  }
  // Founding members counter (homepage, /start/): real count of student sign-ups, capped at 150
  if (req.method === "GET" && req.query?.founding !== undefined) {
    try { res.setHeader("Cache-Control", "public, max-age=30, s-maxage=120, stale-while-revalidate=600"); return res.status(200).json(await foundingCount()); }
    catch { return res.status(503).json({ error: "Founding count unavailable right now" }); }
  }
  // Dec 2: event check-in page (/checkin/?e=…): what you're checking in to + how many so far (no names)
  if (req.method === "GET" && req.query?.checkin !== undefined) {
    try {
      const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "anon";
      if (!(await rateOk(`checkin-info:${ip}`, 600, 120))) return res.status(429).json({ error: "Too many tries. Wait a minute." });
      const info = await checkinInfo(String(req.query.checkin || ""));
      res.setHeader("Cache-Control", "no-store");
      return info ? res.status(200).json(info) : res.status(404).json({ error: "That check-in link isn't working. Ask for the QR again." });
    } catch { return res.status(503).json({ error: "Check-in is busy. Try again in a minute." }); }
  }
  if (req.method === "GET" && req.query?.u !== undefined) {
    try { return await publicProfile(req, res); } catch { return res.status(503).json({ error: "Profiles are temporarily unavailable" }); }
  }
  // Dec 9: Fair Pass (lib/fairpass.js). A student with NO account shares with a booth; the account comes after the fair.
  if (req.method === "POST" && req.query?.pass !== undefined) {
    try {
      let b = req.body; if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } }
      const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "?";
      const a = b?.action;
      const out = a === "pass_status" ? await passStatus(b, ip, { rateOk })
        : a === "pass_share" || a === "pass_setup" ? await passPublic(a, b, ip, { rateOk, putPdf }) : { status: 400, body: { error: "Unknown action" } };
      return res.status(out.status).json(out.body);
    } catch (e) { if (e instanceof LeadsNotReady) return res.status(503).json({ error: e.message, notReady: true }); console.error("[pass]", e?.message); return res.status(503).json({ error: "Couldn't share right now. Try again in a moment." }); }
  }
  if (req.query?.cron === "remind") {             // daily Vercel cron (vercel.json: /api/remind → here)
    if (!isAuthorizedCron(req)) return res.status(401).json({ error: "cron only" });
    if (!(await botOn("remind"))) { await logRun("remind", true, "Switched off"); return res.status(200).json({ off: true }); }
    try {
      const st = await runReminders();
      let al = { sent: 0, optedIn: 0 }, op = { sent: 0, openings: 0 }, rv = { sent: 0, events: 0 };
      try { al = await runAlerts(); } catch (e) { al = { sent: 0, optedIn: 0, failed: 1, error: String(e.message).slice(0, 80) }; }
      // Nov 30: "<Company> just opened internships" to its followers, and RSVP reminders the day before an info session
      try { op = await runOpenings(Date.now(), { rateOk }); } catch (e) { op = { sent: 0, openings: 0, failed: 1, error: String(e.message).slice(0, 80) }; }
      try { rv = await runRsvpReminders(Date.now(), { rateOk }); } catch (e) { rv = { sent: 0, events: 0, failed: 1, error: String(e.message).slice(0, 80) }; }
      // Dec 2: Monday email to verified advisors (lib/advisormail.js; skips itself on other days)
      let ad = { sent: 0 };
      try { ad = await runAdvisorDigest(Date.now(), { mutate }); } catch (e) { ad = { sent: 0, failed: 1, error: String(e.message).slice(0, 80) }; }
      // Dec 5: the employer Monday recap (opt-in only, lib/bizmail.js; skips itself on other days)
      let br = { sent: 0 };
      try { br = await runBizRecap(Date.now()); } catch (e) { br = { sent: 0, failed: 1, error: String(e.message).slice(0, 80) }; }
      // Dec 9: Fair Pass "your resume is with N companies" the morning after + delete unclaimed passes after 30 days
      let fp = { sent: 0 };
      try { fp = await runPassMail(Date.now(), { rateOk, sendEmail }); fp.cleaned = (await runPassCleanup(Date.now(), { deletePdf })).removed; } catch (e) { fp = { sent: 0, failed: 1, error: String(e.message).slice(0, 80) }; }
      // Dec 11: ask Stripe about every pending package order (lib/payments.js); a paid one goes live on /fair by itself
      let py = { checked: 0 };
      try { py = await payReconcile(Date.now()); } catch (e) { py = { checked: 0, failed: 1, error: String(e.message).slice(0, 80) }; }
      const ok = !st.failed && !al.failed && !op.failed && !rv.failed && !ad.failed && !br.failed && !fp.failed && !py.failed;
      await logRun("remind", ok, st.skipped ? "Waiting for RESEND_API_KEY" : `Sent ${st.sent} reminder email${st.sent === 1 ? "" : "s"} · ${st.optedIn} opted in · ${st.due} with follow-ups due · job alerts: ${al.sent} sent, ${al.optedIn} opted in · openings: ${op.openings || 0} → ${op.sent} emails · RSVP reminders: ${rv.sent}${ad.skipped ? "" : ` · advisor Monday email: ${ad.sent}`}${br.skipped ? "" : ` · employer Monday recap: ${br.sent}`} · Fair Pass emails: ${fp.sent || 0}`, { ...st, alerts: al, opened: op, rsvp: rv, advisors: ad, bizRecap: br, fairPass: fp });
      return res.status(200).json({ ...st, alerts: al, opened: op, rsvp: rv, advisors: ad, bizRecap: br, fairPass: fp, payments: py });
    } catch (e) { await logRun("remind", false, "Run failed: " + String(e.message).slice(0, 120)); return res.status(500).json({ error: "reminder run failed" }); }
  }
  // Dec 9 (HITT): the student's "pick an interview time" link. The token is lead id + invite id + HMAC; opening it never books.
  if (req.query?.book !== undefined) {
    try {
      if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ error: "GET or POST" });
      if (!(await rateOk(`iv-ip:${(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "x"}`, 600, 120))) return res.status(429).json({ error: "Try again in a bit." });
      let body = req.body; if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
      const out = await bookLink(req.method, String(req.query.book || ""), body || {}, { rateOk });
      return res.status(out.status).json(out.body);
    } catch (e) { console.warn("[book]", e.message); return res.status(503).json({ error: "Try again in a minute." }); }
  }
  if (req.query?.heard !== undefined) {
    try { return await heardLink(req, res); } catch { return res.status(503).json({ error: "Try again in a minute." }); }
  }
  if ((req.method === "GET" || req.method === "POST") && req.query?.unsub !== undefined) {
    try { return await unsubscribe(req, res); } catch { return res.status(503).send("Try again in a minute"); }
  }

  let uid;
  try { uid = await verifyClerkJWT(bearer(req)); }
  catch { return res.status(503).json({ error: "Sign-in check is temporarily unavailable" }); }
  if (!uid) return res.status(401).json({ error: "Not signed in" });

  const view = (row) => ({ saved: row?.saved || [], applied: row?.applied || [], resume: publicResume(row), notes: row?.fair_notes || [],
                            starred: row?.starred || [], seenAt: row?.seen_at || null, apps: row?.apps || [], goal: row?.weekly_goal ?? null,
                            // Nov 14: older profiles typed the school by name; give them the list id so /fair and Orbit match their school
                            profile: row?.profile ? { ...row.profile, schoolId: row.profile.schoolId || schoolIdFor(row.profile.school) || null, schoolShort: shortSchool(row.profile.schoolId || row.profile.school) } : null, handle: row?.handle || null, profilePublic: row?.profile_public === true,
                            remindEmail: row?.remind_email === true,
                            alerts: row?.alert_on === true ? { major: row.alert_major || "all", states: row.alert_states || "" } : null, emailReady: !!process.env.RESEND_API_KEY,
                            internship: row?.internship || null, internshipReady: row ? "internship" in row : true,
                            grad: row?.grad || null, gradReady: row ? "grad" in row : true,
                            achievements: achievementsFrom(row?.apps, { owner: true }) });
  const send = (out) => out.error ? res.status(out.status || 400).json({ error: out.error }) : res.status(200).json(view(out.row));
  const stop = (error, status = 400) => ({ error, status });

  try {
    if (req.method === "GET") return res.status(200).json({ ...view(await loadRow(uid)), founding: await foundingFor(uid).catch(() => null) });
    if (req.method !== "POST") return res.status(405).json({ error: "GET or POST" });

    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
    const action = body?.action;
    // Dec 10 (security): every owner action is written to admin_log before it runs (lib/adminlog.js)
    if (isAdminAction(action)) await logAdmin({ actor: uid, action, body, ip: String(req.headers?.["x-forwarded-for"] || "").split(",")[0].trim() });

    // ── Career fair: resume + QR ──
    if (action === "resume") {
      const b64 = String(body.data || "").replace(/^data:[^,]*,/, "");
      const buf = Buffer.from(b64, "base64");
      if (!buf.length) return res.status(400).json({ error: "No file received" });
      if (buf.length > MAX_PDF) return res.status(400).json({ error: "Resume must be under 3 MB" });
      if (buf.subarray(0, 5).toString() !== "%PDF-") return res.status(400).json({ error: "Please upload a PDF" });
      const path = `${uid}/resume.pdf`;
      await putPdf(path, buf);
      return send(await mutate(uid, (row) => ({
        resume_path: path, resume_name: clean(body.name, 120) || "resume.pdf",
        resume_token: row.resume_token || crypto.randomBytes(18).toString("base64url"),
        // First upload starts PRIVATE. Replacing a file keeps whatever the student already chose.
        resume_share: row.resume_path ? row.resume_share === true : false,
        resume_uploaded_at: new Date().toISOString(),
      })));
    }
    if (action === "share") {
      return send(await mutate(uid, (row) => row.resume_path ? { resume_share: body.on === true } : stop("Upload a resume first")));
    }
    if (action === "rotate") {
      return send(await mutate(uid, (row) => row.resume_path ? { resume_token: crypto.randomBytes(18).toString("base64url") } : stop("Upload a resume first")));
    }
    if (action === "resume_delete") {
      const row = await loadRow(uid);
      if (row?.resume_path) await deletePdf(row.resume_path);
      return send(await mutate(uid, () => ({ resume_path: null, resume_name: null, resume_token: null, resume_share: false, resume_uploaded_at: null })));
    }

    // ── Delete everything we store for this student (resume file, saved/applied, notes, season, homepage sync) ──
    if (action === "delete_all") {
      if (body.confirm !== "DELETE") return res.status(400).json({ error: "Confirm by sending confirm: \"DELETE\"" });
      const row = await loadRow(uid);
      if (row?.resume_path) await deletePdf(row.resume_path);
      await deletePdf(`${uid}/pass.pdf`).catch(() => {});
      await deleteOrbitData(uid);
      await deleteLeads(uid);
      await deleteCheckins(uid);
      await dbDelete(`user_jobs?clerk_user_id=eq.${encodeURIComponent(uid)}`);
      await dbDelete(`user_home?clerk_user_id=eq.${encodeURIComponent(uid)}`);
      return res.status(200).json({ ok: true, deleted: true });
    }

    // ── Delete the whole ACCOUNT (Nov 17; Apple/Google require it in-app): everything above + any business page/badge +
    // the sign-in itself at Clerk. Data goes first, so a Clerk hiccup never leaves data behind. ──
    if (action === "push_register" || action === "push_unregister") {   // Dec 11: the phone app saves/forgets its push token (lib/push.js)
      if (!(await rateOk(`push:${uid}`, 3600, 30))) return res.status(429).json({ error: "Slow down a little and try again" });
      const out = action === "push_register" ? await registerPush(uid, body) : await unregisterPush(uid, body);
      return out.error ? res.status(out.status || 400).json({ error: out.error }) : res.status(200).json({ ok: true });
    }
    if (action === "delete_account") {
      if (body.confirm !== "DELETE") return res.status(400).json({ error: "Type DELETE to confirm" });
      if (!process.env.CLERK_SECRET_KEY) return res.status(503).json({ error: "Account deletion is temporarily unavailable" });
      const row = await loadRow(uid);
      if (row?.resume_path) await deletePdf(row.resume_path);
      await deletePdf(`${uid}/pass.pdf`).catch(() => {});
      await deleteOrbitData(uid);
      await deleteLeads(uid);
      await deleteCheckins(uid);
      const gone = await deletedInfo(uid);
      await dbDelete(`employers?clerk_user_id=eq.${encodeURIComponent(uid)}`).catch(() => {});
      await dbDelete(`user_jobs?clerk_user_id=eq.${encodeURIComponent(uid)}`);
      await dbDelete(`user_home?clerk_user_id=eq.${encodeURIComponent(uid)}`);
      await dbDelete(`push_tokens?clerk_user_id=eq.${encodeURIComponent(uid)}`).catch(() => {});   // Dec 11: phone push tokens
      const del = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(uid)}`, { method: "DELETE", headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` } });
      if (!del.ok && del.status !== 404) return res.status(502).json({ error: "Your data is deleted, but the sign-in couldn't be removed. Try again in a minute." });
      if (del.ok) await logDeleted(gone, "self");
      return res.status(200).json({ ok: true, deleted: true, account: true });
    }

    // ── Owner: your duplicate sign-ins (Nov 16). Lists every account with YOUR name (from sign-in or profile) so you can tell
    // them apart (founding #, @handle, companies on the profile, masked email), and deletes one you pick: its data here
    // (same as Delete all my data) + the sign-in itself at Clerk. Never the account you're signed in with. ──
    // ── Owner: Founding spots (Dec 9). Who isn't counted (business + school staff accounts, and whether they still hold a
    // spot) and accounts deleted since Dec 9. Masked emails, like Your accounts. ──
    if (action === "admin_founding") {
      const { isAdmin } = await import("../lib/employer.js");
      if (!(await isAdmin(uid, { clerkUser }))) return res.status(403).json({ error: "Owners only" });
      let all; try { all = await allUsers(); } catch { return res.status(503).json({ error: "Couldn't list accounts right now" }); }
      const holding = all.filter(holdsSpot).length;
      const rows = await db.selectAsAdmin("feedback?select=created_at,message&kind=eq.account_deleted&order=created_at.desc&limit=100").catch(() => []);
      const deleted = rows.map((r) => { let m = {}; try { m = JSON.parse(r.message || "{}"); } catch {}
        return { at: String(r.created_at || "").slice(0, 10), by: m.by === "owner" ? "An owner" : "Themselves", role: m.role || null, founding: m.founding || null, created: m.created || null }; });
      return res.status(200).json({ taken: Math.min(FOUNDING_CAP, holding), total: FOUNDING_CAP, left: Math.max(0, FOUNDING_CAP - holding), accounts: all.length, notStudents: roleAccounts(all), deleted });
    }
    if (action === "admin_my_accounts" || action === "admin_delete_account") {
      const { isAdmin } = await import("../lib/employer.js");
      if (!(await isAdmin(uid, { clerkUser }))) return res.status(403).json({ error: "Owners only" });
      if (!process.env.CLERK_SECRET_KEY) return res.status(503).json({ error: "Not available right now" });
      const CK = { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` };
      const all = []; for (let off = 0; off < 10000; off += 500) { const r = await fetch(`https://api.clerk.com/v1/users?limit=500&offset=${off}&order_by=created_at`, { headers: CK });
        if (!r.ok) return res.status(503).json({ error: "Couldn't list accounts" }); const pg = await r.json(); all.push(...pg); if (pg.length < 500) break; }
      const norm = (x) => String(x || "").toLowerCase().replace(/[^a-z]/g, "");
      const rows = await db.selectAllAsAdmin("user_jobs?select=clerk_user_id,handle,profile&order=clerk_user_id.asc").catch(() => []);   // no id column: give selectAll an order
      const byId = new Map(rows.map((r) => [r.clerk_user_id, r]));
      const nameOf = (u) => norm([u.first_name, u.last_name].filter(Boolean).join("")) || norm(byId.get(u.id)?.profile?.name);
      const me = all.find((u) => u.id === uid); const mine = nameOf(me) || "x";
      const names = new Set([mine, norm(byId.get(uid)?.profile?.name)].filter(Boolean));
      const same = all.filter((u) => names.has(norm([u.first_name, u.last_name].filter(Boolean).join(""))) || names.has(norm(byId.get(u.id)?.profile?.name)));
      const key = (id) => crypto.createHash("sha1").update("acct:" + id).digest("hex").slice(0, 16);
      const mask = (e) => String(e || "").replace(/^(.)[^@]*(@.*)$/, "$1…$2");
      if (action === "admin_my_accounts") {
        return res.status(200).json({ accounts: same.map((u) => { const r = byId.get(u.id), p = r?.profile || {};
          return { key: key(u.id), you: u.id === uid, name: [u.first_name, u.last_name].filter(Boolean).join(" ") || p.name || null,
            emails: (u.email_addresses || []).map((e) => mask(e.email_address)), signIn: [...new Set((u.external_accounts || []).map((x) => String(x.provider || "").replace(/^oauth_/, "")))],
            created: u.created_at ? new Date(u.created_at).toISOString().slice(0, 10) : null, lastSignIn: u.last_sign_in_at ? new Date(u.last_sign_in_at).toISOString().slice(0, 10) : null,
            role: u.unsafe_metadata?.role || null, founding: +u.public_metadata?.founding || null, handle: r?.handle || null,
            companies: [...new Set((p.experience || []).map((x) => x.org).filter(Boolean))].slice(0, 6) }; }) });
      }
      const hit = same.find((u) => key(u.id) === String(body.key || ""));
      if (!hit) return res.status(404).json({ error: "That account isn't one of yours" });
      if (hit.id === uid) return res.status(400).json({ error: "That's the account you're signed in with. Sign in to the one you want to keep, then delete the other." });
      if (body.confirm !== "DELETE") return res.status(400).json({ error: "Confirm by typing DELETE" });
      const gone = await deletedInfo(hit.id);
      const row = await loadRow(hit.id);
      if (row?.resume_path) await deletePdf(row.resume_path);
      await deletePdf(`${hit.id}/pass.pdf`).catch(() => {});
      await deleteOrbitData(hit.id);
      await deleteLeads(hit.id);
      await dbDelete(`user_jobs?clerk_user_id=eq.${encodeURIComponent(hit.id)}`);
      await dbDelete(`user_home?clerk_user_id=eq.${encodeURIComponent(hit.id)}`);
      await dbDelete(`employers?clerk_user_id=eq.${encodeURIComponent(hit.id)}`).catch(() => {});
      const del = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(hit.id)}`, { method: "DELETE", headers: CK });
      if (!del.ok) return res.status(502).json({ error: "Deleted the data, but the sign-in itself couldn't be removed. Try again." });
      await logDeleted(gone, "owner");
      console.log("[admin] deleted duplicate account", key(hit.id));
      return res.status(200).json({ ok: true, deleted: true });
    }

    // ── Orbit (/orbit/): read-only, public profiles only ──
    if (action === "orbit") {
      if (!(await rateOk(`orbit:${uid}`, 60, 30))) return res.status(429).json({ error: "Slow down a little and try again" });
      return res.status(200).json(await orbitFor(uid, await loadRow(uid), orbitExtras, body?.targets));
    }
    // ── Profile Settings (Dec 9, Maddox: "the standard settings every app has"): privacy switches, blocked people, download my data ──
    // privacy: one switch at a time, everything else on the profile stays exactly as saved (the editor sends the whole profile).
    if (action === "privacy") {
      const row0 = await loadRow(uid);
      const p0 = row0?.profile || {};
      const patch = {}, prof = { ...p0 };
      if (typeof body.public === "boolean") {
        if (body.public && !p0.name) return res.status(400).json({ error: "Add your name to your profile before making it public" });
        patch.profile_public = body.public;
        if (body.public && !row0?.handle) patch.handle = await autoHandle(uid, p0);
      }
      if (typeof body.employers === "boolean") {
        if (body.employers && p0.staff) return res.status(400).json({ error: "Faculty and staff profiles aren't shown to employers" });
        prof.openToEmployers = body.employers;
      }
      if (typeof body.contact === "boolean") { if (!p0.contact) return res.status(400).json({ error: "Add an email or phone on your profile first" }); prof.contact = { ...p0.contact, show: body.contact }; }
      if (typeof body.achievements === "boolean") prof.hideAchievements = !body.achievements;
      if (typeof body.coffee === "boolean") prof.coffee = body.coffee;
      if (typeof body.resumeButton === "boolean") prof.showResume = body.resumeButton;
      if (typeof body.resumeLink === "boolean") { if (!row0?.resume_path) return res.status(400).json({ error: "Upload a resume first (Career Fair → QR resume)" }); patch.resume_share = body.resumeLink; }
      if (JSON.stringify(prof) !== JSON.stringify(p0)) patch.profile = prof;
      if (!Object.keys(patch).length) return res.status(400).json({ error: "Nothing to change" });
      try { return send(await mutate(uid, () => patch)); }
      catch (e) { if (/23505|duplicate key/i.test(String(e?.message))) return res.status(409).json({ error: "Pick a link name in Edit profile first" }); throw e; }
    }
    if (action === "orbit_blocked") {
      try { return res.status(200).json({ people: await blockedList(uid) }); }
      catch { return res.status(503).json({ error: "Couldn't load blocked people right now" }); }
    }
    // Download my data (privacy rights: access + portability). Everything we keep for this sign-in, as one JSON file.
    // Other people appear by name/@handle only (never their ids); secrets that work as links (resume QR token) are left out.
    if (action === "export_data") {
      if (!(await rateOk(`export:${uid}`, 3600, 5))) return res.status(429).json({ error: "You can download your data 5 times an hour. Try again later." });
      const e = encodeURIComponent(uid);
      const strip = (r, drop = []) => { if (!r) return null; const o = { ...r }; for (const k of ["clerk_user_id", "version", ...drop]) delete o[k]; return o; };
      const [row, home, orbit, shared, biz, cu] = await Promise.all([
        loadRow(uid),
        db.selectAsAdmin(`user_home?select=*&clerk_user_id=eq.${e}&limit=1`).then((r) => r[0] || null).catch(() => null),
        orbitExport(uid).catch(() => ({ error: "Couldn't read your Orbit data right now. Try again in a minute." })),
        db.selectAsAdmin(`fair_leads?select=employer_key,fair_id,via,shared,created_at&student_id=eq.${e}&limit=2000`).catch(() => []),
        db.selectAsAdmin(`employers?select=*&clerk_user_id=eq.${e}&limit=1`).then((r) => r[0] || null).catch(() => null),
        clerkUser(uid).catch(() => null),
      ]);
      const keys = [...new Set(shared.map((x) => x.employer_key))].filter((k) => /^[A-Za-z0-9_]{3,80}$/.test(k));
      const cos = keys.length ? await db.selectAsAdmin(`employers?select=clerk_user_id,name:profile->>name,company:profile->>company&clerk_user_id=in.(${keys.map((k) => `"${k}"`).join(",")})&limit=500`).catch(() => []) : [];
      const coName = new Map(cos.map((c) => [c.clerk_user_id, c.company || c.name || "A company"]));
      const email = (cu?.email_addresses || []).map((x) => x.email_address).filter(Boolean);
      const out = {
        about: "Everything Beat the Pile stores for your account, downloaded from Profile → Settings. Questions: support@beatthepile.com",
        exported_at: new Date().toISOString(),
        account: { emails: email, created_at: cu?.created_at ? new Date(cu.created_at).toISOString() : null, last_sign_in_at: cu?.last_sign_in_at ? new Date(cu.last_sign_in_at).toISOString() : null },
        profile_and_activity: strip(row, ["resume_token", "heard_token"]),
        homepage_sync: strip(home),
        orbit,
        shared_with_companies: shared.map((x) => ({ company: coName.get(x.employer_key) || "A company", where: x.fair_id, how: x.via || "scan", what_they_got: x.shared, at: x.created_at })),
        business_account: strip(biz, ["email_code_hash", "email_code_expires", "email_tries", "ats"]),
        resume_file: row?.resume_path ? "Your QR resume PDF is stored privately. Download it from Career Fair → QR resume." : null,
      };
      res.setHeader("Content-Disposition", `attachment; filename="beat-the-pile-data-${new Date().toISOString().slice(0, 10)}.json"`);
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json(out);
    }
    // ── Orbit part 2: connect / accept / remove, messages, same fair (lib/orbitnet.js) ──
    if (typeof action === "string" && /^orbit_(connect|accept|remove|thread|send|inbox|fair|count|state|search|block|unblock|report)$/.test(action)) {
      if (!(await rateOk(`orbit-act:${uid}`, 60, 60))) return res.status(429).json({ error: "Slow down a little and try again" });
      const out = await orbitAction(uid, action, body || {}, { roleOf, rateOk });
      return res.status(out.status).json(out.body);
    }

    // ── Advisor picks (Dec 1, lib/picks.js): verified faculty/staff post opportunities for students at their school ──
    if (action === "adv_fairs") {   // Dec 2: advisor hub → which companies are going to each upcoming fair at your school
      if (!(await rateOk(`advfairs:${uid}`, 60, 20))) return res.status(429).json({ error: "Slow down a little and try again" });
      const { isAdmin } = await import("../lib/employer.js");
      const out = await advFairs(uid, { loadRow, isAdmin: (id) => isAdmin(id, { clerkUser }) });
      return res.status(out.status).json(out.body);
    }
    if (action === "biz_recap" || action === "biz_recap_test") {   // Dec 5: employer Monday recap on/off + send me one now (opt-in only)
      try { const out = await bizRecapAction(uid, action, body || {}, { loadEmp, rateOk }); return res.status(out.status).json(out.body); }
      catch (e) { return res.status(503).json({ error: "Couldn't do that right now. Try again in a minute." }); }
    }
    if (action === "adv_mail" || action === "adv_mail_test") {   // Dec 2: advisor Monday email on/off + send me a test
      try { const out = await advMailAction(uid, action, body || {}, { loadRow, mutate, rateOk }); return res.status(out.status).json(out.body); }
      catch { return res.status(503).json({ error: "Couldn't send that right now. Try again in a minute." }); }
    }
    if (action === "checkin") {   // Dec 2: a student checks in to an advisor's event (lib/office.js checkinDo)
      if (!(await rateOk(`checkin:${uid}`, 600, 30))) return res.status(429).json({ error: "Too many tries. Wait a minute." });
      try { const out = await checkinDo(uid, String(body.t || ""), { loadRow }); return res.status(out.status).json(out.body); }
      catch { return res.status(503).json({ error: "Check-in is busy. Tap Check in again." }); }
    }
    if (OFFICE_ACTIONS.includes(action)) {   // Dec 2: Advisor Office (lib/office.js, supabase/office.sql)
      if (!(await rateOk(`office:${uid}`, 60, 120))) return res.status(429).json({ error: "Slow down a little and try again." });
      try { const out = await officeAction(uid, action, body || {}, { loadRow, isAdmin: (id) => isAdmin(id, { clerkUser }) }); return res.status(out.status).json(out.body); }
      catch (e) { console.error("[office]", action, e?.message); return res.status(503).json({ error: "The Office couldn't load right now. Try again in a minute.", setup: /adv_(books|rows)/.test(String(e?.message || "")) }); }
    }
    if (action === "picks_mine" || action === "picks_save" || action === "picks_delete" || action === "picks_rsvp" || action === "adv_reach") {
      if (!(await rateOk(`picks:${uid}`, 60, 30))) return res.status(429).json({ error: "Slow down a little and try again" });
      const { isAdmin } = await import("../lib/employer.js");
      const out = await picksAction(uid, action, body || {}, { loadRow, mutate, isAdmin: (id) => isAdmin(id, { clerkUser }) });
      return res.status(out.status).json(out.body);
    }
    // ── Grad school paths (/grad/, lib/gradpaths.js, Nov 20): path, grad year, LSAT/GPA, hours log. One jsonb column. ──
    if (action === "grad_save") {
      const g = cleanGrad(body.grad);
      if (!g) return res.status(400).json({ error: "Nothing to save" });
      try { return send(await mutate(uid, () => ({ grad: g }))); }
      catch (e) { if (/grad/i.test(String(e?.message))) return res.status(503).json({ error: "Grad paths are still being set up. Your changes are kept on this device for now.", setup: true }); throw e; }
    }
    // ── My Internship (/internship/, lib/internship.js): for students who already have an offer ──
    if (action === "intern_save") {
      const ix = body.internship === null ? null : cleanInternship(body.internship);
      if (body.internship !== null && !ix) return res.status(400).json({ error: "Add the company first" });
      try { return send(await mutate(uid, () => ({ internship: ix }))); }
      catch (e) { if (/internship/i.test(String(e?.message))) return res.status(503).json({ error: "My Internship is still being set up. Your changes are kept on this device for now.", setup: true }); throw e; }
    }
    if (action === "intern_peers") {
      if (!(await rateOk(`intern-peers:${uid}`, 60, 20))) return res.status(429).json({ error: "Slow down a little and try again" });
      const row = await loadRow(uid);
      return res.status(200).json(await internPeers(uid, row?.internship).catch(() => ({ alumni: [], incoming: [] })));
    }

    // ── Faculty & staff verification (lib/staffcheck.js): school-domain email code + directory link + owner approval ──
    if (typeof action === "string" && /^staff_(status|email_start|email_confirm|submit|admin_list|admin_review|admin_delete)$/.test(action)) {
      if (!(await rateOk(`staff:${uid}`, 60, 40))) return res.status(429).json({ error: "Slow down a little and try again" });
      if (!process.env.CLERK_SECRET_KEY) return res.status(503).json({ error: "Verification isn't switched on yet" });
      const CK = { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` };
      const deps = { rateOk, sendEmail, clerkUser, isAdmin: (id) => isAdmin(id, { clerkUser }),
        setPrivate,
        listUsers: async () => { const all = []; for (let off = 0; off < 10000; off += 500) { const r = await fetch(`https://api.clerk.com/v1/users?limit=500&offset=${off}&order_by=-created_at`, { headers: CK });
          if (!r.ok) throw new Error("couldn't list accounts"); const page = await r.json(); all.push(...page); if (page.length < 500) break; } return all; },
        loadProfile: async (id) => (await loadRow(id))?.profile || null,
        setVerified: async (id, v) => { await mutate(id, (r) => { const p = { ...(r.profile || {}) }; if (v) p.staffVerified = v; else delete p.staffVerified; return { profile: p }; }); } };
      const out = action.startsWith("staff_admin") ? await staffAdmin(uid, action, body || {}, deps) : await staffAction(uid, action, body || {}, deps);
      return res.status(out.status).json(out.body);
    }

    // ── Fair leads + ATS (Nov 30, lib/leads.js): a recruiter scans a student's QR at the fair → the company's lead list →
    // their ATS (Greenhouse / Lever / Ashby) or CSV. Verified, not-blocked companies only. Owners: interest in any company. ──
    if (action === "lead_scan" || action === "leads" || action === "lead_update" || action === "leads_push" || action === "ats_save" || action === "ats_test" || action === "leads_message" || action === "leads_today" || action === "biz_results" || action === "biz_schools" || action === "lead_resume" || action === "scorecard_get" || action === "scorecard_save" || action === "iv_create" || action === "iv_close" || action === "lead_paper") {
      if (!(await rateOk(`biz:${uid}`, 60, 120))) return res.status(429).json({ error: "Slow down a little and try again" });
      try {
        const deps = { clerkUser, signedLink, rateOk, onMet: (sid, info) => notifyMet(sid, info, { mutate, sendEmail, emailFor, rateOk }) };
        const out = action === "lead_scan" ? await leadScan(uid, body || {}, deps) : action === "leads" ? await leadsList(uid)
          : action === "lead_update" ? await leadUpdate(uid, body || {}) : action === "leads_push" ? await leadsPush(uid, body || {}, deps)
          : action === "leads_message" ? await leadsMessage(uid, body || {}, deps) : action === "leads_today" ? await leadsToday(uid, body || {})
          : action === "ats_test" ? await atsTest(uid, deps) : action === "biz_results" ? await bizResults(uid) : action === "biz_schools" ? await bizSchools(uid, Date.now(), { all: (body || {}).galaxy === true })
          : action === "lead_resume" ? await leadResume(uid, body || {}, deps) : action === "lead_paper" ? await leadPaper(uid, body || {}, { rateOk, putPdf })
          : action === "iv_create" || action === "iv_close" ? await interviewAction(uid, action, body || {}, deps)
          : action === "scorecard_get" || action === "scorecard_save" ? await scorecardAction(uid, action, body || {}) : await atsSave(uid, body || {});
        return res.status(out.status).json(out.body);
      } catch (e) { if (e instanceof LeadsNotReady) return res.status(503).json({ error: e.message, notReady: true }); throw e; }
    }
    // booth QR (student side): share / take back / which fairs I shared with this page. Only booth rows, never scans.
    if (action === "lead_share" || action === "lead_unshare" || action === "lead_status" || action === "event_rsvp") {
      try {
        const out = await leadAction(uid, action, body || {}, { rateOk, loadRow });
        return res.status(out.status).json(out.body);
      } catch (e) { if (e instanceof LeadsNotReady) return res.status(503).json({ error: e.message, notReady: true }); throw e; }
    }
    if (action === "pass_claim") {   // Dec 9: the account comes after the fair: move the Fair Pass leads here
      try { const out = await passClaim(uid, body || {}, { rateOk, mutate, loadRow, getPdf, putPdf, deletePdf }); return res.status(out.status).json(out.body); }
      catch (e) { if (e instanceof LeadsNotReady) return res.status(503).json({ error: e.message, notReady: true }); throw e; }
    }
    if (action === "admin_interest") {
      const out = await adminInterest(uid, body || {}, { clerkUser });
      return res.status(out.status).json(out.body);
    }

    // ── Career fair packages paid with Stripe (Dec 11, lib/payments.js): checkout or invoice made on the server, verified only ──
    if (action === "biz_pay_info" || action === "biz_checkout" || action === "biz_invoice" || action === "biz_pay_check") {
      if (!(await rateOk(action === "biz_pay_info" || action === "biz_pay_check" ? `biz:${uid}` : `pay:${uid}`, action === "biz_pay_info" || action === "biz_pay_check" ? 60 : 3600, action === "biz_pay_info" || action === "biz_pay_check" ? 60 : 20)))
        return res.status(429).json({ error: "Slow down a little and try again" });
      try {
        const out = action === "biz_pay_info" ? await payInfo(uid) : action === "biz_pay_check" ? await payCheck(uid, body || {})
          : action === "biz_checkout" ? await payCheckout(uid, body || {}, { email: await emailFor(uid).catch(() => "") }) : await payInvoice(uid, body || {});
        return res.status(200).json(out);
      } catch (e) { if (e instanceof PayError) return res.status(e.status).json({ error: e.message }); console.error("[pay]", e?.message); return res.status(503).json({ error: "Payments are having trouble right now. Try again in a few minutes." }); }
    }
    // ── Business side (lib/employer.js): company setup, work-email code, owner review, dashboard, business Orbit ──
    if (typeof action === "string" && /^biz_(get|save|email_start|email_confirm|fairs|fair_counts|home|posts|orbit|admin_list|admin_review|admin_delete)$/.test(action)) {
      if (!(await rateOk(`biz:${uid}`, 60, 60))) return res.status(429).json({ error: "Slow down a little and try again" });
      const out = await bizAction(uid, action, body || {}, { rateOk, sendEmail, clerkUser, recordLegal: (id, m) => recordLegal(id, m, { clerkUser, setPrivate }), notifySignup: (k, info) => notifySignup(k, info, signupDeps()) });
      return res.status(out.status).json(out.body);
    }

    // ── Find talent (/business/talent/): VERIFIED employer accounts only; students who opted in only ──
    if (action === "talent") {
      // Nov 16: company page accounts OR personal accounts with a verified Recruiter badge
      if (!(await isVerifiedEmployer(uid))) {
        const mine = (await db.selectAsAdmin(`employers?select=status,reviewed_by&clerk_user_id=eq.${encodeURIComponent(uid)}&limit=1`).catch(() => []))[0];
        if (mine && (mine.reviewed_by === "removed" || (mine.status === "rejected" && mine.reviewed_by !== "deleted")))   // Nov 30: rejected/removed by the owners
          return res.status(403).json({ error: "This business account isn't active. Your personal account still works. Questions? Email support@beatthepile.com.", blocked: true });
        return res.status(403).json(mine ? { error: "Your Recruiter badge is still being verified. You can search students once it's approved.", pending: true }
          : { error: "Find talent is for recruiters. Add a Recruiter badge from your profile, or set up your company page.", badge: true });
      }
      if (!(await rateOk(`talent:${uid}`, 3600, 400))) return res.status(429).json({ error: "That's a lot of searches, try again in a bit" });
      const t = (v, n) => String(v ?? "").slice(0, n);
      return res.status(200).json(await talentFor({ q: t(body.q, 120), major: t(body.major, 80), school: t(body.school, 100), gradYear: Number(body.gradYear) || null, skill: t(body.skill, 60), openTo: t(body.openTo, 10), page: Number(body.page) || 1 }));
    }

    // ── Profile (LinkedIn-style page at /u/<handle>, private until the student turns it on) ──
    if (action === "profile") {
      const profile = cleanProfile(body.profile);
      const pub = body.public === true;
      let handle = body.handle == null || body.handle === "" ? null : String(body.handle).trim().toLowerCase();
      if (handle !== null && (!HANDLE_OK.test(handle) || RESERVED.has(handle))) return res.status(400).json({ error: "Pick a link name: 3–30 letters, numbers or dashes" });
      if (pub && !profile.name) return res.status(400).json({ error: "Add your name before making your profile public" });
      if (pub && !handle) handle = await autoHandle(uid, profile);   // Nov 10: no link name yet → make one from their name
      if (handle) {
        const taken = await db.selectAsAdmin(`user_jobs?select=clerk_user_id&handle=eq.${encodeURIComponent(handle)}&limit=1`);
        if (taken[0] && taken[0].clerk_user_id !== uid) return res.status(409).json({ error: "That link name is taken, try another" });
      }
      try { return send(await mutate(uid, (r) => ({ profile: { ...profile, ...keepStaffVerified(r.profile, profile), ...keepPicks(r.profile) }, handle, profile_public: pub }))); }
      catch (e) { if (/23505|duplicate key/i.test(String(e?.message))) return res.status(409).json({ error: "That link name is taken, try another" }); throw e; }
    }
    // Sign-up step 3 (Nov 9): name, school, major, graduation — and "show me to students at my school" (checked by default,
    // in plain words on the screen). Keeps everything else already on the profile; picks a link name if there isn't one.
    // ── Owner: Reports & feedback (Nov 17). Report-a-problem notes + Orbit reports, newest unhandled first. Handled = kept, just
    // marked. Suspend (Orbit reports only): bans the reported sign-in at Clerk (undo: Clerk dashboard → Users → Unban),
    // hides their profile and removes their connections. The reported id is read from the stored report, never from the browser. ──
    // ── Owner: "How people found us" (Nov 23). Counts per answer for students (user_jobs.heard_from) and businesses
    // (employers.profile.heard), "Other" notes without names, and the one-time email to students who signed up before the
    // dropdown: test to yourself first ({test:true}), then everyone ({confirm:"SEND"}). Never twice (heard_asked_at). ──
    if (action === "admin_heard" || action === "admin_heard_email") {
      if (!(await isAdmin(uid, { clerkUser }))) return res.status(403).json({ error: "Owners only" });
      let rows;
      try { rows = await db.selectAllAsAdmin("user_jobs?select=clerk_user_id,profile,heard_from,heard_asked_at,heard_token,alert_on,remind_email,remind_unsub&order=clerk_user_id.asc"); }
      catch { return res.status(503).json({ error: "Run supabase/heard.sql in Supabase first." }); }
      // students only (no faculty/staff), not answered, not asked, and only people who still get at least one of our emails
      const askable = (r) => r.profile && r.profile.name && !r.profile.staff && !r.heard_from && !r.heard_asked_at && (r.alert_on === true || r.remind_email === true) && r.remind_unsub;
      if (action === "admin_heard") {
        const emps = await db.selectAllAsAdmin("employers?select=profile,reviewed_by&order=clerk_user_id.asc").catch(() => []);
        return res.status(200).json({
          students: tally(rows.map((r) => r.heard_from).filter(Boolean), "student"),
          businesses: tally(emps.filter((e) => e.reviewed_by !== "deleted").map((e) => e.profile?.heard).filter(Boolean), "business"),
          email: { asked: rows.filter((r) => r.heard_asked_at).length, answered: rows.filter((r) => r.heard_from?.via === "email").length, waiting: rows.filter(askable).length, ready: !!process.env.RESEND_API_KEY } });
      }
      if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: "Email isn't switched on (RESEND_API_KEY)." });
      const newTok = () => crypto.randomBytes(18).toString("base64url");
      const first = (p) => String(p?.name || "").trim().split(/\s+/)[0].slice(0, 40);
      if (body.test === true) {           // a real, working copy to the owner's own inbox (answers count, like anyone's)
        const to = await emailFor(uid); if (!to) return res.status(400).json({ error: "No confirmed email on your sign-in." });
        const mine = (await mutate(uid, (r) => ({ heard_token: r.heard_token || newTok() }))).row;
        await sendEmail(to, buildHeardEmail({ token: mine.heard_token, unsubToken: mine.remind_unsub, firstName: first(mine.profile) }));
        return res.status(200).json({ test: true, waiting: rows.filter(askable).length });
      }
      if (body.confirm !== "SEND") return res.status(400).json({ error: "Type SEND to confirm" });
      if (!(await rateOk(`heard-send:${uid}`, 600, 5))) return res.status(429).json({ error: "Give it a few minutes." });
      const list = rows.filter(askable), t0 = Date.now();
      let sent = 0, skipped = 0, failed = 0;
      for (const r of list) {
        if (Date.now() - t0 > 50000) break;      // press again for the rest
        const at = `user_jobs?clerk_user_id=eq.${encodeURIComponent(r.clerk_user_id)}`;
        try {
          const to = await emailFor(r.clerk_user_id);
          if (!to || isAdminEmail(to)) { skipped++; await db.update(at, { heard_asked_at: new Date().toISOString() }); continue; }   // owners use the test copy
          const token = r.heard_token || newTok();
          if (!r.heard_token) await db.update(at, { heard_token: token });
          await sendEmail(to, buildHeardEmail({ token, unsubToken: r.remind_unsub, firstName: first(r.profile) }));
          await db.update(at, { heard_asked_at: new Date().toISOString() });
          sent++;
          await new Promise((ok) => setTimeout(ok, process.env.BTP_OFFLINE_TEST ? 0 : 600));   // Resend allows ~2 a second
        } catch (e) { failed++; console.warn("[heard-email]", e?.message); }
      }
      return res.status(200).json({ sent, skipped, failed, left: list.length - sent - skipped - failed });
    }
    if (action === "admin_school_adds" || action === "admin_school_review") {   // Dec 2026: "Add your school" queue
      if (!(await isAdmin(uid, { clerkUser }))) return res.status(403).json({ error: "Owners only" });
      const { adminSchoolAdds, reviewSchoolAdd } = await import("../lib/schooladds.js");
      if (action === "admin_school_adds") return res.status(200).json({ items: await adminSchoolAdds(db) });
      const r = await reviewSchoolAdd(db, body.id, body.ok === true, body.edits || {});
      return res.status(r.error ? 400 : 200).json(r);
    }
    // Dec 2: the owners' control center (/owners/) asks once whether this sign-in is an owner. Links only, no data.
    // Dec 12: also says whether this sign-in has two-step verification, so the owner can see it before OWNER_MFA=on locks owner tools to it.
    // Dec 12 (security directive §4): record that this account agreed to the current Terms + Privacy (lib/legal.js). Called by
    // /start/ after sign-in; a no-op once today's versions are on record. Only fixed methods, never text from the browser.
    if (action === "legal_accept") {
      if (body?.method !== "signup_notice") return res.status(400).json({ error: "Unknown agreement" });
      if (!process.env.CLERK_SECRET_KEY) return res.status(503).json({ error: "Not available right now" });
      if (!(await rateOk(`legal:${uid}`, 3600, 20))) return res.status(429).json({ error: "Slow down a little and try again" });
      try { return res.status(200).json(await recordLegal(uid, "signup_notice", { clerkUser, setPrivate })); }
      catch (e) { console.error("[legal]", e?.message); return res.status(503).json({ error: "Couldn't save that right now" }); }
    }
    if (action === "owner_check") { const cu = await clerkUser(uid); const owner = !!ownerOf(cu); return res.status(200).json({ owner, mfa: owner ? cu?.two_factor_enabled === true : undefined, mfaRequired: owner ? ownerMfaRequired() : undefined }); }
    if (action === "admin_feedback" || action === "admin_feedback_done" || action === "admin_suspend") {
      if (!(await isAdmin(uid, { clerkUser }))) return res.status(403).json({ error: "Owners only" });
      const id = Number(body.id);
      if (action === "admin_feedback") {
        const rows = await db.selectAsAdmin("feedback?select=id,created_at,page,kind,message,contact,listing_id,handled_at&kind=not.like.school_*&kind=not.like.account_*&order=handled_at.desc.nullsfirst,created_at.desc&limit=150");
        return res.status(200).json({ items: rows.map((r) => ({ ...r, suspendable: r.kind === "orbit_report" && /Reported user: [A-Za-z0-9_]{3,80}\b/.test(r.message || "") })) });
      }
      if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: "Pick an item" });
      const row = (await db.selectAsAdmin(`feedback?select=id,kind,message&id=eq.${id}&limit=1`))[0];
      if (!row) return res.status(404).json({ error: "Not found" });
      if (action === "admin_feedback_done") { await db.update(`feedback?id=eq.${id}`, { handled_at: body.undo === true ? null : new Date().toISOString() }); return res.status(200).json({ ok: true }); }
      if (body.confirm !== "SUSPEND") return res.status(400).json({ error: "Type SUSPEND to confirm" });
      const who = row.kind === "orbit_report" ? ((row.message || "").match(/Reported user: ([A-Za-z0-9_]{3,80})\b/) || [])[1] : null;
      if (!who) return res.status(400).json({ error: "Only Orbit reports can suspend someone" });
      if (who === uid) return res.status(400).json({ error: "That's you" });
      const ban = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(who)}/ban`, { method: "POST", headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` } });
      if (!ban.ok && ban.status !== 404) return res.status(502).json({ error: "Couldn't suspend the sign-in. Try again." });
      await db.update(`user_jobs?clerk_user_id=eq.${encodeURIComponent(who)}`, { profile_public: false }).catch(() => null);
      await db.deleteRows(`orbit_links?or=(user_a.eq.${encodeURIComponent(who)},user_b.eq.${encodeURIComponent(who)})`).catch(() => null);
      await db.update(`employers?clerk_user_id=eq.${encodeURIComponent(who)}&status=eq.verified`, { status: "rejected", reviewed_by: "suspended after report" }).catch(() => null);
      await db.update(`feedback?id=eq.${id}`, { handled_at: new Date().toISOString() });
      console.log("[admin] suspended after report", id);
      return res.status(200).json({ ok: true, suspended: true });
    }
    if (action === "admin_orbit_why") {       // owners only (Nov 9): why isn't <name> in my orbit? Facts only — no ids, no emails
      if (!(await isAdmin(uid, { clerkUser }))) return res.status(403).json({ error: "Owners only" });
      const q = String(body.q || "").trim().toLowerCase(); if (q.length < 2) return res.status(400).json({ error: "Type a name" });
      const mine = (await loadRow(uid))?.profile || {};
      const rows = await db.selectAllAsAdmin("user_jobs?select=clerk_user_id,handle,profile,profile_public&profile=not.is.null&order=clerk_user_id.asc");
      const hits = rows.filter((r) => r.clerk_user_id !== uid && [r.profile?.name, r.handle].some((x) => String(x || "").toLowerCase().includes(q))).slice(0, 10)
        .map((r) => { const p = r.profile || {}; return { name: p.name || null, handle: r.handle || null, isPublic: r.profile_public === true, school: p.school || null, schoolId: p.schoolId || null,
          schoolKey: schoolKey(p.school) || null, major: p.major || null, majorKey: majorKey(p.major) || null, sameSchool: sameSchool(mine, p), sameMajor: sameMajor(mine.major, p.major) }; });
      const have = new Set(rows.filter((r) => [r.profile?.name, r.handle].some((x) => String(x || "").toLowerCase().includes(q))).map((r) => r.clerk_user_id));
      let kitOnly = 0;
      try { kitOnly = (await db.selectAllAsAdmin("user_home?select=clerk_user_id,profile&order=clerk_user_id.asc")).filter((r) => !have.has(r.clerk_user_id) && String(r.profile?.name || "").toLowerCase().includes(q)).length; } catch {}
      return res.status(200).json({ kitOnly, me: { school: mine.school || null, schoolId: mine.schoolId || null, schoolKey: schoolKey(mine.school) || null, major: mine.major || null, majorKey: majorKey(mine.major) || null }, hits });
    }
    if (action === "onboard") {
      const cur = await loadRow(uid);
      const base = cur?.profile && typeof cur.profile === "object" ? cur.profile : {};
      const pick = (k) => (body[k] !== undefined && body[k] !== null && body[k] !== "" ? body[k] : base[k]);
      const profile = cleanProfile({ ...base, name: pick("name"), school: pick("school"), schoolId: body.school !== undefined ? body.schoolId : base.schoolId,
        major: pick("major"), gradYear: body.staff ? null : pick("gradYear"), gradTerm: body.staff ? null : pick("gradTerm"), staff: body.staff !== undefined ? body.staff : base.staff,
        // Nov 14: sign-up step 3 has "Let employers find me" ticked (students only; never faculty/staff); an explicit untick wins
        openToEmployers: body.staff || base.staff ? false : body.employers === false ? false : body.employers === true ? true : base.openToEmployers,
        photo: body.photo && cleanPhoto(body.photo) ? body.photo : base.photo });
      if (!profile.name) return res.status(400).json({ error: "Add your name" });
      if (!profile.school) return res.status(400).json({ error: "Pick your school" });
      const handle = cur?.handle || (await autoHandle(uid, profile));
      // Nov 10: public by default — only an explicit "no" (show:false) keeps a profile private
      const pub = body.show === false ? false : body.show === true ? true : cur?.handle ? cur?.profile_public === true : true;
      // Nov 16: weekly job alerts are on by default for students (one-click unsubscribe in every email). Only for accounts that
      // never set alerts up (alert_major null), so an unsubscribe or a /jobs choice is never overridden; an explicit untick wins.
      // Nov 16: invite links. Credit the student whose link brought them here, once, only on a first sign-up, never yourself.
      const ref = String(body.ref || "").toLowerCase();
      const refOk = !cur?.profile && !cur?.referred_by && HANDLE_OK.test(ref) && ref !== handle &&
        (await db.selectAsAdmin(`user_jobs?select=handle&handle=eq.${encodeURIComponent(ref)}&limit=1`).catch(() => [])).length > 0;
      const alertsOn = (r) => !profile.staff && body.alerts !== false && !r?.alert_major;
      const alertPatch = (r) => (alertsOn(r) ? { alert_on: true, alert_major: defaultAlertMajor(profile.major), remind_unsub: r?.remind_unsub || crypto.randomBytes(18).toString("base64url") } : {});
      // Nov 28 (owners' Pro plan: "keep defaults on"): follow-up reminders ticked at sign-up, first sign-up only (no profile yet),
      // never for faculty/staff; an untick wins, and a later Settings switch is never overridden.
      const remindPatch = (r) => (!profile.staff && body.remind === true && !r?.profile && !r?.remind_email && process.env.RESEND_API_KEY
        ? { remind_email: true, remind_unsub: r?.remind_unsub || crypto.randomBytes(18).toString("base64url") } : {});
      let out;
      try { out = await mutate(uid, (r) => ({ profile: { ...profile, ...keepStaffVerified(r.profile, profile), ...keepPicks(r.profile) }, handle, profile_public: pub, ...alertPatch(r), ...remindPatch(r), ...(refOk ? { referred_by: ref } : {}) })); }
      catch (e) { if (/23505|duplicate key/i.test(String(e?.message))) return res.status(409).json({ error: "Try again in a moment" }); throw e; }
      // Nov 23: "How did you hear about Beat the Pile?" (optional dropdown). Set once: only while heard_from is still empty.
      // Its own write, best effort, so sign-up never fails over it (e.g. before supabase/heard.sql has run).
      const heard = !out.error && cleanHeard(body.heard, "student");
      if (heard) await db.update(`user_jobs?clerk_user_id=eq.${encodeURIComponent(uid)}&heard_from=is.null`, { heard_from: { ...heard, via: "signup" } }).catch((e) => console.warn("[heard]", e?.message));
      // Dec 10 (Adam): the owners get an email for every new person (first sign-up only: no profile before). Best effort, ≤4 s.
      if (!out.error && !cur?.profile) await notifySignup(profile.staff ? "staff" : "student", async () => ({
        name: profile.name, school: shortSchool(profile.school) || profile.school, major: profile.major, staffRole: profile.staff,
        grad: [profile.gradTerm, profile.gradYear].filter(Boolean).join(" "), heard: heard ? [heardLabel("student", heard.src), heard.detail].filter(Boolean).join(": ") : "",
        ref: refOk ? ref : "", email: await emailFor(uid).catch(() => ""),
        total: await db.countAsAdmin("user_jobs?profile=not.is.null").catch(() => undefined) }), signupDeps());
      return send(out);
    }
    if (action === "invite_stats") {           // Nov 16: your invite link + how many students joined from it
      const row = await loadRow(uid);
      const joined = row?.handle ? await db.countAsAdmin(`user_jobs?referred_by=eq.${encodeURIComponent(row.handle)}`).catch(() => null) : 0;
      return res.status(200).json({ handle: row?.handle || null, isPublic: row?.profile_public === true, joined });
    }
    if (action === "co_invite_stats") {        // Dec 9: companies that set up a page from your invite link (names of verified ones only)
      const row = await loadRow(uid);
      if (!row?.handle) return res.status(200).json({ handle: null, joined: 0, live: [] });
      const emps = await db.selectAllAsAdmin(`employers?select=status,reviewed_by,profile&order=clerk_user_id.asc`).catch(() => []);
      const mine = emps.filter((e) => e.profile?.invitedBy?.from === row.handle && e.reviewed_by !== "deleted" && e.reviewed_by !== "removed");
      return res.status(200).json({ handle: row.handle, isPublic: row.profile_public === true, joined: mine.length,
        live: mine.filter((e) => e.status === "verified").map((e) => String(e.profile?.company || "").slice(0, 80)).filter(Boolean).slice(0, 20) });
    }
    if (action === "remind_test") {            // send yourself one sample reminder (3 a day)
      if (!process.env.RESEND_API_KEY) return res.status(400).json({ error: "Email reminders aren't switched on yet" });
      if (!(await rateOk(`remind-test:${uid}`, 86400, 3))) return res.status(429).json({ error: "That's enough test emails for today" });
      const row = await mutate(uid, (r) => ({ remind_unsub: r.remind_unsub || crypto.randomBytes(18).toString("base64url") }));
      const to = await emailFor(uid);
      if (!to) return res.status(400).json({ error: "Your account has no verified email address" });
      const due = dueFollowUps(row.row.apps);
      const sample = due.length ? due : [{ company: "Example Company", title: "Example, Summer Intern", appliedAt: new Date(Date.now() - 6 * 864e5).toISOString() }];
      const mail = buildEmail(sample, row.row.remind_unsub);
      if (!due.length) mail.subject = "Test: this is what a follow-up reminder looks like";
      await sendEmail(to, mail);
      return res.status(200).json({ ok: true, to: to.replace(/^(.).*(@.*)$/, "$1…$2") });
    }
    if (action === "alerts") {                  // weekly new-internship email for one major + places
      const on = body.on === true;
      if (on && !process.env.RESEND_API_KEY) return res.status(400).json({ error: "Email alerts aren't switched on yet, check back soon" });
      // Nov 21: the profile Settings switch sends no major → keep the one on file, else the student's own major
      const keepMajor = body.major === undefined;
      return send(await mutate(uid, (row) => ({ alert_on: on, ...(on ? (keepMajor ? { alert_major: row.alert_major || defaultAlertMajor(row.profile?.major) } : { alert_major: cleanMajor(body.major), alert_states: cleanStates(body.states) || null }) : {}),
        remind_unsub: row.remind_unsub || crypto.randomBytes(18).toString("base64url") })));
    }
    if (action === "alerts_test") {             // this week's alert, now, to yourself (3 a day)
      if (!process.env.RESEND_API_KEY) return res.status(400).json({ error: "Email alerts aren't switched on yet" });
      if (!(await rateOk(`alerts-test:${uid}`, 86400, 3))) return res.status(429).json({ error: "That's enough test emails for today" });
      const row = (await mutate(uid, (r) => ({ remind_unsub: r.remind_unsub || crypto.randomBytes(18).toString("base64url") }))).row;
      if (!row.alert_on) return res.status(400).json({ error: "Turn on job alerts first" });
      const to = await emailFor(uid);
      if (!to) return res.status(400).json({ error: "Your account has no verified email address" });
      const m = matchesFor({ ...row, alert_last_sent: null }, await freshListings());
      if (!m.length) return res.status(200).json({ ok: true, none: true });
      await sendEmail(to, buildAlert(row, m, row.remind_unsub));
      return res.status(200).json({ ok: true, count: m.length, to: to.replace(/^(.).*(@.*)$/, "$1…$2") });
    }
    if (action === "remind") {
      const on = body.on === true;
      if (on && !process.env.RESEND_API_KEY) return res.status(400).json({ error: "Email reminders aren't switched on yet, check back soon" });
      return send(await mutate(uid, (row) => ({ remind_email: on, remind_unsub: row.remind_unsub || crypto.randomBytes(18).toString("base64url") })));
    }

    // ── Follow companies (fair game plan + alerts) ──
    if (action === "star") {
      const co = String(body.company || "");
      if (!CO_OK.test(co)) return res.status(400).json({ error: "Bad company" });
      return send(await mutate(uid, (row) => {
        const set = new Set(row.starred || []);
        if (body.on === true) set.add(co); else set.delete(co);
        if (set.size > MAX_STARS) return stop(`You can follow up to ${MAX_STARS} companies`);
        return { starred: [...set] };
      }));
    }
    if (action === "seen") {
      await mutate(uid, () => ({ seen_at: new Date().toISOString() }));
      return res.status(200).json({ ok: true });
    }

    // ── My Season: applications pipeline + weekly goal ──
    if (action === "app" || action === "app_delete") {
      const incoming = action === "app" ? cleanApp(body.app) : null;
      if (incoming && !incoming.company) return res.status(400).json({ error: "Which company?" });
      return send(await mutate(uid, (row) => {
        let apps = Array.isArray(row.apps) ? row.apps.slice() : [];
        if (action === "app_delete") apps = apps.filter((a) => a.id !== body.id);
        else {
          const i = apps.findIndex((x) => x.id === incoming.id);
          if (i >= 0) apps[i] = { ...apps[i], ...incoming, appliedAt: body.app?.appliedAt ? incoming.appliedAt : apps[i].appliedAt,
                                  postedAt: incoming.postedAt || apps[i].postedAt, firstSeenAt: incoming.firstSeenAt || apps[i].firstSeenAt,
                                  postedEstimate: incoming.postedAt ? incoming.postedEstimate : apps[i].postedEstimate,
                                  followedUpAt: body.app && "followedUpAt" in body.app ? incoming.followedUpAt : apps[i].followedUpAt || null };
          else apps.unshift(incoming);
          if (apps.length > MAX_APPS) return stop(`Up to ${MAX_APPS} applications`);
        }
        // keep the jobs page's "Applied" marks in step with the pipeline
        const applied = new Set(row.applied || []);
        if (action === "app_delete" && ID_OK.test(String(body.id)) && !/^[mh]:/.test(String(body.id))) applied.delete(body.id);
        for (const a of apps) if (!/^[mh]:/.test(a.id)) applied.add(a.id);
        return { apps, applied: [...applied] };
      }));
    }
    if (action === "goal") {
      const g = Math.round(Number(body.goal));
      if (!(g >= 1 && g <= 50)) return res.status(400).json({ error: "Pick a goal between 1 and 50" });
      return send(await mutate(uid, () => ({ weekly_goal: g })));
    }

    // ── AI helpers ──
    if (action === "brief") {
      const co = String(body.companyId || "");
      if (!CO_OK.test(co)) return res.status(400).json({ error: "Bad company" });
      const cached = await db.selectAsAdmin(`company_briefs?select=brief&company_id=eq.${encodeURIComponent(co)}&created_at=gt.${new Date(Date.now() - BRIEF_DAYS * 864e5).toISOString()}&limit=1`);
      if (cached[0]) return res.status(200).json({ brief: cached[0].brief });
      if (await aiLimited(uid)) return res.status(429).json({ error: "That's a lot of AI requests, try again in a bit" });
      const brief = await companyBrief(co);
      if (!brief) return res.status(404).json({ error: "We don't have that company yet" });
      return res.status(200).json({ brief });
    }
    if (action === "polish") {
      const n = cleanNote(body.note);
      if (!n.company) return res.status(400).json({ error: "Which company was it?" });
      if (await aiLimited(uid)) return res.status(429).json({ error: "Too many requests, try again in a bit" });
      const me = clean(body.name, 80) || "[Your name]", link = clean(body.resumeLink, 200);
      const prompt = `Write a short follow-up email from a college student to a recruiter they just met at a career fair.

Student: ${me}
Company: ${n.company}
Recruiter: ${n.contact || "(name not noted)"}
Fair: ${n.fair || "a career fair"}
Roles discussed: ${n.roles || "(not noted)"}
Student's notes from the conversation: ${n.said || "(none)"}
${link ? `Resume link to include: ${link}` : "Say the resume is attached."}

Rules: under 130 words. Warm but professional, not over the top. Mention one or two specific things from the notes so the recruiter remembers them. Never invent details that aren't in the notes. Don't claim the student already applied unless the notes say so. Refer to "the fair" instead of saying "today" or "yesterday". Sign off with the student's name.
Reply with ONLY this JSON: {"subject": "...", "body": "..."}`;
      const j = parseJson(await claude(prompt, 600, "followup_email"));
      return res.status(200).json({ subject: clean(j.subject, 160), body: String(j.body || "").slice(0, 2000) });
    }

    // ── Career fair: "Not now" on a scan nudge (bell / banner / Follow-ups) ──
    if (action === "met_seen") {
      const ids = new Set((Array.isArray(body.ids) ? body.ids : [body.id]).map(String).filter((x) => /^met-[a-z0-9-]{1,30}$/i.test(x)).slice(0, 50));
      if (!ids.size) return res.status(400).json({ error: "Bad request" });
      return send(await mutate(uid, (row) => ({ fair_notes: (Array.isArray(row.fair_notes) ? row.fair_notes : []).map((n) => ids.has(n.id) ? { ...n, seen: true } : n) })));
    }

    // ── Career fair: conversation notes ──
    if (action === "note" || action === "note_delete") {
      const incoming = action === "note" ? cleanNote(body.note) : null;
      if (incoming && !incoming.company) return res.status(400).json({ error: "Which company was it?" });
      return send(await mutate(uid, (row) => {
        let notes = Array.isArray(row.fair_notes) ? row.fair_notes.slice() : [];
        if (action === "note_delete") notes = notes.filter((n) => n.id !== body.id);
        else {
          const i = notes.findIndex((x) => x.id === incoming.id);
          if (i >= 0) notes[i] = incoming; else notes.unshift(incoming);
          if (notes.length > MAX_NOTES) return stop(`Notes are full (${MAX_NOTES})`);
        }
        return { fair_notes: notes };
      }));
    }

    // ── Save / applied toggles (jobs page) ──
    const list = body?.list, id = String(body?.id || ""), on = body?.on === true;
    if (!LISTS.includes(list) || !ID_OK.test(id)) return res.status(400).json({ error: "Bad request" });
    let listing = null;
    if (list === "applied" && on) listing = (await db.selectAsAdmin(`listings?select=company,title,url,first_seen,posted_on&id=eq.${encodeURIComponent(id)}&limit=1`))[0] || null;
    const out = await mutate(uid, (row) => {
      const set = new Set(row[list] || []);
      if (on) set.add(id); else set.delete(id);
      if (set.size > MAX) return stop(`List is full (${MAX})`);
      const patch = { [list]: [...set] };              // only the list that changed — never rewrite the other one
      if (list === "applied") {
        let apps = Array.isArray(row.apps) ? row.apps.slice() : [];
        if (on && listing && !apps.some((a) => a.id === id)) {
          const p = postedInfo(listing.posted_on, listing.first_seen);
          apps.unshift(cleanApp({ id, company: listing.company, title: listing.title, url: listing.url,
                                  postedAt: p?.date || null, postedEstimate: !!p?.estimate, firstSeenAt: listing.first_seen }));
        }
        if (!on) apps = apps.filter((a) => !(a.id === id && a.stage === "applied"));   // un-marking only undoes a plain "applied"
        patch.apps = apps;
      }
      return patch;
    });
    if (out.error) return res.status(out.status || 400).json({ error: out.error });
    return res.status(200).json({ saved: out.row.saved || [], applied: out.row.applied || [] });
  } catch (e) {
    if (e instanceof AIError) return res.status(e.status).json({ error: e.message });
    if (e instanceof Conflict) return res.status(409).json({ error: e.message });
    console.error("[me]", e);
    return res.status(500).json({ error: "Couldn't update your account, try again" });
  }
}
