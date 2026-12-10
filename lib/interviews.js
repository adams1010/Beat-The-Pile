// lib/interviews.js — next-day interview scheduling from Fair leads (Dec 9 2026, HITT after the VT fair: "the scheduling of
// next-day interviews … took us like three hours right after we were there … calling, confirming … you just open up a
// calendar, find a time, and they just automatically get an email confirming").
//
// A recruiter picks students on /business/leads/, adds open times (blocks of N-minute slots) and sends ONE invite. Each
// student gets a Beat the Pile message + an email with their own link (/book/?t=<lead>-<set>-<sig>), picks a time, and both
// sides get a confirmation. First come, first served: a taken time disappears for everyone else.
//
// Storage (no new table): the invite ("set") lives raw on the creating sign-in's employers row (profile.interviews, kept by
// biz_save like the scorecard; the browser only sees it through setsFor); each invited lead carries fair_leads.marks.iv =
// {set, owner, title, inv, at, booked}. `owner` (a Clerk id) never leaves the server: ivView in lib/leads.js drops it, and
// the student's link is the lead id + set id + an HMAC, nothing else.
import crypto from "node:crypto";
import { db } from "./db.js";
import { cleanBizProfile } from "./employer.js";
import { employerOf, teamOf, inKeys, patchLead } from "./leads.js";

const SITE = "https://www.beatthepile.com";
const enc = encodeURIComponent;
const t = (s, n) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const tLong = (s, n) => String(s ?? "").replace(/[\u0000-\u0009\u000b-\u001f<>]/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);
export const MAX_SLOTS = 80, MAX_LEADS = 60, MAX_SETS = 30, SETS_PER_DAY = 10, LENS = [10, 15, 20, 30, 45, 60, 90];
const HOUR = 36e5, DAY = 864e5;

const secret = () => process.env.INTERVIEW_SECRET || process.env.CLERK_SECRET_KEY || "btp-dev-interviews";
const sig = (lead, set) => crypto.createHmac("sha256", secret()).update(`iv:${lead}:${set}`).digest("base64url").slice(0, 22);
export const tokenFor = (lead, set) => `${lead}-${set}-${sig(lead, set)}`;
export function readToken(tok) {
  const m = String(tok || "").match(/^(\d{1,12})-([a-f0-9]{8})-([A-Za-z0-9_-]{22})$/); if (!m) return null;
  const want = sig(m[1], m[2]);
  return crypto.timingSafeEqual(Buffer.from(want), Buffer.from(m[3])) ? { lead: Number(m[1]), set: m[2] } : null;
}
export const bookUrl = (lead, set) => `${SITE}/book/?t=${tokenFor(lead, set)}`;

const okTz = (tz) => { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; } };
/** "Tue, Feb 9, 10:00 AM EST" in the invite's time zone. */
export const whenText = (iso, tz = "America/New_York") => new Date(iso).toLocaleString("en-US", { timeZone: okTz(tz) ? tz : "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });

/** Clean what the recruiter sent. Slots: future ISO times (≥ 30 min from now, ≤ 120 days), deduped, sorted. */
export function cleanSet(body, now = Date.now()) {
  const len = LENS.includes(Number(body.len)) ? Number(body.len) : 30;
  const slots = [...new Set((Array.isArray(body.slots) ? body.slots : []).slice(0, MAX_SLOTS * 2).map((s) => Date.parse(s)).filter((x) => Number.isFinite(x) && x > now + 30 * 60e3 && x < now + 120 * DAY)
    .map((x) => new Date(Math.round(x / 60e3) * 60e3).toISOString()))].sort().slice(0, MAX_SLOTS);
  return { title: t(body.title, 80), where: t(body.where, 200), len, tz: okTz(body.tz) ? String(body.tz) : "America/New_York", note: tLong(body.note, 600), slots };
}

const ownSets = (row) => Array.isArray(row?.profile?.interviews) ? row.profile.interviews : [];
async function rowsOf(keys) {
  return db.selectAsAdmin(`employers?select=clerk_user_id,profile,slug&clerk_user_id=in.(${keys.map((k) => `"${String(k).replace(/"/g, "")}"`).join(",")})&limit=100`).catch(() => []);
}
/** Taken times in a set: {iso: leadId}, from the leads it was sent to. */
function takenIn(set, leads) {
  const taken = {};
  for (const l of leads) { const iv = l.marks?.iv; if (iv && iv.set === set.id && iv.at && !(iv.at in taken)) taken[iv.at] = l.id; }
  return taken;
}

/** Every invite of this team for the Leads page: times, who booked which (by name), who hasn't picked yet. */
export async function setsFor(team, leadRows) {
  const rows = await rowsOf(team.keys), byId = new Map(leadRows.map((l) => [l.id, l])), out = [];
  for (const r of rows) for (const s of ownSets(r)) {
    const leads = (s.leads || []).map((id) => byId.get(id)).filter(Boolean), taken = takenIn(s, leads);
    out.push({ id: s.id, title: s.title, where: s.where, len: s.len, tz: s.tz, note: s.note || "", at: s.at, closed: !!s.closed, by: team.names.get(s.by) || "",
      slots: s.slots.map((iso) => { const l = taken[iso] ? byId.get(taken[iso]) : null; return { at: iso, lead: l ? l.id : null, name: l ? t(l.shared?.name, 80) : "" }; }),
      waiting: leads.filter((l) => l.marks?.iv?.set === s.id && !l.marks.iv.at).map((l) => ({ id: l.id, name: t(l.shared?.name, 80) })),
      invited: leads.filter((l) => l.marks?.iv?.set === s.id).length });
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

function inviteMail(company, set, name, link) {
  const first = String(name || "").replace(/^@/, "").trim().split(/\s+/)[0] || "there";
  const subject = `${company || "A company you met"} wants to interview you: pick a time`;
  const days = [...new Set(set.slots.map((s) => whenText(s, set.tz).split(",").slice(0, 2).join(",")))].slice(0, 4).join(" · ");
  const html = mailShell(`<h1 style="font-size:20px;margin:10px 0 6px">${escH(subject)}</h1>
<p style="margin:0 0 10px;font-size:15px;line-height:1.5">Hi ${escH(first)}, ${escH(company)} would like to interview you${set.title ? ` (${escH(set.title)})` : ""}. Pick the time that works for you. First come, first served.</p>
<p style="margin:0 0 6px;font-size:14.5px;color:#1A2230"><b>${set.len} minutes</b>${set.where ? ` · ${escH(set.where)}` : ""}<br>Open days: ${escH(days)}</p>
${set.note ? `<p style="margin:10px 0;font-size:14.5px;line-height:1.5;white-space:pre-line;border-left:3px solid #DCE2EC;padding-left:10px">${escH(set.note)}</p>` : ""}
<p style="margin:16px 0 6px"><a href="${link}" style="background:#4A7000;color:#fff;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:999px;display:inline-block">Pick a time</a></p>`,
    `${company} sent this through Beat the Pile because you met at a career fair. Not interested? Just don't pick a time.`);
  const text = `${subject}\n\nHi ${first}, ${company} would like to interview you. ${set.len} minutes${set.where ? ", " + set.where : ""}.\n${set.note ? "\n" + set.note + "\n" : ""}\nPick a time: ${link}\n`;
  return { subject, html, text };
}
function confirmMail(company, set, at, link, who = "student", name = "") {
  const when = whenText(at, set.tz);
  const subject = who === "student" ? `Confirmed: interview with ${company}, ${when}` : who === "cancel" ? `${name} canceled their interview (${when})` : `${name} booked ${when}`;
  const cal = gcal(set, at, company);
  const body = who === "student"
    ? `<h1 style="font-size:20px;margin:10px 0 6px">You're booked</h1><p style="margin:0 0 8px;font-size:15px;line-height:1.5"><b>${escH(when)}</b><br>${set.len} minutes with ${escH(company)}${set.where ? `<br>${escH(set.where)}` : ""}</p>
       <p style="margin:14px 0 6px"><a href="${cal}" style="background:#4A7000;color:#fff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:999px;display:inline-block">Add to Google Calendar</a></p>
       <p style="margin:10px 0 0;font-size:14px">Need a different time? <a href="${link}" style="color:#3A5A00">Change or cancel</a> (Apple and Outlook calendar files are there too).</p>`
    : `<h1 style="font-size:20px;margin:10px 0 6px">${escH(subject)}</h1><p style="margin:0 0 8px;font-size:15px;line-height:1.5">${escH(set.title || "Interview")} · ${set.len} minutes${set.where ? ` · ${escH(set.where)}` : ""}</p>
       <p style="margin:14px 0 6px"><a href="${SITE}/business/leads/#interviews" style="background:#4A7000;color:#fff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:999px;display:inline-block">See every interview</a></p>`;
  const html = mailShell(body, who === "student" ? "You picked this time on Beat the Pile." : "You sent interview times from your Beat the Pile Fair leads.");
  const text = `${subject}\n\n${when}\n${set.len} minutes${set.where ? "\n" + set.where : ""}\n\n${who === "student" ? "Change or cancel: " + link : SITE + "/business/leads/#interviews"}\n`;
  return { subject, html, text };
}
/** Dec 10: the recruiter picked the time: "Your interview with HITT: Tue, Feb 10, 9:30 AM EST", with calendar + change links. */
export function assignedMail(company, set, at, name, link) {
  const first = String(name || "").replace(/^@/, "").trim().split(/\s+/)[0] || "there", when = whenText(at, set.tz);
  const subject = `Your interview with ${company || "the company you met"}: ${when}`;
  const html = mailShell(`<h1 style="font-size:20px;margin:10px 0 6px">You have an interview</h1>
<p style="margin:0 0 10px;font-size:15px;line-height:1.5">Hi ${escH(first)}, ${escH(company)} scheduled your interview${set.title ? ` (${escH(set.title)})` : ""}.</p>
<p style="margin:0 0 6px;font-size:15px;line-height:1.5"><b>${escH(when)}</b><br>${set.len} minutes${set.where ? `<br>${escH(set.where)}` : ""}</p>
${set.note ? `<p style="margin:10px 0;font-size:14.5px;line-height:1.5;white-space:pre-line;border-left:3px solid #DCE2EC;padding-left:10px">${escH(set.note)}</p>` : ""}
<p style="margin:16px 0 6px"><a href="${gcal(set, at, company)}" style="background:#4A7000;color:#fff;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:999px;display:inline-block">Add to Google Calendar</a></p>
<p style="margin:10px 0 0;font-size:14px">Can't make it? <a href="${link}" style="color:#3A5A00">Pick another open time</a> (Apple and Outlook calendar files are there too).</p>`,
    `${company} sent this through Beat the Pile because you met at a career fair.`);
  const text = `${subject}\n\nHi ${first}, ${company} scheduled your interview.\n${when}, ${set.len} minutes${set.where ? "\n" + set.where : ""}\n${set.note ? "\n" + set.note + "\n" : ""}\nCan't make it? Pick another time: ${link}\n`;
  return { subject, html, text };
}
const escH = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const mailShell = (inner, why) => `<!doctype html><body style="margin:0;background:#EEF1F6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#060A2C">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border:1px solid #DCE2EC;border-radius:12px" cellpadding="0" cellspacing="0"><tr><td style="padding:22px 24px">
<div style="font-weight:700;color:#4A7000;font-size:14px">Beat the Pile</div>${inner}</td></tr></table>
<p style="color:#5E6A80;font-size:12px;margin:14px 0 0">${escH(why)}<br>Beat the Pile, a service of CuzzoCore LLC${process.env.MAIL_ADDRESS ? " · " + escH(process.env.MAIL_ADDRESS) : ""}</p>
</td></tr></table></body>`;
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
export const gcal = (set, at, company) => `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${enc(`Interview with ${company}`)}&dates=${stamp(Date.parse(at))}/${stamp(Date.parse(at) + set.len * 60e3)}&details=${enc([set.title, set.note].filter(Boolean).join("\n\n"))}&location=${enc(set.where || "")}`;

const companyOf = (row) => { const p = cleanBizProfile(row?.profile); return p.company || "A company you met"; };
async function mailer(deps) {
  if (deps?.sendEmail) return deps;
  if (!process.env.RESEND_API_KEY) return null;
  const { emailFor, sendEmail } = await import("./remind.js");
  return { emailFor, sendEmail };
}
async function writeIv(lead, iv, extra = {}) {
  // Dec 10: re-read and write with the updated_at check (patchLead), so a booking never erases a recruiter's scorecard or ink
  // saved a moment earlier (and the other way round). Every other part of marks is kept as it is in the database now.
  let marks = null;
  await patchLead(`fair_leads?id=eq.${lead.id}`, (cur) => {
    const old = cur.marks && typeof cur.marks === "object" ? cur.marks : {};
    marks = { ...old, v: 1, pages: old.pages && typeof old.pages === "object" ? old.pages : {} };
    if (iv) marks.iv = iv; else delete marks.iv;
    return { marks, ...extra };
  });
  return marks;
}

/** Employer: iv_create {ids, title, where, len, tz, slots, note} · iv_close {set}. deps: { rateOk, sendEmail?, emailFor? } */
export async function interviewAction(uid, action, body = {}, deps = {}) {
  const no = (error, status = 400) => ({ status, body: { error } });
  const emp = await employerOf(uid); if (emp.error) return { status: emp.status, body: { error: emp.error, pending: emp.pending } };
  const team = await teamOf(emp);
  if (action === "iv_close") {
    for (const r of await rowsOf(team.keys)) {
      const sets = ownSets(r); const s = sets.find((x) => x.id === String(body.set || "")); if (!s) continue;
      s.closed = body.open === true ? undefined : true;
      await db.update(`employers?clerk_user_id=eq.${enc(r.clerk_user_id)}`, { profile: { ...(r.profile || {}), interviews: sets } });
      return { status: 200, body: { ok: true, closed: !!s.closed } };
    }
    return no("That invite is gone.", 404);
  }
  if (action !== "iv_create") return no("Unknown action");
  const set = cleanSet(body);
  if (!set.slots.length) return no("Add at least one time that's still ahead.");
  const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter((x) => Number.isInteger(x) && x > 0))];
  if (!ids.length) return no("Pick who to invite.");
  if (ids.length > MAX_LEADS) return no(`Invite ${MAX_LEADS} or fewer at a time.`);
  const leads = (await db.selectAllAsAdmin(`fair_leads?select=*&${inKeys(team.keys)}&order=id.asc`)).filter((l) => ids.includes(Number(l.id)));
  if (!leads.length) return no("Those students aren't on your list anymore.", 404);
  if (deps.rateOk && !(await deps.rateOk(`iv-set:${emp.row.domain || emp.key}`, 86400, SETS_PER_DAY))) return no(`Your team can send ${SETS_PER_DAY} interview invites a day. Try again tomorrow.`, 429);
  const now = Date.now();
  // students already booked in another invite for a time still ahead keep that booking (say so instead of overwriting it)
  const booked = leads.filter((l) => l.marks?.iv?.at && Date.parse(l.marks.iv.at) > now);
  const go = leads.filter((l) => !booked.includes(l));
  if (!go.length) return no("Everyone you picked already has an interview booked.");
  // Dec 10 (HITT: "assign them times, and they automatically get an email"): body.assign = {leadId: iso} gives each student
  // a time from this invite's slots (one student per time). They can still switch to another open time from their link.
  const A = body.assign && typeof body.assign === "object" ? body.assign : null;
  if (A) {
    const seen = new Set();
    for (const l of go) { const at = String(A[l.id] || ""); if (!set.slots.includes(at)) return no("Give every student one of your open times."); if (seen.has(at)) return no("Two students have the same time."); seen.add(at); }
  }
  const s = { id: crypto.randomBytes(4).toString("hex"), ...set, by: uid, at: new Date(now).toISOString(), leads: go.map((l) => l.id), ...(A ? { assigned: true } : {}) };
  // keep the newest MAX_SETS on this row; drop invites whose last time is over 30 days ago first
  const row = emp.row, sets = [s, ...ownSets(row).filter((x) => Date.parse(x.slots?.[x.slots.length - 1] || 0) > now - 30 * DAY)].slice(0, MAX_SETS);
  await db.update(`employers?clerk_user_id=eq.${enc(row.clerk_user_id)}`, { profile: { ...(row.profile || {}), interviews: sets } });
  const company = companyOf(row), { blocksOf, cleanBody } = await import("./orbitnet.js"), blocked = await blocksOf(uid).catch(() => new Set());
  const m = await mailer(deps);
  let messaged = 0, emailed = 0, skipped = booked.length;
  const msgs = [];
  for (const l of go) {
    const at = A ? String(A[l.id]) : null;
    await writeIv(l, { set: s.id, owner: row.clerk_user_id, title: s.title || "Interview", tz: s.tz, len: s.len, inv: s.at, at, ...(at ? { booked: s.at } : {}) },
      at ? (["new", "contacted"].includes(l.stage || "new") ? { stage: "interview" } : {}) : (l.stage || "new") === "new" ? { stage: "contacted" } : {});
    const link = bookUrl(l.id, s.id), first = String(l.shared?.name || "").split(/\s+/)[0] || "there";
    if (at) {
      if (!blocked.has(l.student_id) && l.student_id !== uid) { msgs.push({ sender: uid, recipient: l.student_id, body: cleanBody(`Hi ${first}, ${company} scheduled your interview${s.title ? ` (${s.title})` : ""} for ${whenText(at, s.tz)}, ${s.len} minutes${s.where ? `, ${s.where}` : ""}. Can't make it? Pick another open time: ${link}`) }); messaged++; }
      if (m) { try { const to = l.shared?.email || await m.emailFor(l.student_id); if (to) { await m.sendEmail(to, assignedMail(company, s, at, l.shared?.name, link)); emailed++; } } catch (e) { console.warn("[iv assign]", e.message); } }
      continue;
    }
    if (!blocked.has(l.student_id) && l.student_id !== uid) { msgs.push({ sender: uid, recipient: l.student_id, body: cleanBody(`Hi ${first}, ${company} would like to interview you${s.title ? ` (${s.title})` : ""}. Pick a time that works: ${link}`) }); messaged++; }
    if (m) { try { const to = l.shared?.email || await m.emailFor(l.student_id); if (to) { await m.sendEmail(to, inviteMail(company, s, l.shared?.name, link)); emailed++; } } catch (e) { console.warn("[iv invite]", e.message); } }
  }
  for (let i = 0; i < msgs.length; i += 100) await db.insert("orbit_messages", msgs.slice(i, i + 100)).catch(() => { messaged = 0; });
  return { status: 200, body: { set: s.id, invited: go.length, ...(A ? { assigned: go.length } : {}), messaged, emailed, skipped, emailOff: !m } };
}

/** The student's side, no sign-in (the link is the key): GET = the invite + open times; POST {at} books, {cancel:true} cancels. */
export async function bookLink(method, tok, body = {}, deps = {}, now = Date.now()) {
  const no = (error, status = 400) => ({ status, body: { error } });
  const k = readToken(tok); if (!k) return no("This link isn't valid.", 404);
  const lead = (await db.selectAsAdmin(`fair_leads?select=*&id=eq.${k.lead}&limit=1`))[0];
  const iv = lead?.marks?.iv;
  if (!lead || !iv || iv.set !== k.set) return no("This invite was replaced or withdrawn. Check your messages for a newer one.", 410);
  const owner = (await db.selectAsAdmin(`employers?select=clerk_user_id,profile,slug,status&clerk_user_id=eq.${enc(iv.owner)}&limit=1`))[0];
  const set = ownSets(owner).find((x) => x.id === k.set);
  if (!set || owner.status !== "verified") return no("This invite was withdrawn.", 410);
  const others = await db.selectAsAdmin(`fair_leads?select=id,marks&id=in.(${(set.leads || []).map(Number).filter(Number.isInteger).join(",") || 0})&limit=100`);
  const taken = takenIn(set, others.filter((o) => o.id !== lead.id));
  const company = companyOf(owner), logo = cleanBizProfile(owner.profile).logo || null;
  const view = () => ({ company, logo, slug: owner.slug || "", title: set.title, where: set.where, len: set.len, tz: set.tz, note: set.note || "", closed: !!set.closed,
    name: String(lead.shared?.name || "").split(/\s+/)[0] || "", mine: iv.at || null, gcal: iv.at ? gcal(set, iv.at, company) : null,
    slots: set.slots.filter((s) => Date.parse(s) > now + HOUR || s === iv.at).map((s) => ({ at: s, open: !taken[s] })) });
  if (method === "GET") return { status: 200, body: view() };
  if (deps.rateOk && !(await deps.rateOk(`iv-book:${k.lead}`, 3600, 20))) return no("Try again in a bit.", 429);
  const m = await mailer(deps), link = bookUrl(lead.id, set.id);
  const tell = async (to, mail) => { if (m && to) try { await m.sendEmail(to, mail); } catch (e) { console.warn("[iv mail]", e.message); } };
  const studentTo = async () => lead.shared?.email || (m ? await m.emailFor(lead.student_id).catch(() => null) : null);
  const name = t(lead.shared?.name, 80) || "A student";
  if (body.cancel === true) {
    if (!iv.at) return { status: 200, body: view() };
    if (Date.parse(iv.at) < now) return no("That interview already happened.");
    const was = iv.at; iv.at = null; delete iv.booked;
    await writeIv(lead, iv);
    if (m) await tell(await m.emailFor(set.by).catch(() => null), confirmMail(company, set, was, link, "cancel", name));
    return { status: 200, body: view() };
  }
  if (set.closed) return no("This invite is closed. Reply to the company in your Beat the Pile messages.", 409);
  const at = String(body.at || "");
  if (!set.slots.includes(at) || Date.parse(at) <= now + HOUR) return no("That time isn't open anymore. Pick another.", 409);
  if (taken[at]) return no("Someone just took that time. Pick another.", 409);
  const prev = iv.at; iv.at = at; iv.booked = new Date(now).toISOString();
  await writeIv(lead, iv, ["new", "contacted"].includes(lead.stage || "new") ? { stage: "interview" } : {});
  // two students tapping the same time at once: the earlier booking (then the lower lead id) keeps it
  const again = await db.selectAsAdmin(`fair_leads?select=id,marks&id=in.(${(set.leads || []).map(Number).filter(Number.isInteger).join(",") || 0})&limit=100`);
  const rival = again.find((o) => o.id !== lead.id && o.marks?.iv?.set === set.id && o.marks.iv.at === at
    && (String(o.marks.iv.booked || "") < iv.booked || (o.marks.iv.booked === iv.booked && o.id < lead.id)));
  if (rival) { iv.at = prev || null; if (!prev) delete iv.booked; await writeIv(lead, iv); return no("Someone just took that time. Pick another.", 409); }
  if (m) {
    await tell(await studentTo(), confirmMail(company, set, at, link, "student"));
    await tell(await m.emailFor(set.by).catch(() => null), confirmMail(company, set, at, link, "recruiter", name));
  }
  return { status: 200, body: { ...view(), mine: at, gcal: gcal(set, at, company), booked: true } };
}
