// Dec 10 2026 security lockdown (Adam: "everything has to be locked down"; scorecard data must always save, the right
// people get access by email). Covers: a verified company page can't hop to another company's team by proving a new email
// domain; a profile-QR scan never reveals an email the student hid; scorecard / ink / interview writes on the same lead
// never erase each other; scorecard saves survive a company-page save; owner actions land in the audit log.
import assert from "node:assert/strict";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env(); process.env.RESEND_API_KEY = "re_test";
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_acme: { email: "jane@acme.com", role: "employer", first_name: "Jane" },
  u_mal: { email: "mal@other.com", role: "employer", first_name: "Mal" },
  u_rec: { email: "sam@acme.com", role: "employer", first_name: "Sam" },
  u_ana: { email: "ana@vt.edu", role: "student", first_name: "Ana" },
  u_ben: { email: "ben-private@vt.edu", role: "student" } } });
const me = (await import("../api/me.js")).default;
const L = await import("../lib/leads.js");
const { targetOf, isAdminAction } = await import("../lib/adminlog.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });

f.T("employers").push({ clerk_user_id: "u_acme", slug: "acme", status: "verified", domain: "acme.com", email_verified_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", profile: { company: "Acme", website: "https://acme.com", name: "Jane" } });
f.T("employers").push({ clerk_user_id: "u_rec", status: "verified", domain: "acme.com", email_verified_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", profile: { kind: "recruiter", company: "Acme", name: "Sam" } });
f.T("employers").push({ clerk_user_id: "u_mal", slug: "other", status: "verified", domain: "other.com", email_verified_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", profile: { kind: "recruiter", company: "Other Co", website: "https://other.com", name: "Mal" } });

// ── 1. a verified sign-in that proves a different domain goes back to review (and loses the team) ──
assert.equal((await call("u_mal", { action: "biz_email_start", email: "mal@acme.com" })).code, 200);
const code = f.calls.emails.at(-1).subject.slice(0, 6);
let r = await call("u_mal", { action: "biz_email_confirm", code });
assert.equal(r.code, 200); assert.notEqual(r.body.status, "verified", "new domain = back to review");
assert.equal(f.T("employers").find((x) => x.clerk_user_id === "u_mal").status === "verified", false);
assert.equal((await call("u_mal", { action: "leads" })).code, 403, "no lead list until an owner re-checks");
// re-confirming the SAME domain keeps a verified account verified
assert.equal((await call("u_rec", { action: "biz_email_start", email: "sam@acme.com" })).code, 200);
r = await call("u_rec", { action: "biz_email_confirm", code: f.calls.emails.at(-1).subject.slice(0, 6) });
assert.equal(r.body.status, "verified");
console.log("✓ proving a new email domain sends a verified account back to review");

// ── 2. profile QR (just a public handle) never reveals an email the student hid ──
assert.equal((await call("u_ben", { action: "profile", handle: "ben", public: true, profile: { name: "Ben Ortiz", school: "Virginia Tech", major: "Finance", openToEmployers: true, contact: { email: "ben-private@vt.edu", show: false } } })).code, 200);
r = await call("u_acme", { action: "lead_scan", handle: "ben", fair: "vt-x" });
assert.equal(r.code, 200); assert.equal(r.body.lead.email || "", "", "hidden contact = no email on a profile scan");
assert.ok(!JSON.stringify(r.body).includes("ben-private@vt.edu"));
assert.ok(!JSON.stringify(f.T("fair_leads")).includes("ben-private@vt.edu"), "not stored either");
// resume QR (secret token the student chose to share) still carries the sign-in email
assert.equal((await call("u_ana", { action: "profile", handle: "ana", public: true, profile: { name: "Ana Lee", school: "Virginia Tech", major: "ME" } })).code, 200);
assert.equal((await call("u_ana", { action: "resume", name: "a.pdf", data: Buffer.from("%PDF-1.4 x").toString("base64") })).code, 200);
assert.equal((await call("u_ana", { action: "share", on: true })).code, 200);
const anaTok = f.T("user_jobs").find((x) => x.clerk_user_id === "u_ana").resume_token;
r = await call("u_acme", { action: "lead_scan", token: anaTok, fair: "vt-x" });
assert.equal(r.body.lead.email, "ana@vt.edu");
assert.equal(L.cardOf({ profile: { contact: { show: false } } }, "x@y.edu").email, "", "default (no via) = no hidden email");
assert.equal(L.cardOf({ profile: {} }, "x@y.edu", { via: "profile_qr" }).email, "", "not open to employers = no sign-in email from a handle");
assert.equal(L.cardOf({ profile: { openToEmployers: true } }, "x@y.edu", { via: "profile_qr" }).email, "x@y.edu", "open to employers = sign-in email");
console.log("✓ profile scans respect a hidden email; resume QR keeps it");

// ── 3. writes to one lead never erase each other ──
const lead = f.T("fair_leads").find((x) => x.student_id === "u_ana");
// an interview invite is already on the lead
lead.marks = { v: 1, pages: {}, iv: { set: "s1", owner: "u_acme", title: "Interview" } }; lead.updated_at = "2026-12-10T10:00:00.000Z";
r = await call("u_rec", { action: "lead_update", id: lead.id, card: { ov: 5 } });
assert.equal(r.code, 200);
assert.equal(lead.marks.iv?.set, "s1", "saving a scorecard answer keeps the interview invite");
assert.notEqual(lead.updated_at, "2026-12-10T10:00:00.000Z", "updated_at moves on every marks write");
// a stale read: someone else saved between our read and our write → patchLead reads again and keeps both
let first = true;
const out = await L.patchLead(`fair_leads?id=eq.${lead.id}`, (cur) => {
  if (first) { first = false; lead.marks = { ...lead.marks, card: { ...(lead.marks.card || {}), other: "kept" } }; lead.updated_at = new Date(Date.now() + 5000).toISOString(); }
  return { marks: { ...cur.marks, pages: { "1": [{ c: "#000", w: 2, p: [[0.1, 0.1], [0.2, 0.2]] }] } } };
});
assert.ok(out && out.row, "saved on the retry");
assert.equal(lead.marks.card.other, "kept", "the other save survived");
assert.ok(lead.marks.pages["1"], "and ours landed");
// another company can't touch it
assert.equal((await call("u_mal", { action: "lead_update", id: lead.id, note: "x" })).code, 403);
console.log("✓ scorecard, ink and interview writes on one lead merge instead of overwriting");

// ── 4. scorecard save survives a company-page save in between ──
const acme = f.T("employers").find((x) => x.clerk_user_id === "u_acme");
r = await call("u_acme", { action: "scorecard_save", scorecard: { name: "Acme card", fields: [{ id: "ov", type: "rating", title: "Overall", overall: true, scale: "stars" }] } });
assert.equal(r.code, 200); assert.equal(acme.profile.scorecard.name, "Acme card"); assert.equal(acme.profile.company, "Acme", "rest of the page kept");
console.log("✓ scorecard saves keep the company page");

// ── 5. owner actions are logged (attempts by non-owners too), never with a body or email ──
assert.ok(isAdminAction("biz_admin_review") && isAdminAction("admin_suspend") && isAdminAction("staff_admin_review") && !isAdminAction("leads"));
assert.equal(targetOf({ id: "u_x", note: "secret" }), "id:u_x"); assert.equal(targetOf({ email: "a@b.com" }), null);
r = await call("u_mal", { action: "biz_admin_review", id: "u_acme", status: "rejected" });
assert.equal(r.code, 403);
const log = f.T("admin_log");
assert.ok(log.some((x) => x.actor === "u_mal" && x.action === "biz_admin_review" && x.target === "id:u_acme"), "the attempt is on record");
assert.ok(!JSON.stringify(log).includes("@"), "no emails in the log");
console.log("✓ owner actions land in admin_log");
console.log("security-test: all passed");
