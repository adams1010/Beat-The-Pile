// lib/admins.js — who counts as an owner/admin.
// Set ADMIN_EMAILS in Vercel (comma-separated). When it isn't set, the built-in owners are matched by
// SHA-256 of the email, so the addresses never sit in this public repo.
import crypto from "node:crypto";

const DEFAULT_HASHES = new Set([
  "7e0e6d788cbedd0fa1b145da9c5e1a5f54f1769029fa55b9cdce9e91036d785d",
  "4c74a9e8d91e60af91dbd0e2e1b6ecdeebb2c48590d4f642efdaae30e417bb5c",
]);

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

export function isAdminEmail(email) {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return false;
  const env = process.env.ADMIN_EMAILS;
  if (env && env.trim()) return env.toLowerCase().split(/[,\s]+/).filter(Boolean).includes(e);
  return DEFAULT_HASHES.has(sha(e));
}

// Dec 12 (security directive): owner tools can demand two-step sign-in. With OWNER_MFA=on in Vercel, an owner account only
// counts as an owner while Clerk says it has two-step verification turned on (an authenticator app, backup codes or a
// passkey/phone code: Clerk's `two_factor_enabled`). Off by default so nobody is locked out before they set it up;
// turn it on once both owners have 2FA in Clerk. Every owner check (me.js, discovery.js, community.js) goes through ownerOf().
export const ownerMfaRequired = (env = process.env) => String(env.OWNER_MFA || "").trim().toLowerCase() === "on";
/** Is this Clerk user an owner? Verified owner email, plus two-step sign-in when OWNER_MFA=on. Returns the owner email or null. */
export function ownerOf(u, env = process.env) {
  const email = (u?.email_addresses || []).filter((e) => e?.verification?.status === "verified")
    .map((e) => String(e.email_address || "").toLowerCase()).find(isAdminEmail) || null;
  if (!email) return null;
  if (ownerMfaRequired(env) && u?.two_factor_enabled !== true) { console.warn("[admin] owner refused: two-step sign-in is off for this account"); return null; }
  return email;
}

// Dec 3 (owner: "this should be there"): owner emails for notices (e.g. "an advisor is waiting for approval") work
// even when ADMIN_EMAILS isn't set: the sign-in emails on Clerk accounts whose address matches the owner hashes.
// The addresses are read at run time from Clerk and never written anywhere. Cached for 6 hours per server.
let ownerCache = null;
export async function ownerEmails({ fetchImpl = globalThis.fetch } = {}) {
  const env = process.env.ADMIN_EMAILS;
  if (env && env.trim()) return env.toLowerCase().split(/[,\s]+/).filter((x) => /@/.test(x));
  if (ownerCache && Date.now() - ownerCache.at < 6 * 36e5) return ownerCache.list;
  const key = process.env.CLERK_SECRET_KEY; if (!key) return [];
  const found = new Set();
  for (let off = 0; off < 20000; off += 500) {
    const r = await fetchImpl(`https://api.clerk.com/v1/users?limit=500&offset=${off}&order_by=%2Bcreated_at`, { headers: { Authorization: `Bearer ${key}` } });
    if (!r.ok) break;
    const users = await r.json(); const arr = Array.isArray(users) ? users : users.data || [];
    for (const u of arr) for (const e of u.email_addresses || []) if (isAdminEmail(e.email_address)) found.add(String(e.email_address).toLowerCase());
    if (arr.length < 500) break;
  }
  const list = [...found];
  if (list.length) ownerCache = { at: Date.now(), list };
  return list;
}
