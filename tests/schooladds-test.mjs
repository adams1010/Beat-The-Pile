// Dec 1 (owner: "make sure every school has each feature"): "Add your school" (lib/schooladds.js) for any US college,
// owner review, the public approved feed, the hourly merge into the static files, plus the research robot's helpers
// and the every-school fallbacks on /fair, /clubs, /business/fairs and /bots.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const A = await import("../lib/schooladds.js");
const NOW = new Date("2026-12-01T15:00:00Z");

// ── 1. checking a submission ──
assert.equal(A.schoolOf(233921).domain, "vt.edu"); assert.equal(A.schoolOf(233921).short, "Virginia Tech");
assert.equal(A.schoolOf(1), null, "unknown id");
const fair = { type: "fair", unitid: 232186, name: "Spring Career Fair", date: "2027-02-10", end: "2027-02-11", time: "11 am – 3 pm", place: "Johnson Center", link: "https://careers.gmu.edu/careerfair", role: "student" };
let c = A.cleanSchoolAdd(fair, NOW);
assert.ok(c.item, c.error); assert.equal(c.item.school, "George Mason University"); assert.equal(c.item.end, "2027-02-11");
assert.match(A.cleanSchoolAdd({ ...fair, unitid: 999 }, NOW).error, /school/);
assert.match(A.cleanSchoolAdd({ ...fair, link: "http://x.edu" }, NOW).error, /https/, "https only");
assert.match(A.cleanSchoolAdd({ ...fair, link: "javascript:alert(1)" }, NOW).error, /https/);
assert.match(A.cleanSchoolAdd({ ...fair, date: "2026-11-01" }, NOW).error, /passed/);
assert.match(A.cleanSchoolAdd({ ...fair, date: "2028-06-01" }, NOW).error, /year/);
assert.equal(A.cleanSchoolAdd({ ...fair, end: "2027-01-01" }, NOW).item.end, "", "an end before the start is dropped");
assert.match(A.cleanSchoolAdd({ type: "club", unitid: 232186, name: "Formula", does: "short", link: "https://x.gmu.edu" }, NOW).error, /what the club does/);
assert.equal(A.cleanSchoolAdd({ type: "career", unitid: 232186, link: "https://careers.gmu.edu/" }, NOW).item.type, "career");
assert.match(A.cleanSchoolAdd({ type: "poll", unitid: 232186 }, NOW).error, /Pick what/);
assert.equal(A.onSchoolSite("https://careers.gmu.edu/x", "gmu.edu"), true); assert.equal(A.onSchoolSite("https://gmu.edu.evil.com/", "gmu.edu"), false);
assert.equal(A.termOf("2027-02-10"), "Spring 2027"); assert.equal(A.termOf("2027-09-10"), "Fall 2027");
assert.equal(A.whenOf("2027-02-10", "2027-02-11"), "Feb 10 – Feb 11, 2027");

// ── 2. public submit → owner queue → approve / reject → public feed ──
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: { u_own: { email: "owner@example.com", role: "student" }, u_x: { email: "x@vt.edu", role: "student" } } });
const D = (await import("../api/discovery.js")).default, me = (await import("../api/me.js")).default;
const post = (body, ip = "1.1.1.1") => invoke(D, { method: "POST", body, headers: { "x-forwarded-for": ip } });
let r = await post({ action: "school_add", ...fair, date: "2027-02-10", contact: "me@gmu.edu" });
assert.equal(r.code, 200, JSON.stringify(r.body));
r = await post({ action: "school_add", type: "club", unitid: 232186, name: "Mason Motorsports", does: "Builds a Formula SAE race car every year and races it.", group: "vehicles", link: "https://mason360.gmu.edu/motorsports" });
assert.equal(r.code, 200);
r = await post({ action: "school_add", type: "career", unitid: 232186, link: "https://careers.gmu.edu/" }); assert.equal(r.code, 200);
r = await post({ action: "school_add", type: "fair", unitid: 232186, name: "Spam Fair", date: "2027-02-10", link: "https://x.com", website: "http://spam" });
assert.equal(f.T("feedback").length, 3, "honeypot: answered ok, nothing stored");
r = await post({ action: "school_add", type: "fair", unitid: 232186, name: "x", date: "2027-02-10", link: "https://x.com" }); assert.equal(r.code, 400);
const row = f.T("feedback")[0]; assert.equal(row.page, "school:232186"); assert.equal(row.kind, "school_add:fair");
for (let i = 0; i < 12; i++) await post({ action: "school_add", type: "career", unitid: 232186, link: "https://careers.gmu.edu/" }, "9.9.9.9");
assert.equal((await post({ action: "school_add", type: "career", unitid: 232186, link: "https://careers.gmu.edu/" }, "9.9.9.9")).code, 429, "12 an hour per visitor");

const as = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
assert.equal((await as("u_x", { action: "admin_school_adds" })).code, 403, "owners only");
r = await as("u_own", { action: "admin_school_adds" }); assert.equal(r.code, 200);
const q = r.body.items; assert.ok(q.length >= 3); const qf = q.find((x) => x.type === "fair");
assert.equal(qf.onSchoolSite, true); assert.equal(qf.contact, "me@gmu.edu");
r = await as("u_own", { action: "admin_feedback" }); assert.ok(!(r.body.items || []).some((x) => /^school_/.test(x.kind)), "kept out of Reports & feedback");
assert.equal((await as("u_own", { action: "admin_school_review", id: qf.id, ok: true, edits: { place: "Johnson Center, Dewberry Hall" } })).code, 200);
const qc = q.find((x) => x.type === "club"), qk = q.find((x) => x.type === "career");
await as("u_own", { action: "admin_school_review", id: qc.id, ok: true }); await as("u_own", { action: "admin_school_review", id: qk.id, ok: true });
const extra = q.filter((x) => x.type === "career" && x.id !== qk.id);
for (const x of extra) await as("u_own", { action: "admin_school_review", id: x.id, ok: false });
assert.equal((await as("u_own", { action: "admin_school_adds" })).body.items.length, 0, "queue empty");
r = await invoke(D, { query: { schooladds: "1" } });
assert.equal(r.code, 200); const feed = r.body.items;
assert.equal(feed.length, 3, "rejected ones never show"); assert.ok(feed.every((x) => !("role" in x) && !("contact" in x)), "never who sent it");
assert.equal(feed.find((x) => x.type === "fair").place, "Johnson Center, Dewberry Hall", "owner edits kept");

// ── 3. the merge (scripts/school-adds.mjs → lib mergeSchoolAdds) ──
const fairs = { fairs: [{ id: "vt-x", unitid: 233921, name: "Old", date: "2027-01-01", companies: [] }] }, clubsIndex = { schools: [{ unitid: 233921, school: "Virginia Tech", file: "vt.json" }] };
const clubFiles = { "vt.json": { clubs: [{ id: "a", name: "BOLT" }] } }, career = {};
let ch = A.mergeSchoolAdds({ fairs, clubsIndex, clubFiles, career }, feed);
assert.deepEqual(ch.sort(), ["232186.json", "career", "fairs", "index"].sort());
const nf = fairs.fairs.find((x) => x.unitid === 232186);
assert.equal(nf.school, "George Mason"); assert.equal(nf.term, "Spring 2027"); assert.equal(nf.source, "https://careers.gmu.edu/careerfair"); assert.deepEqual(nf.companies, []);
assert.equal(fairs.fairs[0].id, "vt-x", "hand-made entries untouched and order kept");
assert.equal(clubFiles["232186.json"].clubs[0].sources[0], "https://mason360.gmu.edu/motorsports");
assert.equal(career[232186].url, "https://careers.gmu.edu/");
assert.deepEqual(A.mergeSchoolAdds({ fairs, clubsIndex, clubFiles, career }, feed), [], "running again changes nothing");

// ── 4. research robot helpers (scripts/school-research.mjs) ──
const R = await import("../scripts/school-research.mjs");
assert.deepEqual(R.parseRobots("User-agent: *\nDisallow: /private\n\nUser-agent: Googlebot\nDisallow: /\n"), ["/private"], "only rules for everyone (or us)");
assert.equal(R.fairSnips("Spring Career Fair on February 4, 2027 in Squires.").length, 1);
assert.equal(R.fairSnips("Our fair use policy, updated January 4, 2026.").length, 0, "not 'fair use'");
const T = R.targets(JSON.parse(read("schools/index.json")), JSON.parse(read("schools/domains.json")));
assert.ok(T.length > 150 && T.some((t) => t.u === 233921) && !T.some((t) => /Western Governors|Southern New Hampshire/.test(t.name)), "biggest campuses + every Virginia school, no online-only schools");

// ── 5. data + pages ──
const F = JSON.parse(read("fair/fairs.json")).fairs;
assert.ok(new Set(F.map((x) => x.unitid)).size >= 35, "fairs at 35+ schools");
for (const x of F.filter((y) => y.date >= "2026-12-01")) { assert.ok(/^https:\/\//.test(x.source), `${x.id} has a source`); assert.ok(x.unitid && x.term && x.when && Array.isArray(x.companies), x.id); }
assert.equal(new Set(F.map((x) => x.id)).size, F.length, "fair ids are unique");
const CA = JSON.parse(read("schools/career.json"));
assert.ok(Object.keys(CA).length >= 60); for (const [u, v] of Object.entries(CA)) { assert.ok(A.schoolOf(u), u); assert.match(v.url, /^https:\/\//); }
const fp = read("fair/index.html");
assert.ok(fp.includes("We don't have ${n}'s career fairs yet") && fp.includes('data-add="fair"') && fp.includes("/school-add.js") && fp.includes("Another school…"), "/fair: every school can be picked, with an Add a fair path");
const cp = read("clubs/index.html"); assert.ok(cp.includes("We don't have ${name}'s clubs yet") && cp.includes('data-add="club"'), "/clubs: same for clubs");
assert.ok(read("business/fairs/index.html").includes('data-add="fair"'), "employers can add a missing fair");
assert.ok(read("business/admin/index.html").includes("admin_school_review"), "owner review card");
assert.ok(read("bots/index.html").includes("Schools we cover"), "/bots lists every school we include");
assert.ok(read(".github/workflows/school-adds.yml").includes("node scripts/school-adds.mjs"));
const sa = read("school-add.js"); assert.ok(sa.includes('name="website"') && sa.includes("Send for review"));
console.log("schooladds-test ok");
