// Dec 2: event check-in for advisors (lib/office.js checkin*, /checkin/, the Office's "Door check-in QR").
// A signed-in student taps Check in at the door; their name, major and class year land on the event row; Attended counts itself.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: { u_a: { email: "alyssa@vt.edu", role: "student" }, u_s: { email: "sam@vt.edu", role: "student" },
  u_t: { email: "tia@vt.edu", role: "student" }, u_n: { email: "nn@vt.edu", role: "student" } } });
const me = (await import("../api/me.js")).default;
const OF = await import("../lib/office.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const get = (q) => invoke(me, { method: "GET", query: q, headers: {} });
const VT = 233921;
f.T("user_jobs").push({ clerk_user_id: "u_a", handle: "alyssa", version: 1, profile: { name: "Alyssa", schoolId: VT, staffVerified: { schoolId: VT, role: "Academic advisor" } } });
f.T("user_jobs").push({ clerk_user_id: "u_s", handle: "sam", version: 1, profile: { name: "Sam Lee", schoolId: VT, major: "Mechanical Engineering", gradYear: 2028 } });
f.T("user_jobs").push({ clerk_user_id: "u_t", handle: "tia", version: 1, profile: { name: "Tia Ross", schoolId: VT, major: "Civil Engineering", gradYear: 2027 } });
f.T("user_jobs").push({ clerk_user_id: "u_n", handle: "nn", version: 1, profile: { schoolId: VT } });
const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

let r = await call("u_a", { action: "office_book_save", name: "ME Career Advising" }); const book = r.body.book.id;
r = await call("u_a", { action: "office_row_save", book, sheet: "events", data: { company: "HITT", type: "Info session", date: today, venue: "Goodwin 155", registered: 40, attended: 0 } });
const ev = r.body.row.id;
r = await call("u_a", { action: "office_row_save", book, sheet: "events", data: { company: "Later Co", date: "2099-01-05" } }); const later = r.body.row.id;

// the advisor gets a signed link
r = await call("u_a", { action: "office_checkin", book, id: ev }); assert.equal(r.code, 200);
assert.match(r.body.url, /^https:\/\/www\.beatthepile\.com\/checkin\/\?e=[a-f0-9]{18}\.[A-Za-z0-9_-]{12}$/); assert.equal(r.body.open, true);
const t = r.body.url.split("e=")[1];
assert.equal((await call("u_s", { action: "office_checkin", book, id: ev })).code, 403, "students can't open the Office");

// public info: no names
r = await get({ checkin: t }); assert.equal(r.code, 200);
assert.deepEqual([r.body.title, r.body.venue, r.body.count, r.body.open], ["Info session with HITT", "Goodwin 155", 0, true]);
assert.equal((await get({ checkin: t.slice(0, -1) + (t.endsWith("A") ? "B" : "A") })).code, 404, "a forged signature fails");
assert.equal((await get({ checkin: "nope" })).code, 404);

// students check in
r = await call("u_s", { action: "checkin", t }); assert.equal(r.code, 200); assert.equal(r.body.count, 1);
r = await call("u_s", { action: "checkin", t }); assert.equal(r.body.again, true, "once per student"); assert.equal(r.body.count, 1);
r = await call("u_t", { action: "checkin", t }); assert.equal(r.body.count, 2);
r = await call("u_n", { action: "checkin", t }); assert.equal(r.code, 400); assert.equal(r.body.needName, true, "a name is needed");
let row = f.T("adv_rows").find((x) => x.id === ev);
assert.equal(row.data.attended, 2, "Attended counts itself"); assert.deepEqual(row.data.checkins.map((c) => c.name), ["Sam Lee", "Tia Ross"]);
assert.ok(!JSON.stringify(row.data.checkins).includes("u_s"), "no Clerk ids stored");
r = await call("u_a", { action: "office_checkin", book, id: ev });
assert.deepEqual(r.body.checkins.map((c) => [c.name, c.major, c.grad]), [["Sam Lee", "Mechanical Engineering", 2028], ["Tia Ross", "Civil Engineering", 2027]]);
assert.ok(r.body.checkins.every((c) => !("k" in c)), "the advisor never sees the matching key");

// an advisor's edit keeps the check-ins and never sets Attended below them
r = await call("u_a", { action: "office_row_save", book, id: ev, sheet: "events", data: { company: "HITT", type: "Info session", date: today, attended: 1, notes: "Great" } });
row = f.T("adv_rows").find((x) => x.id === ev); assert.equal(row.data.checkins.length, 2); assert.equal(row.data.attended, 2); assert.equal(row.data.notes, "Great");

// not open yet
const tl = (await call("u_a", { action: "office_checkin", book, id: later })).body.url.split("e=")[1];
r = await call("u_s", { action: "checkin", t: tl }); assert.equal(r.code, 400, "opens the day before the event");
assert.equal(OF.checkinOpen({ date: "" }), true, "no date set = always open");

// Delete all my data takes the student off the list
r = await call("u_t", { action: "delete_all", confirm: "DELETE" }); assert.equal(r.code, 200);
row = f.T("adv_rows").find((x) => x.id === ev); assert.deepEqual(row.data.checkins.map((c) => c.name), ["Sam Lee"]);

// pages
const pg = read("checkin/index.html"); assert.match(pg, /action: "checkin"/); assert.match(pg, /Sign in to check in/); assert.match(pg, /noindex/);
assert.match(read("advisors/office.js"), /Door check-in QR/); assert.match(read("owners/index.html"), /"\/checkin\/"/);
console.log("checkin-test ok");
