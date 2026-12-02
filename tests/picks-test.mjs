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
  u_own: { email: "owner@example.com", role: "student", first_name: "Adam" } } });
const me = (await import("../api/me.js")).default;
const P = await import("../lib/picks.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const get = (query) => invoke(me, { method: "GET", query });
const VT = 233921;

// a verified advisor (badge set by the owners' staff check), a plain student, an owner
f.T("user_jobs").push({ clerk_user_id: "u_adv", handle: "alyssa", version: 1, profile: { name: "Alyssa Rametta", school: "Virginia Tech", schoolId: VT, staff: "Academic advisor",
  staffVerified: { school: "Virginia Tech", schoolId: VT, role: "Academic advisor", at: "2026-11-20T00:00:00Z" } } });
f.T("user_jobs").push({ clerk_user_id: "u_stu", handle: "sam", version: 1, profile: { name: "Sam", school: "Virginia Tech", schoolId: VT, major: "Mechanical Engineering" } });
f.T("user_jobs").push({ clerk_user_id: "u_own", handle: "adam", version: 1, profile: { name: "Adam", school: "Virginia Tech", schoolId: VT } });

// who can post
let r = await call("u_stu", { action: "picks_mine" }); assert.equal(r.code, 200); assert.equal(r.body.can, false);
assert.equal((await call("u_stu", { action: "picks_save", pick: { title: "Fake", url: "https://x.com" } })).code, 403, "students can't post");
r = await call("u_adv", { action: "picks_mine" }); assert.deepEqual([r.body.can, r.body.schoolId, r.body.label], [true, VT, "Academic advisor · Virginia Tech"]);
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
assert.equal(r.body.picks[1].by.label, "Academic advisor · Virginia Tech");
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

// the page + links
const page = fs.readFileSync(new URL("../picks/index.html", import.meta.url), "utf8");
assert.ok(page.includes("picks_save") && page.includes("pickclick") && page.includes("Totals only"), "/picks/ posts, counts opens, says totals only");
assert.ok(fs.readFileSync(new URL("../jobs/index.html", import.meta.url), "utf8").includes('id="advp"'), "/jobs shows picks at your school");
assert.ok(fs.readFileSync(new URL("../consent.js", import.meta.url), "utf8").includes("/picks/"), "footer link");
console.log("✓ advisor picks: verified staff (or owners) post, students see their school's (major first, past deadlines hidden), opens are totals only");
