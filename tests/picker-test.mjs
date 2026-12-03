// Dec 2 (owner: "sloppy dropdown, can't have that anywhere"): every list you pick from is our own pick.js box, never a
// native <datalist> (its popup is a different dark/light box on every browser, can't be styled and can't pick several).
// Fields that hold several things (majors, companies, skills, perks, locations, clubs) use btpPick.multi / multiInput.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = new Set(["node_modules", "vendor", ".git", "tests", "scripts", "data", "schools", "companies", "map", "pay", "pulse"]);
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(html|js|jsx)$/.test(e.name) && e.name !== "home.js") files.push(p);
  }
})(root);

const bad = [];
for (const f of files) {
  const s = fs.readFileSync(f, "utf8").split("\n");
  s.forEach((line, i) => {
    if (/^\s*\/\//.test(line)) return;                              // comments may name it
    if (/<datalist\b/i.test(line) || /\slist="[^"]*"/.test(line) || /setAttribute\(\s*["']list["']/.test(line))
      bad.push(`${path.relative(root, f)}:${i + 1}`);
  });
}
assert.deepEqual(bad, [], "native <datalist> / list= found (use btpPick.attach or btpPick.multi):\n" + bad.join("\n"));

// pick.js has the pick-several box and the comma-box helper
const pick = fs.readFileSync(path.join(root, "pick.js"), "utf8");
const has = (re, msg) => assert.ok(re.test(pick), msg);
has(/function multi\(el, o\)/, "multi");
has(/function multiInput\(input, o = \{\}\)/, "multiInput");
has(/window\.btpPick = \{ attach, multi, multiInput, list,/, "exports");
has(/exclude: \(l\) => vals\.some/, "picked items leave the list");
assert.ok(/up = hi - r\.bottom < bh \+ 12/.test(pick), "opens upward when there's no room below");

// the places that hold several things use it
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const okm = (src, re, msg) => assert.ok(re.test(src), msg);
okm(read("advisors/office.js"), /P\.multi\(el, \{ values: d0\[k\]/, "Office: majors invited");
okm(read("advisors/office.js"), /data-pick="company"/, "Office: company type-ahead");
okm(read("advisors/index.html"), /window\.btpPick\.multi\(box,/, "advisor posts: majors + companies");
okm(read("advisors/index.html"), /<script src="\/pick\.js"><\/script>/);
okm(read("u/index.html"), /P\.multi\(sb, \{ id: "f_skill"/, "profile skills");
okm(read("u/index.html"), /data-tagbox/, "profile Ask me about / interests / courses");
okm(read("u/index.html"), /P\.multiInput\(el, \{ what: "club or activity"/, "profile clubs");
okm(read("business/biz.js"), /window\.btpPick\.multiInput\(input,/, "business majors / perks / locations");
okm(read("business/company/index.html"), /id="lc" data-places="8"/, "company locations");

// the Office keeps the new "major" column type on the server
const { cleanRow } = await import(path.join(root, "lib/officesheets.js")).then(() => globalThis.btpOffice || {}).catch(() => ({}));
assert.ok(cleanRow, "officesheets cleanRow loads");
{
  const r = cleanRow("experiences", { student: "Sam", major: "Mechanical Engineering" });
  assert.equal(r.data.major, "Mechanical Engineering");
  const e = cleanRow("events", { company: "HITT", majors: ["Mechanical Engineering", "Civil Engineering"] });
  assert.deepEqual(e.data.majors, ["Mechanical Engineering", "Civil Engineering"]);
}
console.log(`picker-test ok (${files.length} files, no native datalists)`);
