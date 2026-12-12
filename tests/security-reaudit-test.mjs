// Dec 12 (independent re-audit of the security work, Adam's master directive). Each block is an attack that was tried:
// 1. another verified company tries every lead action on Acme's leads (read, rate, note, ink, remove, resume, invite, message, ATS)
// 2. a profile QR (just a public @handle, so any verified company can "scan" it from home) no longer hands out the resume
//    unless the student's public profile shows it; a resume QR (a secret the student showed) still does
// 3. shared-tenant addresses (jane@acme.onmicrosoft.com) can't verify a company: they collapse to one base domain = one team
// 4. analytics never get ?query / #hash (booking tokens, emails in links)
// 5. owner tools outside api/me.js (community moderation, robot list) write the owner audit log, refused tries included
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_acme: { email: "jane@acme.com", role: "employer", first_name: "Jane" },
  u_zeta: { email: "raj@zeta.com", role: "employer" },
  u_ana: { email: "ana@vt.edu", role: "student", first_name: "Ana" },
  u_bo: { email: "bo@vt.edu", role: "student", first_name: "Bo" } } });
const me = (await import("../api/me.js")).default;
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const leads = () => f.T("fair_leads");
for (const [id, dom, co] of [["u_acme", "acme.com", "Acme"], ["u_zeta", "zeta.com", "Zeta"]])
  f.T("employers").push({ clerk_user_id: id, slug: co.toLowerCase(), status: "verified", domain: dom, email_verified_at: "2026-11-01T00:00:00Z", profile: { company: co, website: "https://" + dom, name: co } });

// students: public profile + resume sharing ON (their fair QR), but the resume is NOT shown on the public profile
for (const [u, h] of [["u_ana", "ana-lee"], ["u_bo", "bo-k"]]) {
  assert.equal((await call(u, { action: "profile", handle: h, public: true, profile: { name: h, school: "Virginia Tech", major: "Mechanical Engineering", gradYear: 2027, showResume: false } })).code, 200);
  assert.equal((await call(u, { action: "resume", name: "a.pdf", data: Buffer.from("%PDF-1.4 x").toString("base64") })).code, 200);
  assert.equal((await call(u, { action: "share", on: true })).code, 200);
}
const tokOf = (u) => f.T("user_jobs").find((r) => r.clerk_user_id === u).resume_token;

// ── 2. profile QR vs resume QR ──
let r = await call("u_acme", { action: "lead_scan", handle: "ana-lee", fair: "vt-x" });
assert.equal(r.code, 200, JSON.stringify(r.body));
assert.equal(r.body.lead.resume || "", "", "a handle 'scan' doesn't hand out a resume the profile keeps private");
assert.equal(r.body.lead.email || "", "", "nor the sign-in email");
const anaLead = r.body.lead.id;
r = await call("u_acme", { action: "lead_resume", id: anaLead });
assert.equal(r.body.ok, false, "and the resume viewer has nothing to open");
r = await call("u_acme", { action: "lead_scan", token: tokOf("u_bo"), fair: "vt-x" });
assert.ok(/[?&]r=/.test(r.body.lead.resume), "a resume QR the student showed still hands it over");
const boLead = r.body.lead.id;
r = await call("u_acme", { action: "lead_scan", handle: "bo-k", fair: "vt-x" });
assert.ok(/[?&]r=/.test(r.body.lead.resume), "a later profile scan never takes back what the resume QR gave");
assert.equal((await call("u_ana", { action: "profile", profile: { name: "ana-lee", school: "Virginia Tech", major: "Mechanical Engineering", gradYear: 2027, showResume: true } })).code, 200);
r = await call("u_acme", { action: "leads" });
assert.ok(/[?&]r=/.test(r.body.leads.find((l) => l.id === anaLead).resume), "once the profile shows the resume, the lead gets it too");
assert.ok(/[?&]r=/.test(r.body.leads.find((l) => l.id === boLead).resume));
// leads saved before this rule (no qr field) keep the resume they already had
leads().push({ id: 990, employer_key: "u_acme", student_id: "u_bo", fair_id: "old-fair", via: "scan", shared: { name: "bo-k", resume: "https://www.beatthepile.com/api/me?r=" + tokOf("u_bo") + "&go=1" }, scans: 1 });
r = await call("u_acme", { action: "leads" });
assert.ok(/[?&]r=/.test(r.body.leads.find((l) => l.id === 990).resume), "older leads keep their resume");
console.log("✓ profile QR = public @handle: no resume unless the profile shows it; resume QR still shares; older leads unchanged");

// ── 1. another company, every lead action ──
const snap = JSON.stringify(leads().filter((l) => l.employer_key === "u_acme"));
r = await call("u_zeta", { action: "leads" });
assert.equal(r.code, 200); assert.equal(r.body.leads.length, 0, "Zeta sees none of Acme's leads");
for (const body of [{ action: "lead_update", id: anaLead, rating: 1 }, { action: "lead_update", id: anaLead, note: "x" }, { action: "lead_update", id: anaLead, marks: { pages: { 1: [{ c: "#000", w: 2, p: [[0, 0], [1, 1]] }] } } },
  { action: "lead_update", id: anaLead, remove: true }, { action: "lead_update", ids: [anaLead, boLead], stage: "pass" }, { action: "lead_update", ids: [anaLead], remove: true },
  { action: "lead_resume", id: anaLead }]) {
  r = await call("u_zeta", body);
  assert.ok([404, 400].includes(r.code) || r.body.ok === false, `${body.action} on another company's lead is refused (${r.code})`);
}
r = await call("u_zeta", { action: "iv_create", ids: [anaLead, boLead], slots: [new Date(Date.now() + 3 * 864e5).toISOString()], title: "x" });
assert.equal(r.code, 404, "can't send interview invites to another company's leads");
r = await call("u_zeta", { action: "leads_message", ids: [anaLead, boLead], text: "Hello there, come work for us instead." });
assert.equal(r.code, 400, "can't message another company's leads");
assert.equal(f.T("orbit_messages").length, 0);
r = await call("u_zeta", { action: "leads_push", ids: [anaLead] });
assert.notEqual(r.code, 200, "can't push another company's leads to an ATS");
assert.equal(JSON.stringify(leads().filter((l) => l.employer_key === "u_acme")), snap, "Acme's leads are byte-for-byte unchanged");
// students and pending companies get nothing
assert.equal((await call("u_ana", { action: "leads" })).code, 403);
assert.equal((await call("u_ana", { action: "talent" })).code, 403, "a student can't open Find talent");
console.log("✓ another verified company: read, rate, note, ink, remove, bulk, resume, invite, message, ATS all refused");

// ── 3. shared-tenant work emails ──
const { workEmailProblem } = await import("../lib/employer.js");
for (const e of ["jane@acme.onmicrosoft.com", "jane@acme.mail.onmicrosoft.com", "x@team.googlegroups.com"]) assert.ok(workEmailProblem(e), e + " is refused");
for (const e of ["jane@acme.com", "jane@cs.vt.edu", "jane@acme.co.uk"]) assert.equal(workEmailProblem(e), null, e + " still works");
console.log("✓ shared Microsoft/Google tenant addresses can't verify a company (they would merge unrelated teams)");

// ── 4. analytics: no query strings or hashes ──
const ph = fs.readFileSync(fileURLToPath(new URL("../ph.js", import.meta.url)), "utf8");
assert.ok(/before_send:/.test(ph), "PostHog cleans every event before it leaves");
const win = { addEventListener() {} }; new Function("window", "document", ph)(win, { readyState: "loading", querySelector: () => null });
assert.equal(win.btpStripUrl("https://www.beatthepile.com/book/?t=12-abcdef01-SECRETSECRETSECRET1234#x"), "https://www.beatthepile.com/book/");
assert.equal(win.btpStripUrl("https://www.beatthepile.com/start/?email=a@b.com"), "https://www.beatthepile.com/start/");
console.log("✓ analytics get page addresses without ?query or #hash (booking tokens, emails)");

// ── 5. owner audit log outside api/me.js ──
const community = (await import("../api/community.js")).default;
const before = f.T("admin_log").length;
r = await invoke(community, { method: "POST", query: { action: "admin_review" }, body: { id: 5, status: "approved" }, headers: { authorization: "Bearer " + tok("u_ana") } });
assert.equal(r.code, 401);
const row = f.T("admin_log").at(-1);
assert.ok(f.T("admin_log").length > before && row.action === "community_admin_review" && row.allowed === false && row.actor === "u_ana", "a refused moderation try is on record");
const discovery = (await import("../api/discovery.js")).default;
r = await invoke(discovery, { method: "POST", body: { action: "aicap", cap: 0 }, headers: { authorization: "Bearer " + tok("u_ana") } });
assert.equal(r.code, 403);
assert.equal(f.T("admin_log").at(-1).action, "discovery_aicap", "a refused try to change the AI budget is on record");
console.log("✓ community moderation + robot list edits write the owner audit log (refused tries too)");
