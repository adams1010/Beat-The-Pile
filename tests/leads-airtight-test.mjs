// Dec 10 (Adam after the fair demo: "airtight … everything has to go through cleanly … if you don't click a star and then you
// sort by 5 stars, a person won't come up … sort by nothing … every time you go back on the page"). Checks:
// 1. the leads page starts every visit with no sort and no filters, says who a filter hides, and has a "No sort" button
// 2. sorting never drops anyone (unrated students sort last, they don't vanish)
// 3. bulk Move to stage / Remove = one request, team leads only
// 4. ATS: never the same student twice (double press, auto-send racing Send, two fairs), and "Send all" moves past failures
// 5. two teammates scanning the same student at once = one lead
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_emp: { email: "jane@acme.com", role: "employer", first_name: "Jane" },
  u_mate: { email: "sam@acme.com", role: "employer", first_name: "Sam" },
  u_other: { email: "raj@zeta.com", role: "employer" },
  u_ana: { email: "ana@vt.edu", role: "student", first_name: "Ana" } } });
const ats = { cands: 0, fail: false, slow: 0 };
const real = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  u = String(u); const j = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
  if (u.includes("token=SIGNED")) return new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 });
  if (u === "https://auth.greenhouse.io/token") return j(200, { token_type: "Bearer", access_token: "gh", expires_in: 3600 });
  if (u === "https://harvest.greenhouse.io/v3/candidates") { if (ats.slow) await new Promise((r) => setTimeout(r, ats.slow)); if (ats.fail) return j(500, {}); ats.cands++; return j(201, { candidate: { id: 9000 + ats.cands }, application: { id: 7000 + ats.cands } }); }
  if (u === "https://harvest.greenhouse.io/v3/attachments") return j(201, { id: 1 });
  return real(u, o);
};
const me = (await import("../api/me.js")).default;
const LS = await import("../business/leadsort.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const T = () => f.T("fair_leads");

f.T("employers").push({ clerk_user_id: "u_emp", slug: "acme", status: "verified", domain: "acme.com", email_verified_at: "2026-11-01T00:00:00Z", fairs: ["vt-x"], profile: { company: "Acme", website: "https://acme.com", name: "Jane" } });
f.T("employers").push({ clerk_user_id: "u_mate", status: "verified", domain: "acme.com", email_verified_at: "2026-11-01T00:00:00Z", profile: { kind: "recruiter", company: "Acme", name: "Sam" } });
f.T("employers").push({ clerk_user_id: "u_other", slug: "zeta", status: "verified", domain: "zeta.com", email_verified_at: "2026-11-01T00:00:00Z", profile: { company: "Zeta", website: "https://zeta.com" } });
assert.equal((await call("u_ana", { action: "profile", handle: "ana", public: true, profile: { name: "Ana Lee", school: "Virginia Tech", major: "Mechanical Engineering", gradYear: 2027 } })).code, 200);
assert.equal((await call("u_ana", { action: "resume", name: "a.pdf", data: Buffer.from("%PDF-1.4 x").toString("base64") })).code, 200);
assert.equal((await call("u_ana", { action: "share", on: true })).code, 200);
const anaTok = f.T("user_jobs").find((r) => r.clerk_user_id === "u_ana").resume_token;

// ── 5. same student, two teammates, same moment → one lead ──
let [a, b] = await Promise.all([call("u_emp", { action: "lead_scan", token: anaTok, fair: "vt-x" }), call("u_mate", { action: "lead_scan", token: anaTok, fair: "vt-x" })]);
assert.equal(a.code, 200); assert.equal(b.code, 200);
assert.equal(T().filter((x) => x.student_id === "u_ana" && x.fair_id === "vt-x").length, 1, "a simultaneous double scan leaves one lead");
assert.equal(a.body.lead.id, b.body.lead.id, "both phones show the same lead");
console.log("✓ two teammates scanning one student at once = one lead");

// ── 3. bulk stage / remove ──
for (let i = 0; i < 6; i++) T().push({ id: 200 + i, employer_key: i < 5 ? "u_emp" : "u_other", student_id: "g:" + String(i).padStart(32, "a"), fair_id: "vt-x", via: "booth", shared: { name: "Guest " + i }, created_at: "2026-12-01T12:00:00Z" });
let r = await call("u_mate", { action: "lead_update", ids: [200, 201, 202, 205], stage: "contacted" });
assert.equal(r.code, 200); assert.equal(r.body.changed, 3, "a teammate moves the team's leads, never another company's");
assert.deepEqual(T().filter((x) => x.id >= 200).map((x) => x.stage || "new"), ["contacted", "contacted", "contacted", "new", "new", "new"]);
assert.equal((await call("u_emp", { action: "lead_update", ids: [200], stage: "bogus" })).code, 400);
assert.equal((await call("u_emp", { action: "lead_update", ids: [], stage: "new" })).code, 400);
assert.equal((await call("u_other", { action: "lead_update", ids: [200, 201], remove: true })).code, 404, "another company can't remove Acme's leads");
r = await call("u_emp", { action: "lead_update", ids: [203, 204, 205], remove: true });
assert.equal(r.body.changed, 2); assert.ok(T().some((x) => x.id === 205), "Zeta's lead survives");
assert.ok(!T().some((x) => x.id === 203 || x.id === 204));
console.log("✓ bulk Move to stage + Remove: one request, team only");

// ── 4. ATS never twice ──
assert.equal((await call("u_emp", { action: "ats_save", kind: "greenhouse", clientId: "cid-1234", secret: "s", auto: false })).code, 200);
const ana = T().find((x) => x.student_id === "u_ana");
ats.cands = 0; ats.slow = 60;
await Promise.all([call("u_emp", { action: "leads_push", ids: [ana.id] }), call("u_mate", { action: "leads_push", ids: [ana.id] }), call("u_emp", { action: "leads_push", ids: [ana.id] })]);
assert.equal(ats.cands, 1, "three presses at once = one candidate");
assert.equal(T().find((x) => x.id === ana.id).ats_status, "sent");
ats.slow = 0;
// same student at a second fair: points at the record already there
T().push({ id: 300, employer_key: "u_mate", student_id: "u_ana", fair_id: "vt-y", via: "scan", shared: { name: "Ana Lee" }, created_at: "2026-12-05T12:00:00Z" });
r = await call("u_emp", { action: "leads_push", ids: [300] });
assert.equal(ats.cands, 1, "met at two fairs = still one candidate"); assert.equal(r.body.leads[0].ats.status, "sent");
assert.match(r.body.leads[0].ats.error, /Already in your ATS/);
// an explicit resend (after the page's "send again anyway?" question) still sends
await call("u_emp", { action: "leads_push", ids: [300], again: true }); assert.equal(ats.cands, 2, "a resend someone asked for goes");
// Send all moves past failures instead of retrying the same ones
for (let i = 0; i < 30; i++) T().push({ id: 400 + i, employer_key: "u_emp", student_id: "g:" + String(i).padStart(32, "b"), fair_id: "vt-x", via: "booth", shared: { name: "Bulk " + i }, created_at: "2026-12-01T12:00:00Z" });
ats.fail = true; const since = new Date().toISOString();
r = await call("u_emp", { action: "leads_push", since }); const first = r.body.leads.map((l) => l.id);
assert.equal(r.body.failed, first.length); assert.ok(first.length > 0);
r = await call("u_emp", { action: "leads_push", since }); const second = r.body.leads.map((l) => l.id);
assert.ok(second.length > 0 && !second.some((id) => first.includes(id)), "the next round takes NEW leads, not the ones that just failed");
ats.fail = false;
r = await call("u_emp", { action: "leads_push" });
assert.ok(r.body.sent > 0, "a later press retries the failed ones");
// a crashed "sending" frees itself after a few minutes
T().push({ id: 500, employer_key: "u_emp", student_id: "g:" + "c".repeat(32), fair_id: "vt-x", via: "booth", shared: { name: "Stuck" }, ats_status: "sending", ats_at: new Date().toISOString() });
r = await call("u_emp", { action: "leads_push", ids: [500] }); assert.equal(r.body.leads.length, 0, "in flight: left alone");
T().find((x) => x.id === 500).ats_at = new Date(Date.now() - 10 * 60e3).toISOString();
r = await call("u_emp", { action: "leads_push", ids: [500] }); assert.equal(r.body.leads[0].ats.status, "sent", "stale sending is retried");
console.log("✓ ATS: one candidate per student (double presses, teammates, two fairs), Send all moves past failures, stuck sends recover");

// ── 2. sorting never drops anyone ──
const leads = [{ id: 1, name: "A", rating: 5 }, { id: 2, name: "B", rating: 0 }, { id: 3, name: "C", rating: 3 }, { id: 4, name: "D" }];
const K = LS.sortKeys(null, null);
for (const d of [1, -1]) { const out = LS.sortLeads(leads, [{ k: "rating", d }], K); assert.equal(out.length, 4, "every student stays in the list"); assert.deepEqual(out.slice(-2).map((l) => l.id).sort(), [2, 4], "unrated go last, both ways"); }
assert.deepEqual(LS.sortLeads(leads, [], K).map((l) => l.id), [1, 2, 3, 4], "No sort = the list's own order");
console.log("✓ sorting by rating keeps unrated students (last), No sort keeps the met order");

// ── 1. the page ──
const page = fs.readFileSync(new URL("../business/leads/index.html", import.meta.url), "utf8");
assert.ok(!/localStorage\.getItem\("btp_leads_f"\)/.test(page), "filters/sorts are never restored from the device");
assert.ok(!/localStorage\.getItem\("btp_leads_fair"\)/.test(page), "the fair filter isn't restored either");
assert.match(page, /removeItem\("btp_leads_f"\)/);
assert.match(page, /S\.sorts = \[\];/);
for (const s of ["data-nosort", ">No sort<", "hiddenLine(L.length)", "Show everyone", "Not rated yet", "Rated 5 stars", "data-rm-sel", "flushPend", "btp_scan_pend", "Also in your list", "data-more", "since });"]) assert.ok(page.includes(s), "leads page has " + s);
assert.ok(!/prompt\(`Note about/.test(page), "notes open the lead screen, no prompt() box");
assert.ok(!/alert\(e\.message\)/.test(page), "no blocking alert() for save errors");
console.log("✓ leads page: fresh every visit, No sort, says who filters hide, bulk remove, offline queue, duplicate flag");
