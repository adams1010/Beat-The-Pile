// Dec 2: Advisor Office (lib/office.js + lib/officesheets.js, /advisors/ Office tabs). A career office's private back end.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_a: { email: "alyssa@vt.edu", role: "student" }, u_b: { email: "ben@vt.edu", role: "student" },
  u_c: { email: "cara@uva.edu", role: "student" }, u_s: { email: "sam@vt.edu", role: "student" } } });
const me = (await import("../api/me.js")).default;
await import("../lib/officesheets.js");
const O = globalThis.btpOffice;
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const VT = 233921, UVA = 234076;
const staff = (id, name, school) => f.T("user_jobs").push({ clerk_user_id: id, handle: id, version: 1, profile: { name, schoolId: school, staffVerified: { schoolId: school, role: "Academic advisor" } } });
staff("u_a", "Alyssa", VT); staff("u_b", "Ben", VT); staff("u_c", "Cara", UVA);
f.T("user_jobs").push({ clerk_user_id: "u_s", handle: "sam", version: 1, profile: { name: "Sam", schoolId: VT, major: "Mechanical Engineering" } });

// sheet rules
assert.equal(O.semesterOf("2026-09-02"), "Fall 2026"); assert.equal(O.semesterOf("2027-02-10"), "Spring 2027"); assert.equal(O.yearOf("2026-09-02"), "2026-27"); assert.equal(O.yearOf("2027-02-10"), "2026-27");
assert.equal(O.parseDate("9/2/2026"), "2026-09-02"); assert.equal(O.parseDate("2026-9-2"), "2026-09-02"); assert.equal(O.parseDate("soon"), "");
const hdr = ["Company Name", "Primary Contact", "Event date", "Notes", "Venue(s)", "Company attendees", "Alumni attendees?", "Majors Invited", "Registered", "Attended", "Status"];
assert.deepEqual(hdr.map((h) => O.headerKey("events", h)), ["company", "contact", "date", "notes", "venue", "coAttend", "alumni", "majors", "registered", "attended", "status"], "her sheet's headers map to our columns");
let c = O.cleanRow("events", { company: "Acme", date: "9/2/2026", majors: "BME, ME & ASME", registered: "56 registered", status: "Completed", regLink: "javascript:x" });
assert.deepEqual([c.data.date, c.data.majors, c.data.registered, c.data.status, c.data.regLink], ["2026-09-02", ["BME", "ME", "ASME"], 56, "Completed", ""]);
assert.match(O.cleanRow("events", { date: "2026-01-01" }).error, /company/i, "company is required");
assert.equal(O.cleanRow("events", { company: "X", status: "done" }).data.status, "Completed", "imported words map to a status");
const csv = O.parseCSV('﻿Company Name,Notes\n"Acme, Inc","line one\nline two"\n\nBeta,"say ""hi"""\n');
assert.deepEqual(csv, [["Company Name", "Notes"], ["Acme, Inc", "line one\nline two"], ["Beta", 'say "hi"']], "CSV with quotes, commas and newlines");

// who gets in
assert.equal((await call("u_s", { action: "office_books" })).code, 403, "students can't open the Office");
let r = await call("u_a", { action: "office_books" }); assert.equal(r.code, 200); assert.equal(r.body.books.length, 0);
assert.deepEqual(r.body.colleagues.map((x) => x.name), ["Ben"], "colleagues = verified staff at the same school only");
assert.ok(!JSON.stringify(r.body).includes("u_b"), "no Clerk ids");
r = await call("u_a", { action: "office_book_save", name: "ME Career Advising" }); assert.equal(r.code, 200); const book = r.body.book.id;
assert.equal(r.body.book.visibility, "school");
assert.equal((await call("u_b", { action: "office_books" })).body.books.length, 1, "school-wide: a colleague at the same school sees it");
assert.equal((await call("u_c", { action: "office_books" })).body.books.length, 0, "another school never does");
assert.equal((await call("u_c", { action: "office_rows", book })).code, 404);

// rows
r = await call("u_b", { action: "office_row_save", book, sheet: "events", data: { company: "Explico", type: "Info session", date: "2026-09-02", majors: ["ME"], registered: 56, attended: 30, status: "Completed" } });
assert.equal(r.code, 200); const ev = r.body.row.id; assert.equal(r.body.row.by, "Ben");
r = await call("u_a", { action: "office_row_save", book, id: ev, sheet: "events", data: { ...r.body.row.data, notes: "Great turnout" } });
assert.equal(r.body.row.data.notes, "Great turnout"); assert.equal(r.body.row.by, "Alyssa", "shows who edited last");
assert.equal((await call("u_a", { action: "office_row_save", book, sheet: "nope", data: {} })).code, 400);
r = await call("u_a", { action: "office_import", book, sheet: "contacts", rows: [{ name: "Pat Lee", company: "Boeing", email: "pat@boeing.com" }, { company: "No name" }] });
assert.deepEqual([r.body.added, r.body.skipped], [1, [3]], "import keeps good rows and names the line numbers it skipped");
r = await call("u_b", { action: "office_rows", book }); assert.equal(r.body.rows.length, 2);
assert.ok(!JSON.stringify(r.body).includes("u_a"), "no Clerk ids in rows");
assert.equal((await call("u_a", { action: "office_row_delete", book, id: ev })).code, 200);
assert.equal((await call("u_a", { action: "office_rows", book })).body.rows.length, 1);

// invite-only
r = await call("u_a", { action: "office_book_save", id: book, name: "ME Career Advising", visibility: "invite" });
assert.equal(r.body.book.visibility, "invite");
assert.equal((await call("u_b", { action: "office_books" })).body.books.length, 0, "invite-only hides it from colleagues not invited");
assert.equal((await call("u_b", { action: "office_book_save", id: book, name: "x", visibility: "school" })).code, 404);
const benKey = (await call("u_a", { action: "office_books" })).body.colleagues[0].key;
assert.equal((await call("u_a", { action: "office_invite", book, key: benKey })).code, 200);
assert.equal((await call("u_b", { action: "office_books" })).body.books.length, 1, "invited colleague gets in");
assert.equal((await call("u_b", { action: "office_invite", book, key: benKey })).code, 403, "only the creator changes who's in");
assert.equal((await call("u_a", { action: "office_invite", book, key: "0000000000000000" })).code, 404, "only verified staff at the school can be invited");
assert.equal((await call("u_a", { action: "office_book_delete", book })).code, 400, "typed DELETE");
assert.equal((await call("u_a", { action: "office_book_delete", book, confirm: "DELETE" })).code, 200);
assert.equal(f.T("adv_rows").length, 0, "rows go with the workspace");

// page + wiring
const page = fs.readFileSync(new URL("../advisors/index.html", import.meta.url), "utf8") + fs.readFileSync(new URL("../advisors/office.js", import.meta.url), "utf8");
for (const k of ["/lib/officesheets.js", "office_rows", "office_row_save", "office_import", "office_invite", "post to students"]) assert.ok(page.includes(k), "/advisors/ Office has " + k);
assert.ok(fs.readFileSync(new URL("../supabase/office.sql", import.meta.url), "utf8").includes("enable row level security"));
console.log("✓ advisor office: shared per school (or invite-only), rows/import/delete, her sheet's headers map, no ids leak, other schools locked out");
