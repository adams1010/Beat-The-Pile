// /fair: school first (Nov 29, owner: "if someone goes to Virginia Tech, don't be showing NC State").
// Runs the page's own school-choosing code against the real fair/fairs.json.
import assert from "node:assert/strict";
import fs from "node:fs";
const page = fs.readFileSync(new URL("../fair/index.html", import.meta.url), "utf8");
const FAIRS = JSON.parse(fs.readFileSync(new URL("../fair/fairs.json", import.meta.url), "utf8")).fairs;
const grab = (re) => { const m = page.match(re); assert.ok(m, "fair page code moved: " + re); return m[0]; };
const helpers = [grab(/const hasFairs = [^\n]*/), grab(/function schoolsList\(\)\{[\s\S]*?\n  \}/), grab(/function fairsAt\(uid\)\{[\s\S]*?\n  \}/)].join("\n");
const choose = grab(/const p = new URLSearchParams\(location\.search\)[\s\S]*?\.find\(hasFairs\);/);
const run = ({ search = "", profile = null, mem = {}, mine = { school: "", fairs: {} } } = {}) => new Function("S", "store", "location", "MINE",
  `${helpers}\n${choose}\nreturn { school: urlFair ? String(urlFair.unitid) : (school ? String(school) : null), fairId: urlFair?.id || null, fairsAt, schoolsList };`)(
  { fairs: FAIRS, me: profile ? { profile } : { notes: [] } }, { get: (k) => mem[k] ?? null }, { search }, mine);

const VT = "233921", other = String(FAIRS.find((f) => String(f.unitid) !== VT).unitid);
assert.ok(FAIRS.some((f) => String(f.unitid) === VT), "Virginia Tech has fairs in the list");

// A Virginia Tech student (profile or this device) sees Virginia Tech, and the fair dropdown holds only Virginia Tech fairs
let r = run({ profile: { schoolId: Number(VT) } });
assert.equal(r.school, VT);
assert.ok(r.fairsAt(VT).length > 0 && r.fairsAt(VT).every((f) => String(f.unitid) === VT), "only that school's fairs");
assert.equal(run({ mem: { btp_school_id: VT } }).school, VT, "remembered on this device works too");
// their own school wins over a school browsed last time
assert.equal(run({ profile: { schoolId: VT }, mem: { btp_fair_school: other } }).school, VT);
// Dec 2 (owner: "keeps going to Kennesaw State"): a school the student picked here beats their profile school; a link shows its fair once
assert.equal(run({ profile: { schoolId: VT }, mine: { school: other, fairs: {} } }).school, other, "your own pick stays until you change it");
assert.equal(run({ search: "?school=" + VT, mine: { school: other, fairs: {} } }).school, VT, "a link still opens its school");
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
// Then the fair (owner: "school, then choose what career fair you want to go to"):
// the fair in the link → the one you picked before at this school → the only one; 2+ and nothing picked = you choose
const pickLine = grab(/const lastId = store\.get\("iq_fair_v2"\);\s*const pick = fairs\.find[^\n]*/);
const pickFor = (uid, fairId, mem = {}, mine = { fairs: {} }) => new Function("fairs", "fairId", "store", "MINE", "S", `${pickLine}\nreturn pick ? pick.id : null;`)(r.fairsAt(uid), fairId, { get: (k) => mem[k] ?? null }, mine, { school: String(uid) });
const vtFairs = r.fairsAt(VT), oneFair = String(FAIRS.find((f) => r.fairsAt(f.unitid).length === 1).unitid);
assert.ok(vtFairs.length > 1);
assert.equal(pickFor(VT, null), null, "Virginia Tech has several fairs: the student chooses");
assert.equal(pickFor(VT, null, { iq_fair_v2: vtFairs[1].id }), vtFairs[1].id, "the fair they picked before opens straight away");
assert.equal(pickFor(VT, null, { iq_fair_v2: ncFair.id }), null, "a fair remembered from ANOTHER school doesn't count");
assert.equal(pickFor(VT, vtFairs[2].id), vtFairs[2].id, "a link to a fair opens it");
assert.equal(pickFor(VT, null, { iq_fair_v2: ncFair.id }, { fairs: { [VT]: vtFairs[1].id } }), vtFairs[1].id, "your fair at this school is remembered per school");
assert.equal(pickFor(oneFair, null), r.fairsAt(oneFair)[0].id, "a school with one fair skips the choice");
// page wiring: while picking (a school or a fair) only the picker shows; the fair dropdown is built per school
assert.ok(page.includes("#tab-fair.picking > :not(#schoolPick){display:none") && page.includes('id="schoolsel"') && page.includes('id="schoolPick"'));
assert.ok(page.includes("Which fair are you going to?") && /closest\("\[data-fair\]"\)[\s\S]{0,120}remember\(S\.school, f\.dataset\.fair\)/.test(page), "the fair picker remembers the choice");
assert.ok(!/bingo/i.test(page), "Fair Bingo is gone (owner, Nov 29)");
assert.ok(!page.includes("<optgroup label=\"${esc(sc)}\">"), "the old every-school dropdown is gone");
console.log(`✓ fair: school first, then choose the fair (own school's fairs only, pickers when unknown, links still open any fair, no Bingo); ${names.length} schools`);
