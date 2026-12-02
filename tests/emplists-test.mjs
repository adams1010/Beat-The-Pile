// Nov 30 (owner: "these lists, especially on the employer side, have to be perfect and organized very cleanly").
// Every fair picker on the business side goes through biz.fairOptions / fairGroups: upcoming only, "Your fairs" first,
// then one group per school A–Z, each fair by date as "Fair name · Feb 4". Majors and perks are picked chips, not comma text.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
// run business/biz.js with just enough of a browser for its helpers
const ctx = { window: {}, document: { documentElement: {}, querySelector: () => null, getElementById: () => null }, MutationObserver: class { observe() {} }, console };
ctx.window = ctx; vm.createContext(ctx); vm.runInContext(read("business/biz.js"), ctx);
const biz = ctx.biz;
assert.ok(biz && biz.fairOptions && biz.fairGroups && biz.fairLabel && biz.majorChips, "helpers exported");

const y = new Date().getFullYear() + 1;
const fairs = [
  { id: "vt-b", name: "Construction Fair", school: "Virginia Tech", date: `${y}-02-18`, when: `Feb 18, ${y}` },
  { id: "vt-a", name: "Business Horizons", school: "Virginia Tech", date: `${y}-02-04`, when: `Feb 4, ${y} (interviews Feb 5)` },
  { id: "gt-a", name: "All-Majors Fair", school: "Georgia Tech", date: `${y}-01-25`, when: `Jan 25–26, ${y}` },
  { id: "am-a", name: "Spring Fair", school: "Alabama", date: `${y}-02-10` },
  { id: "old", name: "Old Fair", school: "Alabama", date: "2020-02-01" },
];
const g = JSON.parse(JSON.stringify(biz.fairGroups(fairs, ["vt-b"])));   // plain arrays (the vm runs in another realm)
assert.deepEqual(g.mine.map((f) => f.id), ["vt-b"], "your fairs first");
assert.deepEqual(g.schools.map(([s]) => s), ["Alabama", "Georgia Tech", "Virginia Tech"], "then schools A to Z");
assert.ok(!JSON.stringify(g).includes('"old"'), "past fairs left out");
assert.equal(biz.fairDay(fairs[1]), "Feb 4", "no year, no notes in brackets");
assert.equal(biz.fairDay(fairs[2]), "Jan 25–26");
const html = biz.fairOptions(fairs, { mine: ["vt-b"], selected: "gt-a", none: "Not at a fair" });
assert.ok(html.startsWith('<option value="">Not at a fair</option><optgroup label="Your fairs">'), "empty choice, then Your fairs");
assert.ok(html.indexOf('label="Alabama"') < html.indexOf('label="Georgia Tech"') && html.indexOf('label="Georgia Tech"') < html.indexOf('label="Virginia Tech"'));
assert.ok(html.includes('<option value="gt-a" selected>All-Majors Fair · Jan 25–26</option>'), "the saved choice stays selected");
assert.ok(html.includes("Construction Fair · Feb 18 · Virginia Tech"), "Your fairs name their school");
assert.ok(biz.fairOptions(fairs, { selected: "old" }).includes('value="old" selected'), "a saved past fair isn't lost");
assert.equal(biz.fairLabel(fairs, "vt-a"), "Business Horizons · Feb 4 · Virginia Tech");
console.log("✓ fair pickers: your fairs first, schools A to Z, by date, short labels");

// every business-side fair list uses them
assert.ok(read("business/scan/index.html").includes('biz.fairPick({ id: "fairSel"'), "Scan: school, then fair (Dec 2)");
const home = read("business/home/index.html");
assert.ok(home.includes("biz.fairGroups(ST.F") && home.includes("Another school"), "job post: your fairs first, then pick a school (Dec 2)");
const leads = read("business/leads/index.html");
assert.ok(leads.includes("biz.fairLabel(S.F") && leads.includes('[["none", "Not at a fair"]]'), "leads: one fair label + Not at a fair filter");
const pk = read("business/packages/index.html");
assert.ok(pk.includes('id="schSel"') && pk.includes("mySchools"), "packages: your schools as chips, the rest in one dropdown");
assert.ok(read("business/fairs/index.html").includes("|| a.localeCompare(b));   // Nov 30"), "career fairs: your schools first, then A to Z");
assert.ok(read("business/talent/index.html").includes('label="Most common"') && read("business/talent/index.html").includes("All, A to Z"), "talent filters: most common, then A to Z");
console.log("✓ scan, job post, leads, packages, career fairs, talent use the clean lists");

// majors + perks are picked, industry is one shared list
const co = read("business/company/index.html");
assert.ok(co.includes('data-majors="12"') && co.includes('data-perks="10"') && co.includes("biz.industryOptions(p.industry)"), "company editor: picked majors, perks, industry");
assert.ok(home.includes('name="majors" data-majors="8"'), "job post majors are picked");
assert.ok(read("business/setup/index.html").includes("const INDUSTRIES = biz.INDUSTRIES"), "setup uses the same industry list");
assert.ok(read("pick.js").includes('input.closest("dialog")'), "pick lists show inside dialogs");
assert.ok(!/separate with commas|comma separated/.test(co + home), "no comma-typing fields left");
console.log("✓ majors and perks are chips from a list; one industry list");
