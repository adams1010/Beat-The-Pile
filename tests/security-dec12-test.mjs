// Dec 12 (security directive): owner tools can demand two-step sign-in (OWNER_MFA=on), and public profiles can't be walked
// by a script (per-network / per-account caps; contact details capped per account per day).
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env(); delete process.env.OWNER_MFA;
process.env.ADMIN_EMAILS = "boss@example.com";
const A = await import("../lib/admins.js");

// ── ownerOf: verified owner email, + two_factor_enabled when OWNER_MFA=on ──
const owner = (mfa, status = "verified") => ({ two_factor_enabled: mfa, email_addresses: [{ email_address: "Boss@Example.com", verification: { status } }] });
assert.equal(A.ownerOf(owner(false)), "boss@example.com", "MFA not required by default");
assert.equal(A.ownerOf(owner(false, "unverified")), null, "unverified email never counts");
assert.equal(A.ownerOf({ email_addresses: [{ email_address: "rando@example.com", verification: { status: "verified" } }] }), null);
assert.equal(A.ownerOf(null), null);
assert.equal(A.ownerOf(owner(false), { OWNER_MFA: "on" }), null, "OWNER_MFA=on: no 2FA = not an owner");
assert.equal(A.ownerOf(owner(true), { OWNER_MFA: "on" }), "boss@example.com", "OWNER_MFA=on + 2FA = owner");
assert.equal(A.ownerMfaRequired({ OWNER_MFA: " ON " }), true);
assert.equal(A.ownerMfaRequired({}), false);

// every owner check goes through ownerOf (no file re-implements the email match)
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
for (const f of ["lib/employer.js", "api/discovery.js", "api/community.js"]) {
  const s = read(f);
  assert.ok(s.includes("ownerOf(u)"), f + " uses ownerOf");
  assert.ok(!/isAdminEmail\(e\.email_address\)|emails\.(some|find)\(isAdminEmail\)/.test(s), f + " has no private owner match");
}

// ── through the real API ──
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: { u_boss: { email: "boss@example.com", role: "student" }, u_s: { email: "sam@vt.edu", role: "student" } } });
const me = (await import("../api/me.js")).default;
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
let r = await call("u_boss", { action: "owner_check" });
assert.equal(r.code, 200); assert.equal(r.body.owner, true); assert.equal(r.body.mfa, false); assert.equal(r.body.mfaRequired, false);
process.env.OWNER_MFA = "on";
r = await call("u_boss", { action: "owner_check" }); assert.equal(r.body.owner, false, "owner without 2FA is refused once OWNER_MFA=on");
r = await call("u_boss", { action: "admin_feedback" }); assert.equal(r.code, 403, "owner tools refused without 2FA");
r = await call("u_s", { action: "owner_check" }); assert.equal(r.body.owner, false); assert.equal(r.body.mfa, undefined, "non-owners learn nothing about 2FA");
delete process.env.OWNER_MFA;

// ── public profile caps ──
f.T("user_jobs").push({ clerk_user_id: "u_s", handle: "sam-lee", version: 1, profile_public: true,
  profile: { name: "Sam Lee", school: "Virginia Tech", contact: { email: "sam@vt.edu", show: true } } });
const view = (headers = {}) => invoke(me, { method: "GET", query: { u: "sam-lee" }, headers: { "x-forwarded-for": "9.9.9.9", ...headers } });
r = await view(); assert.equal(r.code, 200); assert.equal(r.body.profile.contact, undefined, "visitors never see contact details");
r = await view({ authorization: "Bearer " + tok("u_boss") }); assert.equal(r.body.profile.contact.email, "sam@vt.edu", "members do");
const M = await import("../api/me.js");
// fill the visitor bucket for this network → 429
for (let i = 1; i < M.PROFILE_PER_10MIN; i++) await view();
r = await view(); assert.equal(r.code, 429, "a script walking handles from one network is stopped");
r = await view({ "x-forwarded-for": "8.8.8.8" }); assert.equal(r.code, 200, "other networks unaffected");
r = await view({ authorization: "Bearer " + tok("u_boss") }); assert.equal(r.code, 200, "signed-in viewers are counted per account, not per network");
console.log("✓ security Dec 12: owner 2FA switch (OWNER_MFA), every owner check through ownerOf; profile lookups capped per network/account, contact details per account");
