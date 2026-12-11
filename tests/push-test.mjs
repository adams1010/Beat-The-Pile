// Dec 11: phone push notifications (lib/push.js + POST /api/me push_register / push_unregister).
import assert from "node:assert/strict";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: { u_a: { email: "a@vt.edu", role: "student" }, u_b: { email: "b@vt.edu", role: "student" } } });
const me = (await import("../api/me.js")).default;
const P = await import("../lib/push.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const T1 = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]", T2 = "ExpoPushToken[bbbbbbbbbbbbbbbbbbbbbb]";

// only real Expo tokens are accepted
assert.equal(P.cleanPushToken("hello"), null);
assert.equal(P.cleanPushToken("ExponentPushToken[x]"), null);
assert.equal(P.cleanPushToken(T1), T1);
let r = await call("u_a", { action: "push_register", token: "nope" }); assert.equal(r.code, 400);
r = await invoke(me, { method: "POST", body: { action: "push_register", token: T1 }, headers: {} }); assert.equal(r.code, 401);

// save, then the same phone signs in as someone else: the token moves
r = await call("u_a", { action: "push_register", token: T1, platform: "ios" }); assert.equal(r.code, 200);
assert.equal(f.T("push_tokens").length, 1); assert.equal(f.T("push_tokens")[0].clerk_user_id, "u_a");
r = await call("u_b", { action: "push_register", token: T1, platform: "android" }); assert.equal(r.code, 200);
assert.equal(f.T("push_tokens").length, 1); assert.equal(f.T("push_tokens")[0].clerk_user_id, "u_b");
await call("u_a", { action: "push_register", token: T2, platform: "weird" });
assert.equal(f.T("push_tokens").find((t) => t.token === T2).platform, null);

// someone else can't remove your token
await call("u_a", { action: "push_unregister", token: T1 }); assert.equal(f.T("push_tokens").length, 2);
await call("u_b", { action: "push_unregister", token: T1 }); assert.equal(f.T("push_tokens").length, 1);

// links stay inside our site
assert.equal(P.safeUrl("/fair/?x=1"), "/fair/?x=1");
assert.equal(P.safeUrl("https://evil.com"), "/"); assert.equal(P.safeUrl("//evil.com"), "/"); assert.equal(P.safeUrl("javascript:alert(1)"), "/");

// sendPush: batches to Expo, removes tokens Expo calls dead, never throws on an outage
const realFetch = globalThis.fetch; const sent = [];
globalThis.fetch = async (u, o) => {
  if (String(u).startsWith("https://exp.host/")) { const b = JSON.parse(o.body); sent.push(b);
    return { ok: true, status: 200, json: async () => ({ data: b.map((m) => m.to === T2 ? { status: "error", details: { error: "DeviceNotRegistered" } } : { status: "ok" }) }) }; }
  return realFetch(u, o);
};
await call("u_b", { action: "push_register", token: T1 });
let out = await P.sendPush(["u_a", "u_b", "u_a"], { title: "New lead", body: "x".repeat(500), url: "https://evil.com" });
assert.equal(sent.length, 1); assert.equal(sent[0].length, 2); assert.equal(sent[0][0].data.url, "/"); assert.equal(sent[0][0].body.length, 180);
assert.deepEqual(out, { sent: 1, removed: 1 }); assert.ok(!f.T("push_tokens").some((t) => t.token === T2));
globalThis.fetch = async (u, o) => (String(u).startsWith("https://exp.host/") ? Promise.reject(new Error("down")) : realFetch(u, o));
out = await P.sendPush(["u_b"], { title: "Hi" }); assert.deepEqual(out, { sent: 0, removed: 0 });
assert.deepEqual(await P.sendPush([], { title: "Hi" }), { sent: 0, removed: 0 });
globalThis.fetch = realFetch;
console.log("push ok");
