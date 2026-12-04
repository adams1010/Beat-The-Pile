// Orbit part 2: Connect (two-way), messages (who may write whom), same fair, no ids leak, delete-all cleans up.
import assert from "node:assert/strict";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_emp: { email: "jane@boeing.com", role: "employer", first_name: "Jane", last_name: "Recruiter" },
  u_ana: { email: "ana@vt.edu", role: "student" }, u_ben: { email: "ben@vt.edu", role: "student" },
  u_cal: { email: "cal@vt.edu", role: "student" }, u_dee: { email: "dee@vt.edu", role: "student" },
  u_own: { email: "owner@example.com", role: "student" } } });
const me = (await import("../api/me.js")).default;
const { canMessage, linkState, cleanBody, peerKey } = await import("../lib/orbitnet.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });

// pure rules
assert.equal(linkState(null, "a"), "none");
assert.equal(linkState({ status: "pending", requested_by: "a" }, "a"), "requested");
assert.equal(linkState({ status: "pending", requested_by: "b" }, "a"), "incoming");
assert.equal(linkState({ status: "accepted", requested_by: "b" }, "a"), "connected");
assert.ok(canMessage({ link: { status: "accepted" } }).ok);
assert.ok(!canMessage({ link: { status: "pending" } }).ok, "pending isn't enough");
assert.ok(canMessage({ fromRole: "employer", toRow: { profile_public: true, profile: { openToEmployers: true } } }).ok);
assert.ok(!canMessage({ fromRole: "employer", toRow: { profile_public: true, profile: {} } }).ok, "employers need the student's opt-in");
assert.ok(!canMessage({ fromRole: "employer", toRow: { profile_public: false, profile: { openToEmployers: true } } }).ok);
assert.ok(canMessage({ fromRole: "student", toRole: "employer", theyWroteMe: true }).ok, "students can reply to an employer");
assert.ok(!canMessage({ fromRole: "student", toRole: "employer", theyWroteMe: false }).ok, "but can't cold-message one");
assert.equal(cleanBody("  hi\u0000 there \n\n\n\n\nbye "), "hi there \n\n\nbye");
assert.equal(cleanBody("x".repeat(3000)).length, 2000);
assert.match(peerKey("u_ana"), /^p_[A-Za-z0-9_-]{18}$/); assert.notEqual(peerKey("u_ana"), peerKey("u_ben"));

// profiles: ana, ben, cal public (VT ME); dee private; cal lets employers find her
const prof = (sub, handle, pub, extra = {}) => call(sub, { action: "profile", handle, public: pub,
  profile: { name: handle.toUpperCase(), school: "Virginia Tech", major: "Mechanical Engineering", gradYear: 2027, ...extra } });
for (const [s, h, p, x] of [["u_ana", "ana", true], ["u_ben", "ben", true], ["u_cal", "cal", true, { openToEmployers: true }], ["u_dee", "dee", false]])
  assert.equal((await prof(s, h, p, x)).code, 200);

// connect → pending both ways → accept
assert.equal((await call("u_ana", { action: "orbit_connect", to: "dee" })).code, 404, "can't request a private profile");
assert.equal((await call("u_ana", { action: "orbit_connect", to: "ana" })).code, 404, "can't connect to yourself");
let r = await call("u_ana", { action: "orbit_connect", to: "ben" }); assert.deepEqual(r.body, { link: "requested" });
r = await call("u_ana", { action: "orbit_connect", to: "ben" }); assert.deepEqual(r.body, { link: "requested" }, "twice is a no-op");
assert.equal(f.T("orbit_links").length, 1);
assert.equal((await call("u_ana", { action: "orbit_send", to: "ben", body: "hey" })).code, 403, "no messages before accept");
assert.equal((await call("u_ben", { action: "orbit_count" })).body.n, 1, "badge counts the request");
assert.equal((await call("u_ben", { action: "orbit_count" })).body.asks, 1, "Dec 4: the bell shows requests on their own");
assert.equal((await call("u_ana", { action: "orbit_count" })).body.n, 0, "your own request isn't a notification");
r = await call("u_ben", { action: "orbit" });
assert.equal(r.body.requests.length, 1); assert.equal(r.body.requests[0].handle, "ana");
assert.equal(r.body.classmates.find((c) => c.handle === "ana").link, "incoming");
assert.ok(!JSON.stringify(r.body).includes("u_ana"), "no Clerk ids in Orbit");
r = await call("u_ben", { action: "orbit_accept", to: r.body.requests[0].key }); assert.deepEqual(r.body, { link: "connected" }, "accept by peer key");
r = await call("u_ana", { action: "orbit" });
assert.equal(r.body.connections[0].handle, "ben"); assert.equal(r.body.classmates.find((c) => c.handle === "ben").link, "connected");
console.log("✓ orbit connect: public profiles only, request → accept, idempotent, no ids");

// messages between connected students
assert.equal((await call("u_ana", { action: "orbit_send", to: "ben", body: "   " })).code, 400);
assert.equal((await call("u_ana", { action: "orbit_send", to: "ben", body: "Going to the CAMEO fair?" })).code, 200);
assert.equal((await call("u_ben", { action: "orbit" })).body.unread, 1);
assert.equal((await call("u_ben", { action: "orbit_count" })).body.n, 1, "badge = unread message (request already accepted)");
r = await call("u_ben", { action: "orbit_inbox" });
assert.equal(r.body.threads.length, 1); assert.equal(r.body.threads[0].unread, 1); assert.equal(r.body.threads[0].handle, "ana");
r = await call("u_ben", { action: "orbit_thread", to: r.body.threads[0].key });
assert.equal(r.body.canSend, true); assert.equal(r.body.messages[0].body, "Going to the CAMEO fair?"); assert.equal(r.body.messages[0].mine, false);
assert.equal((await call("u_ben", { action: "orbit" })).body.unread, 0, "opening the thread marks it read");
await call("u_ben", { action: "orbit_send", to: "ana", body: "Yes!" });
r = await call("u_ana", { action: "orbit_thread", to: "ben" });
assert.deepEqual(r.body.messages.map((m) => [m.mine, m.body]), [[true, "Going to the CAMEO fair?"], [false, "Yes!"]]);
assert.equal((await call("u_cal", { action: "orbit_send", to: "ana", body: "hi" })).code, 403, "strangers can't message");
assert.equal((await call("u_cal", { action: "orbit_thread", to: peerKey("u_ana") })).code, 404, "peer keys only work for people you know");
console.log("✓ orbit messages: connected only, inbox + unread, thread order, strangers blocked");

// employers: only to opted-in students; students reply, can't cold-message employers
f.T("employers").push({ clerk_user_id: "u_emp", status: "verified", profile: { company: "Boeing", name: "Jane Recruiter", title: "University Recruiting" }, fairs: [] });
assert.equal((await call("u_emp", { action: "orbit_send", to: "ana", body: "Hi Ana" })).code, 403, "ana didn't opt in");
assert.equal((await call("u_emp", { action: "orbit_send", to: "cal", body: "Hi Cal, we're hiring interns" })).code, 200);
r = await call("u_cal", { action: "orbit_inbox" });
assert.equal(r.body.threads[0].name, "Jane Recruiter"); assert.match(r.body.threads[0].headline, /University Recruiting at Boeing/);
assert.ok(!JSON.stringify(r.body).includes("jane@"), "employer email address never shown");
assert.equal((await call("u_cal", { action: "orbit_send", to: r.body.threads[0].key, body: "Thanks!" })).code, 200, "student replies");
r = await call("u_emp", { action: "orbit_thread", to: "cal" }); assert.equal(r.body.messages.length, 2);
console.log("✓ orbit employers: opt-in students only, replies work, email hidden");

// same fair: only people who opted in to the same fair see each other
assert.equal((await call("u_ana", { action: "orbit_fair", fair: "bad id!", on: true })).code, 400);
await call("u_ana", { action: "orbit_fair", fair: "vt-cameo-s27", on: true });
await call("u_ben", { action: "orbit_fair", fair: "vt-cameo-s27", on: false });
await call("u_cal", { action: "orbit_fair", fair: "vt-cameo-s27", on: true });
r = await call("u_ana", { action: "orbit" });
assert.deepEqual(r.body.fair.people.map((p) => p.handle), ["cal"], "ben picked it but didn't opt in");
assert.equal(r.body.fair.on, true);
assert.deepEqual((await call("u_ben", { action: "orbit" })).body.fair.people, [], "not opted in → sees nobody");
console.log("✓ orbit same fair: opt-in both ways");

// Nov 17: Block + Report (app-store rule for messaging)
assert.equal((await call("u_ben", { action: "orbit_report", to: "ana", reason: "" })).code, 400, "a report needs a reason");
r = await call("u_ben", { action: "orbit_report", to: "ana", reason: "Rude messages" }); assert.deepEqual(r.body, { link: "blocked", reported: true });
const rep = f.T("feedback").find((x) => x.kind === "orbit_report"); assert.ok(rep && /Rude messages/.test(rep.message) && /Going to the CAMEO fair\?/.test(rep.message), "report keeps the reason + recent messages for the owner");
assert.equal(f.T("orbit_links").filter((l) => [l.user_a, l.user_b].includes("u_ana") && [l.user_a, l.user_b].includes("u_ben")).length, 0, "blocking ends the connection");
assert.equal((await call("u_ana", { action: "orbit_send", to: "ben", body: "hello?" })).code, 404, "the blocked person can't reach you");
assert.equal((await call("u_ana", { action: "orbit_connect", to: "ben" })).code, 404, "or ask to join your orbit again");
assert.ok(!(await call("u_ana", { action: "orbit_search", q: "ben" })).body.people.length, "or find you in search");
assert.ok(!(await call("u_ben", { action: "orbit" })).body.classmates.some((c) => c.handle === "ana"), "they're gone from your Orbit lists");
assert.ok(!(await call("u_ben", { action: "orbit_inbox" })).body.threads.some((t) => t.handle === "ana"), "and from your inbox");
r = await call("u_ben", { action: "orbit_thread", to: "ana" }); assert.equal(r.body.blocked, true); assert.equal(r.body.canSend, false);
assert.equal((await call("u_ben", { action: "orbit_send", to: "ana", body: "x" })).code, 403);
assert.deepEqual((await call("u_ben", { action: "orbit_unblock", to: "ana" })).body, { link: "none" });
assert.equal((await call("u_ana", { action: "orbit_connect", to: "ben" })).body.link, "requested", "after unblock, normal rules again");
assert.equal((await call("u_ben", { action: "orbit_accept", to: "ana" })).body.link, "connected");
console.log("✓ orbit block + report: report reaches the owner, both sides hidden from each other, unblock restores");
// Owner: Reports & feedback (read, mark handled, suspend the reported person)
assert.equal((await call("u_ben", { action: "admin_feedback" })).code, 403, "owners only");
r = await call("u_own", { action: "admin_feedback" }); const it = r.body.items.find((x) => x.kind === "orbit_report");
assert.ok(it && it.suspendable && !it.handled_at, "the Orbit report is listed, open, suspendable");
assert.equal((await call("u_own", { action: "admin_suspend", id: it.id })).code, 400, "needs typed SUSPEND");
r = await call("u_own", { action: "admin_suspend", id: it.id, confirm: "SUSPEND" }); assert.equal(r.code, 200);
assert.deepEqual(f.calls.clerkBanned, ["u_ana"], "the REPORTED person's sign-in is banned (id read from the stored report)");
assert.equal(f.T("user_jobs").find((x) => x.clerk_user_id === "u_ana").profile_public, false, "their profile is hidden");
assert.ok(f.T("feedback").find((x) => x.id === it.id).handled_at, "report marked handled");
await call("u_own", { action: "admin_feedback_done", id: it.id, undo: true }); assert.equal(f.T("feedback").find((x) => x.id === it.id).handled_at, null, "reopen works");
f.T("user_jobs").find((x) => x.clerk_user_id === "u_ana").profile_public = true;   // the rest of this file needs ana public again
await call("u_ana", { action: "orbit_connect", to: "ben" }); await call("u_ben", { action: "orbit_accept", to: "ana" });   // and connected to ben
console.log("✓ owner reports: list, mark handled/reopen, suspend bans the reported sign-in and hides the profile");

// withdraw / disconnect, then delete-all wipes links + messages
await call("u_cal", { action: "orbit_connect", to: "ana" });
assert.equal((await call("u_cal", { action: "orbit_remove", to: "ana" })).body.link, "none");
assert.equal(f.T("orbit_links").length, 1, "withdrawn request is gone");
assert.equal((await call("u_ana", { action: "delete_all", confirm: "DELETE" })).code, 200);
assert.equal(f.T("orbit_links").length, 0);
assert.ok(!f.T("orbit_messages").some((m) => m.sender === "u_ana" || m.recipient === "u_ana"));
assert.equal(f.T("orbit_messages").length, 2, "other people's conversations stay");
console.log("✓ orbit cleanup: withdraw works, delete-all removes your links and messages");

// Nov 17: delete the whole account (app stores require it): data, business row, blocks, and the Clerk sign-in
f.T("orbit_blocks").push({ blocker: "u_cal", blocked: "u_dee" });
assert.equal((await call("u_cal", { action: "delete_account" })).code, 400, "needs the typed confirm");
r = await call("u_cal", { action: "delete_account", confirm: "DELETE" }); assert.equal(r.code, 200); assert.equal(r.body.account, true);
assert.ok(!f.T("user_jobs").some((x) => x.clerk_user_id === "u_cal"), "profile gone");
assert.ok(!f.T("orbit_messages").some((m) => m.sender === "u_cal" || m.recipient === "u_cal"), "messages gone");
assert.ok(!f.T("orbit_blocks").some((b) => b.blocker === "u_cal"), "blocks gone");
assert.deepEqual(f.calls.clerkDeleted, ["u_cal"], "the sign-in itself is deleted at Clerk");
r = await call("u_emp", { action: "delete_account", confirm: "DELETE" }); assert.equal(r.code, 200);
assert.ok(!f.T("employers").some((x) => x.clerk_user_id === "u_emp"), "business page gone too");
console.log("✓ delete account: typed confirm, every table, business page, and the Clerk sign-in");

