// Dec 9: "Invite a company" (owner: "add a way to invite companies to make an account on Beat the Pile").
// The inviter sends the link themselves (/invite-co.js), the claim page shows who invited the company, setup saves the
// inviter once (never public), and the inviter sees how many companies joined from their invites.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const { jwk, tok } = makeKeys();
installFake({ jwk, clerkUsers: {
  u_ana: { email: "ana@vt.edu", role: "student", first_name: "Ana" },
  u_emp: { email: "jane@acme.com", role: "employer", first_name: "Jane" } } });
const me = (await import("../api/me.js")).default;
const { cleanInvited } = await import("../lib/employer.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });

assert.equal(cleanInvited("ana-lee").from, "ana-lee");
for (const bad of ["", "a", "<script>", "ana lee", "x".repeat(40)]) assert.equal(cleanInvited(bad), null, bad);

assert.equal((await call("u_ana", { action: "profile", handle: "ana", public: true, profile: { name: "Ana Lee", school: "Virginia Tech", major: "Mechanical Engineering" } })).code, 200);
let r = await call("u_ana", { action: "co_invite_stats" }); assert.deepEqual([r.body.handle, r.body.joined], ["ana", 0]);

// the company signs up from Ana's link: invitedBy saved once, first one wins, not on the public page
r = await call("u_emp", { action: "biz_save", profile: { company: "Acme", website: "acme.com", name: "Jane", title: "Recruiter" }, invited: "ana" });
assert.equal(r.code, 200);
r = await call("u_emp", { action: "biz_save", profile: { company: "Acme", website: "acme.com", name: "Jane", title: "Recruiter" }, invited: "someone-else" });
r = await call("u_ana", { action: "co_invite_stats" });
assert.equal(r.body.joined, 1, "counts the company that joined from her link");
assert.deepEqual(r.body.live, [], "names show only once the company is verified");
r = await call("u_emp", { action: "biz_get" });
assert.ok(!JSON.stringify(r.body.profile || {}).includes("invitedBy") || r.body.profile.invitedBy.from === "ana", "first inviter kept");
console.log("✓ company invites: inviter saved once on setup, counted for the inviter, names only when verified");

// the dialog + pages
const js = fs.readFileSync(new URL("../invite-co.js", import.meta.url), "utf8");
assert.ok(js.includes("/business/claim/?") && js.includes('q.set("from"') && js.includes("mailto:") && js.includes("navigator.share"));
assert.ok(js.includes("never contacts a company for you"), "says Beat the Pile doesn't send it");
assert.ok(!/—/.test(js), "no em dashes");
const { message, linkOf } = await (async () => { globalThis.window = { }; globalThis.document = { getElementById: () => null, addEventListener: () => {} }; eval(js); return window.btpInviteCo; })();
const link = linkOf("Acme", "acme-com", { handle: "ana" });
assert.equal(link, "https://www.beatthepile.com/business/claim/?c=acme-com&from=ana");
assert.equal(linkOf("New Co", "", null), "https://www.beatthepile.com/business/claim/?name=New+Co");
const msg = message("Acme", link, { name: "Ana Lee", major: "Mechanical Engineering", school: "Virginia Tech" });
assert.ok(msg.includes("Ana Lee, a Mechanical Engineering student at Virginia Tech") && msg.includes(link));
assert.ok(!/\bfree\b/i.test(message("Acme", link, { role: "employer", name: "Jane" })), "no 'free' on the business side");
const claim = fs.readFileSync(new URL("../business/claim/index.html", import.meta.url), "utf8");
assert.ok(claim.includes("invited") && claim.includes("btp_invite_from") && claim.includes('"&from="'), "claim page shows the inviter and carries it to setup");
assert.ok(fs.readFileSync(new URL("../business/setup/index.html", import.meta.url), "utf8").includes("invitedVal()"));
assert.ok(fs.readFileSync(new URL("../nav.js", import.meta.url), "utf8").includes("/invite-co.js"), "any [data-invite-co] button works on every page");
for (const p of ["jobs/index.html", "companies/index.html", "fair/index.html", "advisors/index.html", "invite.js"])
  assert.ok(fs.readFileSync(new URL("../" + p, import.meta.url), "utf8").includes("data-invite-co"), "invite button on " + p);
console.log("✓ invite dialog: link with ?from=, message in the inviter's words, sent from their own email/phone; buttons on Jobs, Companies, Fair, Advisors, Orbit/profile");
