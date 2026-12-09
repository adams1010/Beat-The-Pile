// Profile Settings (Dec 9, Maddox: "the standard settings every app has"): privacy switches change one field each,
// Blocked people lists who YOU blocked (names + peer keys, no ids) and unblocks by key, Download my data has no ids/secrets.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_ana: { email: "ana@vt.edu", role: "student" }, u_ben: { email: "ben@vt.edu", role: "student" },
  u_cal: { email: "cal@vt.edu", role: "student" }, u_dee: { email: "dee@vt.edu", role: "student" } } });
const me = (await import("../api/me.js")).default;
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const prof = (sub, handle, pub, extra = {}) => call(sub, { action: "profile", handle, public: pub,
  profile: { name: handle.toUpperCase(), school: "Virginia Tech", major: "Mechanical Engineering", gradYear: 2027, about: "Builds robots", skills: ["CAD"],
    contact: { email: handle + "@vt.edu", show: true }, ...extra } });
for (const [s, h, p] of [["u_ana", "ana", true], ["u_ben", "ben", true], ["u_cal", "cal", true]]) assert.equal((await prof(s, h, p)).code, 200);

// privacy: one switch at a time, the rest of the profile untouched
const before = f.T("user_jobs").find((r) => r.clerk_user_id === "u_ana").profile;
let r = await call("u_ana", { action: "privacy", employers: true });
assert.equal(r.code, 200); assert.equal(r.body.profile.openToEmployers, true);
r = await call("u_ana", { action: "privacy", contact: false }); assert.equal(r.body.profile.contact.show, false);
assert.equal(r.body.profile.contact.email, "ana@vt.edu", "contact kept, only hidden");
r = await call("u_ana", { action: "privacy", achievements: false }); assert.equal(r.body.profile.hideAchievements, true);
r = await call("u_ana", { action: "privacy", coffee: true }); assert.equal(r.body.profile.coffee, true);
const after = f.T("user_jobs").find((r) => r.clerk_user_id === "u_ana").profile;
assert.equal(after.about, before.about); assert.deepEqual(after.skills, before.skills); assert.equal(after.school, before.school);
r = await call("u_ana", { action: "privacy", public: false }); assert.equal(r.body.profilePublic, false);
assert.equal((await invoke(me, { method: "GET", query: { u: "ana" } })).code, 404, "private = no public page");
r = await call("u_ana", { action: "privacy", public: true }); assert.equal(r.body.profilePublic, true); assert.equal(r.body.handle, "ana");
assert.equal((await call("u_ana", { action: "privacy", resumeLink: true })).code, 400, "no resume yet");
assert.equal((await call("u_ana", { action: "privacy" })).code, 400, "nothing to change");
// a brand-new account can't go public without a name; turning public on picks a link name
assert.equal((await call("u_dee", { action: "privacy", public: true })).code, 400);
await call("u_dee", { action: "profile", public: false, profile: { name: "Dee Park", school: "Virginia Tech" } });
r = await call("u_dee", { action: "privacy", public: true }); assert.equal(r.code, 200); assert.ok(r.body.handle, "auto link name");
await call("u_dee", { action: "profile", handle: r.body.handle, public: true, profile: { name: "Dee Park", school: "Virginia Tech", staff: "Professor" } });
assert.equal((await call("u_dee", { action: "privacy", employers: true })).code, 400, "staff never in Find talent");
console.log("✓ settings: privacy switches change one field each, nothing else on the profile moves");

// blocked people: only the ones YOU blocked, by name + peer key, unblock works even with no link or messages left
assert.equal((await call("u_ana", { action: "orbit_block", to: "ben" })).code, 200);
assert.equal((await call("u_cal", { action: "orbit_block", to: "ana" })).code, 200);
r = await call("u_ana", { action: "orbit_blocked" });
assert.equal(r.code, 200); assert.equal(r.body.people.length, 1, "cal blocking ana isn't on ana's list");
assert.equal(r.body.people[0].name, "BEN"); assert.match(r.body.people[0].key, /^p_/);
assert.ok(!JSON.stringify(r.body).includes("u_ben"), "no Clerk ids");
r = await call("u_ana", { action: "orbit_unblock", to: r.body.people[0].key }); assert.equal(r.code, 200);
assert.equal((await call("u_ana", { action: "orbit_blocked" })).body.people.length, 0);
console.log("✓ settings: blocked people list + unblock by key");

// download my data: everything, other people by name, no ids, no resume link token
await call("u_ana", { action: "orbit_connect", to: "ben" }); await call("u_ben", { action: "orbit_accept", to: "ana" });
await call("u_ana", { action: "orbit_send", to: "ben", body: "See you at the fair" });
await call("u_ana", { action: "star", id: "c1", on: true });
r = await call("u_ana", { action: "export_data" });
assert.equal(r.code, 200);
assert.equal(r.body.profile_and_activity.profile.name, "ANA");
assert.equal(r.body.orbit.connections[0].with, "BEN (@ben)");
assert.equal(r.body.orbit.messages[0].from, "You"); assert.equal(r.body.orbit.messages[0].text, "See you at the fair");
assert.ok(!("resume_token" in r.body.profile_and_activity), "QR link secret left out");
const s = JSON.stringify(r.body);
for (const id of ["u_ana", "u_ben", "u_cal"]) assert.ok(!s.includes(id), "no Clerk ids: " + id);
console.log("✓ settings: download my data (names, not ids; no link secrets)");

// the page: every section is there, and the account menu links to it
const html = fs.readFileSync(new URL("../u/index.html", import.meta.url), "utf8");
for (const id of ["account", "privacy", "blocked", "language", "your-data", "delete-account"]) assert.ok(html.includes(`id="${id}"`), "section " + id);
for (const a of ['"privacy"', '"orbit_blocked"', '"export_data"', '"delete_all"', '"delete_account"', "openUserProfile", "getSessions"]) assert.ok(html.includes(a), "page uses " + a);
assert.ok(fs.readFileSync(new URL("../nav.js", import.meta.url), "utf8").includes('href="/u/#settings">Settings and privacy'), "account menu link");
console.log("✓ settings: page sections + account menu link");
