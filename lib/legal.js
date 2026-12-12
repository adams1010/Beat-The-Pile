// lib/legal.js (Dec 12 2026, security directive §4): proof of who agreed to which version of our legal pages, and when.
// Kept in Clerk private_metadata.legal (only our server can read or write it; never sent to a browser or a public page):
//   legal.user     = { terms, privacy, at, method, age16 }   set after sign-in on /start/ (the sign-up line names every policy + 16+)
//   legal.employer = { terms, privacy, at, method }          set when a business proves its work email (the line above that button
//                                                             names Terms section 7, the guidelines and Privacy)
// Versions are the "Last updated" dates on /terms/ and /privacy/. tests/legal-test.mjs fails if a page's date changes without
// bumping LEGAL here, so a changed policy can never be recorded under an old version.
export const LEGAL = { terms: "2026-11-21", privacy: "2026-11-23" };
export const METHODS = { signup_notice: "user", verify_work_email: "employer" };

/** The record to store. kind = "user" | "employer". */
export function legalRecord(method, now = Date.now()) {
  const kind = METHODS[method]; if (!kind) return null;
  return { kind, rec: { terms: LEGAL.terms, privacy: LEGAL.privacy, at: new Date(now).toISOString(), method, ...(kind === "user" ? { age16: true } : {}) } };
}
/** Does this stored record cover today's versions? */
export const legalCurrent = (rec) => !!rec && rec.terms === LEGAL.terms && rec.privacy === LEGAL.privacy;

/** Save it (once per version). deps: { clerkUser(uid), setPrivate(uid, obj) }. Returns { saved, current }. */
export async function recordLegal(uid, method, deps, now = Date.now()) {
  const r = legalRecord(method, now); if (!r) return { saved: false, current: false };
  const u = await deps.clerkUser(uid);
  const legal = u?.private_metadata?.legal || {};
  if (legalCurrent(legal[r.kind])) return { saved: false, current: true };
  // keep earlier versions too: what someone agreed to in the past stays on record
  const history = [...(Array.isArray(legal.history) ? legal.history : []), ...(legal[r.kind] ? [{ kind: r.kind, ...legal[r.kind] }] : [])].slice(-20);
  await deps.setPrivate(uid, { legal: { ...legal, [r.kind]: r.rec, history } });
  return { saved: true, current: true };
}
