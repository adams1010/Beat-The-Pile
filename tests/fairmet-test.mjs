// Dec 10: a recruiter scans a student's QR → the conversation shows up on the STUDENT side (Career Fair follow-ups,
// the booth on the route, My Season) and the student gets a nudge: bell + banner (orbit_count.met) + one email when
// follow-up reminders are on. Push for the future app plugs into PUSH_SENDERS. lib/fairmet.js
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env(); process.env.RESEND_API_KEY = "re_test";
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_hitt: { email: "sam@hitt.com", role: "employer", first_name: "Sam" },
  u_ana: { email: "ana@vt.edu", role: "student", first_name: "Ana" },
  u_ben: { email: "ben@vt.edu", role: "student" } } });
const me = (await import("../api/me.js")).default;
const M = await import("../lib/fairmet.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const row = (uid) => f.T("user_jobs").find((r) => r.clerk_user_id === uid);

// ── pure parts ──
const fair = M.fairById("vt-construction");
assert.equal(fair.name, "Construction Industry Career Fair");
let n = M.metNote({ leadId: 7, company: "HITT Contracting, Inc.", fair, at: "2026-02-11T15:00:00Z" });
assert.deepEqual([n.id, n.company, n.companyId, n.fair, n.src, n.said], ["met-7", "HITT Contracting", "x-hitt-contracting", fair.name, "scan", ""], "matched to the fair's own list → the booth shows talked-to");
assert.equal(M.pendingMet([n], Date.parse("2026-02-11T16:00:00Z")).length, 1);
assert.equal(M.pendingMet([{ ...n, said: "Talked about Charleston" }], Date.parse("2026-02-11T16:00:00Z")).length, 0, "written → no nudge");
assert.equal(M.pendingMet([{ ...n, seen: true }], Date.parse("2026-02-11T16:00:00Z")).length, 0, "Not now → no nudge");
assert.equal(M.pendingMet([n], Date.parse("2026-03-11T16:00:00Z")).length, 0, "14 days → stops");
assert.equal(M.addMet([n], n), null, "same scan twice = nothing new");
const own = { id: "abc123", company: "HITT Contracting", fair: fair.name, said: "Great talk" };
assert.deepEqual(M.addMet([own], n), [{ ...own, scanned: true }], "student already wrote notes → tagged, no second card");
const nd = M.nudge(n);
assert.equal(nd.title, "Congrats on talking to HITT Contracting!");
assert.equal(nd.url, "/fair/?tab=follow&note=met-7");
assert.ok(!/—/.test(nd.body + M.metEmail(n, "tok").html), "no em dashes");
console.log("✓ fairmet: scan note matches the fair's employer list, nudge stops once written / dismissed / 14 days");

// ── end to end: HITT scans Ana at the construction fair ──
f.T("employers").push({ clerk_user_id: "u_hitt", slug: "hitt", status: "verified", domain: "hitt.com", email_verified_at: "2026-11-01T00:00:00Z", fairs: ["vt-construction"], profile: { company: "HITT Contracting", website: "https://hitt.com", name: "Sam" } });
assert.equal((await call("u_ana", { action: "profile", handle: "ana", public: true, profile: { name: "Ana Lee", school: "Virginia Tech", major: "Building Construction" } })).code, 200);
assert.equal((await call("u_ben", { action: "profile", handle: "ben", public: true, profile: { name: "Ben Ortiz", school: "Virginia Tech", major: "Civil Engineering" } })).code, 200);
assert.equal((await call("u_ana", { action: "remind", on: true })).code, 200);
const sent0 = (f.calls.emails || []).length;

let r = await call("u_hitt", { action: "lead_scan", handle: "ana", fair: "vt-construction" });
assert.equal(r.code, 200);
let notes = row("u_ana").fair_notes;
assert.equal(notes.length, 1); assert.equal(notes[0].company, "HITT Contracting"); assert.equal(notes[0].companyId, "x-hitt-contracting"); assert.equal(notes[0].src, "scan");
const mails = (f.calls.emails || []).slice(sent0);
assert.equal(mails.length, 1, "one email, reminders are on"); assert.equal(mails[0].to[0], "ana@vt.edu");
assert.equal(mails[0].subject, "Congrats on talking to HITT Contracting!"); assert.match(mails[0].html, /tab=follow&amp;note=met-|tab=follow&note=met-/);
assert.ok(mails[0].headers["List-Unsubscribe"], "unsubscribe header");

// a rescan adds nothing
r = await call("u_hitt", { action: "lead_scan", handle: "ana", fair: "vt-construction" });
assert.equal(r.body.again, true); assert.equal(row("u_ana").fair_notes.length, 1); assert.equal((f.calls.emails || []).length - sent0, 1);

// Ben has reminders off: note + bell, no email
r = await call("u_hitt", { action: "lead_scan", handle: "ben", fair: "vt-construction" });
assert.equal(row("u_ben").fair_notes.length, 1); assert.equal((f.calls.emails || []).length - sent0, 1, "no email without reminders on");

// the bell
r = await call("u_ana", { action: "orbit_count" });
assert.equal(r.body.met.length, 1); assert.equal(r.body.met[0].company, "HITT Contracting"); assert.ok(r.body.n >= 1, "counts on the bell");
assert.ok(!JSON.stringify(r.body).includes("u_hitt"), "no recruiter ids");
// GET /api/me (My Season + Career Fair read this) has it
r = await invoke(me, { method: "GET", headers: { authorization: "Bearer " + tok("u_ana") } });
assert.equal(r.body.notes[0].id, notes[0].id);
// Ana writes her notes through the normal sheet → the nudge is done, src stays
r = await call("u_ana", { action: "note", note: { ...notes[0], said: "Sam said apply to the Charleston office" } });
assert.equal(r.code, 200); assert.equal(row("u_ana").fair_notes[0].src, "scan"); assert.equal(row("u_ana").fair_notes[0].said, "Sam said apply to the Charleston office");
assert.equal((await call("u_ana", { action: "orbit_count" })).body.met.length, 0);
// Ben taps Not now
const bid = row("u_ben").fair_notes[0].id;
assert.equal((await call("u_ben", { action: "met_seen", id: bid })).code, 200);
assert.equal((await call("u_ben", { action: "orbit_count" })).body.met.length, 0);
assert.equal((await call("u_ben", { action: "met_seen", id: "nope" })).code, 400);
// employers never get met
assert.equal((await call("u_hitt", { action: "orbit_count" })).body.met.length, 0);
console.log("✓ fairmet: scan → Career Fair note + My Season + bell + one email (reminders on); rescans quiet; writing or Not now clears it");

// push plugs in later
const pushed = [];
M.PUSH_SENDERS.push(async (uid, msg) => pushed.push([uid, msg.title, msg.url]));
f.T("user_jobs").push({ clerk_user_id: "u_cat", profile: { name: "Cat" }, handle: "cat", profile_public: true, version: 1 });
await M.notifyMet("u_cat", { leadId: 99, company: "HITT Contracting", fair }, { mutate: (await import("../lib/userdata.js")).mutate });
assert.deepEqual(pushed, [["u_cat", "Congrats on talking to HITT Contracting!", "/fair/?tab=follow&note=met-99"]]);
M.PUSH_SENDERS.length = 0;
console.log("✓ fairmet: push senders get the same title + link once the app exists");

// pages wired
const fairHtml = fs.readFileSync(new URL("../fair/index.html", import.meta.url), "utf8"), season = fs.readFileSync(new URL("../season/index.html", import.meta.url), "utf8"), nav = fs.readFileSync(new URL("../nav.js", import.meta.url), "utf8");
assert.match(fairHtml, /q1\.get\("note"\)/); assert.match(fairHtml, /scanned your QR/);
assert.match(season, /Career fair conversations/); assert.match(nav, /function metBanner/); assert.match(nav, /met_seen/);
console.log("✓ fairmet: /fair opens ?note=, My Season card, banner in nav.js");
