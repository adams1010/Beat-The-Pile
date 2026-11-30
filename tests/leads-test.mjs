// Booth QR + lead list + after-fair report (Nov 30 2026). Students choose what they share; employers (verified only) see
// exactly that, plus real counts; groups under 3 students never show; Delete all my data removes every share.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_emp: { email: "jane@boeing.com", role: "employer" }, u_new: { email: "raj@acme.com", role: "employer" },
  u_ana: { email: "ana@vt.edu", role: "student" }, u_ben: { email: "ben@vt.edu", role: "student" } } });
const me = (await import("../api/me.js")).default;
const { snapshot, interestFrom, MIN_GROUP } = await import("../lib/leads.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });

// pure: what gets shared
const row = { handle: "ana", profile_public: true, resume_path: "x.pdf", resume_share: true, resume_token: "tok123",
  profile: { name: "Ana Diaz", school: "Virginia Tech", major: "Mechanical Engineering", gradTerm: "Spring", gradYear: 2028, contact: { email: "ana@vt.edu" } } };
let s = snapshot(row, null, {});
assert.equal(s.email, null, "email only when ticked"); assert.equal(s.resume, null, "resume only when ticked");
assert.equal(s.grad, "Spring 2028"); assert.equal(s.profile, "https://www.beatthepile.com/u/ana");
s = snapshot(row, null, { email: true, resume: true });
assert.equal(s.email, "ana@vt.edu"); assert.equal(s.resume, "https://www.beatthepile.com/r/tok123");
assert.equal(snapshot({ ...row, resume_share: false }, null, { resume: true }).resume, null, "resume link only while the student's QR is on");
assert.equal(snapshot({ ...row, profile_public: false }, null, {}).profile, null, "private profile = no link");
// counts: groups under 3 are hidden
const many = (n, major) => Array.from({ length: n }, () => ({ starred: ["x-boeing"], saved: [], profile: { major, school: "VT" } }));
const I = interestFrom([...many(3, "ME"), ...many(2, "Finance"), { starred: [], saved: ["x-boeing:9", "x-boeing:8"], profile: {} }], "x-boeing", ["x-boeing"]);
assert.equal(I.followers, 5); assert.equal(I.savers, 1); assert.equal(I.savedRoles, 2);
assert.deepEqual(I.majors.map((m) => m.name), ["ME"], `only groups of ${MIN_GROUP}+ show`);
console.log("✓ leads: students share only what they tick; counts hide groups under 3");

// setup: a verified page + a student
f.T("employers").push({ clerk_user_id: "u_emp", status: "verified", slug: "boeing", company_id: "x-boeing", fairs: ["vt-expo-s27"], profile: { company: "Boeing", kind: "company" } });
f.T("employers").push({ clerk_user_id: "u_new", status: "pending", slug: "acme", profile: { company: "Acme", kind: "company" } });
f.T("user_jobs").push({ clerk_user_id: "u_ana", ...row, starred: ["x-boeing"], saved: ["x-boeing:1"], apps: [], version: 0, orbit_fair: "vt-expo-s27", orbit_fair_on: true });

let r = await call("u_ana", { action: "lead_share", slug: "boeing", fair: "vt-expo-s27", email: true, resume: true });
assert.equal(r.code, 200, JSON.stringify(r.body)); assert.equal(r.body.what.email, "ana@vt.edu"); assert.equal(r.body.company, "Boeing");
r = await call("u_ana", { action: "lead_share", slug: "boeing", fair: "vt-expo-s27", email: false, resume: false });
assert.equal(f.T("fair_leads").length, 1, "sharing again updates the same row"); assert.equal(f.T("fair_leads")[0].shared.email, null);
r = await call("u_ana", { action: "lead_status", slug: "boeing" }); assert.deepEqual(r.body.fairs, ["vt-expo-s27"]);
r = await call("u_ana", { action: "lead_share", slug: "acme", fair: "" }); assert.equal(r.code, 404, "unverified pages can't collect leads");
r = await call("u_ben", { action: "lead_share", slug: "boeing" }); assert.equal(r.code, 400, "no name on the profile = nothing to share");
console.log("✓ leads: share, update, status; unverified pages and nameless profiles refused");

// employer side
r = await call("u_emp", { action: "biz_leads" });
assert.equal(r.code, 200); assert.equal(r.body.leads.length, 1); assert.equal(r.body.leads[0].name, "Ana Diaz");
assert.ok(!JSON.stringify(r.body).includes("u_ana"), "the browser never sees student ids");
const fr = r.body.report.fairs.find((x) => x.fair === "vt-expo-s27"); assert.equal(fr.going, 1); assert.equal(fr.met, 1);
assert.equal(r.body.report.interest.followers, 1); assert.equal(r.body.report.interest.savers, 1);
const id = r.body.leads[0].id;
r = await call("u_emp", { action: "biz_lead_note", id, note: "Strong fit" }); assert.equal(r.code, 200); assert.equal(f.T("fair_leads")[0].note, "Strong fit");
r = await call("u_new", { action: "biz_leads" }); assert.equal(r.code, 403, "verified pages only");
r = await call("u_new", { action: "biz_lead_note", id, note: "x" }); assert.equal(r.code, 403);
assert.equal(f.T("fair_leads")[0].note, "Strong fit", "nobody else can touch the note");
console.log("✓ leads: verified employer sees the list + real report; others refused; no student ids leak");

// the student can take it back, and Delete all my data removes everything
r = await call("u_ana", { action: "lead_unshare", slug: "boeing", fair: "vt-expo-s27" }); assert.equal(f.T("fair_leads").length, 0);
await call("u_ana", { action: "lead_share", slug: "boeing", fair: "vt-expo-s27" });
r = await call("u_ana", { action: "delete_all", confirm: "DELETE" }); assert.equal(r.code, 200); assert.equal(f.T("fair_leads").length, 0, "delete all removes shares");
console.log("✓ leads: take it back + Delete all my data");

// pages
const co = fs.readFileSync(new URL("../business/company/index.html", import.meta.url), "utf8"), lp = fs.readFileSync(new URL("../business/leads/index.html", import.meta.url), "utf8");
assert.ok(co.includes('action: "lead_share"') && co.includes("data-unshare") && co.includes("Include my email"), "/co/ share card with choices + take back");
assert.ok(lp.includes("Download CSV") && lp.includes("?met=") && lp.includes("qrcode(") && lp.includes('action: "biz_leads"'), "leads page: QR per fair, list, CSV");
assert.ok(fs.readFileSync(new URL("../nav.js", import.meta.url), "utf8").includes('["/business/leads/", "Leads", "leads"]'), "employer top bar has Leads");
assert.ok(fs.readFileSync(new URL("../supabase/leads.sql", import.meta.url), "utf8").includes("enable row level security"));
console.log("✓ leads: pages wired");

// Nov 30: info sessions + events on company pages, and the business pitch
const { cleanEvents, upcomingEvents } = await import("../lib/employer.js");
const ev = cleanEvents([{ title: "Info session", date: "2099-01-10", time: "6 PM", link: "http://x.com" }, { title: "Old", date: "2000-01-01" }, { title: "", date: "2099-01-01" }, { title: "Bad date", date: "soon" }]);
assert.equal(ev.length, 2); assert.equal(ev[0].link, "https://x.com", "links are upgraded to https");
assert.deepEqual(upcomingEvents(ev).map((e) => e.title), ["Info session"], "past events hide");
const bp = fs.readFileSync(new URL("../business/index.html", import.meta.url), "utf8");
assert.ok(bp.includes("What does the booth QR do?") && bp.includes("25 new conversations a day") && !/\bfree\b|no fee/i.test(bp), "business pitch: booth QR, spam limits, no 'free' wording");
console.log("✓ events: cleaned, https only, past ones hidden; business page pitch updated");
