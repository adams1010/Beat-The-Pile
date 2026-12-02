// Nov 30 (owners: "add all of it, perfect the business side so employers have to be on it"):
// Apply-link source tag · "Claim your page" · "<Company> just opened internships" emails · info-session RSVPs + reminders ·
// one lead list per company team (with who scanned) · pipeline stages · live fair-day counter · message the students you met.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env(); process.env.RESEND_API_KEY = "re_test";
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

// ── 1. source tag (lib/srctag.js, plain script) ──
await import("../lib/srctag.js");
const tag = globalThis.btpSrc;
assert.equal(tag("https://acme.wd5.myworkdayjobs.com/en-US/careers/job/X_1"), "https://acme.wd5.myworkdayjobs.com/en-US/careers/job/X_1?utm_source=beatthepile&utm_medium=job_board");
assert.match(tag("https://jobs.lever.co/acme/123"), /utm_source=beatthepile.*lever-source=Beat\+the\+Pile/, "Lever gets its own source parameter");
assert.match(tag("https://boards.greenhouse.io/acme/jobs/1?gh_jid=1#app"), /gh_jid=1&utm_source=beatthepile&utm_medium=job_board#app/, "keeps the job's own query and anchor");
assert.equal(tag("https://jobs.ashbyhq.com/acme/1?utm_source=linkedin"), "https://jobs.ashbyhq.com/acme/1?utm_source=linkedin", "an existing tag wins");
assert.equal(tag("https://www.beatthepile.com/jobs/"), "https://www.beatthepile.com/jobs/", "our own pages untouched");
assert.equal(tag("https://acme.com/careers/apply"), "https://acme.com/careers/apply", "unknown hosts untouched");
assert.match(tag("https://acme.com/careers/apply", true), /utm_source=beatthepile/, "data-apply links (jobs a company posted) are tagged");
assert.equal(tag("mailto:jobs@acme.com", true), "mailto:jobs@acme.com");
assert.ok(read("nav.js").includes('g.src = "/lib/srctag.js"'), "nav.js loads it on every page");
assert.ok(read("business/company/index.html").includes('rel="noopener nofollow" data-apply'), "company-posted Apply links are marked");
const { buildAlert } = await import("../lib/alerts.js");
assert.match(buildAlert({ alert_major: "all" }, [{ title: "Intern", company: "Acme", url: "https://boards.greenhouse.io/acme/jobs/1", first_seen: new Date().toISOString() }], "tok").html, /utm_source=beatthepile/, "weekly emails too");

// ── 2. events get steady ids ──
const E = await import("../lib/employer.js");
const ev = E.cleanEvents([{ title: "Info session", date: "2026-12-04" }, { title: "Coffee chat", date: "2026-12-05", id: "abc123def" }]);
assert.match(ev[0].id, /^e[0-9a-f]{10}$/); assert.equal(E.cleanEvents([{ title: "Info session", date: "2026-12-04" }])[0].id, ev[0].id, "same id every time");
assert.equal(ev[1].id, "abc123def", "the editor's id is kept");
assert.ok(read("business/company/index.html").includes("list[EVI] = { ...list[EVI], ...e }"), "editing an event keeps its id (RSVPs stay attached)");

// ── 3. team lead list, stages, counter, bulk message, RSVPs, claim ──
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_page: { email: "hr@acme.com", role: "employer", first_name: "Hana" }, u_rec: { email: "sam@acme.com", role: "employer", first_name: "Sam" },
  u_other: { email: "x@other.com", role: "employer" }, u_ana: { email: "ana@vt.edu", role: "student" }, u_ben: { email: "ben@vt.edu", role: "student" },
  u_cat: { email: "cat@vt.edu", role: "student" } } });
const me = (await import("../api/me.js")).default;
const L = await import("../lib/leads.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const soon = new Date(Date.now() + 864e5).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
f.T("employers").push({ clerk_user_id: "u_page", slug: "acme", status: "verified", domain: "acme.com", company_id: "acme", fairs: ["vt-x"],
  profile: { kind: "company", company: "Acme", name: "Hana Ito", events: [{ id: "evinfo01", title: "Info session", date: soon, time: "6 PM", place: "Goodwin 135" }] } });
f.T("employers").push({ clerk_user_id: "u_rec", slug: "sam-acme", status: "verified", domain: "acme.com", profile: { kind: "recruiter", company: "Acme", name: "Sam Diaz" } });
f.T("employers").push({ clerk_user_id: "u_other", slug: "other", status: "verified", domain: "other.com", profile: { kind: "company", company: "Other" } });
for (const [u, h, name, major] of [["u_ana", "ana", "Ana Lee", "Mechanical Engineering"], ["u_ben", "ben", "Ben Ortiz", "Finance"], ["u_cat", "cat", "Cat Wu", "Finance"]]) {
  assert.equal((await call(u, { action: "profile", handle: h, public: true, profile: { name, school: "Virginia Tech", major } })).code, 200);
  assert.equal((await call(u, { action: "resume", name: h + ".pdf", data: Buffer.from("%PDF-1.4 x").toString("base64") })).code, 200);
  assert.equal((await call(u, { action: "share", on: true })).code, 200);
}
const tk = (u) => f.T("user_jobs").find((r) => r.clerk_user_id === u).resume_token;

let r = await call("u_page", { action: "lead_scan", token: tk("u_ana"), fair: "vt-x" }); assert.equal(r.code, 200);
r = await call("u_rec", { action: "lead_scan", token: tk("u_ana"), fair: "vt-x" }); assert.equal(r.body.again, true, "a teammate scanning the same student adds to the same lead");
r = await call("u_rec", { action: "lead_scan", token: tk("u_ben"), fair: "vt-x" }); assert.equal(r.body.lead.by, "Sam Diaz"); assert.equal(r.body.lead.mine, true);
assert.equal(f.T("fair_leads").filter((x) => x.student_id === "u_ana").length, 1);
r = await call("u_other", { action: "lead_scan", token: tk("u_cat"), fair: "vt-x" }); assert.equal(r.code, 200);
r = await call("u_page", { action: "leads" });
assert.equal(r.body.leads.length, 2, "one list for the whole Acme team, not Other's"); assert.equal(r.body.team, 2);
const benLead = r.body.leads.find((l) => l.name === "Ben Ortiz"); assert.equal(benLead.by, "Sam Diaz"); assert.equal(benLead.mine, false); assert.equal(benLead.stage, "new");
assert.ok(!JSON.stringify(r.body).match(/u_(page|rec|ana|ben)/), "no Clerk ids to the browser");
assert.deepEqual(Object.keys(r.body.stages), ["new", "contacted", "interview", "offer", "hired", "pass"]);
// stages (team-wide) + other companies can't touch them
assert.equal((await call("u_page", { action: "lead_update", id: benLead.id, stage: "interview" })).body.lead.stage, "interview");
assert.equal((await call("u_page", { action: "lead_update", id: benLead.id, stage: "maybe" })).code, 400);
assert.equal((await call("u_other", { action: "lead_update", id: benLead.id, stage: "hired" })).code, 404, "other companies can't see Acme's leads");
// live counter
r = await call("u_page", { action: "leads_today", fair: "vt-x", since: new Date(Date.now() - 36e5).toISOString() });
assert.equal(r.body.total, 2); assert.deepEqual(r.body.people.map((p) => [p.name, p.n]).sort(), [["Hana Ito", 1], ["Sam Diaz", 1]]);
assert.equal(r.body.people.find((p) => p.name === "Hana Ito").you, true);
// message the students you met
const ids = (await call("u_page", { action: "leads" })).body.leads.map((l) => l.id);
assert.equal((await call("u_page", { action: "leads_message", ids, text: "Hi" })).code, 400, "needs a real message");
f.T("orbit_blocks").push({ blocker: "u_ben", blocked: "u_page" });
r = await call("u_page", { action: "leads_message", ids, text: "Hi {first}, thanks for stopping by. Applications are open." });
assert.equal(r.code, 200); assert.equal(r.body.sent, 1); assert.equal(r.body.skipped, 1, "blocked students are skipped");
assert.equal(f.T("orbit_messages").find((m) => m.recipient === "u_ana").body, "Hi Ana, thanks for stopping by. Applications are open.");
for (let i = 0; i < 2; i++) assert.equal((await call("u_page", { action: "leads_message", ids, text: "Second follow-up note here." })).code, 200);
assert.equal((await call("u_rec", { action: "leads_message", ids, text: "Fourth note for the team." })).code, 429, "3 a day for the whole team");
// the student can reply
r = await call("u_ana", { action: "orbit_inbox" }); assert.equal(r.code, 200);

// RSVPs (student side) → leads + counts + reminders
assert.equal((await call("u_cat", { action: "event_rsvp", slug: "acme", event: "nope" })).code, 404);
r = await call("u_cat", { action: "event_rsvp", slug: "acme", event: "evinfo01" }); assert.equal(r.code, 200); assert.equal(r.body.going, true); assert.equal(r.body.what.email, null, "no profile email = none shared");
assert.deepEqual((await call("u_cat", { action: "lead_status", slug: "acme" })).body.rsvps, ["evinfo01"]);
const pub = await invoke(me, { method: "GET", query: { co: "acme" } }); assert.equal(pub.body.rsvps.evinfo01, 1, "public page shows how many are going");
r = await call("u_page", { action: "leads" });
const rsvp = r.body.leads.find((l) => l.via === "rsvp"); assert.equal(rsvp.name, "Cat Wu"); assert.match(rsvp.fairName, /^Info session · /);
assert.equal(r.body.report.events[0].rsvps, 1); assert.ok(!r.body.report.fairs.some((x) => x.fair.startsWith("ev-")), "events aren't counted as fairs");
f.calls.emails = [];
const rem = await L.runRsvpReminders(Date.now(), { rateOk: (await import("../lib/aiusage.js")).rateOk });
assert.equal(rem.sent, 1); assert.match(f.calls.emails[0].subject, /^Tomorrow: Info session with Acme$/); assert.ok(!f.calls.emails[0].headers, "a one-time reminder has no list-unsubscribe");
assert.equal((await L.runRsvpReminders(Date.now(), { rateOk: (await import("../lib/aiusage.js")).rateOk })).sent, 0, "once per RSVP");
r = await call("u_cat", { action: "event_rsvp", slug: "acme", event: "evinfo01", off: true }); assert.equal(r.body.going, false);
assert.equal(f.T("fair_leads").filter((x) => x.via === "rsvp").length, 0);

// claim page data
f.T("company_candidates").push({ id: "acme", company: "Acme", status: "live" }, { id: "gone", company: "Gone", status: "no_board" });
f.T("listings").push({ id: "acme:1", company_id: "acme", title: "Mechanical Intern", kind: "intern", location: "Austin, TX", first_seen: "2026-11-29T00:00:00Z", closed_at: null },
  { id: "acme:2", company_id: "acme", title: "Analyst I", kind: "fulltime", first_seen: "2026-11-28T00:00:00Z", closed_at: null },
  { id: "acme:3", company_id: "acme", title: "Old Intern", kind: "intern", first_seen: "2026-10-01T00:00:00Z", closed_at: "2026-11-01T00:00:00Z" });
for (const u of ["u_ana", "u_ben", "u_cat"]) f.T("user_jobs").find((x) => x.clerk_user_id === u).starred = ["acme"];
r = await invoke(me, { method: "GET", query: { claim: "acme" } });
assert.equal(r.code, 200); assert.deepEqual(r.body.jobs, { intern: 1, fulltime: 1, hourly: 0, shadow: 0 }); assert.equal(r.body.followers, 3);
assert.equal(r.body.claimed, "acme", "Acme already has a verified page"); assert.equal(r.body.recent[0].title, "Mechanical Intern");
assert.deepEqual(r.body.majors, [], "a major shows only in groups of 3+"); assert.deepEqual(r.body.schools, [{ name: "Virginia Tech", n: 3 }]);
assert.ok(!JSON.stringify(r.body).match(/u_(ana|ben|cat)|vt\.edu/), "counts only");
assert.equal((await invoke(me, { method: "GET", query: { claim: "gone" } })).code, 404);
f.T("company_candidates").push({ id: "beta", company: "Beta", status: "live" });
assert.equal((await invoke(me, { method: "GET", query: { claim: "beta" } })).body.claimed, null, "no page yet = claimable");

// ── 4. "<Company> just opened internships" ──
const O = await import("../lib/opened.js");
const fresh = new Map([["acme", [{ company: "Acme", title: "Intern A", url: "https://boards.greenhouse.io/acme/1" }]], ["newco", [{ company: "NewCo", title: "Intern" }]], ["busy", [{ company: "Busy", title: "Intern" }]], ["nofollow", [{ company: "X", title: "Intern" }]]]);
const op = await O.findOpenings(fresh, new Set(["acme", "newco", "busy"]), { earlier: async (id) => id === "busy", tracked: async (id) => id !== "newco" });
assert.deepEqual(op.map((o) => o.key), ["acme"], "only followed companies, with nothing in the 30 days before, read for a week+");
const now = Date.parse("2026-12-01T15:00:00Z");
const posts = O.postOpenings([{ slug: "p1", status: "verified", company_id: "", profile: { company: "P1", posts: [{ id: "aaaaaa1", title: "Summer intern", type: "intern", posted: "2026-12-01T10:00:00Z" }] } },
  { slug: "p2", status: "verified", profile: { company: "P2", posts: [{ id: "bbbbbb1", title: "Intern", type: "intern", posted: "2026-12-01T10:00:00Z" }, { id: "bbbbbb2", title: "Older intern", type: "intern", posted: "2026-11-20T10:00:00Z" }] } },
  { slug: "p3", status: "verified", profile: { company: "P3", posts: [{ id: "cccccc1", title: "Analyst", type: "fulltime", posted: "2026-12-01T10:00:00Z" }] } }], now);
assert.deepEqual(posts.map((o) => o.key), ["co-p1"], "a company's own first internship post opens its season");
const mail = O.buildOpened(op, "unsubtok");
assert.equal(mail.subject, "Acme just opened internships"); assert.match(mail.html, /utm_source=beatthepile/); assert.match(mail.unsub, /k=alerts$/);
assert.ok(!/—/.test(mail.html + mail.subject), "no em dashes");
// the daily run: Acme opened today (first internship in 30 days, read for a week); followers with alerts on hear once
f.T("listings").push({ id: "acme:9", company_id: "acme", company: "Acme", title: "Design Intern", kind: "intern", url: "https://boards.greenhouse.io/acme/9", first_seen: new Date().toISOString(), closed_at: null });
for (const u of ["u_ana", "u_ben"]) Object.assign(f.T("user_jobs").find((x) => x.clerk_user_id === u), { alert_on: true, remind_unsub: "t_" + u });
f.T("listings").find((x) => x.id === "acme:1").first_seen = "2026-09-01T00:00:00Z"; f.T("listings").find((x) => x.id === "acme:2").first_seen = "2026-09-01T00:00:00Z";
f.calls.emails = [];
const rateOk = (await import("../lib/aiusage.js")).rateOk;
let run = await O.runOpenings(Date.now(), { rateOk });
assert.equal(run.openings, 1); assert.equal(run.sent, 2); assert.equal(f.calls.emails.length, 2); assert.equal(f.calls.emails[0].subject, "Acme just opened internships");
run = await O.runOpenings(Date.now(), { rateOk }); assert.equal(run.sent, 0, "each opening is announced once");
assert.ok(read("api/me.js").includes("runOpenings(Date.now(), { rateOk })") && read("api/me.js").includes("runRsvpReminders(Date.now(), { rateOk })"), "both run in the daily cron");

// ── 5. pages ──
const leadsPage = read("business/leads/index.html"), scanPage = read("business/scan/index.html"), co = read("business/company/index.html"), claim = read("business/claim/index.html");
assert.ok(leadsPage.includes("data-stage=") && leadsPage.includes("data-stage-f") && leadsPage.includes('action: "leads_message"') && leadsPage.includes("eventsCard()"), "leads page: stages, message, RSVPs");
assert.ok(scanPage.includes('action: "leads_today"') && scanPage.includes("setInterval(pollLive, 30000)"), "scan page: live counter");
assert.ok(co.includes('action: "event_rsvp"') && co.includes("data-rsvp="), "company page: RSVP");
assert.ok(claim.includes('"/api/me?claim="') && claim.includes("/business/setup/?kind=company&company="), "claim page");
assert.ok(read("business/setup/index.html").includes("QCO"), "setup takes the company name from the claim link");
assert.ok(read("jobs/index.html").includes("/business/claim/?c="), "jobs company view links to claim");
assert.ok(read("business/admin/index.html").includes("data-copyclaim"), "owners copy claim links for outreach");
for (const p of ["business/claim/index.html", "business/leads/index.html", "lib/opened.js"]) {   // (business/index.html keeps its old "—" loading placeholders)
  const txt = read(p).replace(/<script[\s\S]*?<\/script>/g, (m) => m.replace(/\/\/[^\n]*/g, "")).replace(/<!--[\s\S]*?-->/g, "");
  assert.ok(!txt.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n").includes("—"), p + ": no em dashes");
}
assert.ok(!/\bfree\b|no fee/i.test(claim.replace(/<script[\s\S]*?<\/script>/g, "")), "no 'free' on the business side");
assert.ok(fs.existsSync(new URL("../supabase/leads_team.sql", import.meta.url)));
console.log("✓ employer boost: source tag, claim page, opening emails, RSVPs + reminders, team leads, stages, live counter, lead messages");
