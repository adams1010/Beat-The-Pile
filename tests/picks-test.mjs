// Dec 1: Advisor picks (lib/picks.js, /picks/). Verified faculty/staff post opportunities for students at their school;
// students see them (their major first, past deadlines hidden); the advisor sees totals of opens, never who.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_adv: { email: "alyssa@vt.edu", role: "student", first_name: "Alyssa" },
  u_stu: { email: "sam@vt.edu", role: "student", first_name: "Sam" },
  u_own: { email: "owner@example.com", role: "student", first_name: "Adam" },
  u_fin: { email: "fin@vt.edu", role: "student", first_name: "Fia" } } });
const me = (await import("../api/me.js")).default;
const P = await import("../lib/picks.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const get = (query) => invoke(me, { method: "GET", query });
const VT = 233921;

// a verified advisor (badge set by the owners' staff check), a plain student, an owner
f.T("user_jobs").push({ clerk_user_id: "u_adv", handle: "alyssa", version: 1, profile: { name: "Alyssa Rametta", school: "Virginia Tech", schoolId: VT, staff: "Academic advisor",
  staffVerified: { school: "Virginia Tech", schoolId: VT, role: "Academic advisor", at: "2026-11-20T00:00:00Z" } } });
f.T("user_jobs").push({ clerk_user_id: "u_stu", handle: "sam", version: 1, profile: { name: "Sam", school: "Virginia Tech", schoolId: VT, major: "Mechanical Engineering" } });
f.T("user_jobs").push({ clerk_user_id: "u_fin", handle: "fia", version: 1, profile: { name: "Fia", school: "Virginia Tech", schoolId: VT, major: "Finance", gradYear: 2028 } });
f.T("user_jobs").push({ clerk_user_id: "u_own", handle: "adam", version: 1, profile: { name: "Adam", school: "Virginia Tech", schoolId: VT } });

// who can post
let r = await call("u_stu", { action: "picks_mine" }); assert.equal(r.code, 200); assert.equal(r.body.can, false);
assert.equal((await call("u_stu", { action: "picks_save", pick: { title: "Fake", url: "https://x.com" } })).code, 403, "students can't post");
r = await call("u_adv", { action: "picks_mine" }); assert.deepEqual([r.body.can, r.body.schoolId, r.body.label], [true, VT, "Career specialist · Virginia Tech"]);
r = await call("u_own", { action: "picks_mine" }); assert.deepEqual([r.body.can, r.body.label], [true, "Beat the Pile team"], "owners can try it, labeled as the team");

// cleaning
assert.match(P.cleanPick({ title: "x", url: "https://a.com" }).error, /title/);
assert.match(P.cleanPick({ title: "Real", url: "http://a.com" }).error, /https/, "https only");
assert.match(P.cleanPick({ title: "Real", url: "javascript:alert(1)" }).error, /https/);
assert.equal(P.cleanPick({ title: "Real", url: "https://a.com", kind: "weird" }).pick.kind, "other");

// post three: one for ME, one for every major, one already past its deadline
r = await call("u_adv", { action: "picks_save", pick: { title: "Boeing ME intern", org: "Boeing", url: "https://jobs.boeing.com/x", kind: "internship", majors: "Mechanical Engineering, Aerospace Engineering", deadline: "2099-01-15", note: "Good for sophomores" } });
assert.equal(r.code, 200); const boeing = r.body.pick.id; assert.match(boeing, /^[a-f0-9]{10}$/);
r = await call("u_adv", { action: "picks_save", pick: { title: "Resume workshop", url: "https://career.vt.edu/w", kind: "event" } }); assert.equal(r.code, 200);
r = await call("u_adv", { action: "picks_save", pick: { title: "Old one", url: "https://a.com/old", kind: "research", majors: ["Finance"], deadline: "2020-01-01" } }); assert.equal(r.code, 200);
r = await call("u_adv", { action: "picks_save", pick: { title: "Finance intern", url: "https://bank.com/x", kind: "internship", majors: ["Finance"] } }); assert.equal(r.code, 200);

// a profile save never drops the picks
assert.equal((await call("u_adv", { action: "profile", handle: "alyssa", public: true, profile: { name: "Alyssa Rametta", school: "Virginia Tech", schoolId: VT, staff: "Academic advisor" } })).code, 200);
assert.equal(f.T("user_jobs").find((x) => x.clerk_user_id === "u_adv").profile.picks.length, 4, "picks kept across profile saves");

// students see them: past deadline hidden, their major first
r = await get({ picks: String(VT), major: "Mechanical Engineering" });
assert.equal(r.code, 200); assert.equal(r.body.school, "Virginia Tech");
assert.ok(!r.body.picks.some((p) => p.title === "Old one"), "past deadlines are hidden");
assert.deepEqual(r.body.picks.map((p) => [p.title, p.fit]), [["Resume workshop", true], ["Boeing ME intern", true], ["Finance intern", false]], "every-major + my major first, newest first");
assert.equal(r.body.picks[1].by.label, "Career specialist · Virginia Tech");
assert.ok(!JSON.stringify(r.body).includes("u_adv"), "no Clerk ids");
assert.equal((await get({ picks: "999999" })).body.picks.length, 0, "another school sees none");
assert.equal(P.fits({ majors: ["Aerospace Engineering"] }, "Mechanical Engineering"), true, "close majors match by job area");
assert.equal(P.fits({ majors: ["Finance"] }, "Mechanical Engineering"), false);

// opens: totals only, shown to the advisor
for (let i = 0; i < 3; i++) assert.equal((await get({ pickclick: boeing })).code, 204);
assert.equal((await get({ pickclick: "not-an-id" })).code, 204, "junk ids answer 204 and count nothing");
r = await call("u_adv", { action: "picks_mine" });
assert.deepEqual(r.body.picks.find((p) => p.id === boeing).clicks, { all: 3, d30: 3 });
assert.ok(f.T("apply_clicks").every((x) => x.kind === "pick"), "stored as kind pick");
assert.ok(fs.readFileSync(new URL("../lib/audience.js", import.meta.url), "utf8").includes("kind=neq.pick"), "picks never count as Apply clicks");

// edit + delete
r = await call("u_adv", { action: "picks_save", pick: { id: boeing, title: "Boeing ME intern (2027)", url: "https://jobs.boeing.com/x", kind: "internship" } });
assert.equal(r.code, 200); assert.equal(f.T("user_jobs").find((x) => x.clerk_user_id === "u_adv").profile.picks.filter((p) => p.id === boeing).length, 1, "edit in place");
assert.equal((await call("u_adv", { action: "picks_delete", id: boeing })).code, 200);
assert.ok(!(await get({ picks: String(VT) })).body.picks.some((p) => p.id === boeing));

// Dec 2: targeted posts (only these majors / class years), RSVPs, reach, fairs, weekly email
const aget = (sub, query) => invoke(me, { method: "GET", query, headers: { authorization: "Bearer " + tok(sub) } });
r = await call("u_adv", { action: "picks_save", pick: { kind: "event", title: "ME Industry Night", date: "2099-02-10", time: "6:00 PM", place: "Goodwin Hall", companies: ["HITT", "Clark"], majors: ["Mechanical Engineering"], only: true, rsvp: true } });
assert.equal(r.code, 200); const night = r.body.pick.id;
assert.ok(!(await get({ picks: String(VT), major: "Mechanical Engineering" })).body.picks.some((p) => p.id === night), "signed out never sees a targeted post, whatever major it claims");
assert.ok(!(await aget("u_fin", { picks: String(VT) })).body.picks.some((p) => p.id === night), "a finance student doesn't see the ME-only event");
r = await aget("u_stu", { picks: String(VT) }); const seen = r.body.picks.find((p) => p.id === night);
assert.ok(seen && seen.only && seen.rsvp && seen.companies.length === 2, "the ME student sees it, from their own profile major");
assert.equal(P.visibleTo({ only: true, years: [2028] }, { grad: 2028 }), true); assert.equal(P.visibleTo({ only: true, years: [2028] }, { grad: 2029 }), false, "class years filter too");
r = await call("u_stu", { action: "picks_rsvp", id: night, on: true }); assert.deepEqual([r.code, r.body.going, r.body.count], [200, true, 1]);
assert.equal((await call("u_stu", { action: "picks_rsvp", id: night, on: true })).body.count, 1, "RSVP twice = still one");
assert.equal((await call("u_fin", { action: "picks_rsvp", id: night, on: true })).code, 403, "other majors can't RSVP");
assert.equal((await aget("u_stu", { picks: String(VT) })).body.picks.find((p) => p.id === night).mine, true);
r = await call("u_adv", { action: "picks_mine" }); const mine = r.body.picks.find((p) => p.id === night);
assert.deepEqual([mine.going, mine.goingList[0].name, mine.goingList[0].major], [1, "Sam", "Mechanical Engineering"], "the advisor gets the RSVP list");
assert.ok(!JSON.stringify(r.body).includes("u_stu"), "no Clerk ids in the RSVP list");
assert.equal((await call("u_stu", { action: "picks_rsvp", id: night, on: false })).body.count, 0, "un-RSVP");
assert.equal((await call("u_stu", { action: "adv_reach" })).code, 403, "only verified staff see reach");
r = await call("u_adv", { action: "adv_reach" }); assert.equal(r.code, 200); assert.ok(r.body.total >= 2 && Array.isArray(r.body.majors) && Array.isArray(r.body.years));
assert.ok(!JSON.stringify(r.body).includes("Sam"), "reach is counts only");
assert.equal((await call("u_stu", { action: "adv_fairs" })).code, 403);
r = await call("u_adv", { action: "adv_fairs" }); assert.equal(r.code, 200); assert.ok(Array.isArray(r.body.fairs));
const A = await import("../lib/advisors.js");
assert.equal(A.fairEnd({ when: "Sep 15–17, 2026 · employers recruiting MEs" }), "2026-09-17", "a fair with only a 'when' text still ends");
assert.ok(r.body.fairs.every((x) => (A.fairEnd(x) || "9999") >= new Date().toISOString().slice(0, 10)), "past fairs never show as upcoming");
const cons = r.body.fairs.find((x) => /construction/i.test(x.name) && !x.listed.length);
const expo = (r.body.past || []).find((x) => x.id === "vt-expo");
assert.ok(expo && expo.past && expo.listed.length > 50, "past fairs stay available (Expo keeps its company list for demos)");
assert.ok(!r.body.fairs.some((x) => x.id === "vt-expo"), "…but not mixed into the upcoming list");
if (cons) assert.ok(cons.last && cons.last.term && cons.last.listed.length, "an unposted fair carries last time's list, labeled with its term");
const em = await P.picksForEmail({ schoolId: VT, major: "Mechanical Engineering" }, "2000-01-01");
assert.ok(em.some((p) => p.id === night) && !(await P.picksForEmail({ schoolId: VT, major: "Finance" }, "2000-01-01")).some((p) => p.id === night), "weekly email follows the same targeting");
const { buildAlert } = await import("../lib/alerts.js");
const mail = buildAlert({ alert_major: "mechanical" }, [], "tok", em);
assert.ok(mail.html.includes("Outreach opportunities") && mail.html.includes("ME Industry Night") && mail.text.includes(`/picks/?school=${VT}#p-`), "advisor posts go in the weekly email");

// the pages + links
const page = fs.readFileSync(new URL("../picks/index.html", import.meta.url), "utf8");
assert.ok(page.includes("pickclick") && page.includes("picks_rsvp") && page.includes("text/calendar") && page.includes("Authorization"), "/picks/ counts opens, RSVPs, adds to calendar, asks with the student's own sign-in");
const hub = fs.readFileSync(new URL("../advisors/index.html", import.meta.url), "utf8");
for (const k of ["picks_save", "picks_delete", "adv_reach", "adv_fairs", "Only the majors and years I pick", "staff_email_start", "staff_submit", "?setup=demo", "/start/?role=advisor", "Totals"]) assert.ok(hub.includes(k), "/advisors/ has " + k);
assert.ok(fs.readFileSync(new URL("../jobs/index.html", import.meta.url), "utf8").includes('id="advp"'), "/jobs shows picks at your school");
assert.ok(fs.readFileSync(new URL("../consent.js", import.meta.url), "utf8").includes("/advisors/"), "footer link");
console.log("✓ advisor hub: verified staff post to only the majors/years they pick, students RSVP + see only theirs, reach + fairs for staff, posts ride the weekly email");

// Dec 2: advisors sign up and verify on the hub itself; owners hear about each request, the advisor hears the decision
{ const st = fs.readFileSync(new URL("../start/index.html", import.meta.url), "utf8");
  assert.ok(st.includes('advisor: "educator"') && st.includes('staff ? "/advisors/" : "/"'), "/start/?role=advisor makes a school staff account and lands on the hub");
  const sc = await import("../lib/staffcheck.js");
  const ok = sc.decisionEmail("verified", { role: "Academic advisor", school: "Virginia Tech" });
  assert.ok(/Career specialist hub is ready/.test(ok.subject) && ok.html.includes("/advisors/") && !/—/.test(ok.text + ok.html), "approval email links the hub");
  const no = sc.decisionEmail("rejected", { role: "Professor", school: "VT" }, "not a directory page");
  assert.ok(no.text.includes("not a directory page") && no.html.includes("Try again"), "rejection email says why");
  console.log("✓ advisors sign up on /start/?role=advisor and verify on the hub; emails both ways"); }
// Dec 3 (owner): owners see a box on the hub with the two ways to go through it like an advisor
{ const fs = await import("node:fs"); const h = fs.readFileSync(new URL("../advisors/index.html", import.meta.url), "utf8");
  for (const k of ["You're seeing this as the Beat the Pile team", "/advisors/?setup=demo", "/business/admin/#staffAdmin", "Make a real test career specialist account"]) if (!h.includes(k)) throw new Error("owner box missing " + k);
  console.log("✓ owners: test-advisor box on the hub"); }
