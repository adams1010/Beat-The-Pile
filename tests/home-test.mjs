// Homepage backends: /api/usersync (merge, no wipes, mirrors into My Season), /api/results (real listings only),
// /api/listings (validation, summary, ids history, error ≠ empty), lib/dates + lib/geo.
import assert from "node:assert/strict";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const { jwk, tok } = makeKeys();
const f = installFake({ jwk });
const { postedInfo } = await import("../lib/dates.js");
const { zipToState, fieldsForMajor } = await import("../lib/geo.js");

// dates
assert.deepEqual(postedInfo("Posted 3 Days Ago", "2026-11-04T00:00:00Z"), { date: "2026-11-01T00:00:00.000Z", estimate: true });
assert.equal(postedInfo("Posted 30+ Days Ago", "2026-11-04T00:00:00Z"), null);
assert.equal(postedInfo("Posted Today", null), null, "relative date with no reference = unknown");
assert.equal(postedInfo("2026-10-30T11:22:31-04:00").estimate, false);
assert.equal(postedInfo("Oct 9, 2026").date.slice(0, 10), "2026-10-09");
assert.equal(postedInfo("garbage"), null); assert.equal(postedInfo(null), null); assert.equal(postedInfo("2099-01-01"), null, "future dates rejected");
// geo
assert.equal(zipToState("24060"), "VA"); assert.equal(zipToState("19103"), "PA"); assert.equal(zipToState("94105"), "CA"); assert.equal(zipToState("abc"), null);
assert.ok(fieldsForMajor("Mechanical Engineering").includes("mechanical")); assert.ok(fieldsForMajor("Finance").includes("finance"));
console.log("✓ dates (exact / estimated / unknown) and ZIP → state");

// ── usersync ──
const us = (await import("../api/usersync.js")).default;
const sync = (body, sub = "u1") => invoke(us, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
assert.equal((await invoke(us, { method: "POST", body: { action: "get_all" } })).code, 401);
let r = await sync({ action: "migrate", profile: { fullName: "Adam" }, tracker: [{ company: "Boeing", role: "ME Intern", status: "Applied", appliedAt: 1 }], resumes: { list: [{ id: 1, name: "A" }] } });
assert.equal(r.code, 200);
// second device signs in with different local data → merged, nothing wiped
r = await sync({ action: "migrate", profile: { fullName: "Other", school: "VT" }, tracker: [{ company: "Garmin", role: "Intern", status: "Interview", appliedAt: 2 }], resumes: { list: [{ id: 2, name: "B" }] } });
assert.deepEqual(r.body.data.tracker.map((t) => t.company).sort(), ["Boeing", "Garmin"]);
assert.equal(r.body.data.profile.fullName, "Adam", "saved account profile wins"); assert.equal(r.body.data.profile.school, "VT", "but new fields are kept");
assert.equal(r.body.data.resumes.list.length, 2);
// tracker shows up in My Season (one list across the site)
let apps = f.T("user_jobs").find((x) => x.clerk_user_id === "u1").apps;
assert.deepEqual(apps.map((a) => [a.company, a.stage]).sort(), [["Boeing", "applied"], ["Garmin", "interview"]]); assert.ok(apps.every((a) => a.id.startsWith("h:")));
await sync({ action: "set", kind: "tracker", data: [{ company: "Garmin", role: "Intern", status: "Offer" }, { company: "Lockheed", role: "Intern", status: "Saved" }] });
apps = f.T("user_jobs").find((x) => x.clerk_user_id === "u1").apps;
assert.deepEqual(apps.map((a) => [a.company, a.stage]), [["Garmin", "offer"]], "removed + 'Saved' entries don't become applications");
assert.equal((await sync({ action: "get_all" }, "u2")).body.data.tracker, null, "users isolated");
assert.equal((await sync({ action: "set", kind: "admin", data: 1 })).code, 400);
console.log("✓ usersync: merges devices, never wipes, mirrors tracker into My Season, isolated");

// ── results: real listings only, inside the student's radius (Nov 10) ──
const PT = { VA: [37.27, -79.94], NC: [35.23, -80.84], TX: [29.76, -95.37], RIC: [37.54, -77.44] };   // Roanoke (~27 mi from 24060), Charlotte, Houston, Richmond (~160 mi)
const L = (id, company, state, field = "mechanical", extra = {}, pt = PT[state]) => ({ id, company_id: id.split(":")[0], company, title: "ME Intern", location: `X, ${state}`, state, url: `https://${id}`, field, match: "me", first_seen: "2026-11-01",
  ...(pt ? { geo_lat: pt[0], geo_lng: pt[1], geo_pts: [pt], geo_n: 1, geo_kind: "place" } : {}), ...extra });
f.T("listings").push(L("a:1", "Alpha", "VA"), L("b:1", "Beta", "NC"), L("c:1", "Gamma", "TX"), L("d:1", "Delta", "VA", "finance", { match: null }),
  L("e:1", "Closed Co", "VA", "mechanical", { closed_at: "2026-11-02" }), L("r:1", "RemoteCo", "CA", "mechanical", { location: "Remote (US)", geo_kind: "remote" }, null),
  L("v:1", "Richmond Co", "VA", "mechanical", {}, PT.RIC));
const res = (await import("../api/results.js")).default;
r = await invoke(res, { method: "POST", body: { zip: "24060", major: "Mechanical Engineering" } });
assert.equal(r.code, 200); assert.equal(r.body.meta.aiUsed, false);
assert.ok(r.body.results.every((c) => c.source === "db" && c.verified && /^https:/.test(c.applyUrl)), "every card is a real listing with its apply link");
assert.ok(!r.body.results.some((c) => c.name === "Closed Co" || c.name === "Delta"), "no closed jobs, no other majors");
assert.deepEqual(r.body.results.filter((c) => !c.remote).map((c) => c.name), ["Alpha"], "only inside 50 mi — never Richmond, Charlotte or Houston");
assert.ok(r.body.results.find((c) => c.name === "Alpha").mi <= 50); assert.equal(r.body.meta.radius, 50); assert.equal(r.body.meta.radiusExpanded, false);
assert.ok(r.body.results.find((c) => c.name === "RemoteCo")?.remote, "Any = nearby + remote, remote labeled");
r = await invoke(res, { method: "POST", body: { zip: "24060", major: "Mechanical Engineering", type: "In-person", radius: 200 } });
assert.deepEqual(r.body.results.map((c) => c.name).sort(), ["Alpha", "Beta", "Richmond Co"], "200 mi → Charlotte + Richmond, no Houston, no remote for in-person");
r = await invoke(res, { method: "POST", body: { zip: "24060", major: "Mechanical Engineering", type: "In-person", radius: 10 } }); assert.deepEqual(r.body.results, [], "nothing that close → empty, not far-away filler");
r = await invoke(res, { method: "POST", body: { zip: "24060", major: "Finance", type: "In-person" } }); assert.deepEqual(r.body.results.map((c) => c.name), ["Delta"]);
r = await invoke(res, { method: "POST", body: { major: "Mechanical Engineering", type: "Remote" } }); assert.deepEqual(r.body.results.map((c) => c.name), ["RemoteCo"]);
// Dec 1: "Jobs you may also like" = real internships nearby in NEIGHBORING areas (mechanical → industrial), never far away, never repeats
f.T("listings").push(L("i:1", "Indus Co", "VA", "industrial", { title: "Manufacturing Intern" }), L("i:2", "Indus Co", "VA", "industrial", { title: "Ops Intern" }),
  L("j:1", "Far Indus", "TX", "industrial", { title: "Plant Intern" }), L("k:1", "Hourly Indus", "VA", "industrial", { title: "Assembler", kind: "hourly" }));
r = await invoke(res, { method: "POST", body: { zip: "24060", major: "Mechanical Engineering", type: "In-person" } });
assert.deepEqual(r.body.also.map((c) => c.name), ["Indus Co"], "nearby related internships, one per company, no Houston, no hourly: " + JSON.stringify(r.body.also.map((c) => c.name)));
assert.ok(r.body.also[0].also && /Related area: /.test(r.body.also[0].why[0]) && r.body.also[0].area && /^https:/.test(r.body.also[0].applyUrl));
assert.ok(!r.body.results.some((c) => c.name === "Indus Co"), "related jobs stay out of the main matches");
assert.ok(r.body.meta.related.includes("industrial") && !r.body.meta.related.includes("mechanical"));
r = await invoke(res, { method: "POST", body: { zip: "24060", major: "Other", type: "In-person" } }); assert.deepEqual(r.body.also, [], "every-major search has no 'also like'");
const { relatedFields } = await import("../lib/quizfit.js");
assert.deepEqual(relatedFields(["all"]), []); assert.ok(relatedFields(["finance"]).includes("consulting"));
f.T("listings").splice(0, Infinity, ...f.T("listings").filter((l) => !/^[ijk]:/.test(l.id)));   // keep the later checks unchanged
console.log("✓ results: Jobs you may also like = related areas, same radius");
assert.equal((await invoke(res, { method: "POST", body: { zip: "1", major: "x" } })).code, 400);
f.failNext = () => true; r = await invoke(res, { method: "POST", body: { zip: "24060", major: "Mechanical Engineering" } }); assert.equal(r.code, 503, "DB down = error, not 'no results'");
// Nov 15 quiz audit: internships only, no MBA/PhD roles for undergrads, no last-season titles
f.T("listings").push(L("h:1", "Cashier Co", "VA", "mechanical", { title: "Cashier", kind: "hourly" }), L("m:1", "MBA Co", "VA", "mechanical", { title: "MBA Summer Intern 2027" }),
  L("s:1", "Stale Co", "VA", "mechanical", { title: "Summer 2026 ME Intern" }), L("n:1", "Next Co", "VA", "mechanical", { title: "Summer 2027 ME Intern" }));
r = await invoke(res, { method: "POST", body: { zip: "24060", major: "Mechanical Engineering", type: "In-person", term: "Summer 2027", gradYear: "May 2028" } });
let names = r.body.results.map((c) => c.name);
assert.ok(!names.includes("Cashier Co"), "hourly jobs never in internship matches");
assert.ok(!names.includes("MBA Co") && !names.includes("Stale Co") && names.includes("Next Co"), "no MBA roles for undergrads, no Summer 2026 roles for Summer 2027: " + names);
r = await invoke(res, { method: "POST", body: { zip: "24060", major: "Mechanical Engineering", type: "In-person", term: "Summer 2027", gradYear: "Graduate Student" } });
assert.ok(r.body.results.some((c) => c.name === "MBA Co"), "graduate students still see MBA roles");
const { GRAD_ONLY, gradOnly, staleForTerm } = await import("../api/results.js");
assert.ok(!gradOnly("Bachelors/Masters - Structural Engineering Intern (Summer 2027!)") && !gradOnly("(2028 Bachelor's/Master's graduates) Consulting Intern") && gradOnly("Machine Learning Intern (Masters) - Summer 2027"));
for (const t of ["Foreign Pharmacy Grad - International Pharmacy Intern", "Pharmacy Intern - Grad", "PhD Research Intern", "Master's Intern", "DVM/VMD Extern", "Grad Intern – R&D"]) assert.ok(GRAD_ONLY.test(t), t);
for (const t of ["Mechanical Engineering Intern", "Marketing Intern (Undergraduate)", "Engineering Co-op", "Masters Golf Intern"]) assert.ok(!GRAD_ONLY.test(t) || t === "Masters Golf Intern", t);
assert.ok(staleForTerm("2026 Summer Intern", 2027) && !staleForTerm("2026-2027 Co-op", 2027) && !staleForTerm("Intern", 2027));
{ const t = f.T("listings"); for (let k = t.length - 1; k >= 0; k--) if (/^[hmsn]:1$/.test(t[k].id)) t.splice(k, 1); }   // leave the table as the next tests expect
console.log("✓ results: real listings only, inside the chosen radius only, remote labeled, error ≠ empty");

// ── listings API ──
const li = (await import("../api/listings.js")).default;
const get = (query) => invoke(li, { method: "GET", query });
assert.equal((await get({ state: "Virginia" })).code, 400); assert.equal((await get({ field: "astrology" })).code, 400); assert.equal((await get({ limit: "5000" })).code, 400);
assert.match((await get({ state: "XX" })).body.error, /state/);
r = await get({ state: "VA" }); assert.deepEqual(r.body.listings.map((l) => l.company).sort(), ["Alpha", "Richmond Co"]);
r = await get({ limit: "2", offset: "0" }); assert.equal(r.body.listings.length, 2); assert.equal(r.body.meta.more, true);
r = await get({ ids: "e:1,a:1" }); assert.equal(r.body.listings.length, 2); assert.equal(r.body.listings.find((l) => l.id === "e:1").open, false, "closed jobs kept in your history, marked closed");
r = await get({ summary: "1" }); assert.equal(r.code, 200); assert.equal(typeof r.body.engineering, "number"); assert.ok(r.body.companies > 0);
// names=1: every company hiring now, any major, once each (Radar)
r = await get({ names: "1" }); assert.equal(r.code, 200);
const nm = r.body.companies.map((c) => c.company); assert.ok(nm.includes("Delta"), "non-engineering companies included"); assert.equal(new Set(nm).size, nm.length, "each company once");
assert.ok(r.body.companies.every((c) => c.id && c.company), "id + name only"); assert.ok(!("listings" in r.body));
// field=all paging returns every major; default stays the engineering view
r = await get({ field: "all", limit: "2", offset: "0" }); assert.equal(r.body.listings.length, 2); assert.equal(r.body.meta.more, true);
const engOnly = (await get({})).body.listings; assert.ok(engOnly.every((l) => l.match), "default = engineering view");
assert.ok((await get({ field: "all" })).body.listings.some((l) => !l.match), "field=all includes other majors");
f.failNext = () => true; r = await get({}); assert.equal(r.code, 503); assert.ok(!/DB|rest|boom/.test(r.body.error), "no raw backend errors");
console.log("✓ listings API: validation, paging, history incl. closed, summary, error ≠ empty");
console.log("HOME TESTS PASSED");
