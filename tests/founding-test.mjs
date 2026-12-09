// Founding members: first 150 student accounts get #N (employers don't count), it's saved once and never moves; the
// public counter is the real count.
import assert from "node:assert/strict";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env(); process.env.CLERK_SECRET_KEY = "sk_test";
const { jwk, tok } = makeKeys();
const users = { u_a: { email: "a@vt.edu", role: "student" }, u_emp: { email: "j@boeing.com", role: "employer" }, u_b: { email: "b@vt.edu" }, u_c: { email: "c@vt.edu", role: "student" } };
const f = installFake({ jwk, clerkUsers: users });
const me = (await import("../api/me.js")).default;
const F = await import("../lib/founding.js");
const post = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const get = (sub, query = {}) => invoke(me, { method: "GET", query, headers: sub ? { authorization: "Bearer " + tok(sub) } : {} });

let r = await get(null, { founding: "1" });
assert.equal(r.code, 200); assert.deepEqual(r.body, { taken: 3, total: 150, left: 147 }, "employers don't take a spot");
assert.equal((await get("u_b")).body.founding, 2, "second student account");
assert.equal(users.u_b.public.founding, 2, "saved to Clerk so it never moves");
assert.equal((await get("u_emp")).body.founding, null, "employers have no number");
// u_a's account goes away; u_c keeps a fair number and u_b keeps #2
delete users.u_a; F._resetFoundingCache();
assert.equal((await get("u_b")).body.founding, 2, "a saved number never changes");
assert.equal((await get("u_c")).body.founding, 1, "next free number, never a duplicate of a saved one");
F._resetFoundingCache();
assert.equal((await get("u_c")).body.founding, 1);
// Dec 9: switching to a business account keeps the spot once you have a number (it used to hand the spot back, so
// "spots left" went UP when the founders flipped to their business side); business/staff accounts with no number don't count
const taken = async () => { F._resetFoundingCache(); return (await get(null, { founding: "1" })).body.taken; };
assert.equal(await taken(), 2);
users.u_b.role = "employer"; users.u_ed = { email: "prof@vt.edu", role: "educator" };
assert.equal(await taken(), 2, "a founding member who switches to business still holds the spot");
assert.equal((await get("u_b")).body.founding, 2, "and keeps the number");
users.u_own = { email: "owner@example.com", role: "student" };
assert.equal(await taken(), 3);
// owners: who isn't counted, and deletions
assert.equal((await post("u_c", { action: "admin_founding" })).code, 403, "owners only");
r = await post("u_own", { action: "admin_founding" }); assert.equal(r.code, 200);
assert.equal(r.body.taken, 3); assert.equal(r.body.notStudents.length, 3, "business + school staff accounts");
const byNum = r.body.notStudents.find((a) => a.founding === 2);
assert.ok(byNum && byNum.counted && byNum.role === "Business", "switched founding member shows as still counted");
assert.ok(r.body.notStudents.filter((a) => !a.counted).length === 2 && r.body.notStudents[0].counted === false, "not-counted accounts first");
assert.ok(r.body.notStudents.every((a) => !/@vt.edu$/.test(a.email) || a.email.includes("…")), "emails masked");
r = await post("u_c", { action: "delete_account", confirm: "DELETE" }); assert.equal(r.code, 200);
const logged = f.T("feedback").filter((x) => x.kind === "account_deleted");
assert.equal(logged.length, 1, "a deleted account leaves a note for the owners");
assert.ok(!/c@vt.edu/.test(logged[0].message) && logged[0].handled_at, "no email kept, not an open report");
assert.equal(await taken(), 2, "a deleted account frees its spot");
r = await post("u_own", { action: "admin_founding" });
assert.deepEqual(r.body.deleted.map((d) => [d.by, d.role, d.founding]), [["Themselves", "Student", 1]]);
r = await post("u_own", { action: "admin_feedback" });
assert.ok(!(r.body.items || []).some((x) => /^account_/.test(x.kind)), "kept out of Reports & feedback");
// over the cap → no number
const many = {}; for (let i = 0; i < 152; i++) many["s" + i] = { email: `s${i}@x.edu`, role: "student" };
Object.assign(users, many); F._resetFoundingCache();
assert.equal((await get("s150")).body.founding, null, "#151+ is not a founding member");
assert.deepEqual((await get(null, { founding: "1" })).body, { taken: 150, total: 150, left: 0 });
console.log("✓ founding members: real count, students only, saved once, no duplicates, 150 cap; switching to business keeps the spot; owners see who isn't counted + deletions");
