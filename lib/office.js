// Dec 2 2026: the Advisor Office (/advisors/ → Office). A career office's private back end: employer events, outreach,
// contacts, brainstorm and student experiences, shared by the office (tables in supabase/office.sql).
// Who gets in: verified faculty/staff (profile.staffVerified) of the book's school when the book is "school"-wide, else
// the owner + invited members; owners of Beat the Pile only for their own profile school (same rule as posting).
// Clerk ids never reach the browser: people are shown by name and addressed by an opaque key.
import crypto from "node:crypto";
import { db } from "./db.js";
import { authorOf } from "./picks.js";
import "./officesheets.js";
const O = globalThis.btpOffice;
const SHEETS = Object.keys(O.SHEETS);
const MAX_ROWS = 8000, MAX_IMPORT = 2000, MAX_BOOKS = 12;
const newId = () => crypto.randomBytes(9).toString("hex");
const pkey = (uid) => crypto.createHash("sha256").update("btp-office:" + uid).digest("hex").slice(0, 16);
const nowIso = () => new Date().toISOString();

async function whoAmI(uid, deps) {
  const row = await deps.loadRow(uid), admin = await deps.isAdmin(uid).catch(() => false);
  const who = authorOf(row?.profile || {}, admin);
  return who ? { ...who, name: String(row?.profile?.name || "").slice(0, 80) || "You" } : null;
}
const canOpen = (b, uid, who) => !!who && Number(b.school) === Number(who.school) && (b.visibility === "school" || b.owner === uid || (b.members || []).includes(uid));
async function loadBook(id, uid, who) {
  if (!/^[a-f0-9]{18}$/.test(String(id || ""))) return null;
  const [b] = await db.selectAsAdmin(`adv_books?id=eq.${id}&select=*`).catch(() => []);
  return b && canOpen(b, uid, who) ? b : null;
}
/** Staff at a school on Beat the Pile (for the invite list and for names on rows). */
async function staffAt(school) {
  const rows = await db.selectAllAsAdmin("user_jobs?select=clerk_user_id,handle,name:profile->>name,sv:profile->staffVerified&order=clerk_user_id.asc").catch(() => []);
  return rows.filter((r) => r.sv && Number(r.sv.schoolId) === Number(school)).map((r) => ({ uid: r.clerk_user_id, name: r.name || r.handle || "Staff member", role: r.sv.role || "", handle: r.handle || null }));
}
function bookOut(b, uid, staff) {
  const nm = (id) => (staff.find((s) => s.uid === id) || {}).name || (id === uid ? "You" : "A colleague");
  return { id: b.id, name: b.name, visibility: b.visibility, mine: b.owner === uid, owner: nm(b.owner),
    members: (b.members || []).map((m) => ({ key: pkey(m), name: nm(m) })), created: b.created_at, updated: b.updated_at };
}

export async function officeAction(uid, action, body, deps) {
  const who = await whoAmI(uid, deps);
  if (!who) return { status: 403, body: { error: "The Office opens once you're verified as faculty or staff at your school." } };
  const staff = await staffAt(who.school);

  if (action === "office_books") {   // every book I can open at my school
    const books = (await db.selectAllAsAdmin(`adv_books?school=eq.${who.school}&select=*&order=created_at.asc`)).filter((b) => canOpen(b, uid, who));
    return { status: 200, body: { school: who.label, books: books.map((b) => bookOut(b, uid, staff)),
      colleagues: staff.filter((s) => s.uid !== uid).map((s) => ({ key: pkey(s.uid), name: s.name, role: s.role })) } };
  }
  if (action === "office_book_save") {   // create, rename, change who sees it
    const name = String(body.name || "").replace(/\s+/g, " ").trim().slice(0, 80) || "Career office";
    const visibility = body.visibility === "invite" ? "invite" : "school";
    if (!body.id) {
      const mine = await db.selectAllAsAdmin(`adv_books?owner=eq.${encodeURIComponent(uid)}&select=id`).catch(() => []);
      if (mine.length >= MAX_BOOKS) return { status: 400, body: { error: `You can have ${MAX_BOOKS} workspaces.` } };
      const b = { id: newId(), school: who.school, name, owner: uid, members: [], visibility, created_at: nowIso(), updated_at: nowIso() };
      await db.insert("adv_books", [b]);
      return { status: 200, body: { book: bookOut(b, uid, staff) } };
    }
    const b = await loadBook(body.id, uid, who); if (!b) return { status: 404, body: { error: "That workspace isn't open to you." } };
    const patch = { name, updated_at: nowIso() };
    if (b.owner === uid) patch.visibility = visibility;   // only the creator changes who sees it
    await db.update(`adv_books?id=eq.${b.id}`, patch);
    return { status: 200, body: { book: bookOut({ ...b, ...patch }, uid, staff) } };
  }
  if (action === "office_invite" || action === "office_uninvite") {
    const b = await loadBook(body.book, uid, who); if (!b) return { status: 404, body: { error: "That workspace isn't open to you." } };
    if (b.owner !== uid) return { status: 403, body: { error: "Only the person who made this workspace can change who's in it." } };
    const target = staff.find((s) => pkey(s.uid) === String(body.key || ""));
    const members = new Set(b.members || []);
    if (action === "office_invite") { if (!target) return { status: 404, body: { error: "They need the verified staff badge at your school first." } }; members.add(target.uid); }
    else { const m = [...members].find((x) => pkey(x) === String(body.key || "")); if (m) members.delete(m); }
    await db.update(`adv_books?id=eq.${b.id}`, { members: [...members].slice(0, 60), updated_at: nowIso() });
    return { status: 200, body: { book: bookOut({ ...b, members: [...members] }, uid, staff) } };
  }
  if (action === "office_book_delete") {
    const b = await loadBook(body.book, uid, who); if (!b) return { status: 404, body: { error: "That workspace isn't open to you." } };
    if (b.owner !== uid) return { status: 403, body: { error: "Only the person who made this workspace can delete it." } };
    if (body.confirm !== "DELETE") return { status: 400, body: { error: "Type DELETE to confirm." } };
    await db.deleteRows(`adv_rows?book_id=eq.${b.id}`); await db.deleteRows(`adv_books?id=eq.${b.id}`);
    return { status: 200, body: { ok: true } };
  }

  // rows
  const b = await loadBook(body.book, uid, who);
  if (!b) return { status: 404, body: { error: "That workspace isn't open to you." } };
  const nm = (id) => (staff.find((s) => s.uid === id) || {}).name || (id === uid ? who.name : "A colleague");
  const out = (r) => ({ id: r.id, sheet: r.sheet, data: r.data || {}, created: r.created_at, updated: r.updated_at, by: r.updated_by ? nm(r.updated_by) : "" });

  if (action === "office_rows") {
    const rows = await db.selectAllAsAdmin(`adv_rows?book_id=eq.${b.id}&select=*&order=id.asc`);
    return { status: 200, body: { book: bookOut(b, uid, staff), rows: rows.map(out) } };
  }
  if (action === "office_row_save") {
    const sheet = String(body.sheet || ""); if (!SHEETS.includes(sheet)) return { status: 400, body: { error: "Unknown sheet." } };
    const c = O.cleanRow(sheet, body.data); if (c.error) return { status: 400, body: { error: c.error } };
    if (body.id) {
      if (!/^[a-f0-9]{18}$/.test(String(body.id))) return { status: 400, body: { error: "Which row?" } };
      const [old] = await db.selectAsAdmin(`adv_rows?id=eq.${body.id}&book_id=eq.${b.id}&select=*`).catch(() => []);
      if (!old) return { status: 404, body: { error: "That row was deleted." } };
      // check-ins belong to the server (students add them by scanning); an edit never drops them, and Attended never goes below them
      const ins = Array.isArray(old.data?.checkins) ? old.data.checkins : null;
      if (ins && sheet === "events") { c.data.checkins = ins; if ((Number(c.data.attended) || 0) < ins.length) c.data.attended = ins.length; }
      const patch = { data: c.data, sheet, updated_at: nowIso(), updated_by: uid };
      await db.update(`adv_rows?id=eq.${old.id}&book_id=eq.${b.id}`, patch);
      return { status: 200, body: { row: out({ ...old, ...patch }) } };
    }
    const n = await db.countAsAdmin(`adv_rows?book_id=eq.${b.id}`).catch(() => 0);
    if (n >= MAX_ROWS) return { status: 400, body: { error: `A workspace holds ${MAX_ROWS.toLocaleString()} rows. Start a new one for older years.` } };
    const r = { id: newId(), book_id: b.id, sheet, data: c.data, created_at: nowIso(), updated_at: nowIso(), updated_by: uid };
    await db.insert("adv_rows", [r]);
    return { status: 200, body: { row: out(r) } };
  }
  if (action === "office_checkin") {   // Dec 2: the door QR for an event + who has checked in so far
    if (!/^[a-f0-9]{18}$/.test(String(body.id || ""))) return { status: 400, body: { error: "Which event?" } };
    const [r] = await db.selectAsAdmin(`adv_rows?id=eq.${body.id}&book_id=eq.${b.id}&sheet=eq.events&select=*`).catch(() => []);
    if (!r) return { status: 404, body: { error: "That event was deleted." } };
    return { status: 200, body: { url: checkinUrl(r.id), open: checkinOpen(r.data), checkins: (r.data?.checkins || []).map(({ k, ...x }) => x) } };
  }
  if (action === "office_row_delete") {
    if (!/^[a-f0-9]{18}$/.test(String(body.id || ""))) return { status: 400, body: { error: "Which row?" } };
    await db.deleteRows(`adv_rows?id=eq.${body.id}&book_id=eq.${b.id}`);
    return { status: 200, body: { ok: true } };
  }
  if (action === "office_import") {   // rows already mapped to our columns in the browser; cleaned again here
    const sheet = String(body.sheet || ""); if (!SHEETS.includes(sheet)) return { status: 400, body: { error: "Unknown sheet." } };
    const list = Array.isArray(body.rows) ? body.rows.slice(0, MAX_IMPORT) : [];
    const n = await db.countAsAdmin(`adv_rows?book_id=eq.${b.id}`).catch(() => 0);
    const keep = [], skipped = [];
    list.forEach((d, i) => { const c = O.cleanRow(sheet, d); if (c.error) skipped.push(i + 2); else keep.push(c.data); });
    if (n + keep.length > MAX_ROWS) return { status: 400, body: { error: `That would pass ${MAX_ROWS.toLocaleString()} rows in this workspace.` } };
    const t = nowIso(), rows = keep.map((data) => ({ id: newId(), book_id: b.id, sheet, data, created_at: t, updated_at: t, updated_by: uid }));
    for (let i = 0; i < rows.length; i += 500) await db.insert("adv_rows", rows.slice(i, i + 500));
    return { status: 200, body: { added: rows.length, skipped } };
  }
  return { status: 400, body: { error: "Unknown action." } };
}
export const OFFICE_ACTIONS = ["office_books", "office_book_save", "office_invite", "office_uninvite", "office_book_delete", "office_rows", "office_row_save", "office_row_delete", "office_import", "office_checkin"];

// ── Event check-in (Dec 2, from the brainstorm: Alyssa counts "Attended" by hand) ──
// The advisor shows a QR at the door (/checkin/?e=<row id>.<signature>). A signed-in student taps Check in: their name, major
// and class year are added to that event's row, and Attended becomes the check-in count (never lower than what was typed).
// Open from the day before to the day after the event date (any day when no date is set). One check-in per student.
const SECRET = () => process.env.CHECKIN_SECRET || process.env.CLERK_SECRET_KEY || process.env.CRON_SECRET || "btp-dev";
const sig = (id) => crypto.createHmac("sha256", SECRET()).update("office-checkin:" + id).digest("base64url").slice(0, 12);
export const checkinToken = (id) => `${id}.${sig(id)}`;
export const checkinUrl = (id) => `https://www.beatthepile.com/checkin/?e=${checkinToken(id)}`;
function parseToken(t) {
  const m = String(t || "").match(/^([a-f0-9]{18})\.([A-Za-z0-9_-]{12})$/);
  if (!m) return null;
  const a = Buffer.from(sig(m[1])), b = Buffer.from(m[2]);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? m[1] : null;
}
const eastern = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
export function checkinOpen(data, now = Date.now()) {
  const d = String(data?.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return true;
  return eastern(now - 864e5) <= d && d <= eastern(now + 864e5);
}
const eventTitle = (d) => [d.type && d.type !== "Other" ? d.type : "Event", d.company ? "with " + d.company : ""].filter(Boolean).join(" ");
async function eventRow(t) {
  const id = parseToken(t); if (!id) return null;
  const [r] = await db.selectAsAdmin(`adv_rows?id=eq.${id}&sheet=eq.events&select=*`).catch(() => []);
  if (!r) return null;
  const [b] = await db.selectAsAdmin(`adv_books?id=eq.${r.book_id}&select=school,name`).catch(() => []);
  return { r, b };
}
/** Public: what the student is checking in to (no names, only the count). */
export async function checkinInfo(t) {
  const x = await eventRow(t); if (!x) return null;
  const d = x.r.data || {};
  return { title: eventTitle(d), company: d.company || "", date: d.date || "", time: d.time || "", venue: d.venue || "", office: x.b?.name || "",
    count: (d.checkins || []).length, open: checkinOpen(d) };
}
/** A signed-in student checks in. Retries when two students check in at the same moment. */
export async function checkinDo(uid, t, deps, now = Date.now()) {
  const x = await eventRow(t); if (!x) return { status: 404, body: { error: "That check-in link isn't working. Ask for the QR again." } };
  if (!checkinOpen(x.r.data, now)) return { status: 400, body: { error: "Check-in for this event isn't open today." } };
  const me = await deps.loadRow(uid), p = me?.profile || {};
  const name = String(p.name || "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name) return { status: 400, body: { error: "Add your name to your profile first, then check in.", needName: true } };
  const k = pkey(uid);
  for (let i = 0; i < 5; i++) {
    const [r] = i ? await db.selectAsAdmin(`adv_rows?id=eq.${x.r.id}&select=*`).catch(() => []) : [x.r];
    if (!r) return { status: 404, body: { error: "That event was deleted." } };
    const d = { ...(r.data || {}) }, list = Array.isArray(d.checkins) ? d.checkins.slice() : [];
    if (list.some((c) => c.k === k)) return { status: 200, body: { ok: true, again: true, count: list.length, title: eventTitle(d) } };
    if (list.length >= 3000) return { status: 400, body: { error: "This event is full." } };
    list.push({ k, name, major: String(p.major || "").slice(0, 80), grad: Number(p.gradYear) || null, handle: me?.handle || null, at: new Date(now).toISOString() });
    d.checkins = list; if ((Number(d.attended) || 0) < list.length) d.attended = list.length;
    const done = await db.updateReturning(`adv_rows?id=eq.${r.id}&updated_at=eq.${encodeURIComponent(r.updated_at)}`, { data: d, updated_at: new Date(now + i).toISOString() }).catch(() => []);
    if (done && done.length) return { status: 200, body: { ok: true, count: list.length, title: eventTitle(d) } };
  }
  return { status: 503, body: { error: "Lots of people checking in at once. Tap Check in again." } };
}

/** Delete all my data / delete account: the student leaves every event's check-in list (Attended keeps its number). */
export async function deleteCheckins(uid) {
  const k = pkey(uid);
  const rows = await db.selectAllAsAdmin("adv_rows?sheet=eq.events&select=id,data&order=id.asc").catch(() => []);
  for (const r of rows) {
    const list = r.data?.checkins; if (!Array.isArray(list) || !list.some((c) => c.k === k)) continue;
    await db.update(`adv_rows?id=eq.${r.id}`, { data: { ...r.data, checkins: list.filter((c) => c.k !== k) } }).catch(() => {});
  }
}
