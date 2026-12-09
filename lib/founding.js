// lib/founding.js — Founding members (Nov 9): the first 150 student accounts get "Founding member #N" and keep every Pro
// feature free, for life (no price is ever named). N = your place among student sign-ups, oldest first (Clerk created_at;
// employer accounts don't count). Once someone's number is seen it's saved in Clerk public_metadata.founding (only the
// server can write that), so it never moves later. The public counter only ever shows the real count.
// Dec 9 (Maddox: "91 left, now 93"): a spot is held by every student account AND by anyone who already has a saved
// founding number, so switching to a business account (the founders do it all the time) or signing up later as school
// staff no longer hands a spot back. Only a deleted account frees one. Owners see who isn't counted, and deletions since
// Dec 9, on /business/admin/ ("Founding spots", action admin_founding in api/me.js).
export const FOUNDING_CAP = 150;
const H = () => ({ Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` });
let cache = { at: 0, list: null };

/** True when this sign-in holds a founding spot: a student account, or one that already has its founding number. */
export function holdsSpot(u) {
  return !!(+u?.public_metadata?.founding) || !["employer", "educator"].includes(u?.unsafe_metadata?.role);
}

/** Every Clerk sign-in, oldest first (pages of 500, up to 5,000). */
export async function allUsers() {
  if (!process.env.CLERK_SECRET_KEY) throw new Error("no clerk");
  const out = [];
  for (let off = 0; off < 5000; off += 500) {
    const r = await fetch(`https://api.clerk.com/v1/users?order_by=%2Bcreated_at&limit=500&offset=${off}`, { headers: H() });
    if (!r.ok) throw new Error("clerk " + r.status);
    const j = await r.json();
    const pg = Array.isArray(j) ? j : j?.data || [];
    out.push(...pg);
    if (pg.length < 500) break;
  }
  return out;
}

/** Accounts holding a spot, oldest first. Cached 5 minutes per server. */
async function students() {
  if (cache.list && Date.now() - cache.at < 5 * 60e3) return cache.list;
  const all = await allUsers();
  const list = all.filter(holdsSpot).map((u) => ({ id: u.id, saved: +u.public_metadata?.founding || null }));
  cache = { at: Date.now(), list };
  return list;
}

/** { taken, total, left } — real numbers only. */
export async function foundingCount() {
  const list = await students();
  const taken = Math.min(FOUNDING_CAP, list.length);
  return { taken, total: FOUNDING_CAP, left: FOUNDING_CAP - taken };
}

/** This account's founding number, or null. Saves it to Clerk the first time so it never changes. */
export async function foundingFor(uid) {
  if (!uid) return null;
  const list = await students();
  const me = list.find((u) => u.id === uid);
  if (!me) return null;
  if (me.saved) return me.saved <= FOUNDING_CAP ? me.saved : null;
  const taken = new Set(list.map((u) => u.saved).filter(Boolean));
  // your place in line, skipping numbers already saved by others (so two people never share one)
  let n = 0;
  for (const u of list) { if (u.saved) continue; do n++; while (taken.has(n)); if (u.id === uid) break; }
  if (n > FOUNDING_CAP) return null;
  try {
    const r = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(uid)}/metadata`, { method: "PATCH", headers: { ...H(), "Content-Type": "application/json" }, body: JSON.stringify({ public_metadata: { founding: n } }) });
    if (r.ok) { me.saved = n; }
  } catch {}
  return n;
}
/** Owners: accounts that are business or school staff, and whether they still hold a spot (they do once they have a number). */
export function roleAccounts(all) {
  const mask = (e) => String(e || "").replace(/^(.)[^@]*(@.*)$/, "$1…$2");
  const day = (t) => (t ? new Date(t).toISOString().slice(0, 10) : null);
  return all.filter((u) => ["employer", "educator"].includes(u?.unsafe_metadata?.role)).map((u) => {
    const at = +u.unsafe_metadata?.roleAt || null;
    return {
      name: [u.first_name, u.last_name].filter(Boolean).join(" ") || null,
      email: mask(u.email_addresses?.[0]?.email_address),
      role: u.unsafe_metadata.role === "employer" ? "Business" : "School staff",
      since: day(at), created: day(u.created_at), lastSignIn: day(u.last_sign_in_at),
      founding: +u.public_metadata?.founding || null, counted: holdsSpot(u),
    };
  }).sort((a, b) => Number(a.counted) - Number(b.counted) || String(b.since || b.created || "").localeCompare(String(a.since || a.created || "")));
}
export function _resetFoundingCache() { cache = { at: 0, list: null }; }
