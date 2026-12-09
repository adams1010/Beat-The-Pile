// Dec 9 (owner: "add dropdowns for the roles on the interview practice"): the Role box on /interview/ is a pick list:
// roles the picked company is hiring for now (real open titles), then your major's roles, then common roles by area; own text still allowed.
import assert from "node:assert/strict";
import fs from "node:fs";
const iv = fs.readFileSync(new URL("../interview/index.html", import.meta.url), "utf8");
const pick = fs.readFileSync(new URL("../pick.js", import.meta.url), "utf8");
assert.ok(iv.includes("btpPick.attach(inp, { load: roleItems, empty: true, emptyAll: true"), "Role opens a list on tap");
assert.ok(iv.includes("other: true"), "your own role still works");
assert.ok(iv.includes("`Hiring now at ${co}`") && iv.includes("/api/listings?companies="), "company's real open roles first");
assert.ok(iv.includes("`For ${major}`"), "your major's roles next");
assert.ok(pick.includes("input._bpkReload"), "the list reloads when the company changes");
assert.ok(!/<datalist|list="/.test(iv), "no native datalist");
console.log("interview-roles-test: ok");
