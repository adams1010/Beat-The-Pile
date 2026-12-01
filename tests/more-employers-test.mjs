// Dec 1 (owner: "lets do all 3" when the Company Finder ran out of work): colleges as employers + SEC-listed public
// companies (data/more-employers.json) after the backlog, and a wider Adzuna/Jooble name search (part-time, hourly, first jobs).
import assert from "node:assert/strict";
import fs from "node:fs";
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const M = await import("../scripts/build-more-employers.mjs");
const C = M.colleges([[1, "Big State University-Main Campus", "", "X", "VA", 9000], [2, "Tiny Beauty School", "", "X", "VA", 40], [3, "Southern New Hampshire University", "", "X", "NH", 40000], [4, "No Site College", "", "X", "VA", 900]], { 1: "www.bigstate.edu", 2: "tiny.edu", 3: "snhu.edu" });
assert.deepEqual(C.map((c) => c.company), ["Big State University"], "200+ degrees/yr, has a website, not online-only, campus suffix dropped");
assert.equal(C[0].domain, "bigstate.edu"); assert.ok(C[0].priority > 8 && C[0].priority <= 30);
const P = M.publicCompanies([["Abbott", "ABT"], ["Some Acquisition Corp", "SACQ"], ["Aica Kogyo", "AKCLY", "AIKCF"], ["Foo Trust", "FOOT"], ["1606", "CBDW"], ["Agilyx Asa / Adr", "AGYXY"], ["Nameless"]]);
assert.deepEqual(P.map((c) => c.company), ["Abbott"], "SPACs, trusts, foreign OTC, ADRs and number-only names left out");
const D = JSON.parse(read("data/more-employers.json"));
assert.ok(D.companies.length > 7000 && D.companies.every((c) => c.company && c.priority > 1 && c.src));
assert.ok(D.companies.some((c) => c.unitid === 233921 && c.domain === "vt.edu"), "Virginia Tech is on the colleges list with its website");
const disc = read("api/discover.js");
assert.ok(disc.includes("MORE.companies") && disc.includes('"Adzuna (company name only)", 250'), "finder refills from the new list; 250 names a day per source");
const A = await import("../lib/aggfinder.js");
assert.ok(A.AGG_TERMS_2.includes("part time") && A.AGG_TERMS_2.includes("cashier"));
const picks = A.pickAggCompanies([{ company: "Corner Bakery Co", title: "Cashier (Part Time)" }, { company: "Sr Firm", title: "Senior Director" }], new Set(), "Adzuna (company name only)");
assert.deepEqual(picks.map((p) => p.company), ["Corner Bakery Co"], "hourly titles count now, senior ones still don't");
console.log("✓ more employers: colleges + public companies queued after the backlog, wider Adzuna/Jooble names");
