// Dec 2: the advisor Monday email (lib/advisormail.js) + the hub's switch and "Send me one now", the RSVP list on the page,
// and /picks/ Add to calendar as a Google / Apple / Outlook menu.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env(); process.env.RESEND_API_KEY = "re_test";
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: { u_a: { email: "alyssa@vt.edu", role: "student" }, u_b: { email: "bo@vt.edu", role: "student" }, u_s: { email: "sam@vt.edu", role: "student" } } });
const sent = []; const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opt) => { if (String(url).includes("api.resend.com")) { sent.push(JSON.parse(opt.body)); return new Response("{}", { status: 200 }); } return realFetch(url, opt); };
const me = (await import("../api/me.js")).default;
const M = await import("../lib/advisormail.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const VT = 233921;
f.T("user_jobs").push({ clerk_user_id: "u_a", handle: "alyssa", version: 1, profile: { name: "Alyssa Rametta", schoolId: VT, staffVerified: { schoolId: VT, role: "Academic advisor" },
  picks: [{ id: "pk1", title: "HITT info session", kind: "event", majors: ["Mechanical Engineering"], date: "2099-02-01", rsvp: true, going: [{ name: "Sam" }] }] } });
f.T("user_jobs").push({ clerk_user_id: "u_b", handle: "bo", version: 1, profile: { name: "Bo", schoolId: VT, staffVerified: { schoolId: VT, role: "Professor" }, advMail: { off: true } } });
f.T("user_jobs").push({ clerk_user_id: "u_s", handle: "sam", version: 1, alert_on: true, profile: { name: "Sam", schoolId: VT, major: "Mechanical Engineering", gradYear: 2028 } });
const now = Date.now();
f.T("listings").push({ id: "acme:1", company_id: "acme", company: "Acme", title: "Mechanical Engineering Intern", location: "Blacksburg, VA", state: "VA", kind: "intern", field: "mechanical", first_seen: new Date(now - 864e5).toISOString(), closed_at: null, url: "https://acme.com/j/1" },
  { id: "acme:2", company_id: "acme", company: "Acme", title: "ME Intern", location: "Austin, TX", state: "TX", kind: "intern", field: "mechanical", first_seen: new Date(now - 2 * 864e5).toISOString(), closed_at: null, url: "https://acme.com/j/2" },
  { id: "acme:3", company_id: "acme", company: "Acme", title: "Old ME Intern", location: "Richmond, VA", state: "VA", kind: "intern", field: "mechanical", first_seen: new Date(now - 30 * 864e5).toISOString(), closed_at: null, url: "https://acme.com/j/3" });

// what it says
assert.deepEqual(M.majorsFor({ picks: [{ majors: ["A", "B"] }, { majors: ["B", "C"] }] }, {}), ["A", "B", "C"]);
assert.deepEqual(M.majorsFor({}, { majors: [{ name: "X" }, { name: "Y" }, { name: "Z" }, { name: "W" }] }), ["X", "Y", "Z"], "no posts yet: the school's biggest majors");
const d = await M.digestFor(f.T("user_jobs")[0].profile, now);
assert.equal(d.st, "VA"); assert.equal(d.jobs.all, 2, "this week only"); assert.equal(d.jobs.near, 1, "in the school's state");
assert.equal(d.posts[0].going, 1); assert.equal(d.students, 1);
const mail = M.buildDigest(d, "tok123");
assert.match(mail.subject, /^2 new internships this week for Mechanical Engineering students$/);
assert.match(mail.html, /Good morning, Alyssa/); assert.match(mail.html, /Post to your students/); assert.match(mail.html, /k=advisor/);
assert.ok(!mail.html.includes("Sam"), "no student names"); assert.ok(!/—/.test(mail.html + mail.subject), "no em dashes");
assert.equal(M.isMonday(Date.parse("2026-12-07T15:00:00Z")), true); assert.equal(M.isMonday(Date.parse("2026-12-08T15:00:00Z")), false);

// the Monday run: verified advisors only, not the one who turned it off, once a week
let r = await M.runAdvisorDigest(Date.parse("2026-12-08T15:00:00Z"), { mutate: (await import("../lib/userdata.js")).mutate });
assert.equal(r.skipped, "not Monday");
const { mutate } = await import("../lib/userdata.js");
r = await M.runAdvisorDigest(now, { mutate, force: true });
assert.equal(r.advisors, 1); assert.equal(r.sent, 1); assert.equal(sent.length, 1); assert.deepEqual(sent[0].to, ["alyssa@vt.edu"]);
assert.ok(sent[0].headers["List-Unsubscribe"].includes("k=advisor"));
r = await M.runAdvisorDigest(now + 3600e3, { mutate, force: true }); assert.equal(r.sent, 0, "at most one a week");
assert.ok(f.T("user_jobs")[0].profile.advMail.last && f.T("user_jobs")[0].remind_unsub, "remembers when, has an unsubscribe token");

// hub: switch + test
r = await call("u_s", { action: "adv_mail", on: false }); assert.equal(r.code, 403, "advisors only");
r = await call("u_a", { action: "adv_mail_test" }); assert.equal(r.code, 200); assert.equal(sent.length, 2); assert.match(r.body.to, /^a…@vt\.edu$/);
r = await call("u_a", { action: "adv_mail", on: false }); assert.equal(r.body.on, false);
assert.equal(f.T("user_jobs")[0].profile.advMail.off, true);
r = await call("u_a", { action: "picks_mine" }); assert.equal(r.body.mail, false);
// a profile save keeps the server-owned setting
await call("u_a", { action: "profile", handle: "alyssa", public: true, profile: { name: "Alyssa Rametta", school: "Virginia Tech" } });
assert.equal(f.T("user_jobs")[0].profile.advMail?.off, true, "kept across profile saves");
// unsubscribe link (POST)
await call("u_a", { action: "adv_mail", on: true });
const t = f.T("user_jobs")[0].remind_unsub;
r = await invoke(me, { method: "POST", query: { unsub: t, k: "advisor" }, headers: {} }); assert.equal(r.code, 200);
assert.equal(f.T("user_jobs")[0].profile.advMail.off, true, "one-click unsubscribe turns it off");

// pages
const hub = read("advisors/index.html");
assert.match(hub, /Your Monday email/); assert.match(hub, /action: "adv_mail_test"/);
assert.match(hub, /See who's going/, "the RSVP list opens on the page"); assert.match(hub, /Download for Excel/);
const pk = read("picks/index.html");
assert.match(pk, /calendar\.google\.com\/calendar\/render/); assert.match(pk, /Apple Calendar/); assert.match(pk, /outlook\.office\.com/);
assert.ok(pk.indexOf("Google Calendar") < pk.indexOf("Apple Calendar"), "Google first");
globalThis.fetch = realFetch;
console.log("advisormail-test ok");
