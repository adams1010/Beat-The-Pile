// Dec 5 (pre-med push): ScribeAmerica's own job site (Astro). Every open job sits in the search component's props.
import assert from "node:assert/strict";
import { astroDecode, parseAstroJobs, fetchAstroJobs } from "../lib/fetchers/astrojobs.js";
import { fetchCompany } from "../lib/fetchers/index.js";
import { boardKey } from "../lib/companies.js";

const job = (n, city, st, extra = {}) => [0, { path: [0, `/US-${n}-en-Medical-Scribe`], context: [0, { jobPath: [0, `/US-${n}-en-Medical-Scribe`], company: [0, "ScribeAmerica"], reqNumber: [0, `US-${n}-en`], title: [0, `Medical Scribe - ${city}, ${st}`], city: [0, city], state: [0, st], remote: [0, "No"], postingDate: [0, "Mon, 20 Jul 2026 06:00:25 UTC"], ...extra }] }];
const props = { jobs: [1, [job(413070, "Corvallis", "OR"), job(413038, "Cincinnati", "OH"), job(413070, "Corvallis", "OR"), job(500001, "undefined", "undefined", { remote: [0, "Yes"], title: [0, "Virtual Medical Scribe"] })]] };
const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const html = `<html><astro-island uid="Z1" component-url="/_astro/Search.DneNLjib.js" component-export="default" props="${esc(JSON.stringify(props))}"></astro-island><astro-island uid="Z2" component-url="/_astro/Toaster.js" props="{}"></astro-island></html>`;
const cfg = { id: "scribeamerica", company: "ScribeAmerica", ats: "astrojobs", base: "https://jobs.scribeamerica.com/us/en/" };

assert.deepEqual(astroDecode([1, [[0, "a"], [0, { b: [0, 2] }]]]), ["a", { b: 2 }]);
const p = parseAstroJobs(html, cfg);
assert.equal(p.ok, true);
assert.equal(p.jobs.length, 3, "duplicates dropped");
assert.deepEqual(p.jobs[0], { sourceId: "US-413070-en", title: "Medical Scribe - Corvallis, OR", location: "Corvallis, OR", url: "https://jobs.scribeamerica.com/us/en/careers/US-413070-en-Medical-Scribe", postedOn: "Mon, 20 Jul 2026 06:00:25 UTC" });
assert.equal(p.jobs[2].location, "Remote, United States");
assert.equal(parseAstroJobs("<html>nothing</html>", cfg).ok, false);
await assert.rejects(fetchAstroJobs(cfg, { fetchPage: async () => "<html>blocked</html>" }), /no job data/);

const realFetch = globalThis.fetch;
globalThis.fetch = async () => new Response(html, { status: 200, headers: { "content-type": "text/html" } });
try {
  const r = await fetchCompany(cfg);
  assert.equal(r.listings.length, 3);
  assert.ok(r.listings.every((l) => l.kind === "fulltime" && l.field === "science_health"), JSON.stringify(r.listings.map((l) => [l.kind, l.field])));
  assert.deepEqual(r.listings.map((l) => l.state), ["OR", "OH", "US"]);
} finally { globalThis.fetch = realFetch; }
assert.equal(boardKey(cfg), "astrojobs:jobs.scribeamerica.com");
console.log("astrojobs ok");
