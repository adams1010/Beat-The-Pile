// Booth QR + lead list + after-fair report (Nov 30 2026, owner: "build all the necessary features" for employers).
//
// Student side: a company's booth QR opens /co/<slug>?met=<fair id>. The student taps "Share my profile with <Company>"
// (their choice, one tap; email and resume link only when they tick them) → one fair_leads row per page + student + fair.
// They can take it back (lead_unshare) and "Delete all my data" removes every row.
// Employer side (verified pages only): the lead list with CSV, their booth QR per fair, and a report built ONLY from
// real counts: students going, met at the booth, followers, students who saved their roles. Breakdowns by major/school
// only show groups of 3+ students so nobody can be singled out.
import { db } from "./db.js";
import { loadEmp, isAdmin, cleanBizProfile } from "./employer.js";
import { normName } from "./simplify.js";

const enc = encodeURIComponent;
const SITE = "https://www.beatthepile.com";
export const FAIR_RE = /^[a-z0-9-]{3,80}$/;
const txt = (s, n) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
export const MIN_GROUP = 3;

/** What a student shares: only these fields, only email/resume when ticked. */
export function snapshot(row, home, opts = {}) {
  const p = row?.profile || {}, k = home?.profile || {};
  const name = txt(p.name || k.name, 80);
  const contact = p.contact && typeof p.contact === "object" ? p.contact : {};
  const email = opts.email ? txt(contact.email || k.email, 120) : "";
  const resume = opts.resume && row?.resume_path && row?.resume_share === true && row?.resume_token ? `${SITE}/r/${row.resume_token}` : null;
  return {
    name, school: txt(p.school || k.school, 120), major: txt(p.major || k.major, 80),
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
  return row && row.status === "verified" ? row : null;
}

/** Student actions: lead_share {slug, fair, email, resume} · lead_unshare {slug, fair} · lead_status {slug}. */
export async function leadAction(uid, action, body, deps) {
  const ok = (b) => ({ status: 200, body: b }), no = (error, status = 400) => ({ status, body: { error } });
  const page = await pageBySlug(body.slug);
  if (!page) return no("That company page isn't on Beat the Pile.", 404);
  if (page.clerk_user_id === uid) return no("That's your own page.");
  const fair = FAIR_RE.test(String(body.fair || "")) ? String(body.fair) : "";
  const where = `employer_key=eq.${enc(page.clerk_user_id)}&student_id=eq.${enc(uid)}`;
  if (action === "lead_status") {
    const rows = await db.selectAsAdmin(`fair_leads?select=fair_id&${where}&limit=50`).catch(() => []);
    return ok({ fairs: rows.map((r) => r.fair_id) });
  }
  if (action === "lead_unshare") {
    await db.deleteRows(`fair_leads?${where}&fair_id=eq.${enc(fair)}`);
    return ok({ shared: false, fair });
  }
  if (action === "lead_share") {
    if (deps?.rateOk && !(await deps.rateOk(`lead:${uid}`, 3600, 60))) return no("Slow down a little and try again.", 429);
    const row = deps?.loadRow ? await deps.loadRow(uid) : null;
    const home = (await db.selectAsAdmin(`user_home?select=profile&clerk_user_id=eq.${enc(uid)}&limit=1`).catch(() => []))[0] || null;
    const shared = snapshot(row, home, { email: body.email === true, resume: body.resume === true });
    if (!shared.name) return no("Add your name to your profile first, so they know who you are.");
    await db.upsert("fair_leads", [{ employer_key: page.clerk_user_id, student_id: uid, fair_id: fair, shared }], "employer_key,student_id,fair_id");
    return ok({ shared: true, fair, what: shared, company: cleanBizProfile(page.profile).company || "" });
  }
  return no("Unknown action");
}

/** Interest in a company from every student we have: followers + students who saved one of its roles. Counts only. */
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

/** Employer: biz_leads (list + report) · biz_lead_note {id, note}. Verified pages only. */
export async function bizLeadAction(uid, action, body) {
  const ok = (b) => ({ status: 200, body: b }), no = (error, status = 400) => ({ status, body: { error } });
  const row = await loadEmp(uid);
  if (!row || row.status !== "verified") return no("Your page needs to be verified before you can collect leads.", 403);
  const key = row.clerk_user_id;
  if (action === "biz_lead_note") {
    const id = Number(body.id); if (!Number.isInteger(id) || id < 1) return no("Missing lead");
    await db.update(`fair_leads?id=eq.${id}&employer_key=eq.${enc(key)}`, { note: txt(body.note, 300) || null });
    return ok({ ok: true });
  }
  const leads = await db.selectAllAsAdmin(`fair_leads?select=id,fair_id,shared,note,created_at&employer_key=eq.${enc(key)}&order=id.desc`).catch(() => []);
  const students = await studentRows();
  const going = {}; for (const r of students) if (r.orbit_fair_on === true && r.orbit_fair) going[r.orbit_fair] = (going[r.orbit_fair] || 0) + 1;
  const fairs = [...new Set([...(Array.isArray(row.fairs) ? row.fairs : []), ...leads.map((l) => l.fair_id).filter(Boolean)])];
  const met = {}; for (const l of leads) met[l.fair_id] = (met[l.fair_id] || 0) + 1;
  return ok({ slug: row.slug, company: cleanBizProfile(row.profile).company || "",
    leads: leads.map((l) => ({ id: l.id, fair: l.fair_id, at: l.created_at, note: l.note || "", ...l.shared })),
    report: { fairs: fairs.map((f) => ({ fair: f, going: going[f] || 0, met: met[f] || 0 })), metElsewhere: met[""] || 0,
      interest: interestFrom(students, row.company_id, [row.company_id, row.slug && "co-" + row.slug]) } });
}

/** Owners: interest in ANY company we track (claimed or not), for outreach emails. Counts only, groups of 3+. */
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

/** "Delete all my data": every booth share goes too. */
export async function deleteLeads(uid) { await db.deleteRows(`fair_leads?student_id=eq.${enc(uid)}`).catch(() => {}); }
