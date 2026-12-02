// Nov 30: fair leads + ATS. A verified company scans a student's QR → lead (one per company + student + fair, in the
// fair_leads table the booth QR created; booth rows already there are kept as shared) → pushed to the connected ATS
// (fake Greenhouse v3 / Lever / Ashby below, shaped like their docs) or exported as CSV. Plus the owners' interest lookup.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env(); process.env.RESEND_API_KEY = "re_test";
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_emp: { email: "jane@acme.com", role: "employer", first_name: "Jane" },
  u_pend: { email: "raj@acme2.com", role: "employer" },
  u_ana: { email: "ana@vt.edu", role: "student", first_name: "Ana" },
  u_ben: { email: "ben@vt.edu", role: "student" },
  u_cat: { email: "cat@vt.edu", role: "student" } } });
// fake ATS vendors + the signed resume file
const ats = { calls: [] };
const real = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  u = String(u); const m = (o.method || "GET").toUpperCase(), j = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
  const rec = (x) => { ats.calls.push({ u, m, auth: (o.headers && (o.headers.Authorization || o.headers.authorization)) || "", body: o.body, ...x }); };
  if (u.includes("token=SIGNED") && m === "GET") return new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 });
  if (u === "https://auth.greenhouse.io/token") { rec({}); return ats.ghBad ? j(401, { error: "invalid_client" }) : j(200, { token_type: "Bearer", access_token: "gh_tok", expires_in: 3600 }); }
  if (u === "https://harvest.greenhouse.io/v3/candidates") { rec({ json: JSON.parse(o.body) }); return j(201, { candidate: { id: 9001 }, application: { id: 7001 } }); }
  if (u === "https://harvest.greenhouse.io/v3/attachments") { rec({ json: JSON.parse(o.body) }); return j(201, { id: 1 }); }
  if (u.startsWith("https://api.lever.co/v1/users/")) { rec({}); return u.endsWith("/nobody") ? j(404, {}) : j(200, { data: { id: "lev-user" } }); }
  if (u.startsWith("https://api.lever.co/v1/opportunities")) { rec({ form: o.body instanceof FormData ? o.body : null }); return j(201, { data: { id: "opp-1" } }); }
  if (u === "https://api.ashbyhq.com/candidate.create") { rec({ json: JSON.parse(o.body) }); return j(200, { success: true, results: { id: "ash-1" } }); }
  if (u === "https://api.ashbyhq.com/candidate.uploadResume") { rec({ form: o.body }); return j(200, { success: true }); }
  return real(u, o);
};
const me = (await import("../api/me.js")).default;
const L = await import("../lib/leads.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const leadsOf = (key) => f.T("fair_leads").filter((x) => x.employer_key === key);

// a verified company (Acme) and a pending one
f.T("employers").push({ clerk_user_id: "u_emp", slug: "acme", status: "verified", domain: "acme.com", email_verified_at: "2026-11-01T00:00:00Z", fairs: ["vt-x"], profile: { company: "Acme", website: "https://acme.com", name: "Jane" } });
f.T("employers").push({ clerk_user_id: "u_pend", slug: "acme2", status: "pending", domain: "acme2.com", profile: { company: "Acme Two" } });
// Ana shares her resume QR; Ben's profile is public but his resume isn't shared
assert.equal((await call("u_ana", { action: "profile", handle: "ana", public: true, profile: { name: "Ana Lee", school: "Virginia Tech", major: "Mechanical Engineering", gradTerm: "Spring", gradYear: 2027, links: { linkedin: "https://linkedin.com/in/ana" } } })).code, 200);
assert.equal((await call("u_ana", { action: "resume", name: "ana.pdf", data: Buffer.from("%PDF-1.4 test").toString("base64") })).code, 200);
assert.equal((await call("u_ana", { action: "share", on: true })).code, 200);
let anaTok = f.T("user_jobs").find((r) => r.clerk_user_id === "u_ana").resume_token;
assert.equal((await call("u_ben", { action: "profile", handle: "ben", public: true, profile: { name: "Ben Ortiz", school: "Virginia Tech", major: "Finance" } })).code, 200);
// an earlier booth-QR share (Cat chose name + school only): kept and shown exactly as shared
f.T("fair_leads").push({ id: 50, employer_key: "u_emp", student_id: "u_cat", fair_id: "vt-x", shared: { name: "Cat Wu", school: "Virginia Tech", email: null, resume: null }, note: null, created_at: "2026-11-30T12:00:00Z" });

// who can scan
assert.equal((await call("u_ben", { action: "lead_scan", token: anaTok })).code, 403, "students can't scan");
assert.equal((await call("u_pend", { action: "lead_scan", token: anaTok })).code, 403, "pending companies can't scan yet");
assert.equal((await call("u_emp", { action: "lead_scan", token: "A".repeat(24) })).code, 404, "unknown QR");

// scan → lead (no ATS yet)
let r = await call("u_emp", { action: "lead_scan", token: anaTok, fair: "vt-x" });
assert.equal(r.code, 200); assert.equal(r.body.lead.name, "Ana Lee"); assert.equal(r.body.lead.email, "ana@vt.edu", "account email when the profile shows none");
assert.equal(r.body.lead.grad, "Spring 2027"); assert.equal(r.body.lead.via, "scan"); assert.equal(r.body.lead.ats, null); assert.equal(r.body.again, false);
assert.match(r.body.lead.resume, /\/api\/me\?r=.+&go=1$/, "resume link goes straight to the file");
assert.ok(!JSON.stringify(r.body).includes("u_ana"), "no Clerk ids to the browser");
r = await call("u_emp", { action: "lead_scan", token: anaTok, fair: "vt-x" }); assert.equal(r.body.again, true);
assert.equal(leadsOf("u_emp").filter((x) => x.student_id === "u_ana").length, 1, "one lead per company + student + fair");
assert.equal(leadsOf("u_emp").find((x) => x.student_id === "u_ana").scans, 2);
r = await call("u_emp", { action: "lead_scan", handle: "ben" }); assert.equal(r.code, 200); assert.equal(r.body.lead.resume, "", "private resume isn't in the lead");
const anaId = leadsOf("u_emp").find((x) => x.student_id === "u_ana").id;
assert.equal(typeof anaId, "number");
assert.equal((await call("u_emp", { action: "lead_update", id: anaId, rating: 5, note: "Great project talk" })).body.lead.rating, 5);
r = await call("u_emp", { action: "leads" }); assert.equal(r.body.leads.length, 3);
assert.equal(r.body.leads.find((x) => x.name === "Ana Lee").note, "Great project talk");
const cat = r.body.leads.find((x) => x.name === "Cat Wu");
assert.deepEqual([cat.via, cat.email, cat.resume], ["booth", null, ""], "booth share stays exactly what the student chose");
assert.equal((await call("u_pend", { action: "leads" })).code, 403, "another company never sees Acme's leads");
assert.equal((await call("u_emp", { action: "lead_share", slug: "acme" })).code, 400, "a company can't share with its own page");
console.log("✓ fair leads: verified companies scan resume or profile QRs; one lead per student per fair; rating + notes; booth shares kept as shared");

// connect Greenhouse (v3 OAuth client credentials): bad keys refused, good keys sealed (never sent back)
ats.ghBad = true;
assert.equal((await call("u_emp", { action: "ats_save", kind: "greenhouse", clientId: "cid", secret: "sec" })).code, 400, "Greenhouse refused → not saved");
ats.ghBad = false;
r = await call("u_emp", { action: "ats_save", kind: "greenhouse", clientId: "client-1234", secret: "s3cret-value", auto: true });
assert.equal(r.code, 200); assert.deepEqual([r.body.ats.kind, r.body.ats.last4, r.body.ats.auto], ["greenhouse", "1234", true]);
const stored = f.T("employers").find((e) => e.clerk_user_id === "u_emp").ats;
assert.ok(stored.sealed && !JSON.stringify(stored).includes("s3cret-value"), "secret stored encrypted");
assert.ok(!JSON.stringify((await call("u_emp", { action: "biz_get" })).body).includes("sealed"), "never sent to the browser");
ats.calls.length = 0;
r = await call("u_emp", { action: "leads_push" }); assert.equal(r.code, 200); assert.equal(r.body.sent, 3); assert.equal(r.body.left, 0);
const cand = ats.calls.filter((c) => c.u.endsWith("/v3/candidates")).map((c) => c.json);
const anaC = cand.find((c) => c.first_name === "Ana");
assert.deepEqual([anaC.last_name, anaC.email_addresses[0].value, anaC.application.prospect], ["Lee", "ana@vt.edu", true], "a prospect with no job");
assert.ok(anaC.tags.includes("Beat the Pile")); assert.equal(anaC.social_media_addresses[0].value, "https://linkedin.com/in/ana");
assert.equal(cand.find((c) => c.first_name === "Cat").email_addresses.length, 0, "a booth share without email sends no email");
assert.ok(ats.calls.find((c) => c.u.endsWith("/v3/candidates")).auth === "Bearer gh_tok", "OAuth bearer token");
const att = ats.calls.filter((c) => c.u.endsWith("/v3/attachments")).map((c) => c.json);
assert.equal(att.length, 1, "only Ana shares a resume"); assert.equal(att[0].application_id, 7001); assert.equal(att[0].type, "resume"); assert.match(att[0].url, /token=SIGNED/);
r = await call("u_emp", { action: "leads_push" }); assert.equal(r.body.leads.length, 0, "each lead is sent once");
// auto: a new scan goes straight in
const fresh = async () => { f.T("fair_leads").splice(0); ats.calls.length = 0; };
await fresh();
r = await call("u_emp", { action: "lead_scan", token: anaTok, fair: "vt-x" });
assert.equal(r.body.lead.ats.status, "sent", "Send every scan: in Greenhouse right away"); assert.ok(ats.calls.some((c) => c.u.endsWith("/v3/candidates")));
console.log("✓ ATS Greenhouse v3: keys checked + sealed, prospects with resume, sent once, auto-send on scan");

// Lever (key + user id, multipart with the resume) and Ashby (create + uploadResume)
assert.equal((await call("u_emp", { action: "ats_save", kind: "lever", key: "lev_key_9999", userId: "nobody" })).code, 400, "unknown Lever user");
assert.equal((await call("u_emp", { action: "ats_save", kind: "lever", key: "lev_key_9999", userId: "lev-user-1", auto: false })).code, 200);
await fresh();
r = await call("u_emp", { action: "lead_scan", token: anaTok }); assert.equal(r.body.lead.ats, null, "auto off: not sent");
r = await call("u_emp", { action: "leads_push" }); assert.equal(r.body.sent, 1);
const lev = ats.calls.find((c) => c.u.startsWith("https://api.lever.co/v1/opportunities"));
assert.match(lev.u, /perform_as=lev-user-1/); assert.ok(lev.form, "multipart with the resume");
assert.equal(lev.form.get("origin"), "university"); assert.deepEqual(lev.form.getAll("sources[]"), ["Beat the Pile"]); assert.ok(lev.form.get("resumeFile"));
assert.equal(lev.auth, "Basic " + Buffer.from("lev_key_9999:").toString("base64"));
assert.equal((await call("u_emp", { action: "ats_save", kind: "ashby", key: "ash_key_7777" })).code, 200);
await fresh();
r = await call("u_emp", { action: "lead_scan", token: anaTok }); assert.equal(r.body.lead.ats.status, "sent");
assert.equal(ats.calls.find((c) => c.u.endsWith("candidate.create")).json.name, "Ana Lee");
assert.equal(ats.calls.find((c) => c.u.endsWith("candidate.uploadResume")).form.get("candidateId"), "ash-1");
// Send a test lead: one made-up candidate, nothing saved on our side, plain answer either way
await fresh();
r = await call("u_emp", { action: "ats_test" });
assert.equal(r.code, 200); assert.deepEqual([r.body.ok, r.body.name, r.body.id], [true, "Ashby", "ash-1"]);
assert.equal(ats.calls.find((c) => c.u.endsWith("candidate.create")).json.name, "Beat the Pile Test");
assert.ok(!ats.calls.some((c) => c.u.endsWith("candidate.uploadResume")), "no resume on a test lead");
assert.equal(leadsOf("u_emp").length, 0, "a test lead isn't saved as a lead");
assert.equal((await call("u_pend", { action: "ats_test" })).code, 403, "pending companies can't test");
console.log("✓ ATS test lead: one obvious test candidate, nothing saved, pending companies refused");
// a failing push is recorded with a plain reason, not lost
f.T("employers").find((e) => e.clerk_user_id === "u_emp").ats.sealed = "junk";
await fresh();
r = await call("u_emp", { action: "lead_scan", token: anaTok }); assert.equal(r.body.lead.ats.status, "failed"); assert.match(r.body.lead.ats.error, /Connect your ATS again/);
assert.equal((await call("u_emp", { action: "ats_save", off: true })).body.ats, null);
console.log("✓ ATS Lever (perform_as, multipart resume, source) + Ashby (create + uploadResume); failures kept with a reason");

// the QR hand-off: a shared resume QR opens the scanner on a business-side phone, the file for everyone else
r = await invoke(me, { method: "GET", query: { r: anaTok } });
assert.equal(r.code, 200); assert.ok(String(r.body).includes("/business/scan/?t=") && String(r.body).includes("go=1"));
assert.equal((await invoke(me, { method: "GET", query: { r: anaTok, go: "1" } })).code, 302);
// students who delete their data leave every lead list
assert.equal((await call("u_ana", { action: "delete_all", confirm: "DELETE" })).code, 200);
assert.equal(f.T("fair_leads").filter((x) => x.student_id === "u_ana").length, 0);
// owners' interest lookup: only groups of 3+ (from the booth-QR version, kept)
const many = (n, major) => Array.from({ length: n }, () => ({ starred: ["x-boeing"], saved: [], profile: { major } }));
const I = L.interestFrom([...many(3, "ME"), ...many(2, "Finance"), { starred: [], saved: ["x-boeing:9", "x-boeing:8"], profile: {} }], "x-boeing", ["x-boeing"]);
assert.equal(I.followers, 5); assert.equal(I.savers, 1); assert.deepEqual(I.majors.map((m) => m.name), ["ME"], `only groups of ${L.MIN_GROUP}+ show`);
// pages: CSV columns match, formula cells escaped, profile QR carries ?qr=1, Scan pin
const page = fs.readFileSync(new URL("../business/leads/index.html", import.meta.url), "utf8");
assert.ok(page.includes(L.CSV_COLUMNS.map((c) => JSON.stringify(c)).join(", ").slice(0, 80)), "CSV columns on the page = lib/leads.js");
assert.ok(/\^\[=\+\\-@/.test(page), "CSV cells that start like a formula are escaped");
const u = fs.readFileSync(new URL("../u/index.html", import.meta.url), "utf8");
assert.ok(u.includes('"/u/" + S.me.handle + "?qr=1"') && u.includes("/business/scan/?h="));
const coPage = fs.readFileSync(new URL("../business/company/index.html", import.meta.url), "utf8");
assert.ok(coPage.includes('action: "lead_share"') && coPage.includes("data-unshare") && coPage.includes("Include my email"), "booth share card back on /co/ (choices + take it back)");
assert.ok(page.includes("?met=") && page.includes("qrcode(") && page.includes("After-fair report"), "leads page: booth QR per fair + after-fair report");
assert.ok(fs.readFileSync(new URL("../nav.js", import.meta.url), "utf8").includes('["/business/scan/", "Scan", "scan"]'), "Scan phone pin");
assert.deepEqual(L.unseal(L.seal({ a: 1 })), { a: 1 }); assert.equal(L.unseal("x.y.z"), null);
console.log("✓ leads: QR hand-off; deleted students leave every list; interest groups of 3+; CSV columns + formula escaping; Scan pin");

// ── booth QR, restored Nov 30 next to scanning ("we want both") ──
// pure: what a student shares
const row = { handle: "ana", profile_public: true, resume_path: "x.pdf", resume_share: true, resume_token: "tok12345678901234567",
  profile: { name: "Ana Diaz", school: "Virginia Tech", major: "Mechanical Engineering", gradTerm: "Spring", gradYear: 2028, contact: { email: "ana@vt.edu" } } };
let sn = L.snapshot(row, null, {});
assert.equal(sn.email, null, "email only when ticked"); assert.equal(sn.resume, null, "resume only when ticked");
assert.equal(sn.grad, "Spring 2028"); assert.equal(sn.profile, "https://www.beatthepile.com/u/ana");
sn = L.snapshot(row, null, { email: true, resume: true });
assert.equal(sn.email, "ana@vt.edu"); assert.equal(sn.resume, "https://www.beatthepile.com/api/me?r=tok12345678901234567&go=1", "straight to the file, never the /r/ scanner link");
assert.equal(L.snapshot({ ...row, resume_share: false }, null, { resume: true }).resume, null, "resume link only while the student's QR is on");
assert.equal(L.snapshot({ ...row, profile_public: false }, null, {}).profile, null, "private profile = no link");
// share, update, status
f.T("fair_leads").splice(0);
r = await call("u_ben", { action: "lead_share", slug: "acme", fair: "vt-x", email: true, resume: true });
assert.equal(r.code, 200, JSON.stringify(r.body)); assert.equal(r.body.what.name, "Ben Ortiz"); assert.equal(r.body.what.resume, null, "Ben's resume QR is off"); assert.equal(r.body.company, "Acme");
assert.equal(leadsOf("u_emp")[0].via, "booth", "booth rows are marked");
await call("u_ben", { action: "lead_share", slug: "acme", fair: "vt-x", email: false, resume: false });
assert.equal(leadsOf("u_emp").length, 1, "sharing again updates the same row"); assert.equal(leadsOf("u_emp")[0].shared.email, null);
assert.equal((await call("u_ben", { action: "lead_share", slug: "acme2", fair: "vt-x" })).code, 404, "unverified pages can't collect shares");
assert.equal((await call("u_cat", { action: "lead_share", slug: "acme", fair: "vt-x" })).code, 400, "no name on the profile = nothing to share");
// a recruiter scanned Ben at another fair: his share there doesn't overwrite the scan, and take-back never deletes it
assert.equal((await call("u_emp", { action: "lead_scan", handle: "ben", fair: "vt-y" })).code, 200);
r = await call("u_ben", { action: "lead_share", slug: "acme", fair: "vt-y", email: true }); assert.equal(r.body.scanned, true);
assert.equal(leadsOf("u_emp").find((x) => x.fair_id === "vt-y").via, "scan");
await call("u_ben", { action: "lead_unshare", slug: "acme", fair: "vt-y" });
assert.equal(leadsOf("u_emp").filter((x) => x.fair_id === "vt-y").length, 1, "take it back never removes a scanned lead");
assert.deepEqual((await call("u_ben", { action: "lead_status", slug: "acme" })).body.fairs, ["vt-x"], "status = booth shares only");
// the company's list + after-fair report (real counts, no student ids)
r = await call("u_emp", { action: "leads" });
assert.equal(r.body.slug, "acme"); assert.equal(r.body.leads.find((x) => x.fair === "vt-x").via, "booth");
const rx = r.body.report.fairs.find((x) => x.fair === "vt-x"), ry = r.body.report.fairs.find((x) => x.fair === "vt-y");
assert.deepEqual([rx.met, rx.booth, rx.scanned, ry.met, ry.booth, ry.scanned], [1, 1, 0, 1, 0, 1]);
assert.ok("followers" in r.body.report.interest && Array.isArray(r.body.report.interest.majors));
assert.ok(!JSON.stringify(r.body).includes("u_ben"), "no student ids to the browser");
// take it back (booth row) + Delete all my data (everything)
await call("u_ben", { action: "lead_unshare", slug: "acme", fair: "vt-x" });
assert.equal(leadsOf("u_emp").filter((x) => x.fair_id === "vt-x").length, 0, "booth share taken back");
await call("u_ben", { action: "delete_all", confirm: "DELETE" });
assert.equal(leadsOf("u_emp").filter((x) => x.student_id === "u_ben").length, 0, "Delete all my data removes scans too");
const bp = fs.readFileSync(new URL("../business/index.html", import.meta.url), "utf8");
assert.ok(bp.includes("What does the booth QR do?") && bp.includes("No more paper at your booth") && bp.includes("Which ATS does it work with?") && !/\bfree\b|no fee/i.test(bp), "business page: booth + ATS copy side by side, no 'free'");
console.log("✓ booth QR back next to scanning: student chooses what to share, booth rows marked, take-back never touches scans, after-fair report");
