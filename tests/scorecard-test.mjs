// Dec 6 (Maddox): the booth scorecard. A company builds its own card on /business/scorecard/ (templates, any rating system,
// handwriting boxes); after a scan the team fills it in next to the resume (/business/scan/) with an Apple Pencil or a finger.
// Answers are saved as small patches on the lead (fair_leads.marks.card, next to the resume ink) and drive Rating, Stage and Notes.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
const S = await import("../lib/scorecard.js");

// ── the card's rules ──
for (const t of S.TEMPLATES) {
  const c = S.cleanScorecard(t.def);
  assert.equal(c.fields.length, t.def.fields.length, `${t.id}: nothing dropped`);
  if (t.def.fields.some((f) => f.type === "rating")) assert.equal(c.fields.filter((f) => f.overall).length, 1, `${t.id}: one Overall`);
}
assert.ok(S.TEMPLATES.length >= 6 && S.TEMPLATES.some((t) => t.id === "blank"), "templates + start blank");
assert.ok(Object.keys(S.SCALES).length >= 10, "many rating systems");
for (const k of ["stars5", "num10", "ymn", "hire4", "abc", "light", "thumbs", "meets"]) assert.ok(S.SCALES[k], k);
assert.deepEqual(S.STAGE_KEYS, Object.keys((await import("../lib/leads.js")).STAGES), "same stages as Leads");
const junk = S.cleanScorecard({ name: "<b>x</b>".repeat(30), layout: "weird", fields: [{ type: "nope" }, { type: "rating", scale: "bogus", label: "" }, { type: "tags", options: [] },
  { type: "next", options: [{ label: "Go", stage: "hacked" }] }, { type: "rating", scale: "ymn", overall: true }, { type: "ink", size: "xxl" }, ...Array.from({ length: 40 }, () => ({ type: "text" }))] });
assert.equal(junk.layout, "side"); assert.ok(!/[<>]/.test(junk.name) && junk.name.length <= 60);
assert.equal(junk.fields[0].scale, "stars5", "unknown scale → stars"); assert.equal(junk.fields[0].label, "Rating", "empty label → the type name");
assert.ok(!junk.fields.some((f) => f.type === "tags"), "a list with no options is dropped");
assert.equal(junk.fields.find((f) => f.type === "next").options[0].stage, "new", "unknown stage → New");
assert.equal(junk.fields.filter((f) => f.overall).length, 1, "only one Overall (the first rating when none picked)");
assert.equal(junk.fields.find((f) => f.type === "ink").size, "m");
assert.ok(junk.fields.length <= S.MAX_FIELDS, "field cap");
const ids = S.cleanScorecard({ fields: [{ id: "aa", type: "text" }, { id: "aa", type: "text" }, { id: "BAD ID", type: "text" }] }).fields.map((f) => f.id);
assert.equal(new Set(ids).size, 3, "ids stay unique"); assert.equal(ids[0], "aa", "good ids are kept (answers keep matching)");

const ymn = S.cleanScorecard(S.TEMPLATES.find((t) => t.id === "ymn").def);
const p = S.cleanAnswerPatch(ymn, { ov: "yes", why: ["strongresu", "nope"], nx: "int", nt: "Great\nfit", ghost: "x" });
assert.deepEqual(p, { ov: "yes", why: ["strongresu"], nx: "int", nt: "Great\nfit" }, "unknown fields + options dropped, notes keep line breaks");
assert.deepEqual(S.cleanAnswerPatch(ymn, { ov: "kinda" }), { ov: null }, "a value the scale doesn't have clears it");
assert.deepEqual(S.cleanAnswerPatch(ymn, { ov: null, why: [] }), { ov: null, why: null }, "null / empty = clear");
const ans = S.applyPatch({ old: "kept" }, p);
assert.equal(ans.old, "kept", "answers to removed questions stay");
assert.deepEqual(S.overallOf(ymn, { ov: "yes" }), { label: "Yes", score: 1, tone: "good", rating: 5, scale: "ymn", field: "ov" });
assert.equal(S.overallOf(ymn, { ov: "maybe" }).rating, 3); assert.equal(S.overallOf(ymn, { ov: "no" }).rating, 1);
assert.equal(S.overallOf(ymn, {}), null);
const campus = S.cleanScorecard(S.TEMPLATES.find((t) => t.id === "campus").def);
assert.equal(S.overallOf(campus, { ov: "10" }).label, "10/10"); assert.equal(S.overallOf(campus, { ov: "10" }).rating, 5); assert.equal(S.overallOf(campus, { ov: "1" }).rating, 1);
assert.equal(S.overallOf(S.cleanScorecard(S.TEMPLATES[0].def), { ov: "4" }).label, "★★★★");
assert.equal(S.stageOf(ymn, { nx: "int" }), "interview"); assert.equal(S.stageOf(ymn, { nx: "pass" }), "pass"); assert.equal(S.stageOf(ymn, {}), null);
assert.equal(S.noteOf(ymn, { nt: "hi" }), "hi");
assert.equal(S.cleanAnswerPatch(campus, { gpa: "3.756" }).gpa, 3.76, "numbers rounded");
assert.deepEqual(S.cleanAnswerPatch(campus, { soft: { communicat: "ex", profession: "great" } }).soft, { communicat: "ex" }, "grid keeps only real rows + scale keys");
const sum = S.summaryText(campus, { ov: "8", role: "internship", must: ["meetsourgp"], gpa: 3.6, soft: { communicat: "meets" }, nx: "phone" });
assert.equal(sum, "Overall score: 8/10 · Role they want: Internship · Must-haves: Meets our GPA bar · GPA they told you: 3.6 · Communication Meets · Next step: Phone screen");
const abc = S.cleanScorecard(S.TEMPLATES.find((t) => t.id === "abc").def);
const inkA = S.cleanAnswerPatch(abc, { hw: { p: [{ c: "#060A2C", w: 2, p: [[0.1, 0.1, 0.5], [0.2, 0.2, 0.7], [5, 5]] }] } });
assert.deepEqual(inkA.hw.p[0].p, [[0.1, 0.1, 0.5], [0.2, 0.2, 0.7]], "handwriting keeps pencil pressure, drops points off the box");
assert.ok(S.summaryText(abc, { hw: inkA.hw }).includes("handwritten"));
// strokes: pencil pressure + the back of the page
const L0 = await import("../lib/leads.js");
const m = L0.cleanMarks({ pages: { "1": [{ c: "#1E3A8A", w: 2, p: [[0.1, 0.2, 0.42], [0.3, 0.4, 2]] }], b: [{ c: "#060A2C", w: 1, p: [[0.5, 0.5]] }], c: [{ p: [[0, 0]] }] }, card: { ov: "yes" } });
assert.deepEqual(Object.keys(m.pages), ["1", "b"], "resume pages + the back page");
assert.deepEqual(m.pages[1][0].p, [[0.1, 0.2, 0.42]], "pressure 0–1 only"); assert.deepEqual(m.card, { ov: "yes" }, "answers ride along");

// ── through the API ──
env();
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: { u_emp: { email: "jane@acme.com", role: "employer" }, u_rec: { email: "sam@acme.com", role: "employer" }, u_other: { email: "x@other.com", role: "employer" }, u_stu: { email: "s@vt.edu", role: "student" } } });
const me = (await import("../api/me.js")).default;
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
f.T("employers").push({ clerk_user_id: "u_emp", slug: "acme", status: "verified", domain: "acme.com", profile: { company: "Acme", kind: "company", name: "Jane" } });
f.T("employers").push({ clerk_user_id: "u_rec", slug: null, status: "verified", domain: "acme.com", profile: { company: "Acme", kind: "recruiter", name: "Sam" } });
f.T("employers").push({ clerk_user_id: "u_other", slug: "other", status: "verified", domain: "other.com", profile: { company: "Other", kind: "company" } });
f.T("fair_leads").push({ id: 1, employer_key: "u_emp", student_id: "u_stu", fair_id: "vt-x", via: "scan", scans: 1, shared: { name: "Ana Lee", school: "Virginia Tech" }, rating: 0, stage: "new", note: null, marks: { v: 1, pages: { "1": [{ c: "#D92D20", w: 3, p: [[0.1, 0.1]] }] } }, created_at: "2026-12-06T12:00:00Z" });

let r = await call("u_emp", { action: "scorecard_get" });
assert.equal(r.code, 200); assert.equal(r.body.from, "default"); assert.equal(r.body.scorecard.name, "Quick stars", "no card yet = Quick stars");
r = await call("u_stu", { action: "scorecard_get" }); assert.equal(r.code, 403, "students can't");
r = await call("u_emp", { action: "scorecard_save", scorecard: { ...S.TEMPLATES.find((t) => t.id === "ymn").def, name: "Acme booth card" } });
assert.equal(r.code, 200); assert.equal(r.body.from, "mine"); assert.equal(r.body.scorecard.name, "Acme booth card");
assert.equal(f.T("employers").find((x) => x.clerk_user_id === "u_emp").profile.company, "Acme", "the rest of the profile is untouched");
r = await call("u_rec", { action: "scorecard_get" }); assert.equal(r.body.from, "team", "a recruiter uses the company page's card"); assert.equal(r.body.scorecard.name, "Acme booth card");
r = await call("u_other", { action: "scorecard_get" }); assert.equal(r.body.from, "default", "another company never sees it");
r = await call("u_rec", { action: "scorecard_save", scorecard: S.TEMPLATES.find((t) => t.id === "abc").def }); assert.equal(r.body.from, "mine");
r = await call("u_rec", { action: "scorecard_save", reset: true }); assert.equal(r.body.from, "team", "reset = back to the company's card");

// answers on a lead: patches, and the columns they drive
r = await call("u_emp", { action: "lead_update", id: 1, card: { ov: "yes", why: ["greatconve"], nx: "int", nt: "Built a Baja car" } });
assert.equal(r.code, 200, JSON.stringify(r.body));
let row = f.T("fair_leads").find((x) => x.id === 1);
assert.equal(row.rating, 5, "Yes → rating 5"); assert.equal(row.stage, "interview", "Interview them → Interviewing"); assert.equal(row.note, "Built a Baja car", "notes box → Notes column");
assert.deepEqual(row.marks.card, { ov: "yes", why: ["greatconve"], nx: "int", nt: "Built a Baja car" });
assert.equal(row.marks.pages[1].length, 1, "the resume ink is kept when answers change");
assert.equal(r.body.lead.overall.label, "Yes"); assert.match(r.body.lead.cardText, /^Decision: Yes · Why: Great conversation/);
r = await call("u_rec", { action: "lead_update", id: 1, card: { ov: "maybe" } });   // a teammate changes one answer
row = f.T("fair_leads").find((x) => x.id === 1);
assert.equal(row.marks.card.ov, "maybe"); assert.equal(row.marks.card.nt, "Built a Baja car", "a patch never wipes the other answers"); assert.equal(row.rating, 3);
assert.equal(row.stage, "interview", "stage only moves when Next step changes");
r = await call("u_emp", { action: "lead_update", id: 1, marks: { pages: { "1": [{ c: "#060A2C", w: 2, p: [[0.2, 0.2, 0.5]] }], b: [{ c: "#060A2C", w: 1, p: [[0.4, 0.4]] }] } } });
row = f.T("fair_leads").find((x) => x.id === 1);
assert.equal(row.marks.card.ov, "maybe", "ink saves keep the answers"); assert.deepEqual(Object.keys(row.marks.pages), ["1", "b"]);
r = await call("u_emp", { action: "lead_update", id: 1, card: { ov: null } });
row = f.T("fair_leads").find((x) => x.id === 1); assert.equal(row.rating, 0, "clearing Overall clears the rating"); assert.ok(!("ov" in row.marks.card));
r = await call("u_other", { action: "lead_update", id: 1, card: { ov: "yes" } }); assert.notEqual(r.code, 200, "another company can't touch it");
// lists: overall + summary + the card, handwriting kept out of the list payload
await call("u_emp", { action: "scorecard_save", scorecard: { name: "With ink", fields: [{ id: "ov", type: "rating", scale: "ymn", overall: true }, { id: "hw", type: "ink" }] } });
await call("u_emp", { action: "lead_update", id: 1, card: { ov: "yes", hw: { p: [{ c: "#060A2C", w: 2, p: [[0.1, 0.1], [0.2, 0.2]] }] } } });
r = await call("u_emp", { action: "leads" });
assert.equal(r.body.scorecard.name, "With ink"); const lead = r.body.leads.find((x) => x.id === 1);
assert.deepEqual(lead.answers.hw, { ink: true }, "handwriting strokes stay out of the list"); assert.equal(lead.overall.label, "Yes");
r = await call("u_emp", { action: "lead_resume", id: 1 });
assert.equal(r.body.marks.card.hw.p.length, 1, "the scan page gets the handwriting with the resume");
assert.ok(L0.CSV_COLUMNS.includes("Scorecard"), "export has a Scorecard column");

// ── pages ──
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
assert.ok(read("nav.js").includes('["/business/scorecard/", "Scorecard", "card"]'), "employer top bar has Scorecard");
assert.match(read("owners/index.html"), /\/business\/scorecard\//, "listed in the control center");
const ed = read("business/scorecard/index.html");
assert.match(ed, /scorecard_save/); assert.match(ed, /TEMPLATES/); assert.match(ed, /data-add=/); assert.match(ed, /data-view="tablet"/, "phone + tablet preview");
assert.ok(!/<datalist\b|\slist="/.test(ed), "no native datalists");
const ink = read("business/ink.js");
assert.match(ink, /pointerType === "pen"/, "a stylus always writes"); assert.match(ink, /touchType === "stylus"/, "the pencil doesn't scroll the page, a finger does");
assert.match(ink, /getCoalescedEvents/, "every pencil sample"); assert.match(ink, /e\.pressure/, "pressure"); assert.match(ink, /export function undo/); assert.match(ink, /export function redo/);
assert.match(ink, /tool === "erase"/, "eraser");
const scan = read("business/scan/index.html");
assert.match(scan, /import\("\/business\/ink\.js"\)/); assert.match(scan, /import\("\/business\/scorecard-ui\.js"\)/);
assert.match(scan, /backPage\(/, "the back of the page for handwritten notes"); assert.match(scan, /btp_scan_pend/, "answers kept on the device when the Wi-Fi drops");
assert.match(scan, /\.lv\.side\{display:grid/, "card next to the resume on a tablet");
assert.match(scan, /data-done>Done with/, "Done finishes the student"); assert.match(scan, /function finish\(\)/); assert.match(scan, /Go to Leads/);
assert.match(read("nav.js"), /: \["\/", "\/jobs\/", "\/orbit\/", "\/fair\/"\];/, "students' phone bar starts Home · Jobs · Orbit · Fair");
const leads = read("business/leads/index.html");
assert.match(leads, /l\.cardText/); assert.match(leads, /"Scorecard", "Office preference", "Relevant experience", "Interview", "Source"/);
assert.match(read("lib/employer.js"), /\.\.\.\(scorecard \? \{ scorecard \} : \{\}\)/, "saving the company page keeps the scorecard");
console.log("✓ Scorecard: templates + rating systems, team card, answer patches drive rating/stage/notes, pencil ink, pages");
