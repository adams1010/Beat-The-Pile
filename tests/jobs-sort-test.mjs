// Dec 5 (owner: "sort by pay, best fit… so they see their top ones at the top"): /jobs has one Sort menu.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fitOf, majorWords } from "../lib/quizfit.js";
const page = readFileSync(fileURLToPath(new URL("../jobs/index.html", import.meta.url)), "utf8");
for (const k of ['["best", "Best fit for you"]', '["new", "Newest"]', '["pay", "Highest pay"]', '["near", "Closest"]', '["az", "Company A to Z"]']) assert.ok(page.includes(k), k);
assert.ok(page.includes('import * as F from "/lib/quizfit.js"'), "fit score loads in the browser");
assert.ok(/p\.set\("sort", state\.sort\)/.test(page) && page.includes('store.set("btp_sort"'), "sort lives in the URL and is remembered");
assert.ok(page.includes('o[0] !== "near" || state.near'), "Closest only with a Near search");
// the fit estimate puts a title that fits the major ahead of one that doesn't
const ctx = { words: majorWords("Mechanical Engineering"), fields: ["mechanical"], skills: [], year: 2, term: "Summer 2027", now: Date.parse("2026-12-05") };
const a = fitOf({ title: "Mechanical Engineering Intern", field: "mechanical", first_seen: "2026-12-01" }, ctx).fit;
const b = fitOf({ title: "Marketing Intern", field: "marketing", first_seen: "2026-12-01" }, ctx).fit;
const c = fitOf({ title: "Senior Year Mechanical Design Intern", field: "mechanical", first_seen: "2026-12-01" }, ctx).fit;
assert.ok(a > b, `${a} > ${b}`); assert.ok(a > c, "a posting for a different class year drops");
for (const l of ["es", "fr", "de", "nl"]) { const d = JSON.parse(readFileSync(fileURLToPath(new URL(`../i18n/${l}.json`, import.meta.url)), "utf8")); for (const k of ["Sort", "Best fit for you", "Highest pay", "Company A to Z"]) assert.ok(d.strings[k], `${l}: ${k}`); }
console.log("jobs sort ok");
