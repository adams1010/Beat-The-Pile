// lib/employer.js — the business side (Nov 2026). Table `employers` (supabase/business.sql), one row per employer account.
// Trust model:
//   1. Anyone can pick "I'm hiring" (Clerk unsafeMetadata.role) — that only changes their top bar.
//   2. They prove a WORK email: a 6-digit code to that address (free-mail domains refused) → email_verified_at, domain.
//   3. An owner/admin approves the company (status pending → verified) on /business/admin/.
//   Only VERIFIED employers can search students (Find talent), message them, or ask to join their orbit,
//   and only companies that are verified get a public page (/co/<slug>).
// Students only ever show up to employers if they turned on "Let employers find me" AND have a public profile.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "./db.js";
import { card } from "./orbit.js";
import { normName } from "./simplify.js";
import { cleanHeard, labelOf as heardLabel } from "./heard.js";
/** Dec 9: an invite link's ?from= = the inviter's public @handle. Anything else is dropped. */
export const cleanInvited = (v) => { const h = String(v || "").toLowerCase(); return /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(h) ? { from: h, at: new Date().toISOString() } : null; };

const enc = encodeURIComponent;
import { ownerOf } from "./admins.js";
export const FREEMAIL = new Set(["gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "outlook.com", "hotmail.com", "live.com", "msn.com",
  "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "gmx.us", "mail.com", "zoho.com", "yandex.com",
  "hey.com", "fastmail.com", "tutanota.com", "comcast.net", "verizon.net", "att.net", "sbcglobal.net", "cox.net", "charter.net"]);
// Nov 15: throwaway / forwarding inboxes never count as a work email
export const DISPOSABLE = new Set(["mailinator.com", "guerrillamail.com", "guerrillamail.net", "sharklasers.com", "10minutemail.com", "temp-mail.org", "tempmail.com",
  "tempmail.dev", "tempr.email", "yopmail.com", "trashmail.com", "getnada.com", "dispostable.com", "maildrop.cc", "mohmal.com", "emailondeck.com", "throwawaymail.com",
  "fakeinbox.com", "mintemail.com", "burnermail.io", "spamgourmet.com", "mailnesia.com", "inboxkitten.com", "33mail.com", "anonaddy.com", "anonaddy.me", "simplelogin.com",
  "simplelogin.io", "duck.com", "mozmail.com", "privaterelay.appleid.com", "mailpoof.com", "emailfake.com", "moakt.com", "tmail.ws", "1secmail.com"]);
export const SHARED_TENANT = ["onmicrosoft.com", "onmicrosoft.us", "googlegroups.com", "myshopify.com", "wixsite.com", "squarespace.com", "github.io", "vercel.app", "netlify.app", "herokuapp.com", "workers.dev", "pages.dev"];
let _SD = null;
const SCHOOL_DOMAINS = () => { if (_SD) return _SD; _SD = new Set();
  for (const f of [path.join(process.cwd(), "schools", "domains.json"), path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schools", "domains.json")]) {
    try { _SD = new Set(Object.values(JSON.parse(fs.readFileSync(f, "utf8")))); break; } catch {} }
  return _SD; };
/** Does this domain receive email at all (MX records)? true / false / null = couldn't check (no network) */
export async function hasMail(domain, timeoutMs = 4000) {
  if (process.env.BTP_OFFLINE_TEST) return null;          // tests: no real DNS
  try {
    const dns = await import("node:dns");
    const r = await Promise.race([dns.promises.resolveMx(domain), new Promise((_, no) => setTimeout(() => no(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), timeoutMs))]);
    return Array.isArray(r) && r.some((x) => x && x.exchange && x.exchange !== ".");
  } catch (e) { return ["ENOTFOUND", "ENODATA", "ESERVFAIL"].includes(e?.code) ? false : null; }
}
/** another person's company page (not a recruiter) already at this email domain? (one company page per domain) */
async function companyAtDomain(domain, uid) {
  if (!domain) return null;
  const rows = await db.selectAsAdmin(`employers?select=clerk_user_id,profile,status&domain=eq.${enc(domain)}&status=in.(pending,verified)&limit=50`).catch(() => []);
  return rows.find((r) => r.clerk_user_id !== uid && cleanBizProfile(r.profile).kind !== "recruiter") || null;
}
export const SIZES = ["1–10", "11–50", "51–200", "201–1,000", "1,001–5,000", "5,001–10,000", "10,000+"];
const MAJORS_MAX = 12;

const t = (v, n) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const para = (v, n) => String(v ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);
export const httpsUrl = (v) => { try { let s = String(v || "").trim(); if (!s) return ""; if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  const u = new URL(s); return (u.protocol === "https:" || u.protocol === "http:") && /\./.test(u.hostname) ? ("https://" + u.host + u.pathname.replace(/\/$/, "") + u.search).slice(0, 300) : ""; } catch { return ""; } };
export const hostOf = (url) => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } };
/** "careers.boeing.com" and "boeing.com" belong together; "mail.boeing.co.uk" → "boeing.co.uk". */
export const baseDomain = (h) => { const p = String(h || "").toLowerCase().replace(/^www\./, "").split(".").filter(Boolean);
  if (p.length <= 2) return p.join("."); return (/^(co|com|org|net|ac|gov|edu)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2 ? p.slice(-3) : p.slice(-2)).join("."); };
export const slugify = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);

export function cleanBizProfile(p) {
  p = p && typeof p === "object" ? p : {};
  const h = p.hiring && typeof p.hiring === "object" ? p.hiring : {};
  const img = (x) => typeof x === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(x) && x.length < 90000 ? x : null;
  const logo = img(p.logo);
  return {
    // Nov 9: two kinds of business account — a company page, or a recruiter (a person with their own profile + orbit,
    // linked to their company's page when one exists at the same verified email domain).
    kind: p.kind === "recruiter" ? "recruiter" : "company", photo: img(p.photo), bio: para(p.bio, 600),
    company: t(p.company, 100), website: httpsUrl(p.website), industry: t(p.industry, 80),
    size: SIZES.includes(p.size) ? p.size : "", hq: t(p.hq, 80), founded: Number.isInteger(+p.founded) && +p.founded > 1700 && +p.founded <= 2030 ? +p.founded : null,
    tagline: t(p.tagline, 140), about: para(p.about, 2500), logo, linkedin: httpsUrl(p.linkedin), careers: httpsUrl(p.careers),
    name: t(p.name, 80), title: t(p.title, 80),
    hiring: { types: (Array.isArray(h.types) ? h.types : []).filter((x) => x === "intern" || x === "fulltime").slice(0, 2),
      majors: [...new Set((Array.isArray(h.majors) ? h.majors : []).map((x) => t(x, 60)).filter(Boolean))].slice(0, MAJORS_MAX),
      locations: t(h.locations, 200), roles: para(h.roles, 600), when: t(h.when, 80),
      // Dec 2 (owner): "we're not hiring right now" is a real answer; the rest is kept for when they open roles again
      paused: h.paused === true },
    perks: (Array.isArray(p.perks) ? p.perks : []).map((x) => t(x, 60)).filter(Boolean).slice(0, 10),
    posts: cleanPosts(p.posts),
    events: cleanEvents(p.events),
    noEvents: p.noEvents === true && !cleanEvents(p.events).length,   // Dec 2: "no info sessions planned" (only while there are none)
    noFairs: p.noFairs === true,   // Dec 2 (owner): "we won't be at any career fairs" (cleared the moment a fair is ticked)
    // Dec 9 (Maddox: "companies should have their colors, subtle, like the student side"): up to 2 brand colors the company
    // picked on its page editor ("#rrggbb"); none = biz.js reads them off the logo in the browser
    colors: [...new Set((Array.isArray(p.colors) ? p.colors : []).map((x) => /^#[0-9a-f]{6}$/i.test(String(x)) ? String(x).toLowerCase() : null).filter(Boolean))].slice(0, 2),
  };
}
/** Nov 30: info sessions and events a company runs (NACE: employers rank fairs, info sessions and student-org events as their
 *  most effective campus branding). Up to 8; shown on the public page while the date hasn't passed. */
export function cleanEvents(list) {
  return (Array.isArray(list) ? list : []).map((e) => { if (!e || typeof e !== "object") return null;
    const ev = { title: t(e.title, 100), date: /^\d{4}-\d{2}-\d{2}$/.test(String(e.date || "")) ? String(e.date) : "", time: t(e.time, 30), place: t(e.place, 120), link: httpsUrl(e.link) };
    // Nov 30: every event has an id so students can RSVP (lib/leads.js, fair_id "ev-<id>"). Kept when the editor sends it back;
    // an older event without one gets a steady id from its title + date (never random, so RSVPs stay attached).
    ev.id = /^[a-z0-9]{6,16}$/.test(String(e.id || "")) ? String(e.id) : "e" + crypto.createHash("sha1").update(ev.title + "|" + ev.date).digest("hex").slice(0, 10);
    return ev; }).filter((e) => e && e.title && e.date).slice(0, 8);
}
export const upcomingEvents = (events, today = new Date().toISOString().slice(0, 10)) => cleanEvents(events).filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
/** Nov 19 (owner): jobs a company posts itself (many won't have a job board we read). Stored on its own employers row,
 *  shown publicly only on VERIFIED pages, only while open. Tests in tests/posts-test.mjs. */
export const POST_TYPES = { intern: "Internship", coop: "Co-op", fulltime: "Full-time", parttime: "Part-time" };
export const POSTS_MAX = 40;
export function cleanPosts(list) {
  const iso = (x) => typeof x === "string" && !isNaN(Date.parse(x)) ? new Date(x).toISOString() : null;
  const seen = new Set(), out = [];
  for (const j of Array.isArray(list) ? list : []) {
    if (!j || typeof j !== "object") continue;
    const title = t(j.title, 100); if (!title) continue;
    let id = /^[a-z0-9]{6,16}$/.test(j.id || "") ? j.id : crypto.randomBytes(5).toString("hex");
    if (seen.has(id)) id = crypto.randomBytes(5).toString("hex"); seen.add(id);
    const ap = String(j.apply || "").trim();
    const apply = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(ap) ? ap.toLowerCase().slice(0, 120) : httpsUrl(ap);
    out.push({ id, title, type: POST_TYPES[j.type] ? j.type : "intern", location: t(j.location, 80),
      workplace: ["onsite", "hybrid", "remote"].includes(j.workplace) ? j.workplace : "onsite",
      majors: [...new Set((Array.isArray(j.majors) ? j.majors : []).map((x) => t(x, 60)).filter(Boolean))].slice(0, 8),
      pay: t(j.pay, 60), deadline: /^\d{4}-\d{2}-\d{2}$/.test(j.deadline || "") ? j.deadline : "", apply: apply || "",
      about: para(j.about, 2000), fairs: (Array.isArray(j.fairs) ? j.fairs : []).filter((x) => /^[a-z0-9-]{3,80}$/.test(x)).slice(0, 10),
      status: ["open", "paused", "closed"].includes(j.status) ? j.status : "open", posted: iso(j.posted) || new Date().toISOString(), updated: iso(j.updated) || iso(j.posted) || new Date().toISOString() });
    if (out.length >= POSTS_MAX) break;
  }
  return out;
}
/** What students see: open posts whose deadline hasn't passed, newest first. */
export function openPosts(posts, today = new Date().toISOString().slice(0, 10)) {
  return cleanPosts(posts).filter((j) => j.status === "open" && (!j.deadline || j.deadline >= today)).sort((a, b) => b.posted.localeCompare(a.posted));
}
/** What the owner of the account sees (never the code hash). */
export function bizView(row) {
  if (!row) return { status: "none", profile: cleanBizProfile({}), slug: null, emailVerified: false, workEmail: null, fairs: [] };
  return { status: row.status, profile: cleanBizProfile(row.profile), slug: row.slug, domain: row.domain || null, workEmail: row.work_email || null,
    emailVerified: !!row.email_verified_at, reviewNote: row.status === "rejected" ? row.review_note || null : null,
    // Nov 30 (owner): rejected or removed on /business/admin/ = locked out of the business side (biz.js shows a "not active" screen)
    removed: row.reviewed_by === "removed" || undefined, blocked: isBlocked(row) || undefined,
    fairs: Array.isArray(row.fairs) ? row.fairs : [], companyId: row.company_id || null,
    heardDone: !!row.profile?.heard,
    recapOn: row.profile?.recap?.on === true,   // Dec 5: employer Monday recap (lib/bizmail.js), opt-in     // Nov 23: setup asks "How did you hear about us?" only until it's answered
    // Nov 15: tell them plainly when their confirmed email domain doesn't match the website they gave
    domainProblem: row.email_verified_at && row.domain && baseDomain(hostOf(cleanBizProfile(row.profile).website)) && baseDomain(hostOf(cleanBizProfile(row.profile).website)) !== row.domain
      ? `Your confirmed email is at ${row.domain}, but your website is ${baseDomain(hostOf(cleanBizProfile(row.profile).website))}. Use an email at your company's website domain (or fix the website) so we can review it.` : null };
}
const isMissingTable = (e) => /employers|42P01|PGRST205|relation .* does not exist|Could not find the table/i.test(String(e?.message));
export class NotReady extends Error {}
// Nov 30 (owner): the two founders share ONE Beat the Pile business account. The shared row is the oldest verified company
// page at beatthepile.com; the other founder's row is a co-owner link (reviewed_by "member:<shared row's id>", kind recruiter,
// no slug). loadEmp/upsertEmp follow the link, so both sign-ins read and edit the same page, jobs and fairs. Messages stay
// per person (they're addressed to each sign-in).
export const OWNER_DOMAIN = "beatthepile.com";
export const memberOf = (row) => { const m = /^member:(.+)$/.exec(String(row?.reviewed_by || "")); return m ? m[1] : null; };
export const isBlocked = (row) => !!row && (row.reviewed_by === "removed" || (row.status === "rejected" && row.reviewed_by !== "deleted"));
const isOwnerPage = (r) => !!r && r.status === "verified" && r.domain === OWNER_DOMAIN && !memberOf(r) && cleanBizProfile(r.profile).kind !== "recruiter";
async function rawEmp(uid) {
  try { return (await db.selectAsAdmin(`employers?select=*&clerk_user_id=eq.${enc(uid)}&limit=1`))[0] || null; }
  catch (e) { if (isMissingTable(e)) throw new NotReady("Business accounts are being set up. Try again soon."); throw e; }
}
/** The row this sign-in works on: its own, or the shared page it's a co-owner of. */
async function rowKey(uid) {
  const own = await rawEmp(uid), to = memberOf(own);
  if (to) { const t = await rawEmp(to); if (isOwnerPage(t)) return { key: to, row: t, own }; }
  return { key: uid, row: own, own };
}
export async function loadEmp(uid) { return (await rowKey(uid)).row; }
async function upsertEmp(uid, patch) {
  const { key } = await rowKey(uid);
  await db.upsert("employers", [{ clerk_user_id: key, ...patch, updated_at: new Date().toISOString() }], "clerk_user_id");
  return loadEmp(uid);
}
/** Is this employer allowed to contact students? */
export async function isVerifiedEmployer(uid) {
  try { return (await loadEmp(uid))?.status === "verified"; } catch { return false; }
}

/** Our jobs data for this company (exact normalized name, live companies only). */
async function companyIdFor(name) {
  const k = normName(name); if (!k || k.length < 2) return null;
  const rows = await db.selectAsAdmin(`company_candidates?select=id,company,status&status=eq.live&company=ilike.${enc(String(name).replace(/[*,()]/g, " ").trim())}&limit=20`).catch(() => []);
  return rows.find((r) => normName(r.company) === k)?.id || null;
}
async function freeSlug(uid, want) {
  let base = slugify(want) || "company", s = base;
  for (let i = 2; i < 50; i++) {
    const hit = (await db.selectAsAdmin(`employers?select=clerk_user_id&slug=eq.${enc(s)}&limit=1`))[0];
    if (!hit || hit.clerk_user_id === uid) return s;
    s = `${base}-${i}`;
  }
  return `${base}-${crypto.randomBytes(3).toString("hex")}`;
}

// ── work-email check ──
const codeHash = (uid, code) => crypto.createHash("sha256").update(`${uid}:${code}:${process.env.CLERK_SECRET_KEY || "btp"}`).digest("hex");
export function workEmailProblem(email) {
  const e = String(email || "").trim().toLowerCase();
  if (!/^[^\s@]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/.test(e) || e.length > 120) return "Enter a work email address, like jane@company.com.";
  const d = e.split("@")[1];
  if (FREEMAIL.has(d)) return "Use your work email (at your company's domain), not a personal Gmail, Outlook or Yahoo address.";
  if (DISPOSABLE.has(d) || [...DISPOSABLE].some((x) => d.endsWith("." + x))) return "That looks like a throwaway inbox. Use your work email at your company's domain.";
  // Dec 12 (re-audit): the email's base domain decides which company TEAM a sign-in joins (shared lead list, scorecards, ATS:
  // teamOf in lib/leads.js). Hosts that hand every customer a subdomain (jane@acme.onmicrosoft.com) collapse to one base
  // domain, so two unrelated companies would share leads. Those addresses never count as a work email.
  if (SHARED_TENANT.some((x) => d === x || d.endsWith("." + x))) return "That's a shared Microsoft/Google tenant address. Use the email at your company's own domain (like jane@company.com).";
  return null;
}

/** Talk to the outside world through deps so tests can fake it: { sendEmail, rateOk, clerkUser }. */
export async function bizAction(uid, action, body, deps) {
  const ok = (b) => ({ status: 200, body: b }), no = (error, status = 400) => ({ status, body: { error } });
  try {
    // Owners (ADMIN_EMAILS — Adam + Maddox): straight into the business side, already verified, to look around and adjust.
    // Checked when a business page opens (biz_get / biz_home), so "Switch to business account" just works for them.
    if (action === "biz_get" || action === "biz_home") {
      const own = await rawEmp(uid);
      // only owners can need it, so skip the Clerk lookup for every ordinary verified employer
      const maybe = !own || own.status !== "verified" || own.domain === OWNER_DOMAIN || memberOf(own);
      if (maybe && own?.reviewed_by !== "removed" && (await isAdmin(uid, deps).catch(() => false))) await ensureOwners(uid, deps);
    }
    if (action === "biz_get") { const { row, own } = await rowKey(uid);
      return ok({ ...bizView(row), owner: row?.reviewed_by === "owner access" || !!memberOf(own) || undefined, you: memberOf(own) ? youOf(own) : undefined }); }

    // Nov 30 (owner): an account the owners rejected or removed can't change anything (and can't confirm its email again)
    if (["biz_save", "biz_posts", "biz_email_start", "biz_email_confirm", "biz_fairs"].includes(action) && isBlocked(await loadEmp(uid)))
      return no("This business account isn't active. Your personal account still works. Questions? Email support@beatthepile.com.", 403);

    if (action === "biz_save") {
      let row = await loadEmp(uid);
      const restart = row?.reviewed_by === "deleted";
      if (restart) row = { ...row, status: "new", reviewed_by: null, review_note: null };   // setting up again after deleting it
      // Nov 23: "How did you hear about us?" is set once (first answer wins) and kept OUT of cleanBizProfile, because
      // publicCompany spreads that object onto the public page. Stored raw on the row; owners see counts only (admin_heard).
      const heard = row?.profile?.heard || cleanHeard(body.heard, "business");
      const recap = row?.profile?.recap && typeof row.profile.recap === "object" ? row.profile.recap : null;   // Dec 5: Monday recap setting (lib/bizmail.js), raw like heard
      const scorecard = row?.profile?.scorecard && typeof row.profile.scorecard === "object" ? row.profile.scorecard : null;   // Dec 6: booth scorecard (lib/scorecard.js), raw, only changes through scorecard_save
      // Dec 9: who invited this company (an invite link /business/claim/?from=<handle>), set once, raw like heard, never public
      const invitedBy = row?.profile?.invitedBy || cleanInvited(body.invited);
      const interviews = Array.isArray(row?.profile?.interviews) ? row.profile.interviews : null;   // Dec 9: interview invites (lib/interviews.js), raw, only change through iv_* actions
      const profile = { ...cleanBizProfile({ ...(body.profile || {}), posts: row?.profile?.posts }), ...(heard ? { heard } : {}), ...(recap ? { recap } : {}), ...(scorecard ? { scorecard } : {}), ...(invitedBy ? { invitedBy } : {}), ...(interviews ? { interviews } : {}) };   // posts only change through biz_posts
      if (!profile.company) return no("Add your company's name.");
      if (row?.status === "verified" && row.profile?.company && normName(row.profile.company) !== normName(profile.company))
        return no("Your company is verified under its current name. To change it, use Report a problem and we'll re-check it.");
      const slug = row?.slug || await freeSlug(uid, profile.company);
      // Nov 15: changing the website (its domain) or company ↔ recruiter after approval sends it back to review
      const was = cleanBizProfile(row?.profile);
      const moved = row?.status === "verified" && row?.reviewed_by !== "owner access" && (baseDomain(hostOf(was.website)) !== baseDomain(hostOf(profile.website)) || (was.kind || "company") !== (profile.kind || "company"));
      const status = moved ? "pending" : row?.status === "verified" || row?.status === "rejected" ? row.status
        : row?.email_verified_at && (!baseDomain(hostOf(profile.website)) || baseDomain(hostOf(profile.website)) === row.domain) ? "pending" : "new";
      const company_id = await companyIdFor(profile.company);
      const saved = await upsertEmp(uid, { profile, slug, status, company_id, ...(restart ? { reviewed_by: null, review_note: null } : {}) });
      // Dec 10 (Adam): the owners hear about every new company page / recruiter (first save with a company name only)
      if ((!row?.profile?.company || restart) && row?.domain !== OWNER_DOMAIN && deps.notifySignup) await deps.notifySignup(profile.kind === "recruiter" ? "recruiter" : "company", async () => {
        const u = deps.clerkUser ? await Promise.resolve().then(() => deps.clerkUser(uid)).catch(() => null) : null;
        const em = (u?.email_addresses || []).find((e) => e.id === u?.primary_email_address_id) || (u?.email_addresses || [])[0];
        return { name: profile.name || [u?.first_name, u?.last_name].filter(Boolean).join(" "), company: profile.company, title: profile.title,
          website: profile.website, email: row?.work_email || em?.email_address || "", heard: heard ? [heardLabel("business", heard.src), heard.detail].filter(Boolean).join(": ") : "",
          ref: invitedBy?.from || "", total: await db.countAsAdmin("employers?profile=not.is.null").catch(() => undefined) };
      }).catch(() => {});
      return ok(bizView(saved));
    }

    if (action === "biz_posts") {     // Nov 19: post / edit / pause / close your own jobs (the whole list is sent back)
      const row = await loadEmp(uid);
      if (!row || !cleanBizProfile(row.profile).company) return no("Set up your company first.");
      if (!(await deps.rateOk(`biz-posts:${uid}`, 3600, 120))) return no("That's a lot of changes. Try again in a bit.", 429);
      const before = new Map(cleanPosts(row.profile?.posts).map((j) => [j.id, j]));
      const now = new Date().toISOString();
      const same = (x, y) => { const k = (j) => JSON.stringify({ ...j, posted: 0, updated: 0 }); return k(x) === k(y); };
      const posts = cleanPosts((Array.isArray(body.posts) ? body.posts : []).map((j) => {
        const b = j && before.get(j.id); if (!b) return { ...j, id: null, posted: now, updated: now };
        const c = cleanPosts([{ ...j, id: b.id, posted: b.posted, updated: b.updated }])[0];
        return c && !same(c, b) ? { ...c, updated: now } : b; }));
      return ok(bizView(await upsertEmp(uid, { profile: { ...row.profile, posts } })));
    }
    if (action === "biz_email_start") {
      const email = String(body.email || "").trim().toLowerCase();
      const bad = workEmailProblem(email); if (bad) return no(bad);
      if (!process.env.RESEND_API_KEY) return no("Email checks aren't switched on yet. Try again soon.", 503);
      if (!(await deps.rateOk(`biz-code:${uid}`, 3600, 5))) return no("That's a lot of codes. Wait a bit and try again.", 429);
      if ((await (deps.hasMail || hasMail)(email.split("@")[1])) === false) return no("That email domain doesn't receive mail. Use your work email.");
      const code = String(crypto.randomInt(0, 1e6)).padStart(6, "0");
      await upsertEmp(uid, { work_email: email, email_code_hash: codeHash(uid, code), email_code_expires: new Date(Date.now() + 15 * 6e4).toISOString(), email_tries: 0 });
      await deps.sendEmail(email, {
        subject: `${code} is your Beat the Pile code`, transactional: true,
        text: `Your code is ${code}. Enter it on Beat the Pile to confirm this is your work email. It expires in 15 minutes.\n\nDidn't ask for this? Ignore this email.`,
        html: `<p style="font:16px/1.5 -apple-system,Segoe UI,sans-serif;color:#060A2C">Your code is</p><p style="font:700 32px/1 -apple-system,Segoe UI,sans-serif;letter-spacing:4px;color:#060A2C">${code}</p><p style="font:14px/1.5 -apple-system,Segoe UI,sans-serif;color:#55627A">Enter it on Beat the Pile to confirm this is your work email. It expires in 15 minutes. Didn't ask for this? Ignore this email.</p>` });
      return ok({ sent: true, to: email });
    }

    if (action === "biz_email_confirm") {
      const row = await loadEmp(uid);
      const code = String(body.code || "").replace(/\D/g, "");
      if (!row?.email_code_hash || !row.email_code_expires) return no("Ask for a code first.");
      if (Date.parse(row.email_code_expires) < Date.now()) return no("That code expired. Send a new one.");
      if ((row.email_tries || 0) >= 5) return no("Too many tries. Send a new code.");
      if (codeHash(uid, code) !== row.email_code_hash) { await upsertEmp(uid, { email_tries: (row.email_tries || 0) + 1 }); return no("That code isn't right. Check the email and try again."); }
      const gone = (await db.selectAsAdmin(`employers?select=clerk_user_id&reviewed_by=eq.removed&work_email=eq.${enc(row.work_email)}&limit=1`).catch(() => []))[0];
      if (gone && gone.clerk_user_id !== uid) return no("A business account with this work email was removed by Beat the Pile. Questions? Email support@beatthepile.com.", 403);
      const domain = baseDomain(String(row.work_email).split("@")[1]);
      if (cleanBizProfile(row.profile).kind !== "recruiter") { const other = await companyAtDomain(domain, uid);
        if (other) return no(`${cleanBizProfile(other.profile).company || "Your company"} already has a company page at ${domain}. Set yourself up as a recruiter there instead, or use Report a problem if that page isn't really theirs.`, 409); }
      // the domain the code proved must be the domain of the website they gave (else it stays "new" until it matches)
      const site = baseDomain(hostOf(cleanBizProfile(row.profile).website));
      // Dec 10 (security): a verified account that proves a DIFFERENT email domain goes back to review. The domain decides
      // whose team (lead list, scorecards, ATS) a sign-in joins (teamOf in lib/leads.js), so it must never change without an owner's check.
      const moved = row.status === "verified" && row.domain && row.domain !== domain;
      const status = row.status === "verified" && !moved ? "verified" : row.profile?.company && (!site || site === domain) ? "pending" : "new";
      // Dec 12 (security directive §4): the button above this names Terms section 7 (employer rules), the guidelines and Privacy:
      // keep proof of the version and time (Clerk private metadata, lib/legal.js). A Clerk hiccup must not undo a proven email.
      if (deps.recordLegal) await deps.recordLegal(uid, "verify_work_email").catch((e) => console.warn("[legal] employer record failed", e?.message));
      return ok(bizView(await upsertEmp(uid, { email_verified_at: new Date().toISOString(), domain, email_code_hash: null, email_code_expires: null, email_tries: 0, status })));
    }

    if (action === "biz_fairs") {
      const fairs = body.none === true ? [] : [...new Set((Array.isArray(body.fairs) ? body.fairs : []).map(String).filter((x) => /^[a-z0-9-]{3,80}$/.test(x)))].slice(0, 30);
      // Dec 2 (owner): "allow companies to say they won't be at any career fairs": {none:true} clears the list and says so; ticking a fair undoes it
      const row = await loadEmp(uid), prof = { ...((row && row.profile) || {}) }, noFairs = body.none === true || (body.none !== false && !fairs.length && prof.noFairs === true);
      if (noFairs) prof.noFairs = true; else delete prof.noFairs;
      return ok(bizView(await upsertEmp(uid, row && row.profile ? { fairs, profile: prof } : { fairs })));
    }

    if (action === "biz_fair_counts") {      // how many students said they're going to each fair (counts only — no names)
      const rows = await db.selectAllAsAdmin("user_jobs?select=orbit_fair&orbit_fair_on=eq.true&order=clerk_user_id.asc").catch(() => []);
      const counts = {}; for (const r of rows) if (r.orbit_fair) counts[r.orbit_fair] = (counts[r.orbit_fair] || 0) + 1;
      const going = await db.selectAllAsAdmin("employers?select=fairs&status=eq.verified&order=clerk_user_id.asc").catch(() => []);
      const cos = {}; for (const r of going) for (const f of Array.isArray(r.fairs) ? r.fairs : []) cos[f] = (cos[f] || 0) + 1;
      return ok({ students: counts, companies: cos, mine: bizView(await loadEmp(uid)).fairs });
    }
    if (action === "biz_home") return ok(await bizHome(uid));
    if (action === "biz_orbit") return ok(await bizOrbit(uid));

    // Nov 16: owners can delete a business account (company page or recruiter) from /business/admin/. Someone else's row is
    // removed for good (they can set up again); your OWN is kept as an empty "deleted" marker so owner access doesn't recreate it.
    if (action === "biz_admin_delete") {
      if (!(await isAdmin(uid, deps))) return no("Owners only", 403);
      if (body.confirm !== "DELETE") return no("Confirm by typing DELETE");
      const rows = await db.selectAllAsAdmin("employers?select=clerk_user_id,profile,slug,status,domain,reviewed_by&order=clerk_user_id.asc");   // employers has no id column (selectAll would order by id)
      const hit = rows.find((r) => keyHash(r.clerk_user_id) === String(body.key || ""));
      if (!hit) return no("Not found", 404);
      if (isOwnerPage(hit) || memberOf(hit)) return no("That's the Beat the Pile account you both share, so it can't be deleted here. Edit it from Company page.");
      if (body.undo) {     // Restore: lift the block so they can set up again from scratch
        if (hit.reviewed_by !== "removed") return no("That account isn't removed.");
        await db.deleteRows(`employers?clerk_user_id=eq.${enc(hit.clerk_user_id)}`);
        return ok({ ok: true, restored: true });
      }
      // Nov 30 (owner): "if we don't want them on it, they shouldn't be able to get on it". Removing keeps an empty marker
      // (status rejected, reviewed_by "removed", work email kept) so they're locked out and can't set the same account up again.
      const own = hit.clerk_user_id === uid;
      await db.update(`employers?clerk_user_id=eq.${enc(hit.clerk_user_id)}`, { status: "rejected", reviewed_by: own ? "deleted" : "removed",
        review_note: own ? "Deleted by you on /business/admin/" : "Removed by Beat the Pile.", profile: {}, slug: null, company_id: null, domain: null, fairs: [],
        email_code_hash: null, email_code_expires: null, ...(own ? { work_email: null, email_verified_at: null } : {}), updated_at: new Date().toISOString() });
      return ok({ ok: true, deleted: true });
    }
    if (action === "biz_admin_list" || action === "biz_admin_review") {
      if (!(await isAdmin(uid, deps))) return no("Owners only", 403);
      if (action === "biz_admin_list") {
        await ensureOwners(uid, deps, { create: false }).catch(() => {});     // folds a second Beat the Pile page into the shared one before listing
        const rows = await db.selectAllAsAdmin("employers?select=clerk_user_id,slug,profile,domain,status,work_email,email_verified_at,review_note,reviewed_by,created_at,updated_at&order=updated_at.desc");
        const list = rows.filter((r) => r.reviewed_by !== "deleted" && !memberOf(r)).map((r) => {
          const p = cleanBizProfile(r.profile), site = baseDomain(hostOf(p.website));
          const others = rows.filter((x) => x.clerk_user_id !== r.clerk_user_id && x.domain && x.domain === r.domain && ["pending", "verified"].includes(x.status) && cleanBizProfile(x.profile).kind !== "recruiter");
          return { key: keyHash(r.clerk_user_id), slug: r.slug, status: r.reviewed_by === "removed" ? "removed" : r.status, shared: isOwnerPage(r) || undefined, company: p.company, website: p.website,
            name: p.name, title: p.title, kind: p.kind || "company", workEmail: r.work_email, emailVerified: !!r.email_verified_at, domain: r.domain,
            domainMatchesWebsite: !!(r.domain && site && r.domain === site), schoolDomain: !!(r.domain && SCHOOL_DOMAINS().has(r.domain)),
            sameDomainPage: others.map((x) => cleanBizProfile(x.profile).company).filter(Boolean)[0] || null,
            reviewNote: r.review_note, reviewedBy: r.reviewed_by === "owner access" ? "owner access" : r.reviewed_by ? "owner" : null, created: r.created_at, updated: r.updated_at };
        });
        // real mail domain (MX) for the ones waiting, in parallel
        await Promise.all(list.filter((x) => x.status === "pending" && x.domain).map(async (x) => { x.mail = await hasMail(x.domain); }));
        return ok({ employers: list });
      }
      const rows = await db.selectAllAsAdmin("employers?select=clerk_user_id,profile,status,domain,reviewed_by&order=clerk_user_id.asc");
      const hit = rows.find((r) => keyHash(r.clerk_user_id) === String(body.key || ""));
      if (!hit) return no("Not found", 404);
      if (isOwnerPage(hit) || memberOf(hit)) return no("That's the Beat the Pile account you both share. It stays verified.");
      if (hit.reviewed_by === "removed") return no("That account was removed. Restore it first, then they can set up again.");
      const status = ["verified", "rejected", "pending"].includes(body.status) ? body.status : null; if (!status) return no("Pick verified, rejected or pending");
      if (status === "verified") {     // Nov 15: hard rules, not just hints
        const r = (await db.selectAsAdmin(`employers?select=clerk_user_id,profile,domain,email_verified_at&clerk_user_id=eq.${enc(hit.clerk_user_id)}&limit=1`))[0];
        const p = cleanBizProfile(r?.profile), site = baseDomain(hostOf(p.website));
        const override = /^override:\s*\S.{14,}/i.test(String(body.note || ""));
        if (!r?.email_verified_at || !r.domain) return no("Their work email isn't confirmed yet.");
        // a recruiter may leave the website blank when their company already has a VERIFIED page at the same email domain
        const coPage = p.kind === "recruiter" ? (await db.selectAsAdmin(`employers?select=clerk_user_id,profile,status&domain=eq.${enc(r.domain)}&status=eq.verified&limit=50`).catch(() => []))
          .find((x) => x.clerk_user_id !== hit.clerk_user_id && cleanBizProfile(x.profile).kind !== "recruiter") : null;
        if ((!site || site !== r.domain) && !coPage && !override) return no(`Their email domain (${r.domain}) doesn't match their website (${site || "none given"}). To approve anyway, write a note starting with "Override:" that says how you checked.`);
        if (SCHOOL_DOMAINS().has(r.domain) && !override) return no(`${r.domain} is a school's domain, and students have those emails too. Approve only with a note starting with "Override:" saying how you checked.`);
        if (p.kind !== "recruiter") { const other = await companyAtDomain(r.domain, hit.clerk_user_id); if (other && other.status === "verified") return no(`${cleanBizProfile(other.profile).company} already has a verified company page at ${r.domain}. This person should be a recruiter there.`); }
        if ((await hasMail(r.domain)) === false) return no(`${r.domain} doesn't receive email, so it can't be a real work address.`);
      }
      await db.update(`employers?clerk_user_id=eq.${enc(hit.clerk_user_id)}`, { status, review_note: t(body.note, 300) || null, reviewed_by: uid, updated_at: new Date().toISOString() });
      return ok({ ok: true, status });
    }
    return no("Unknown action");
  } catch (e) {
    if (e instanceof NotReady) return no(e.message, 503);
    throw e;
  }
}

const keyHash = (id) => crypto.createHash("sha1").update(id).digest("hex").slice(0, 16);
const blank = (v) => v == null || v === "" || (Array.isArray(v) && !v.length);
/** What a co-owner sees as "you" (their own name, not the page contact's). */
function youOf(own) { const p = cleanBizProfile(own?.profile); return { name: p.name || "", title: p.title || "" }; }

/** Nov 30: one Beat the Pile business account for both founders. Called when an owner opens a business page or the admin list.
 *  · no shared page yet → this owner's row becomes it (ownerAccess)
 *  · more than one Beat the Pile page (each founder got one before) → the newer ones fold into the oldest: missing details,
 *    job posts and fairs move over, then they become co-owner links
 *  · this owner has no row, an unfinished one, or a link to a page that's gone → a co-owner link to the shared page
 *  A founder who deleted their own business account ("deleted") joins the shared page but never makes a new one. */
async function ensureOwners(uid, deps, { create = true } = {}) {
  const mine = await rawEmp(uid);
  if (mine?.reviewed_by === "removed") return;
  const deleted = mine?.reviewed_by === "deleted";   // a founder who deleted their own page: joins the shared one if it exists, never makes a new one
  if (mine && mine.status === "verified" && !memberOf(mine) && mine.domain && mine.domain !== OWNER_DOMAIN) return;   // an owner's own real company stays as it is
  const pages = (await db.selectAsAdmin(`employers?select=*&domain=eq.${OWNER_DOMAIN}&status=eq.verified&order=created_at.asc&limit=50`).catch(() => [])).filter(isOwnerPage);
  let canon = pages[0] || null;
  if (!canon) { if (create && !deleted) await ownerAccess(uid, memberOf(mine) || isBlocked(mine) ? null : mine, deps); return; }
  for (const d of pages.slice(1)) canon = await foldInto(canon, d, deps);
  if (!create) return;   // the admin list only folds duplicates, it never makes an account
  if (canon.clerk_user_id === uid || pages.some((p) => p.clerk_user_id === uid) || memberOf(mine) === canon.clerk_user_id) return;
  await makeMember(uid, canon, mine, deps);
}
async function foldInto(canon, d, deps) {
  const cp = { ...(canon.profile || {}) }, dp = cleanBizProfile(d.profile);
  for (const [k, v] of Object.entries(dp)) if (!["posts", "kind", "name", "title", "photo", "bio", "hiring"].includes(k) && blank(cp[k]) && !blank(v)) cp[k] = v;
  const ch = cleanBizProfile(canon.profile).hiring; if (!ch.types.length && !ch.majors.length && (dp.hiring.types.length || dp.hiring.majors.length)) cp.hiring = dp.hiring;
  const have = new Set(cleanPosts(cp.posts).map((j) => j.id));
  cp.posts = cleanPosts([...cleanPosts(cp.posts), ...dp.posts.filter((j) => !have.has(j.id))]);
  const fairs = [...new Set([...(Array.isArray(canon.fairs) ? canon.fairs : []), ...(Array.isArray(d.fairs) ? d.fairs : [])])].slice(0, 30);
  await db.update(`employers?clerk_user_id=eq.${enc(canon.clerk_user_id)}`, { profile: cp, fairs, updated_at: new Date().toISOString() });
  await makeMember(d.clerk_user_id, canon, d, deps);
  return { ...canon, profile: cp, fairs };
}
async function makeMember(uid, canon, row, deps) {
  const u = deps?.clerkUser ? await deps.clerkUser(uid).catch(() => null) : null;
  const p = cleanBizProfile(row?.profile);
  const name = (p.name && p.name !== cleanBizProfile(canon.profile).name ? p.name : "") || [u?.first_name, u?.last_name].filter(Boolean).join(" ") || p.name;
  await db.upsert("employers", [{ clerk_user_id: uid, status: "verified", reviewed_by: `member:${canon.clerk_user_id}`, review_note: null, slug: null, company_id: null, fairs: [],
    domain: OWNER_DOMAIN, profile: { kind: "recruiter", company: cleanBizProfile(canon.profile).company || "Beat the Pile", name, title: "Co-founder", ...(p.photo ? { photo: p.photo } : {}) },
    updated_at: new Date().toISOString() }], "clerk_user_id");
}

/** Owner access (Nov 9): a verified business account for an owner, under "Beat the Pile" unless they already set one up. */
async function ownerAccess(uid, row, deps) {
  const u = deps?.clerkUser ? await deps.clerkUser(uid).catch(() => null) : null;
  const email = (u?.email_addresses || []).find((e) => e.verification?.status === "verified")?.email_address || null;
  const name = [u?.first_name, u?.last_name].filter(Boolean).join(" ");
  const prof = cleanBizProfile(row?.profile);
  return upsertEmp(uid, {
    status: "verified", reviewed_by: "owner access", review_note: null,
    slug: row?.slug || await freeSlug(uid, prof.company || "Beat the Pile"),
    profile: prof.company ? { ...prof, ...(row?.profile?.heard ? { heard: row.profile.heard } : {}) } : { ...prof, company: "Beat the Pile", website: "https://www.beatthepile.com", industry: "Career services", name, title: "Founder",
      tagline: "Internships and new-grad jobs for every major, straight from company job boards", hiring: { ...prof.hiring, types: ["intern"] } },
    domain: row?.domain || "beatthepile.com", work_email: row?.work_email || email, email_verified_at: row?.email_verified_at || new Date().toISOString(),
  });
}
export async function isAdmin(uid, deps) {
  const u = deps?.clerkUser ? await deps.clerkUser(uid) : null;
  return !!ownerOf(u);   // Dec 12: verified owner email (+ two-step sign-in when OWNER_MFA=on), lib/admins.js
}

// ── what employers see about students: ONLY public + "Let employers find me" ──
const openRows = () => db.selectAllAsAdmin("user_jobs?select=clerk_user_id,handle,profile,profile_public,starred,orbit_fair,orbit_fair_on&profile_public=eq.true&order=handle.asc")
  .then((rows) => rows.filter((r) => r.handle && r.profile && r.profile.openToEmployers === true && !r.profile.staff));
const sameOrg = (org, company) => { const a = normName(org), b = normName(company); return !!a && !!b && a.length >= 2 && a === b; };

/** Business home dashboard numbers — all live counts. */
export async function bizHome(uid) {
  const row = await loadEmp(uid), p = cleanBizProfile(row?.profile);
  const open = await openRows();
  const fk = row ? [row.company_id, row.slug && "co-" + row.slug].filter(Boolean) : [];   // Nov 15: pages with no job board are followed as "co-<slug>"
  const follows = (r) => fk.some((k) => (r.starred || []).includes(k));
  const following = fk.length ? open.filter(follows).length : 0;
  const alumni = p.company ? open.filter((r) => (r.profile.experience || []).some((e) => sameOrg(e.org, p.company))).length : 0;
  const majors = {}; for (const r of open) { const m = String(r.profile.major || "").trim(); if (m) majors[m] = (majors[m] || 0) + 1; }
  const [unread, team, jobs] = await Promise.all([
    db.countAsAdmin(`orbit_messages?recipient=eq.${enc(uid)}&read_at=is.null`).catch(() => 0),
    row?.domain ? db.selectAsAdmin(`employers?select=clerk_user_id&domain=eq.${enc(row.domain)}&status=eq.verified&limit=200`).then((x) => x.filter((r) => r.clerk_user_id !== uid).length).catch(() => 0) : 0,
    row?.company_id ? db.count(`listings?company_id=eq.${enc(row.company_id)}&closed_at=is.null&or=(link_ok.is.null,link_ok.eq.true)`).catch(() => 0) : 0,
  ]);
  const own = await rawEmp(uid).catch(() => null);
  // Dec 2: "N students have you on their plan" for your next fairs (lib/leads.js boothPlans; counts only)
  let plans = [];
  if (row && row.status === "verified" && fk.length) {
    try { const L = await import("./leads.js"); plans = L.boothPlans(await L.allStudentRows(), fk, row.fairs, 3); } catch { plans = []; }
  }
  return { ...bizView(row), you: memberOf(own) ? youOf(own) : undefined, plans, stats: { openStudents: open.length, following, alumni, unread, team, liveJobs: jobs,
    topMajors: Object.entries(majors).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([major, n]) => ({ major, n })) } };
}

/** Business Orbit: your team · students following your company · former interns · your orbit (connections). */
export async function bizOrbit(uid) {
  const row = await loadEmp(uid), p = cleanBizProfile(row?.profile);
  const { orbitExtras } = await import("./orbitnet.js");
  const open = await openRows();
  const x = await orbitExtras(uid, null, []);
  const ln = (r) => ({ link: x.states.get(r.clerk_user_id) || "none" });
  const fk2 = row ? [row.company_id, row.slug && "co-" + row.slug].filter(Boolean) : [];
  const interested = fk2.length ? open.filter((r) => fk2.some((k) => (r.starred || []).includes(k))).slice(0, 40).map((r) => card(r, ln(r))) : [];
  const alumni = p.company ? open.filter((r) => (r.profile.experience || []).some((e) => sameOrg(e.org, p.company))).slice(0, 40)
    .map((r) => { const e = r.profile.experience.find((z) => sameOrg(z.org, p.company)); return card(r, { ...ln(r), role: e?.title || "", when: e?.when || "", at: p.company }); }) : [];
  // fair overlap: opted-in students going to a fair you're attending (counts only per fair + their cards when they also let employers find them)
  const fairs = Array.isArray(row?.fairs) ? row.fairs : [];
  const atFairs = fairs.length ? open.filter((r) => r.orbit_fair_on === true && fairs.includes(r.orbit_fair)).slice(0, 40).map((r) => card(r, { ...ln(r), fair: r.orbit_fair })) : [];
  let team = [];
  if (row?.domain) {
    const mates = await db.selectAsAdmin(`employers?select=clerk_user_id,profile&domain=eq.${enc(row.domain)}&status=eq.verified&limit=100`).catch(() => []);
    const { peerKey } = await import("./orbitnet.js");
    team = mates.filter((m) => m.clerk_user_id !== uid).map((m) => { const q = cleanBizProfile(m.profile);
      return { handle: null, key: peerKey(m.clerk_user_id), name: q.name || (q.kind === "company" ? q.company : "Recruiter"), headline: [q.title, q.company].filter(Boolean).join(" · "), photo: q.photo || null, link: x.states.get(m.clerk_user_id) || "none", employer: true }; });
  }
  const own = await rawEmp(uid).catch(() => null), you = memberOf(own) ? cleanBizProfile(own.profile) : null;
  return { me: { company: p.company, name: you ? you.name : p.name, title: you ? you.title : p.title, status: row?.status || "none", logo: p.logo, photo: you ? you.photo : p.photo, kind: p.kind, slug: row?.slug || null },
    team, interested, alumni, atFairs, connections: x.connections, requests: x.requests, unread: x.unread };
}

/** Public company page (verified companies only). */
export async function publicCompany(slug) {
  slug = slugify(slug); if (!slug) return null;
  let row; try { row = (await db.selectAsAdmin(`employers?select=clerk_user_id,slug,profile,domain,company_id,status,fairs&slug=eq.${enc(slug)}&limit=1`))[0]; } catch { return null; }
  if (!row || row.status !== "verified") return null;
  const p = cleanBizProfile(row.profile);
  const [mates, jobs, open, rsvpRows] = await Promise.all([
    row.domain ? db.selectAsAdmin(`employers?select=clerk_user_id,profile,slug,company_id&domain=eq.${enc(row.domain)}&status=eq.verified&limit=50`).catch(() => []) : [],
    row.company_id ? db.selectAsAdmin(`listings?select=id,title,location,url,first_seen,field&company_id=eq.${enc(row.company_id)}&closed_at=is.null&or=(link_ok.is.null,link_ok.eq.true)&order=first_seen.desc&limit=60`).catch(() => []) : [],
    openRows().catch(() => []),
    // Nov 30: how many students RSVP'd to each info session (counts only; lib/leads.js event_rsvp)
    db.selectAsAdmin(`fair_leads?select=fair_id&employer_key=eq.${enc(row.clerk_user_id)}&via=eq.rsvp&fair_id=like.ev-*&limit=5000`).catch(() => []),
  ]);
  const rsvps = {}; for (const r of rsvpRows) { const k = String(r.fair_id).slice(3); rsvps[k] = (rsvps[k] || 0) + 1; }
  const alumni = open.filter((r) => (r.profile.experience || []).some((e) => sameOrg(e.org, p.company))).slice(0, 24)
    .map((r) => { const e = r.profile.experience.find((z) => sameOrg(z.org, p.company)); return card(r, { role: e?.title || "", when: e?.when || "" }); });
  const { name, title, photo, bio, kind, ...company } = p;
  company.posts = row.status === "verified" ? openPosts(p.posts) : [];
  const { peerKey } = await import("./orbitnet.js");
  const all = mates.length ? mates : [{ clerk_user_id: row.clerk_user_id, profile: row.profile, slug: row.slug }];
  // the company's own page (a "company" account at the same verified domain), if there is one
  const home = all.map((m) => ({ m, q: cleanBizProfile(m.profile) })).find(({ q }) => q.kind === "company") || null;
  const team = all.map((m) => ({ m, q: cleanBizProfile(m.profile) })).filter(({ q }) => q.kind === "recruiter" || q.name)
    .map(({ m, q }) => ({ name: q.name || "Recruiter", title: q.title || "", photo: q.photo, slug: q.kind === "recruiter" ? m.slug || null : null, key: peerKey(m.clerk_user_id) }));
  // what a student stores to follow this page: the company's job-board id, else "co-<slug>" (a recruiter page follows its company page)
  const fRow = kind === "recruiter" && home ? home.m : row;
  const followKey = fRow.company_id || "co-" + fRow.slug;
  const base = { followKey, slug: row.slug, kind, domain: row.domain || null, companyId: row.company_id || null, ownerKey: peerKey(row.clerk_user_id), team,
    jobs, alumni, fairs: Array.isArray(row.fairs) ? row.fairs : [], rsvps };
  if (kind === "recruiter") {
    const hc = home ? cleanBizProfile(home.m.profile) : null;
    const { kind: _k, photo: _p, bio: _b, name: _n, title: _t, ...co } = hc || {};
    return { ...base, person: { name, title, photo, bio }, company: hc ? { ...company, ...co, logo: co.logo || company.logo, posts: openPosts(hc.posts) } : company,
      companySlug: home && home.m.slug !== row.slug ? home.m.slug : null };
  }
  return { ...base, company };
}

/** Names for employer peers in Orbit/inbox (students see "Jane Smith · Recruiter at Boeing"). */
export async function employerCards(uids) {
  const ids = [...new Set(uids)].filter((x) => /^[A-Za-z0-9_]{3,80}$/.test(x));
  if (!ids.length) return new Map();
  const rows = await db.selectAsAdmin(`employers?select=clerk_user_id,profile,slug,status&clerk_user_id=in.(${ids.map((x) => `"${x}"`).join(",")})&limit=200`).catch(() => []);
  return new Map(rows.map((r) => { const p = cleanBizProfile(r.profile);
    return [r.clerk_user_id, { name: p.name || p.company || "Employer", headline: [p.title, p.company].filter(Boolean).join(" at ") || "Employer",
      photo: p.photo || p.logo, company: p.company, companySlug: r.status === "verified" ? r.slug : null, kind: p.kind, employer: true, verified: r.status === "verified", hiring: r.status === "verified" }]; }));
}
