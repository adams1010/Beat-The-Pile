// Gem reader (Dec 5 2026): jobs.gem.com/{slug} → api.gem.com/job_board/v0/{slug}/job_posts
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseGem, gemName, gemList, gemPage } from "../lib/fetchers/smb-boards.js";
import { boardKey } from "../lib/companies.js";

assert.equal(gemList("acme"), "https://api.gem.com/job_board/v0/acme/job_posts");
const rows = [
  { id: "am9icG9zdDox", title: "Mechanical Engineering Intern", absolute_url: "https://jobs.gem.com/acme/am9icG9zdDox", location: { name: "Austin, TX" },
    offices: [{ name: "Austin HQ", location: { name: "Austin, TX" } }, { name: "Denver, CO" }], employment_type: "full_time", first_published_at: "2026-11-30T10:00:00Z" },
  { id: "abc2", title: "Summer Analyst", absolute_url: "javascript:alert(1)", location: null, offices: [], location_type: "remote", employment_type: "internship" },
  { id: "", title: "no id" }, { id: "x", title: "" },
];
const jobs = parseGem(rows, "acme");
assert.equal(jobs.length, 2);
assert.deepEqual(jobs[0], { sourceId: "am9icG9zdDox", title: "Mechanical Engineering Intern", location: "Austin, TX | Denver, CO", url: "https://jobs.gem.com/acme/am9icG9zdDox", postedOn: "2026-11-30T10:00:00Z", isIntern: false });
assert.equal(jobs[1].url, "https://jobs.gem.com/acme/abc2", "only jobs.gem.com links are kept");
assert.equal(jobs[1].location, "Remote"); assert.equal(jobs[1].isIntern, true);
assert.equal(gemName('<meta property="og:title" content="Gem Jobs"/>'), "Gem");
assert.equal(gemName("<title>Hartwell Engineering Careers</title>"), "Hartwell Engineering");
assert.ok(fs.readFileSync(new URL("../lib/fetchers/index.js", import.meta.url), "utf8").includes("  gem: fetchGem,"));
assert.equal(boardKey({ ats: "gem", token: "Acme" }), "gem:acme");
const disc = fs.readFileSync(new URL("../lib/discover.js", import.meta.url), "utf8");
assert.ok(disc.includes('ats: "gem", config: { token: slug }') && disc.includes('b.ats === "gem") return verifySmb'));
const cl = fs.readFileSync(new URL("../api/check-links.js", import.meta.url), "utf8"); assert.ok(cl.includes('"gem"'));
console.log("gem-test: ok");
