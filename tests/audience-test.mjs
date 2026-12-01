// Dec 1: /bots "Audience" (lib/audience.js, GET /api/discovery?bots=1&audience=1) + the Apply click counter
// (GET /api/listings?click=<id> → rpc click_add, supabase/apply_clicks.sql). Counts only, owners only.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: { u_adm: { email: "admin@example.com", role: "student" }, u_ana: { email: "ana@vt.edu", role: "student" } } });
const A = await import("../lib/audience.js");
const DAY = 864e5, now = Date.parse("2026-12-01T12:00:00Z");

// students: owners and business accounts left out; new + active windows; weekly sign-ups
const U = (id, role, createdDaysAgo, activeDaysAgo, email = id + "@vt.edu") => ({ id, unsafe_metadata: role ? { role } : {}, created_at: now - createdDaysAgo * DAY,
  last_active_at: activeDaysAgo == null ? null : now - activeDaysAgo * DAY, email_addresses: [{ email_address: email, verification: { status: "verified" } }] });
const S = A.studentStats([U("a", "student", 2, 1), U("b", null, 20, 10), U("c", "educator", 40, 40), U("d", "employer", 1, 1), U("own", "student", 3, 0, "owner@example.com")], now);
assert.deepEqual([S.students, S.educators, S.businessAccounts, S.new7, S.new30, S.active7, S.active30], [3, 1, 1, 1, 2, 1, 2]);
assert.equal(S.weeks.length, 12); assert.equal(S.weeks[11], 1, "this week's sign-up"); assert.equal(S.weeks.reduce((a, b) => a + b, 0), 3, "all three students signed up inside the 12 weeks (84 days)");
console.log("✓ audience students: owners + business accounts out; new/active 7 & 30 days; 12 weekly bars");

// profiles: staff left out, schools/majors/years/fairs, engagement counts
const fairs = new Map([["vt-x", { name: "Expo", school: "Virginia Tech", date: "2027-02-01" }], ["old", { name: "Old fair", date: "2025-01-01" }]]);
const P = A.profileStats([
  { name: "Ana", school: "Virginia Tech", major: "Mechanical Engineering", gradYear: "2027", profile_public: true, open: "true", resume_path: "x", resume_share: true, saved: ["a", "b"], apps: [{}], starred: ["c"], orbit_fair: "vt-x", orbit_fair_on: true, alert_on: true, heard_from: { src: "friend" } },
  { name: "Ben", school: "Virginia Polytechnic Institute and State University", major: "Finance", gradYear: "2026", saved: [], apps: [], starred: [], orbit_fair: "old", orbit_fair_on: true, heard_from: { src: "friend" } },
  { name: "Prof", school: "Virginia Tech", major: "", staff: "Professor" },
], fairs, "2026-12-01");
assert.deepEqual([P.profiles, P.publicProfiles, P.openToEmployers, P.resumes, P.qrOn, P.schools, P.majors], [2, 1, 1, 1, 1, 1, 2]);
assert.deepEqual(P.topSchools, [["Virginia Polytechnic Institute and State University", 2]], "Virginia Tech + the official name = one school (official name); staff left out");
const { officialSchool } = await import("../lib/schools.js");
assert.equal(officialSchool("Virginia Tech "), "Virginia Polytechnic Institute and State University"); assert.equal(officialSchool("VT"), "Virginia Polytechnic Institute and State University"); assert.equal(officialSchool("Some Club"), null);
assert.deepEqual([P.saved, P.savers, P.apps, P.trackers, P.follows, P.followers, P.alertsOn], [2, 1, 1, 1, 1, 1, 1]);
assert.deepEqual(P.fairsGoing.map((x) => x[0]), ["Expo · Virginia Tech"], "past fairs drop off");
assert.deepEqual(P.heard, [["friend", 2]]);
console.log("✓ audience profiles: schools, majors, years, fairs going (upcoming only), saved/tracked/follows, heard about us");

// clicks + business side
const C = A.clickStats([{ day: "2026-12-01", company_id: "hitt", kind: "intern", n: 3 }, { day: "2026-11-28", company_id: "kiewit", kind: "intern", n: 2 },
  { day: "2026-10-01", company_id: "hitt", kind: "hourly", n: 5 }], new Map([["hitt", "HITT"]]), now);
assert.deepEqual([C.today, C.d7, C.d30, C.all], [3, 5, 5, 10]); assert.deepEqual(C.topCompanies, [["HITT", 3], ["kiewit", 2]]); assert.equal(C.days.length, 30);
const E = A.employerStats([{ status: "verified", profile: { kind: "company" }, ats: { kind: "lever" } }, { status: "pending", profile: { kind: "company" } },
  { status: "verified", reviewed_by: "member:x", profile: { kind: "recruiter" } }, { status: "rejected", reviewed_by: "removed", profile: {} }],
  [{ employer_key: "a", via: "scan", ats_status: "sent", created_at: new Date().toISOString() }], [{ slug: "x" }]);
assert.deepEqual([E.companies.verified, E.companies.pending, E.recruiters.verified, E.atsConnected, E.leads, E.scanned, E.sentToAts, E.placements], [1, 1, 0, 1, 1, 1, 1, 1], "co-owner links and removed markers aren't counted");
console.log("✓ audience clicks (today/7/30/all, top companies by name) + business side (markers and co-owner links left out)");

// the click counter: real listing → +1 for its company + type; junk ids and unknown jobs never count; always 204
const L = (await import("../api/listings.js")).default;
f.T("listings").push({ id: "hitt:123", company_id: "hitt", kind: "intern", title: "Intern", url: "https://x.example" });
const click = (id, ip = "1.1.1.1") => invoke(L, { method: "GET", query: { click: id }, headers: { "x-forwarded-for": ip } });
assert.equal((await click("hitt:123")).code, 204); await click("hitt:123");
assert.equal((await click("nope")).code, 204); await click("hitt:999");
assert.deepEqual(f.T("apply_clicks").map((r) => [r.company_id, r.kind, r.n]), [["hitt", "intern", 2]]);
for (let i = 0; i < 130; i++) await click("hitt:123", "9.9.9.9");
assert.equal(f.T("apply_clicks")[0].n, 2 + 120, "≤120 per visitor per hour");
console.log("✓ click counter: +1 per Apply on a real job, totals only, junk ignored, per-visitor limit, always 204");

// the route: owners only; counts only (no emails/ids)
const D = (await import("../api/discovery.js")).default;
let r = await invoke(D, { method: "GET", query: { bots: "1", audience: "1" } });
assert.equal(r.body.public, true, "signed out: switches only");
r = await invoke(D, { method: "GET", query: { bots: "1", audience: "1" }, headers: { authorization: "Bearer " + tok("u_ana") } });
assert.equal(r.body.public, true, "a student: switches only");
r = await invoke(D, { method: "GET", query: { bots: "1", audience: "1" }, headers: { authorization: "Bearer " + tok("u_adm") } });
assert.equal(r.code, 200); assert.ok(r.body.students && r.body.clicks && r.body.engagement, "owner gets the numbers");
assert.equal(r.body.clicks.all, 122);
assert.ok(!/u_ana|ana@vt|admin@example/.test(JSON.stringify(r.body)), "no ids or emails");
// page + SQL
const page = fs.readFileSync(new URL("../bots/index.html", import.meta.url), "utf8");
assert.ok(page.includes("bots=1&audience=1") && page.includes("audienceHtml()") && page.includes("Ready to ask NLx?"));
const sql = fs.readFileSync(new URL("../supabase/apply_clicks.sql", import.meta.url), "utf8");
assert.ok(/revoke all on function click_add\(text, text\) from public, anon, authenticated/.test(sql) && !/ip|clerk|user/i.test(sql.replace(/--.*$/gm, "")), "SQL: totals only, not callable by the public");
assert.ok(fs.readFileSync(new URL("../jobs/index.html", import.meta.url), "utf8").includes("/api/listings?click="), "/jobs counts Apply clicks");
console.log("✓ audience route: owners only, counts only; /bots renders it; SQL keeps totals only");
