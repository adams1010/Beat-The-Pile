// Phenom reader (Dec 4): reads the results JSON a company's own Phenom career site puts in its public search page,
// pages through the whole board with ?from=, builds the job page link, and the finder can pick the site as a board.
import assert from "node:assert/strict";
import { eagerJson, parsePhenom, fetchPhenom, phenomSearch, MAX_JOBS } from "../lib/fetchers/phenom.js";
import { fetchCompany } from "../lib/fetchers/index.js";
import { boardKey } from "../lib/companies.js";
import { PAGE_UNCHECKABLE } from "../api/check-links.js";
import { verifyPhenom } from "../lib/discover.js";

const cfg = { id: "bae", company: "BAE Systems", ats: "phenom", base: "https://jobs.baesystems.com/global/en/" };
const job = (id, title, loc, extra = {}) => ({ jobId: id, reqId: id, title, multi_location: loc ? [loc] : [], location: loc || "", postedDate: "2026-11-30T10:00:00.000+0000", visibilityType: "External", type: "Full-Time", descriptionTeaser: "A role with \"quotes\" and {braces}", ...extra });
const page = (jobs, total) => `<html><head><title>Careers at BAE Systems</title><script>phApp.ddo = {"siteConfig":{"x":1},"eagerLoadRefineSearch":${JSON.stringify({ status: 200, hits: jobs.length, totalHits: total, data: { jobs, aggregations: [] } })},"other":{"a":"}"}};</script></head></html>`;

// the JSON is cut out with strings and braces inside respected
const one = page([job("131092BR", "Software Engineering Intern III, Summer 2027 (Onsite)", "Fort Wayne, Indiana, United States")], 1);
assert.equal(eagerJson(one).totalHits, 1);
assert.equal(eagerJson("<html>no data</html>"), null);

const p = parsePhenom(one, cfg);
assert.equal(p.ok, true);
assert.equal(p.total, 1);
assert.deepEqual(p.jobs[0], {
  sourceId: "131092BR", title: "Software Engineering Intern III, Summer 2027 (Onsite)", location: "Fort Wayne, Indiana, United States",
  url: "https://jobs.baesystems.com/global/en/job/131092BR/Software-Engineering-Intern-III-Summer-2027-Onsite", postedOn: "2026-11-30T10:00:00.000+0000",
});
// several places, internal postings skipped, cityStateCountry fallback
const p2 = parsePhenom(page([
  job("A1", "Site Digital IT Manager Internship", null, { multi_location: ["CINCINNATI, Ohio, United States of America", "BOSTON, Massachusetts, United States of America"] }),
  job("A2", "Internal transfer only", "Reston, Virginia, United States", { visibilityType: "Internal" }),
  job("A3", "Co-op", null, { multi_location: [], cityStateCountry: "West Point, Pennsylvania, United States of America" }),
], 3), cfg);
assert.deepEqual(p2.jobs.map((j) => j.sourceId), ["A1", "A3"]);
assert.equal(p2.jobs[0].location, "CINCINNATI, Ohio, United States of America | BOSTON, Massachusetts, United States of America");
assert.equal(p2.jobs[1].location, "West Point, Pennsylvania, United States of America");
assert.equal(parsePhenom("<html>login</html>", cfg).ok, false);

// paging: 10 per page, 25 jobs → from=0,10,20; duplicates across pages kept once
const all = Array.from({ length: 25 }, (_, i) => job(`J${i}`, i % 5 === 0 ? `Mechanical Engineering Intern ${i}` : `Senior Program Manager ${i}`, "Arlington, Virginia, United States"));
const asked = [];
const fake = async (url) => { asked.push(url); const f = +new URL(url).searchParams.get("from"); return page(all.slice(f, f + 10).concat(f === 10 ? [all[0]] : []), 25); };
const raw = await fetchPhenom(cfg, { fetchPage: fake });
assert.equal(raw.length, 25);
assert.deepEqual(asked.map((u) => new URL(u).searchParams.get("from")).sort(), ["0", "10", "20"]);
assert.equal(phenomSearch(cfg, 20), "https://jobs.baesystems.com/global/en/search-results?from=20&s=1");
assert.ok(MAX_JOBS >= 2000);

// a page with no results data is an error, never "no jobs"
await assert.rejects(fetchPhenom(cfg, { fetchPage: async () => "<html>blocked</html>" }), /no results data/);
// a few failed pages → partial, not a crash
let n = 0;
const flaky = await fetchPhenom(cfg, { fetchPage: async (url) => { if (++n === 2) throw new Error("timeout"); return fake(url); } });
assert.equal(flaky.partial, true);

// fetchCompany keeps the internship and drops the senior role (fetch stubbed through global fetch)
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => new Response(await fake(String(url)), { status: 200, headers: { "content-type": "text/html" } });
try {
  const r = await fetchCompany(cfg);
  assert.equal(r.raw, 25);
  assert.equal(r.listings.length, 5);
  assert.ok(r.listings.every((l) => l.kind === "intern" && l.state === "VA" && l.ats === "phenom" && l.company === "BAE Systems"));
  // finder proof: the site is on their domain, or its own title names them; a stranger's Phenom site is held back
  assert.equal((await verifyPhenom({ base: cfg.base }, { company: "BAE Systems", domain: "baesystems.com" }, false)).ok, true);
  assert.equal((await verifyPhenom({ base: cfg.base }, { company: "BAE Systems", domain: null }, false)).ok, true);
  const no = await verifyPhenom({ base: cfg.base }, { company: "Acme Robotics", domain: "acme.com" }, false);
  assert.equal(no.ok, false); assert.equal(no.identityFailed, true);
} finally { globalThis.fetch = realFetch; }

assert.equal(boardKey(cfg), "phenom:jobs.baesystems.com/global/en");
assert.ok(PAGE_UNCHECKABLE.includes("phenom"));
console.log("phenom ok");
