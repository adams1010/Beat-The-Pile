// Dec 6 (owner): the Opening Radar card on /jobs reads a small radar/soon.json, your major first, estimates labeled, no job counts.
import assert from "node:assert/strict";
import fs from "node:fs";
import { soonSlice } from "../scripts/build-radar-soon.mjs";
const now = Date.parse("2026-12-06T12:00:00Z");
const d = { built: "x", season: 2027, companies: [
  { id: "a", name: " Acme ", typical: "2026-12-10", seasons: 3, confidence: "high", opened: null, roles: ["Mechanical Engineering Intern"] },
  { id: "b", name: "Bolt", typical: "2026-12-08", seasons: 1, opened: null, roles: ["Software Engineer Intern"] },          // 1 season: out
  { id: "c", name: "Cove", typical: "2027-06-01", seasons: 4, opened: null, roles: ["Finance Intern"] },                    // > 120 days: out
  { id: "e", name: "Ember", typical: "2026-11-01", seasons: 2, opened: "2026-12-01", roles: ["Marketing Intern"] },          // just opened
  { id: "f", name: "Fern", typical: "2026-09-01", seasons: 2, opened: "2026-09-02", roles: ["Data Intern"] },               // opened long ago: out
] };
const s = soonSlice(d, now);
assert.deepEqual(s.companies.map((c) => c.n), ["Acme", "Ember"]);
assert.equal(s.companies[0].t, "2026-12-10"); assert.ok(s.companies[0].f.includes("mechanical"));
assert.equal(s.companies[1].o, "2026-12-01");
const real = JSON.parse(fs.readFileSync(new URL("../radar/soon.json", import.meta.url)));
assert.ok(Array.isArray(real.companies) && fs.statSync(new URL("../radar/soon.json", import.meta.url)).size < 120000, "soon.json stays small");
const page = fs.readFileSync(new URL("../jobs/index.html", import.meta.url), "utf8");
assert.match(page, /id="radarL"/); assert.match(page, /id="radarR"/); assert.match(page, /id="radarS"/);
assert.match(page, /estimates from past seasons/i);
assert.ok(page.indexOf('id="radarL"') < page.indexOf('id="prof"'), "Radar sits on top of the left rail");
assert.doesNotMatch(page.slice(page.indexOf("function paintRadar"), page.indexOf("function companyHeader")), /companies\$\{|n14/, "no counts in the Radar strip");
assert.match(fs.readFileSync(new URL("../.github/workflows/radar.yml", import.meta.url), "utf8"), /build-radar-soon\.mjs/);
console.log("✓ radar card: soon.json slice (next 120 days, 2+ seasons, opened in 21 days), top of the left rail, phone strip, no counts");
