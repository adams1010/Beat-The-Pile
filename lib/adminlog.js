// lib/adminlog.js — Dec 10 2026 (security lockdown, Adam: "everything has to be locked down").
// An audit trail for owner tools: approving/removing companies, deleting accounts, suspending people, school additions,
// staff checks, and owner-only lookups. One row per request in table admin_log (supabase/admin_log.sql), written BEFORE the
// action runs so a non-owner trying an owner action is on record too. Never stores a request body, an email or a note:
// only the id/key/slug the action points at. If the table isn't there yet, it still logs to the server log ([admin]).
import { db } from "./db.js";

export const isAdminAction = (a) => typeof a === "string" && /^(admin_|biz_admin_|staff_admin)/.test(a);

const SAFE = /^[A-Za-z0-9_:@.\-]{1,120}$/;
/** The record an owner action points at: the first id-like field in the body, cleaned. */
export function targetOf(body = {}) {
  for (const k of ["id", "key", "slug", "uid", "user", "handle", "unitid", "fair"]) {
    const v = body?.[k]; if (v == null || v === "") continue;
    const s = String(v); if (SAFE.test(s)) return `${k}:${s}`;
  }
  if (Array.isArray(body?.ids)) return "ids:" + body.ids.slice(0, 20).map(String).filter((x) => SAFE.test(x)).join(",");
  return null;
}

/** Write the audit row. Never throws: a logging failure must not block the owner (or tell an attacker anything). */
export async function logAdmin({ actor, action, body, ip, allowed = null }, d = db) {
  const row = { actor: String(actor || "?").slice(0, 80), action: String(action).slice(0, 60), target: targetOf(body), ip: String(ip || "").slice(0, 60) || null, allowed };
  console.log("[admin]", JSON.stringify(row));
  try { await d.insert("admin_log", [row]); } catch (e) { if (!/admin_log|42P01|PGRST205/.test(String(e?.message))) console.warn("[admin] log write failed", e?.message); }
  return row;
}
