// Dec 6 (owner): pick several states / whole regions on /jobs (Where ▾), applied with Show jobs → ?state=VA,PA
import assert from "node:assert/strict";
import fs from "node:fs";
const page = fs.readFileSync(new URL("../jobs/index.html", import.meta.url), "utf8");
assert.match(page, /id="stateDD"/); assert.match(page, /id="stateGo"/); assert.match(page, /id="stateClr"/);
assert.match(page, /id="stateSel" data-native hidden/, "old select stays for old code paths, hidden, not turned into a search box");
assert.match(page, /\$\("statePop"\)\.addEventListener\("click", \(e\) => e\.stopPropagation\(\)\)/, "ticking a box never closes the menu");
assert.match(page, /setView\(list\.length \? list : "ALL", null\)/);
assert.match(page, /sts\.length > 2 \? chip\(`\$\{sts\.length\} states`/, "3+ states = one chip in the Near box");
assert.doesNotMatch(page, /<select class="statesel" id="stateSel" aria-label/);
console.log("✓ where picker: several states + regions, one chip for 3+, old select hidden");
