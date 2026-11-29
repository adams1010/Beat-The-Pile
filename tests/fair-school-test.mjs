// /fair: school first (Nov 29, owner: "if someone goes to Virginia Tech, don't be showing NC State").
// Runs the page's own school-choosing code against the real fair/fairs.json.
import assert from "node:assert/strict";
import fs from "node:fs";
const page = fs.readFileSync(new URL("../fair/index.html", import.meta.url), "utf8");
const FAIRS = JSON.parse(fs.readFileSync(new URL("../fair/fairs.json", import.meta.url), "utf8")).fairs;
const grab = (re) => { const m = page.match(re); assert.ok(m, "fair page code moved: " + re); return m[0]; };
const helpers = [grab(/const hasFairs = [^\n]*/), grab(/function schoolsList\(\)\{[\s\S]*?\n  \}/), grab(/function fairsAt\(uid\)\{[\s\S]*?\n  \}/)].join("\n");
const choose = grab(/const p = new URLSearchParams\(location\.search\)[\s\S]*?\.find\(hasFairs\);/);
const run = ({ search = "", profile = null, mem = {} } = {}) => new Function("S", "store", "location",
  `${helpers}\n${choose}\nreturn { school: urlFair ? String(urlFair.unitid) : (school ? String(school) : null), fairId: urlFair?.id || null, fairsAt, schoolsList };`)(
  { fairs: FAIRS, me: profile ? { profile } : { notes: [] } }, { get: (k) => mem[k] ?? null }, { search });

const VT = "233921", other = String(FAIRS.find((f) => String(f.unitid) !== VT).unitid);
assert.ok(FAIRS.some((f) => String(f.unitid) === VT), "Virginia Tech has fairs in the list");

// A Virginia Tech student (profile or this device) sees Virginia Tech, and the fair dropdown holds only Virginia Tech fairs
let r = run({ profile: { schoolId: Number(VT) } });
assert.equal(r.school, VT);
assert.ok(r.fairsAt(VT).length > 0 && r.fairsAt(VT).every((f) => String(f.unitid) === VT), "only that school's fairs");
assert.equal(run({ mem: { btp_school_id: VT } }).school, VT, "remembered on this device works too");
// their own school wins over a school browsed last time
assert.equal(run({ profile: { schoolId: VT }, mem: { btp_fair_school: other } }).school, VT);
// nobody known → no school → the picker shows, never a list of every school's fairs
assert.equal(run().school, null);
// a school we have no fairs for → picker (the page says we don't have their fairs yet)
assert.equal(run({ profile: { schoolId: "999999" } }).school, null);
assert.equal(run({ profile: { schoolId: "999999" }, mem: { btp_fair_school: other } }).school, other, "falls back to the school they picked here before");
// a link to a specific fair opens that fair's school, whoever you are
const ncFair = FAIRS.find((f) => String(f.unitid) === other);
r = run({ search: "?fair=" + ncFair.id, profile: { schoolId: VT } });
assert.equal(r.school, other); assert.equal(r.fairId, ncFair.id);
assert.equal(run({ search: "?school=" + other }).school, other, "?school= picks a school");
// upcoming fairs first (soonest on top), past ones after
const today = new Date().toISOString().slice(0, 10), list = r.fairsAt(VT), firstPast = list.findIndex((f) => !(f.date && f.date >= today));
assert.ok(firstPast === -1 || list.slice(firstPast).every((f) => !(f.date && f.date >= today)), "no upcoming fair below a past one");
// the picker lists every school once, A to Z
const names = r.schoolsList().map((s) => s.name);
assert.equal(names.length, new Set(FAIRS.map((f) => String(f.unitid))).size); assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
// page wiring: no school = only the picker; the fair dropdown is built per school (no all-schools optgroup list)
assert.ok(page.includes("#tab-fair.noschool > :not(#schoolPick){display:none") && page.includes('id="schoolsel"') && page.includes('id="schoolPick"'));
assert.ok(!page.includes("<optgroup label=\"${esc(sc)}\">"), "the old every-school dropdown is gone");
console.log(`✓ fair: school first (own school's fairs only, picker when unknown, links still open any fair); ${names.length} schools`);
