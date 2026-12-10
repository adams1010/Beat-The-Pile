// Dec 10: Clerk email.created webhook → our own sender (lib/maildeliver.js)
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { verifySvix, clerkEmail, sendTransactional, clerkMailHook } from "../lib/maildeliver.js";

const key = crypto.randomBytes(24), secret = "whsec_" + key.toString("base64");
const sign = (raw, id = "msg_1", ts = Math.floor(Date.now() / 1000)) => ({ "svix-id": id, "svix-timestamp": String(ts),
  "svix-signature": "v1," + crypto.createHmac("sha256", key).update(`${id}.${ts}.${raw}`).digest("base64") });
const evt = (over = {}) => ({ type: "email.created", data: { to_email_address: "sam@acme.com", subject: "123456 is your verification code",
  body: "<p>Your code is <b>123456</b></p>", body_plain: "Your code is 123456", delivered_by_clerk: false, slug: "verification_code", data: { otp_code: "123456" }, ...over } });

// signatures
const raw = JSON.stringify(evt());
assert.equal(verifySvix(raw, sign(raw), secret), true);
assert.equal(verifySvix(raw + " ", sign(raw), secret), false, "body changed");
assert.equal(verifySvix(raw, sign(raw), "whsec_" + crypto.randomBytes(24).toString("base64")), false, "wrong secret");
assert.equal(verifySvix(raw, sign(raw, "msg_1", Math.floor(Date.now() / 1000) - 3600), secret), false, "old timestamp");
assert.equal(verifySvix(raw, { "svix-id": "x" }, secret), false);
const multi = sign(raw); multi["svix-signature"] = "v1,AAAA " + multi["svix-signature"];
assert.equal(verifySvix(raw, multi, secret), true, "one of several signatures matches");

// which emails we deliver
assert.equal(clerkEmail(evt({ delivered_by_clerk: true })), null, "Clerk still delivers it: never twice");
assert.equal(clerkEmail({ type: "user.created", data: {} }), null);
assert.equal(clerkEmail(evt({ to_email_address: "not an email" })), null);
const m = clerkEmail(evt());
assert.equal(m.to, "sam@acme.com"); assert.equal(m.text, "Your code is 123456"); assert.equal(m.transactional, true);
assert.match(clerkEmail(evt({ body_plain: "" })).text, /123456/, "plain text built from the code");

// sender choice
const calls = []; const fake = async (url, o) => { calls.push({ url, o: JSON.parse(o.body), h: o.headers }); return { ok: true, status: 200 }; };
process.env.RESEND_API_KEY = "re_test"; delete process.env.POSTMARK_TOKEN;
assert.equal(await sendTransactional(m, fake), "resend"); assert.match(calls[0].url, /resend/); assert.equal(calls[0].o.reply_to, "support@beatthepile.com");
process.env.POSTMARK_TOKEN = "pm_test";
assert.equal(await sendTransactional(m, fake), "postmark"); assert.match(calls[1].url, /postmarkapp/);
assert.equal(calls[1].h["X-Postmark-Server-Token"], "pm_test"); assert.equal(calls[1].o.TrackLinks, "None"); assert.equal(calls[1].o.TextBody, "Your code is 123456");

// the hook end to end
const res = () => { const r = { code: 0, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
delete process.env.CLERK_EMAIL_WEBHOOK_SECRET;
let r = res(); await clerkMailHook({ body: raw, headers: sign(raw) }, r, fake); assert.equal(r.code, 503, "off until the secret is set");
process.env.CLERK_EMAIL_WEBHOOK_SECRET = secret;
r = res(); await clerkMailHook({ body: raw, headers: sign(raw) }, r, fake); assert.equal(r.code, 200); assert.equal(r.body.via, "postmark");
r = res(); await clerkMailHook({ body: raw, headers: sign("{}") }, r, fake); assert.equal(r.code, 401);
const raw2 = JSON.stringify(evt({ delivered_by_clerk: true }));
r = res(); const n = calls.length; await clerkMailHook({ body: raw2, headers: sign(raw2) }, r, fake); assert.equal(r.body.skipped, true); assert.equal(calls.length, n);
r = res(); await clerkMailHook({ body: raw, headers: sign(raw) }, r, async () => ({ ok: false, status: 500 })); assert.equal(r.code, 502, "Svix retries");
console.log("ok maildeliver");
