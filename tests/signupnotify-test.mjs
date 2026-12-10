// Dec 10 (Adam): the owners get one email for every new person: students, school staff, company pages, recruiters.
import assert from "node:assert/strict";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env(); process.env.RESEND_API_KEY = "re_test";
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_s: { email: "sam@vt.edu", role: "student" }, u_p: { email: "pat@vt.edu", role: "educator" },
  u_own: { email: "owner@example.com", role: "student" },
  u_co: { email: "jane@hitt.com", role: "employer", first_name: "Jane" }, u_rec: { email: "rob@hitt.com", role: "student" } } });
const N = await import("../lib/signupnotify.js");
const me = (await import("../api/me.js")).default;
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const mails = () => (f.calls.emails || []).filter((m) => /^New /.test(m.subject));
const VT = { school: "Virginia Tech", schoolId: 233921, major: "Mechanical Engineering", gradYear: 2028, gradTerm: "Spring" };

// ── message ──
const m = N.buildSignupMessage("student", { name: "Sam S", school: "Virginia Tech", major: "ME", grad: "Spring 2028", email: "sam@vt.edu", total: 41 });
assert.match(m.subject, /^New student on Beat the Pile: Sam S, Student at Virginia Tech$/);
assert.match(m.text, /Major: ME/); assert.match(m.text, /Accounts now: 41/);
assert.equal(m.push.body, "Sam S, Student at Virginia Tech", "push-ready");
const c = N.buildSignupMessage("company", { name: "Jane <b>", company: "HITT", title: "Campus Recruiter", website: "hitt.com" });
assert.match(c.subject, /^New business on Beat the Pile: Jane <b>, Campus Recruiter at HITT$/);
assert.ok(!c.html.includes("<b>Jane <b>") && c.html.includes("Jane &lt;b&gt;"), "escaped");
assert.match(N.buildSignupMessage("staff", { name: "Dr P", staffRole: "Academic advisor", school: "VT" }).subject, /Career specialist at VT/);
for (const x of [m, c]) assert.ok(!/—/.test(x.subject + x.text + x.html), "no em dashes");
console.log("✓ signup-notify: message says who, role, school or company");

// ── notifySignup: owners skipped, push hook, never hangs ──
let sent = [];
const deps = { ownerEmails: async () => ["a@x.com", "b@x.com"], sendEmail: async (to, mm) => sent.push([to, mm.subject]), isAdminEmail: (e) => e === "a@x.com" };
let r = await N.notifySignup("student", { name: "Sam", email: "s@x.com" }, deps);
assert.equal(r.sent, 2); assert.deepEqual(sent.map((x) => x[0]), ["a@x.com", "b@x.com"]);
sent = []; r = await N.notifySignup("student", { name: "Owner", email: "a@x.com" }, deps);
assert.equal(r.skipped, "owner"); assert.equal(sent.length, 0);
N.PUSH_SENDERS.push(async (p) => { assert.ok(p.title && p.body && p.url); });
r = await N.notifySignup("company", async () => ({ name: "J", company: "HITT" }), deps); assert.equal(r.push, 1);
N.PUSH_SENDERS.length = 0;
const t0 = Date.now();
await N.notifySignup("student", { name: "S" }, { ...deps, ownerEmails: () => new Promise(() => {}), timeoutMs: 50 });
assert.ok(Date.now() - t0 < 1000, "a stuck lookup never holds the sign-up");
r = await N.notifySignup("student", { name: "S" }, { ...deps, sendEmail: async () => { throw new Error("down"); } });
assert.equal(r.sent, 0, "a failed send never throws");
console.log("✓ signup-notify: both owners, owners' own sign-ups skipped, push hook, time limit");

// ── wired into sign-up ──
let res = await call("u_s", { action: "onboard", name: "Sam S", ...VT, heard: { src: "event" } });
assert.equal(res.code, 200);
let got = mails(); assert.equal(got.length, 2, "one per owner");
assert.deepEqual(got.map((x) => x.to[0]).sort(), ["admin@example.com", "owner@example.com"]);
assert.match(got[0].subject, /New student.*Sam S, Student at Virginia Tech/); assert.match(got[0].text, /sam@vt\.edu/); assert.match(got[0].text, /Spring 2028/);
assert.match(got[0].text, /Heard about us: At an event or presentation/, "the readable answer, not the key");
await call("u_s", { action: "onboard", name: "Sam S", ...VT });
assert.equal(mails().length, 2, "saving again is not a new person");
await call("u_p", { action: "onboard", name: "Pat P", ...VT, staff: "Professor" });
assert.match(mails().at(-1).subject, /New school staff.*Pat P, Professor at Virginia Tech/);
const before = mails().length;
await call("u_own", { action: "onboard", name: "Adam S", ...VT });
assert.equal(mails().length, before, "owners joining don't email themselves");
res = await call("u_co", { action: "biz_save", profile: { company: "HITT Contracting", website: "hitt.com", name: "Jane Doe", title: "Campus Recruiter" }, heard: { src: "event" } });
assert.equal(res.code, 200);
assert.match(mails().at(-1).subject, /New business.*Jane Doe, Campus Recruiter at HITT Contracting/); assert.match(mails().at(-1).text, /jane@hitt\.com/); assert.match(mails().at(-1).text, /Heard about us: At an event or presentation \(conference/);
const n = mails().length;
await call("u_co", { action: "biz_save", profile: { company: "HITT Contracting", website: "hitt.com", name: "Jane Doe", title: "Campus Recruiter", about: "x" } });
assert.equal(mails().length, n, "editing the page later sends nothing");
await call("u_rec", { action: "biz_save", profile: { kind: "recruiter", company: "HITT Contracting", website: "hitt.com", name: "Rob R" } });
assert.match(mails().at(-1).subject, /Rob R, Recruiter at HITT Contracting/);
console.log("✓ signup-notify: students, staff, companies and recruiters each email both owners once");
