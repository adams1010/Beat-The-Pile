// Dec 9: Fair Pass. A student with NO account shares with a booth (name, email, major, class year, resume), every next booth
// is one tap from the same phone, the recruiter sees a "Guest" lead with the resume, the morning-after email links the
// claim, and signing up afterwards moves every guest lead to the account (resume copied, profile filled). Recruiters can
// snap a paper resume (lead_paper). Unclaimed passes are deleted after 30 days.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env(); process.env.RESEND_API_KEY = "re_test";
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_emp: { email: "jane@acme.com", role: "employer", first_name: "Jane" },
  u_emp2: { email: "sam@globex.com", role: "employer", first_name: "Sam" },
  u_new: { email: "dana@vt.edu", role: "student", first_name: "Dana" } } });
const mails = [];
const real = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  if (String(u) === "https://api.resend.com/emails") { mails.push(JSON.parse(o.body)); return new Response(JSON.stringify({ id: "m1" }), { status: 200 }); }
  if (String(u).includes("token=SIGNED") && (o.method || "GET") === "GET") return new Response(Buffer.from("%PDF-1.4 signed"), { status: 200 });
  return real(u, o);
};
const me = (await import("../api/me.js")).default;
const P = await import("../lib/fairpass.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const pub = (body, ip = "1.2.3.4") => invoke(me, { method: "POST", query: { pass: "1" }, body, headers: { "x-forwarded-for": ip } });
const pdf = Buffer.from("%PDF-1.4 dana resume").toString("base64");

f.T("employers").push({ clerk_user_id: "u_emp", slug: "acme", status: "verified", domain: "acme.com", email_verified_at: "2026-11-01T00:00:00Z", fairs: ["vt-x"], profile: { company: "Acme" } });
f.T("employers").push({ clerk_user_id: "u_emp2", slug: "globex", status: "verified", domain: "globex.com", email_verified_at: "2026-11-01T00:00:00Z", fairs: ["vt-x"], profile: { company: "Globex" } });
const who = { name: "Dana Park", email: "Dana@VT.edu", major: "Industrial and Systems Engineering", grad: 2027, school: "Virginia Tech" };

// rules: 16+, name, email, real PDF, a real company page
assert.equal((await pub({ action: "pass_share", slug: "acme", fair: "vt-x", who })).code, 400, "must tick 16+");
assert.equal((await pub({ action: "pass_share", slug: "acme", fair: "vt-x", who: { ...who, email: "nope" }, age: true })).code, 400, "email required");
assert.equal((await pub({ action: "pass_share", slug: "acme", fair: "vt-x", who, age: true, resume: Buffer.from("hello").toString("base64") })).code, 400, "PDF only");
assert.equal((await pub({ action: "pass_share", slug: "nobody", fair: "vt-x", who, age: true })).code, 404, "unknown page");
const bot = await pub({ action: "pass_share", slug: "acme", who, age: true, website: "http://spam" });
assert.equal(bot.code, 200); assert.equal(f.T("fair_leads").length, 0, "honeypot: nothing saved");

// first booth: no account, no code
let r = await pub({ action: "pass_share", slug: "acme", fair: "vt-x", who, age: true, resume: pdf });
assert.equal(r.code, 200); assert.equal(r.body.company, "Acme"); assert.equal(r.body.hasResume, true);
const token = r.body.token; assert.match(token, /^[A-Za-z0-9_-]{24,64}$/);
const sid = "g:" + P.passHash(token);
assert.ok(!JSON.stringify(f.T("fair_leads")).includes(token), "only the hash is stored");
assert.ok([...f.files.keys()].includes(`resumes/guest/${sid.slice(2)}/resume.pdf`), "resume in the private bucket");
// second booth from the same phone: one tap, resume reused
r = await pub({ action: "pass_share", slug: "globex", fair: "vt-x", who, age: true, token, hasResume: true });
assert.equal(r.code, 200); assert.equal(r.body.token, token);
r = await pub({ action: "pass_share", slug: "acme", fair: "vt-x", who, age: true, token, hasResume: true });
assert.equal(r.body.again, true); assert.equal(f.T("fair_leads").filter((x) => x.student_id === sid).length, 2, "one lead per company + fair");
console.log("✓ Fair Pass: share with no account (16+, name, email, PDF), next booth is one tap, only the hash stored");

// recruiter sees a Guest lead with the resume
r = await call("u_emp", { action: "leads" });
const g = r.body.leads.find((l) => l.name === "Dana Park");
assert.equal(g.guest, true); assert.equal(g.email, "dana@vt.edu"); assert.equal(g.major, "Industrial and Systems Engineering");
assert.match(g.resume, /\/business\/scan\/\?lead=\d+$/);
assert.ok(!JSON.stringify(r.body).includes(sid), "no pass id to the browser");
r = await call("u_emp", { action: "lead_resume", id: g.id });
assert.equal(r.body.ok, true); assert.ok(Buffer.from(r.body.pdf, "base64").toString().startsWith("%PDF"));
console.log("✓ recruiter: Guest tag, email + major, resume opens in the scan page");

// status (claim page) by token and by the emailed code; a forged code fails
r = await pub({ action: "pass_status", token }); assert.equal(r.body.count, 2); assert.deepEqual(r.body.companies.sort(), ["Acme", "Globex"]);
r = await pub({ action: "pass_status", c: P.claimCode(sid.slice(2)) }); assert.equal(r.body.count, 2);
assert.equal((await pub({ action: "pass_status", c: sid.slice(2) + ".AAAAAAAAAAAAAAAAAAAAAA" })).code, 404, "forged claim link");

// morning after: one email per pass, not before 10 h, never twice
const at = Date.now();
assert.equal((await P.runPassMail(at, { sendEmail: async () => mails.push(1) })).sent, 0, "too soon: the fair isn't over");
for (const x of f.T("fair_leads")) x.created_at = new Date(at - 14 * 36e5).toISOString();
const { sendEmail } = await import("../lib/remind.js");
const rateOk = (await import("../lib/aiusage.js")).rateOk;
r = await P.runPassMail(at, { sendEmail, rateOk }); assert.equal(r.sent, 1);
const mail = mails.at(-1); assert.deepEqual(mail.to, ["dana@vt.edu"]); assert.equal(mail.subject, "Your resume is with 2 companies");
assert.ok(mail.html.includes("/pass/?c=" + encodeURIComponent(P.claimCode(sid.slice(2)))), "claim link in the email");
assert.ok(!mail.html.includes(token), "the device token never goes in email");
assert.equal((await P.runPassMail(at, { sendEmail, rateOk })).sent, 0, "sent once");
console.log("✓ morning-after email: Your resume is with 2 companies + claim link, once");

// the account comes after: claim moves everything (6-digit code happened at sign-up, after the fair)
f.T("fair_leads").push({ id: 999, employer_key: "u_emp2", student_id: "u_new", fair_id: "vt-x", shared: { name: "Dana" }, via: "booth", created_at: new Date().toISOString() });
r = await call("u_new", { action: "pass_claim", c: P.claimCode(sid.slice(2)) });
assert.equal(r.code, 200); assert.equal(r.body.moved, 1, "Globex already had her: that guest row is dropped, Acme moves"); assert.equal(r.body.resume, true);
assert.equal(f.T("fair_leads").filter((x) => x.student_id === sid).length, 0, "no guest rows left");
assert.ok(f.T("fair_leads").some((x) => x.student_id === "u_new" && x.employer_key === "u_emp" && x.shared.resume === "pass"));
const row = f.T("user_jobs").find((x) => x.clerk_user_id === "u_new");
assert.equal(row.profile.name, "Dana Park"); assert.equal(row.profile.major, "Industrial and Systems Engineering"); assert.equal(row.profile.gradYear, "2027");
assert.equal(row.resume_share, false, "copied resume starts private"); assert.equal(row.resume_path, "u_new/resume.pdf");
const keys = [...f.files.keys()];
assert.ok(keys.includes("resumes/u_new/pass.pdf") && keys.includes("resumes/u_new/resume.pdf"));
assert.ok(!keys.includes(`resumes/guest/${sid.slice(2)}/resume.pdf`), "guest file removed");
r = await call("u_emp", { action: "leads" });
const now = r.body.leads.find((l) => l.name === "Dana Park"); assert.equal(now.guest, false, "no longer a guest");
assert.equal((await call("u_emp", { action: "lead_resume", id: now.id })).body.ok, true, "the company still has the resume she gave them");
assert.equal((await call("u_new", { action: "pass_claim", token })).body.already, true, "claiming twice is harmless");
console.log("✓ claim after the fair: leads move, duplicates dropped, resume copied (private), profile filled");

// recruiter snaps a paper resume for a student with no phone
assert.equal((await call("u_new", { action: "lead_paper", who: { name: "Eli" }, pdf })).code, 403, "students can't");
assert.equal((await call("u_emp", { action: "lead_paper", fair: "vt-x", who: { name: "Eli Stone", email: "eli@vt.edu" }, pdf })).code, 200);
const paper = f.T("fair_leads").find((x) => x.shared?.name === "Eli Stone");
assert.ok(paper.student_id.startsWith("g:") && paper.via === "scan" && paper.shared.resume === "pass" && paper.by_user === "u_emp");
console.log("✓ paper resume: the recruiter snaps it, a guest lead with the resume (claim email goes out next morning)");

// 30 days after the last share: unclaimed passes are deleted, rows + file
paper.created_at = new Date(at - 31 * 864e5).toISOString();
r = await P.runPassCleanup(at, { deletePdf: async (p) => f.files.delete("resumes/" + p) });
assert.equal(r.removed, 1); assert.ok(!f.T("fair_leads").includes(paper));
assert.ok(![...f.files.keys()].some((k) => k.includes(paper.student_id.slice(2))));
console.log("✓ unclaimed passes deleted 30 days after the last share");

// the pages exist and say what they must
const page = fs.readFileSync(new URL("../pass/index.html", import.meta.url), "utf8");
for (const s of ["16 or older", "No account needed", "pass_share", "pass_claim", "btp_fairpass", "Brought to you by Beat the Pile"]) assert.ok(page.includes(s), "pass page: " + s);
const station = fs.readFileSync(new URL("../business/station/index.html", import.meta.url), "utf8");
for (const s of ["/pass/?co=", "leads_today", "Brought to you by Beat the Pile"]) assert.ok(station.includes(s), "station: " + s);
console.log("✓ /pass/ and /business/station/ pages");
