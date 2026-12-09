// Compare schools for employers (Dec 5 2026): counts per school, groups of 3+, your fairs first.
import assert from "node:assert/strict";
import fs from "node:fs";
import { compareSchools, hireMatcher, MIN_GROUP } from "../lib/bizschools.js";

const VT = 233921, UVA = 234076;
const st = (sid, major, gy, open = true, extra = {}) => ({ starred: extra.starred || [], orbit_fair: extra.fair || null, orbit_fair_on: !!extra.fair, profile_public: open,
  profile: { schoolId: sid, school: "", major, gradYear: gy, openToEmployers: open, staff: extra.staff || false } });
const rows = [
  st(VT, "Mechanical Engineering", 2028, true, { starred: ["acme"] }), st(VT, "Mechanical Engineering", 2028), st(VT, "Mechanical Engineering", 2029),
  st(VT, "Aerospace Engineering", 2028), st(VT, "Biology", 2027, false), st(VT, "Mechanical Engineering", 2028, true, { staff: "Professor" }),
  st(UVA, "Economics", 2027), st(UVA, "Commerce", 2027), st(UVA, "Economics", 2028, true, { starred: ["co-acme"] }),
  st(999999, "History", 2027), st(999999, "History", 2027),   // only 2 students: hidden
];
const fairs = [{ id: "vt-spring", name: "Spring Career Fair", unitid: VT, date: "2027-02-04", companies: [] },
  { id: "uva-spring", name: "UVA Fair", unitid: UVA, date: "2027-02-11", companies: [] },
  { id: "far-fair", name: "Far Fair", unitid: 111111, date: "2027-03-01", companies: [] },
  { id: "old", name: "Old Fair", unitid: VT, date: "2026-02-01", companies: [] }];
const out = compareSchools(rows, { keys: ["acme", "co-acme"], hireMajors: ["Mechanical Engineering"], myFairs: ["uva-spring", "far-fair"], fairs, today: "2026-12-05",
  planToVisit: (rs, keys, f) => ({ n: f.id === "uva-spring" ? 4 : 0 }) });
const by = Object.fromEntries(out.schools.map((s) => [s.unitid, s]));
assert.equal(out.totals.students, 10, "staff never counted");
assert.ok(!by[999999], "a school with fewer than 3 students and no fair of yours is left out");
assert.ok(by[111111] && by[111111].total === 0 && by[111111].yours, "a school whose fair you picked shows even with no students yet");
assert.equal(out.schools[0].yours, true, "your fairs first");
const vt = by[VT];
assert.equal(vt.total, 5); assert.equal(vt.open, 4); assert.equal(vt.followers, 1);
assert.equal(vt.inFields, 4, "mechanical + aerospace (same job areas) count as what you hire");
assert.deepEqual(vt.majors, [{ name: "Mechanical Engineering", n: 3, fit: true }], `majors only in groups of ${MIN_GROUP}+ (fit = a major they hire for, Dec 9 galaxy)`);
assert.deepEqual(vt.years, [{ name: "2028", n: 3 }]);
assert.deepEqual(vt.fairs.map((f) => f.id), ["vt-spring"], "past fairs dropped");
assert.equal(by[UVA].fairs[0].plan, 4); assert.equal(by[UVA].fairs[0].mine, true); assert.equal(by[UVA].followers, 1);
assert.equal(by[UVA].inFields, 0);
const none = compareSchools(rows, { keys: [], hireMajors: [], fairs, today: "2026-12-05" });
assert.equal(none.hireSet, false); assert.equal(none.schools[0].inFields, null, "no majors listed → no column, never a fake 0");
const m = hireMatcher(["Civil Engineering"]);
assert.equal(m("Construction Engineering"), true); assert.equal(m("Biology"), false); assert.equal(hireMatcher([]), null);
// no names or ids leave the function
assert.deepEqual(Object.keys(vt).sort(), ["fairs", "followers", "hasFairs", "inFields", "key", "majors", "name", "open", "total", "unitid", "years", "yours"], "counts only, no people");
// wired up
const me = fs.readFileSync(new URL("../api/me.js", import.meta.url), "utf8");
assert.ok(me.includes('action === "biz_schools" ? await bizSchools(uid, Date.now(), { all: (body || {}).galaxy === true })'));
const page = fs.readFileSync(new URL("../business/schools/index.html", import.meta.url), "utf8");
assert.ok(page.includes('action: "biz_schools"') && page.includes("groups of 3 or more"));
console.log("bizschools-test: ok");

// Dec 9 pm (galaxy): all = every school with any student (no 3-student floor) + every school we list fairs for, students first
{
  const solo = [{ starred: [], profile: { schoolId: 217882, school: "Clemson University", major: "Civil Engineering" } }];
  const fairs = [{ id: "psu-x", unitid: 214777, school: "Penn State", name: "Career Days", date: "2099-02-01" }, { id: "old", unitid: 100751, school: "Alabama", name: "Old fair", date: "2001-02-01" }];
  const a = compareSchools(solo, { fairs, today: "2026-12-09", all: true });
  assert.deepEqual(a.schools.map((x) => x.unitid), [217882, 214777, 100751], "1-student school first, then every fair school (past fairs too)");
  assert.equal(a.schools[0].total, 1); assert.equal(a.schools[1].hasFairs, true); assert.equal(a.schools[0].hasFairs, false);
  assert.deepEqual(a.schools[0].majors, [], "majors still only in groups of 3+");
  const b = compareSchools(solo, { fairs, today: "2026-12-09" });
  assert.equal(b.schools.length, 0, "Compare schools keeps the 3-student floor");
}
