// Nov 30 (owner): (1) the two founders share ONE Beat the Pile business account, (2) an employer the owners reject or delete
// is locked out of the business side, (3) the shared account can't be deleted/rejected by mistake, removed ones can be restored.
import assert from "node:assert/strict";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env(); process.env.RESEND_API_KEY = "re_test";
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_adam: { email: "owner@example.com", role: "employer", first_name: "Adam", last_name: "S" },
  u_mad: { email: "admin@example.com", role: "employer", first_name: "Maddox", last_name: "P" },
  u_emp: { email: "jane@acme.com", role: "employer", first_name: "Jane" },
  u_new: { email: "joe@acme.com", role: "employer", first_name: "Joe" } } });
const me = (await import("../api/me.js")).default;
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const E = () => f.T("employers");

// (1) before Nov 30 each founder got their own "Beat the Pile" page (owner access); Maddox's has a job post and a fair
const bp = (uid, slug, name, extra = {}) => ({ clerk_user_id: uid, slug, status: "verified", reviewed_by: "owner access", domain: "beatthepile.com",
  email_verified_at: "2026-11-09T00:00:00Z", fairs: [], profile: { company: "Beat the Pile", website: "https://www.beatthepile.com", name, title: "Founder", ...extra } });
E().push({ ...bp("u_adam", "beat-the-pile", "Adam S", { about: "" }), created_at: "2026-11-09T00:00:00Z" });
E().push({ ...bp("u_mad", "beat-the-pile-2", "Maddox P", { about: "Career help for every major, from company job boards.",
  posts: [{ id: "p1", title: "Marketing Intern", type: "intern", workplace: "remote", status: "open", posted: "2026-11-20T00:00:00Z", updated: "2026-11-20T00:00:00Z" }] }),
  fairs: ["vt-spring-2027"], created_at: "2026-11-10T00:00:00Z" });

let a = await call("u_adam", { action: "biz_get" }), m = await call("u_mad", { action: "biz_get" });
assert.equal(a.code, 200); assert.equal(m.code, 200);
assert.equal(a.body.slug, "beat-the-pile"); assert.equal(m.body.slug, "beat-the-pile", "both founders open the SAME page");
assert.equal(m.body.status, "verified");
assert.deepEqual(m.body.profile.posts.map((j) => j.title), ["Marketing Intern"], "Maddox's job post moved to the shared page");
assert.match(m.body.profile.about, /every major/, "missing details filled in from the other page");
assert.deepEqual(m.body.fairs, ["vt-spring-2027"]);
assert.equal(m.body.you.name, "Maddox P", "a co-owner is still greeted by their own name");
assert.equal(E().find((r) => r.clerk_user_id === "u_mad").reviewed_by, "member:u_adam");
assert.equal(E().find((r) => r.clerk_user_id === "u_mad").slug, null, "the second page's address is freed");
// edits from either sign-in land on the one page
await call("u_mad", { action: "biz_save", profile: { ...m.body.profile, tagline: "Edited by Maddox" } });
assert.equal((await call("u_adam", { action: "biz_get" })).body.profile.tagline, "Edited by Maddox");
// both can still message/search as verified employers; admin list shows ONE Beat the Pile row, marked shared
assert.equal((await call("u_mad", { action: "talent" })).code, 200);
let list = (await call("u_adam", { action: "biz_admin_list" })).body.employers;
assert.equal(list.filter((x) => x.company === "Beat the Pile").length, 1);
const shared = list.find((x) => x.company === "Beat the Pile"); assert.equal(shared.shared, true);
assert.equal((await call("u_mad", { action: "biz_admin_delete", key: shared.key, confirm: "DELETE" })).code, 400, "the shared account can't be deleted");
assert.equal((await call("u_mad", { action: "biz_admin_review", key: shared.key, status: "rejected" })).code, 400, "or rejected");
assert.equal((await call("u_adam", { action: "biz_get" })).body.status, "verified");
// a founder who had deleted their own business account (old "deleted" marker) joins the shared one as a co-owner
{
  const row = E().find((r) => r.clerk_user_id === "u_mad");
  Object.assign(row, { status: "rejected", reviewed_by: "deleted", profile: {}, slug: null, domain: null });
  const r = await call("u_mad", { action: "biz_get" });
  assert.equal(r.body.slug, "beat-the-pile"); assert.equal(r.body.blocked, undefined);
  assert.equal(E().find((x) => x.clerk_user_id === "u_mad").reviewed_by, "member:u_adam");
}
console.log("✓ owners: two Beat the Pile pages fold into one shared account (posts, fairs, details kept); both sign-ins edit it; it can't be deleted by mistake");

// (2) reject = locked out
await call("u_emp", { action: "biz_save", profile: { company: "Acme", website: "acme.com", name: "Jane" } });
await call("u_emp", { action: "biz_email_start", email: "jane@acme.com" });
await call("u_emp", { action: "biz_email_confirm", code: f.calls.emails.at(-1).subject.slice(0, 6) });
list = (await call("u_adam", { action: "biz_admin_list" })).body.employers;
const acme = list.find((x) => x.company === "Acme");
assert.equal((await call("u_adam", { action: "biz_admin_review", key: acme.key, status: "rejected", note: "Couldn't confirm you work there." })).code, 200);
let g = await call("u_emp", { action: "biz_get" });
assert.equal(g.body.blocked, true); assert.equal(g.body.reviewNote, "Couldn't confirm you work there.");
assert.equal((await call("u_emp", { action: "biz_save", profile: { company: "Acme", website: "acme.com" } })).code, 403, "a rejected account can't edit");
assert.equal((await call("u_emp", { action: "biz_posts", posts: [] })).code, 403);
assert.equal((await call("u_emp", { action: "talent" })).code, 403);
// owners can still change their mind
assert.equal((await call("u_adam", { action: "biz_admin_review", key: acme.key, status: "verified" })).code, 200);
assert.equal((await call("u_emp", { action: "biz_get" })).body.blocked, undefined);
console.log("✓ rejected employers are locked out (no edits, posts or talent) until an owner verifies them");

// (3) delete = removed marker: locked out, can't set up again (same sign-in or same work email), owners can Restore
assert.equal((await call("u_adam", { action: "biz_admin_delete", key: acme.key, confirm: "DELETE" })).code, 200);
g = await call("u_emp", { action: "biz_get" });
assert.equal(g.body.blocked, true); assert.equal(g.body.removed, true); assert.equal(g.body.profile.company, "", "nothing of the page is left");
assert.equal((await call("u_emp", { action: "biz_save", profile: { company: "Acme", website: "acme.com" } })).code, 403, "can't set it up again");
assert.equal((await call("u_new", { action: "biz_save", profile: { company: "Acme Two", website: "acme.com" } })).code, 200);
await call("u_new", { action: "biz_email_start", email: "jane@acme.com" });
assert.equal((await call("u_new", { action: "biz_email_confirm", code: f.calls.emails.at(-1).subject.slice(0, 6) })).code, 403, "a removed work email can't come back on a new sign-in");
list = (await call("u_adam", { action: "biz_admin_list" })).body.employers;
assert.equal(list.find((x) => x.key === acme.key).status, "removed");
assert.equal((await call("u_adam", { action: "biz_admin_review", key: acme.key, status: "verified" })).code, 400, "restore first");
assert.equal((await call("u_adam", { action: "biz_admin_delete", key: acme.key, confirm: "DELETE", undo: true })).code, 200);
assert.equal((await call("u_emp", { action: "biz_save", profile: { company: "Acme", website: "acme.com" } })).code, 200, "restored → can set up again");
console.log("✓ deleted employers: locked out, can't return with the same sign-in or work email, owners can Restore");
