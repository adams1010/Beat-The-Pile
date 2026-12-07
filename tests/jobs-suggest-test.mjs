// Dec 7: company names show up as you type in the /jobs What box
import assert from "node:assert/strict";
import fs from "node:fs";
const jobs = fs.readFileSync(new URL("../jobs/index.html", import.meta.url), "utf8");
assert.ok(jobs.includes('fetch("/api/listings?names=1")') && jobs.includes('id = "qSug"'), "suggestions come from companies hiring now");
assert.ok(/e\.key === "Enter" && sel >= 0/.test(jobs), "plain Enter still searches what you typed (only an arrowed-to name is picked)");
assert.ok(jobs.includes("/jobs/?company=${encodeURIComponent(c.id)}${kq}&mode=list"), "a pick opens that company's roles in the list");
// the ranking: exact, then starts with, then a later word, shortest first
const nrm = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const src = jobs.match(/const rankCo = (\(list, t\) => \{[\s\S]*?\n    \};)/)[1];
const rankCo = eval(src.replace(/;$/, ""));
const mk = (name, id) => ({ id, name, n: nrm(name), w: nrm(name).replace(/ /g, "") });
const list = ["HITT Contracting", "Hitachi Energy", "White Cap", "Whiting-Turner Contracting", "Lockheed Martin", "P&G"].map((n, i) => mk(n, "c" + i));
assert.deepEqual(rankCo(list, nrm("hit")).map((c) => c.name), ["Hitachi Energy", "HITT Contracting"], "shorter names first when both start with it");
assert.deepEqual(rankCo(list, nrm("contracting")).map((c) => c.name), ["HITT Contracting", "Whiting-Turner Contracting"]);
assert.deepEqual(rankCo(list, nrm("whiting turner")).map((c) => c.name), ["Whiting-Turner Contracting"]);
assert.deepEqual(rankCo(list, nrm("pg")).map((c) => c.name), [], "no fuzzy junk");
assert.deepEqual(rankCo(list, nrm("p&g")).map((c) => c.name), ["P&G"]);
console.log("✓ jobs suggest: company names as you type, Enter still searches, picks open the company's roles");
