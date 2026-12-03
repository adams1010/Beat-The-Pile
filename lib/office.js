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
export const OFFICE_ACTIONS = ["office_books", "office_book_save", "office_invite", "office_uninvite", "office_book_delete", "office_rows", "office_row_save", "office_row_delete", "office_import"];
