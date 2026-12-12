// Dec 12 (security directive §4): proof of which Terms/Privacy version each account agreed to, kept server-only in Clerk
// private_metadata.legal (lib/legal.js). Students/staff: after sign-in on /start/. Businesses: when they prove their work email.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const L = await import("../lib/legal.js");

// versions = the "Last updated" dates on the pages (bump LEGAL when a page changes)
const iso = (page) => { const m = read(page).match(/Last updated (\w+ \d{1,2}, \d{4})/); assert.ok(m, page + " has a Last updated date");
  const d = new Date(m[1] + " UTC"); return d.toISOString().slice(0, 10); };
assert.equal(L.LEGAL.terms, iso("terms/index.html"), "LEGAL.terms must match /terms/ Last updated: bump lib/legal.js when Terms change");
assert.equal(L.LEGAL.privacy, iso("privacy/index.html"), "LEGAL.privacy must match /privacy/ Last updated");

assert.equal(L.legalRecord("anything"), null, "only fixed methods");
assert.equal(L.legalRecord("signup_notice").rec.age16, true);
assert.equal(L.legalRecord("verify_work_email").kind, "employer");
assert.equal(L.legalCurrent({ terms: L.LEGAL.terms, privacy: L.LEGAL.privacy }), true);
assert.equal(L.legalCurrent({ terms: "2020-01-01", privacy: L.LEGAL.privacy }), false);

const { jwk, tok } = makeKeys();
const users = { u_s: { email: "sam@vt.edu", role: "student" } };
installFake({ jwk, clerkUsers: users });
const me = (await import("../api/me.js")).default;
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });

let r = await call("u_s", { action: "legal_accept", method: "made_up" }); assert.equal(r.code, 400, "browser can't invent a method");
r = await call("u_s", { action: "legal_accept", method: "signup_notice" }); assert.equal(r.code, 200); assert.equal(r.body.saved, true);
const rec = users.u_s.private.legal.user;
assert.equal(rec.terms, L.LEGAL.terms); assert.equal(rec.privacy, L.LEGAL.privacy); assert.equal(rec.age16, true); assert.ok(Date.parse(rec.at));
r = await call("u_s", { action: "legal_accept", method: "signup_notice" }); assert.equal(r.body.saved, false, "once per version"); assert.equal(r.body.current, true);
// an old version on record: the new one is saved and the old one kept in history
users.u_s.private.legal.user = { ...rec, terms: "2026-01-01" };
r = await call("u_s", { action: "legal_accept", method: "signup_notice" }); assert.equal(r.body.saved, true);
assert.equal(users.u_s.private.legal.user.terms, L.LEGAL.terms); assert.equal(users.u_s.private.legal.history.at(-1).terms, "2026-01-01");
r = await invoke(me, { method: "POST", body: { action: "legal_accept", method: "signup_notice" }, headers: {} }); assert.ok(r.code >= 400, "signed out = nothing saved");

// employers: the verify-email step records it (best effort) and the wiring is in place
assert.ok(read("lib/employer.js").includes('deps.recordLegal(uid, "verify_work_email")'), "business verify records the employer agreement");
assert.ok(read("api/me.js").includes('recordLegal: (id, m) => recordLegal(id, m, { clerkUser, setPrivate })'), "bizAction gets recordLegal");
assert.ok(read("start/index.html").includes('action: "legal_accept", method: "signup_notice"'), "/start/ records it after sign-in");
// the line people actually see still names everything we record
assert.ok(read("start/index.html").includes("confirm you're 16 or older"), "/start/ sign-up line names 16+");
assert.ok(read("business/setup/index.html").includes("including the rules for employers in section 7"), "business verify line names Terms §7");
// never reaches a browser: the public profile and GET /api/me don't read private_metadata.legal
assert.ok(!/private_metadata\?\.legal/.test(read("api/me.js").replace(/recordLegal[\s\S]{0,0}/, "")), "me.js never hands legal records out");
console.log("✓ legal records: Terms/Privacy version + time (+16+) per account, server-only, once per version with history; versions tied to page dates");
