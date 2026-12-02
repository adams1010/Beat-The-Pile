// Dec 2 2026 (owner, on his phone): company page opens on what students see; events = list + one form; school, then fair
// everywhere on the business side; a camera button on Scan that works on iPhones (jsQR) too; nav "Hiring" tag can't collide.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

// company page
const co = read("business/company/index.html");
assert.match(co, /mode = \/\^#\(edit\|hiring\|events\)\$\/\.test\(location\.hash\) \? "edit" : "view"/, "Company tab opens on the student view");
assert.ok(co.includes('data-mode="edit">Edit page</button>'), "Edit page button in the header");
assert.ok(co.includes("data-hsave"), "Save in the header while editing");
assert.ok(!co.includes("EV_ROWS"), "no more 4 empty event rows");
assert.ok(co.includes("+ Add an event") && co.includes('id="evOk"'), "events: one form at a time");
assert.ok(co.includes('class="lgrow"'), "logo row wraps on phones");
// home links that mean "edit" still open the editor
assert.ok(read("business/home/index.html").includes('"/business/company/#hiring"'));

// nav: our Hiring tag has its own class (pages define .hiring for their own pills)
const nav = read("nav.js");
assert.ok(nav.includes("details.acct.btphiring") && !/details\.acct\.hiring\b/.test(nav), "nav Hiring class is unique");
assert.ok(nav.includes('toggle("btphiring", hiring)'));

// biz.fairPick: school first, then that school's fairs
const src = read("business/biz.js");
const ctx = { window: {}, document: { documentElement: {}, querySelector: () => null, getElementById: () => null }, MutationObserver: class { observe() {} }, console };
ctx.window = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
const biz = ctx.biz; assert.ok(biz && biz.fairPick && biz.fairPickWire, "biz.fairPick exported");
const D = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const fairs = [
  { id: "vt-eng", name: "Engineering Expo", school: "Virginia Tech", date: D(30) },
  { id: "vt-bus", name: "Business Fair", school: "Virginia Tech", date: D(10) },
  { id: "jmu-all", name: "All Majors Fair", school: "James Madison University", date: D(20) },
  { id: "old", name: "Old Fair", school: "Penn State", date: D(-30) },
];
const h = biz.fairPick({ id: "fs", fairs, mine: ["jmu-all"], selected: "vt-eng", none: "Not at a fair" });
assert.match(h, /id="fsSchool"/); assert.match(h, /id="fs"/);
assert.ok(h.indexOf("Your schools") < h.indexOf("Every school, A to Z"), "your schools first");
assert.ok(h.includes('value="s:Virginia Tech" selected'), "picked fair's school is selected");
const fairPart = h.slice(h.indexOf('id="fs"'));
assert.ok(fairPart.includes("Business Fair") && fairPart.includes("Engineering Expo") && !fairPart.includes("All Majors Fair"), "fair list = only that school");
assert.ok(fairPart.indexOf("Business Fair") < fairPart.indexOf("Engineering Expo"), "by date");
assert.ok(!h.includes("Penn State"), "past fairs left out");
const h2 = biz.fairPick({ id: "lf", fairs, selected: "school:Virginia Tech", every: "Every fair", past: true, extra: [["none", "Not at a fair"]] });
assert.ok(h2.includes("Every fair at Virginia Tech") && h2.includes("Penn State") && h2.includes('value="v:none"'), "filter mode: every fair at a school, past fairs, extras");
const h3 = biz.fairPick({ id: "n", fairs, none: "Not at a fair" });
assert.ok(h3.includes('value="v:" selected') && h3.includes(' hidden>'), "nothing picked = not at a fair, fair box hidden");

// every business fair list goes through it
const scan = read("business/scan/index.html"), leads = read("business/leads/index.html"), home = read("business/home/index.html");
assert.ok(scan.includes('biz.fairPick({ id: "fairSel"') && !scan.includes("biz.fairOptions"), "Scan: school, then fair");
assert.ok(leads.includes('biz.fairPick({ id: "fairF"') && leads.includes('biz.fairPick({ id: "rfair"'), "Leads filter + report: school, then fair");
assert.ok(home.includes('id="fsch"') && home.includes("data-fs="), "job-post dialog: pick a school, then tick its fairs");

// camera button for every phone
assert.ok(scan.includes('const canCam = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)'), "camera isn't gated on BarcodeDetector");
assert.ok(scan.includes('data-cam>${CAM_ICON}Open camera'), "Open camera button in the band");
assert.ok(scan.includes('"/vendor/jsqr-1.4.0.min.js"') && fs.existsSync(new URL("../vendor/jsqr-1.4.0.min.js", import.meta.url)), "jsQR self-hosted, loaded on demand");
assert.ok(!/cdn|unpkg|jsdelivr/.test(scan.match(/loadJsQR[^\n]*/)[0]), "no CDN");
assert.ok(read("feedback.js").includes("btp-typing"), "the ? steps aside while typing on phones");
console.log("biz-mobile-test ok");
