// Dec 2 (owner: "lets do it"): the employer side's first two builds from the brainstorm.
// (1) "N students have you on their plan" before a fair (lib/leads.js planToVisit / boothPlans) on Business home, Fair leads, the claim page.
// (2) /business/results/: Apply clicks, students met, follows, booth plans by week (action biz_results → bizResults).
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const L = await import("../lib/leads.js");

// ── 1. who has a company on their plan for a fair ──
const fair = { id: "vt-x", unitid: 233921, companies: [{ name: "Acme", id: "acme" }] };
const st = (o) => ({ starred: [], profile: {}, ...o });
const rows = [
  st({ starred: ["acme"], profile: { schoolId: 233921, major: "Mechanical Engineering", gradYear: 2028 } }),
  st({ starred: ["acme"], profile: { schoolId: 233921, major: "Mechanical Engineering", gradYear: 2028 } }),
  st({ starred: ["acme"], profile: { schoolId: 233921, major: "Mechanical Engineering", gradYear: 2027 } }),
  st({ starred: ["acme"], profile: { schoolId: 999999, major: "Finance" }, orbit_fair: "vt-x", orbit_fair_on: true }),   // going, other school: counts
  st({ starred: ["acme"], profile: { schoolId: 999999, major: "Finance" } }),                                             // other school, not going: no
  st({ starred: ["other"], profile: { schoolId: 233921, major: "Mechanical Engineering" } }),                             // doesn't follow: no
  st({ starred: ["acme"], profile: { schoolId: 233921 }, orbit_fair: "vt-x", orbit_fair_on: false }),                      // at the school: counts
];
let p = L.planToVisit(rows, ["acme"], fair);
assert.equal(p.n, 5);
assert.deepEqual(p.majors, [{ name: "Mechanical Engineering", n: 3 }], "majors only in groups of 3+");
assert.deepEqual(p.years, [], "class years only in groups of 3+ (2028 has 2)");
p = L.planToVisit(rows, ["acme"], { ...fair, companies: [] });
assert.equal(p.n, 1, "not on the fair's list: only students who said they're going count");
assert.equal(L.planToVisit(rows, ["acme"], { ...fair, companies: [] }, true).n, 5, "a company that picked the fair counts like a listed one");
assert.equal(L.planToVisit(rows, [], fair).n, 0);
// real fairs.json: Engineering Expo lists ABB (x-abb); with "today" far back every fair is upcoming
const plans = L.boothPlans([st({ starred: ["x-abb"], profile: { schoolId: 233921 } })], ["x-abb"], [], 6, "2000-01-01");
assert.ok(plans.some((x) => x.fair === "vt-expo" && x.n === 1 && x.name), "a listed fair shows with its count");
assert.equal(L.boothPlans([], ["x-abb"], [], 6, "2999-01-01").length, 0, "past fairs never show");
assert.ok(L.boothPlans([], ["nobody"], ["vt-expo"], 6, "2000-01-01").some((x) => x.fair === "vt-expo"), "a fair the company picked shows even when the school's list doesn't name it");

// ── 2. results page data ──
assert.equal(L.weekOf("2026-12-02"), "2026-11-30", "weeks start Monday"); assert.equal(L.weekOf("2026-11-30"), "2026-11-30");
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: { u_page: { email: "hr@acme.com", role: "employer" }, u_pend: { email: "a@b.com", role: "employer" }, u_s: { email: "s@vt.edu", role: "student" } } });
const me = (await import("../api/me.js")).default;
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
f.T("employers").push({ clerk_user_id: "u_page", slug: "acme", status: "verified", domain: "acme.com", company_id: "acme", fairs: ["vt-x"], profile: { kind: "company", company: "Acme" } });
f.T("employers").push({ clerk_user_id: "u_pend", slug: "pend", status: "pending", domain: "b.com", profile: { kind: "company", company: "Pend" } });
const today = new Date().toISOString().slice(0, 10), wk = L.weekOf(today);
f.T("apply_clicks").push({ day: today, company_id: "acme", kind: "intern", n: 4 }, { day: today, company_id: "acme", kind: "fulltime", n: 2 },
  { day: "2020-01-06", company_id: "acme", kind: "intern", n: 50 }, { day: today, company_id: "other", kind: "intern", n: 9 });
f.T("fair_leads").push({ id: 1, employer_key: "u_page", student_id: "s1", fair_id: "vt-expo", via: "scan", created_at: new Date().toISOString() },
  { id: 2, employer_key: "u_page", student_id: "s2", fair_id: "vt-expo", via: "booth", created_at: new Date().toISOString() },
  { id: 3, employer_key: "u_page", student_id: "s3", fair_id: "ev-e1", via: "rsvp", created_at: new Date().toISOString() },
  { id: 4, employer_key: "u_other", student_id: "s4", fair_id: "vt-expo", via: "scan", created_at: new Date().toISOString() });
let r = await call("u_page", { action: "biz_results" });
assert.equal(r.code, 200, JSON.stringify(r.body));
assert.equal(r.body.weeks.length, 4, "empty leading weeks dropped, at least 4 shown"); assert.equal(r.body.weeks.at(-1).week, wk); assert.equal(r.body.since, r.body.weeks[0].week);
assert.equal(r.body.totals.clicks, 6, "only this company's clicks, only the last 12 weeks");
assert.deepEqual(r.body.clicksByKind, { intern: 4, fulltime: 2 });
assert.equal(r.body.totals.scanned, 1); assert.equal(r.body.totals.booth, 1); assert.equal(r.body.totals.rsvp, 1);
assert.equal(r.body.totals.leadsAllTime, 2, "RSVPs aren't 'met at a fair'");
assert.deepEqual(r.body.fairs.map((x) => [x.fair, x.n]), [["vt-expo", 2]]);
assert.ok(Array.isArray(r.body.plans) && "interest" in r.body && r.body.clicksReady === true);
assert.ok(!JSON.stringify(r.body).includes("s1"), "no student ids reach the page");
f.T("apply_clicks").push({ day: new Date(Date.now() - 6 * 7 * 864e5).toISOString().slice(0, 10), company_id: "acme", kind: "intern", n: 1 });
r = await call("u_page", { action: "biz_results" }); assert.equal(r.body.weeks.length, 7, "starts at the first week with anything"); assert.equal(r.body.totals.clicks, 7);
r = await call("u_pend", { action: "biz_results" }); assert.equal(r.code, 403, "verified companies only"); assert.equal(r.body.pending, true);
r = await call("u_s", { action: "biz_results" }); assert.equal(r.code, 403);

// Business home carries the plans for the next fairs
r = await call("u_page", { action: "biz_home" }); assert.equal(r.code, 200); assert.ok(Array.isArray(r.body.plans));

// ── 3. pages ──
const res = read("business/results/index.html");
assert.match(res, /action: "biz_results"/); assert.match(res, /id="pdf"/); assert.match(res, /@media print/);
assert.match(res, /Counting started Dec 1, 2026/, "says when click counting began");
assert.ok(!/\bfree\b/i.test(res.replace(/<script[\s\S]*?<\/script>/g, "")), "never 'free' on the business side");
assert.match(read("business/home/index.html"), /on their plan/); assert.match(read("business/home/index.html"), /\/business\/results\//);
assert.match(read("business/leads/index.html"), /Coming up: students with you on their plan/);
assert.match(read("business/claim/index.html"), /Students planning to visit your booth/);
assert.match(read("owners/index.html"), /"\/business\/results\/"/);
console.log("results-test ok");
