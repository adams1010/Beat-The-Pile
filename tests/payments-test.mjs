// Dec 11: career fair packages paid with Stripe (lib/payments.js + api/me.js biz_pay_* / biz_checkout / biz_invoice, ?placements=1).
// Stripe is faked here: no network. Checks: verified only, prices from packages.json (never the browser), Spotlight limit,
// order written before Stripe is called, only Stripe turns an order paid, test orders never show on a live site, live keys refused.
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL("..", import.meta.url)));
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: { u_co: { email: "jane@acme.com", role: "employer" }, u_mate: { email: "raj@acme.com", role: "employer" }, u_new: { email: "x@newco.com", role: "employer" }, u_other: { email: "o@other.com", role: "employer" } } });

// ── fake Stripe ──
const S = { calls: [], sessions: {}, invoices: {}, fail: null, n: 0 };
const fakeDb = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  u = String(u); if (!u.startsWith("https://api.stripe.com/v1/")) return fakeDb(u, o);
  const m = (o.method || "GET").toUpperCase(), path = u.slice(26).split("?")[0], p = Object.fromEntries(new URLSearchParams(o.body || u.split("?")[1] || ""));
  S.calls.push({ m, path, p, auth: o.headers?.Authorization, idem: o.headers?.["Idempotency-Key"] });
  const r = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
  if (S.fail) { const x = S.fail; S.fail = null; return r(x, { error: { type: "api_error", code: "boom", message: "secret detail sk_test_123" } }); }
  if (path === "customers" && m === "POST") return r(200, { id: "cus_" + ++S.n });
  if (path.startsWith("customers/")) return r(200, { id: path.split("/")[1] });
  if (path === "checkout/sessions" && m === "POST") { const id = "cs_test_" + ++S.n; S.sessions[id] = { id, url: "https://checkout.stripe.com/c/pay/" + id, payment_status: "unpaid", status: "open", p }; return r(200, S.sessions[id]); }
  if (path.startsWith("checkout/sessions/")) { const s = S.sessions[path.split("/")[2]]; return s ? r(200, { ...s, invoice: s.payment_status === "paid" ? { hosted_invoice_url: "https://invoice.stripe.com/i/rcpt" } : null }) : r(404, {}); }
  if (path === "invoices" && m === "POST") { const id = "in_" + ++S.n; S.invoices[id] = { id, status: "draft", p }; return r(200, S.invoices[id]); }
  if (path === "invoiceitems") return r(200, { id: "ii_1" });
  if (/^invoices\/in_\d+\/finalize$/.test(path)) { const i = S.invoices[path.split("/")[1]]; i.status = "open"; i.hosted_invoice_url = "https://invoice.stripe.com/i/" + i.id; return r(200, i); }
  if (/^invoices\/in_\d+\/send$/.test(path)) { S.invoices[path.split("/")[1]].sent = (S.invoices[path.split("/")[1]].sent || 0) + 1; return r(200, {}); }
  if (path.startsWith("invoices/")) return r(200, S.invoices[path.split("/")[1]]);
  throw new Error("unexpected stripe call " + m + " " + path);
};

const me = (await import("../api/me.js")).default;
const pay = await import("../lib/payments.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const P = JSON.parse(fs.readFileSync("business/packages.json", "utf8"));
const today = new Date().toISOString().slice(0, 10);
const FAIRS = JSON.parse(fs.readFileSync("fair/fairs.json", "utf8")).fairs.filter((x) => x.date && x.date > today).sort((a, b) => a.date.localeCompare(b.date));
const fair = FAIRS[0], past = JSON.parse(fs.readFileSync("fair/fairs.json", "utf8")).fairs.find((x) => x.date && x.date < today);
assert.ok(fair, "fairs.json has an upcoming fair to test with");
f.T("employers").push({ clerk_user_id: "u_co", status: "verified", slug: "acme", domain: "acme.com", profile: { company: "Acme" }, fairs: [] },
  { clerk_user_id: "u_new", status: "pending", slug: "newco", domain: "newco.com", profile: { company: "NewCo" }, fairs: [] },
  { clerk_user_id: "u_other", status: "verified", slug: "other", domain: "other.com", profile: { company: "Other" }, fairs: [] });
const orders = () => f.T("fair_orders");

// ── switched off: no key, or a live key without STRIPE_LIVE=on ──
delete process.env.STRIPE_SECRET_KEY;
let r = await call("u_co", { action: "biz_pay_info" });
assert.equal(r.code, 200); assert.equal(r.body.on, false);
assert.equal((await call("u_co", { action: "biz_checkout", tier: "featured", fair: fair.id })).code, 503);
process.env.STRIPE_SECRET_KEY = "sk_live_abc"; assert.equal(pay.payMode(), null, "a live key alone does nothing");
process.env.STRIPE_LIVE = "on"; assert.equal(pay.payMode(), "live"); delete process.env.STRIPE_LIVE;
assert.equal(S.calls.length, 0);
console.log("✓ payments off without a test key; a live key needs STRIPE_LIVE=on");

process.env.STRIPE_SECRET_KEY = "sk_test_abc";
assert.equal((await call("u_co", { action: "biz_pay_info" })).body.mode, "test");
// form encoding
assert.equal(pay.form({ a: { b: 1 }, c: [{ d: 2 }], e: ["x"], z: undefined }).toString(), "a%5Bb%5D=1&c%5B0%5D%5Bd%5D=2&e%5B0%5D=x");

// ── checks before anything is charged ──
assert.equal((await call("u_new", { action: "biz_checkout", tier: "featured", fair: fair.id })).code, 403, "unverified company can't buy");
assert.equal((await call("u_co", { action: "biz_checkout", tier: "gold", fair: fair.id })).code, 400);
assert.equal((await call("u_co", { action: "biz_checkout", tier: "featured", fair: "nope" })).code, 400);
if (past) assert.equal((await call("u_co", { action: "biz_checkout", tier: "featured", fair: past.id })).code, 400, "past fair refused");
assert.equal(orders().length, 0); assert.equal(S.calls.length, 0);
console.log("✓ verified companies only; real tier; upcoming fair");

// ── Pay now: price comes from packages.json, tax on, order written first, pending until Stripe says paid ──
r = await call("u_co", { action: "biz_checkout", tier: "featured", fair: fair.id, price: 1, amount: 1 });
assert.equal(r.code, 200, JSON.stringify(r.body)); assert.match(r.body.url, /^https:\/\/checkout\.stripe\.com\//);
const cs = S.calls.find((c) => c.path === "checkout/sessions");
const feat = P.tiers.find((t) => t.id === "featured");
assert.equal(cs.p["line_items[0][price_data][unit_amount]"], String(feat.price * 100), "price from packages.json, never the browser");
assert.equal(cs.p["automatic_tax[enabled]"], "true"); assert.equal(cs.p["tax_id_collection[enabled]"], "true"); assert.equal(cs.p["invoice_creation[enabled]"], "true");
assert.equal(cs.p.mode, "payment"); assert.equal(cs.auth, "Bearer sk_test_abc"); assert.ok(cs.idem);
let o = orders()[0];
assert.equal(o.status, "pending"); assert.equal(o.mode, "test"); assert.equal(o.slug, "acme"); assert.equal(o.fair, fair.id); assert.equal(o.until, fair.date);
assert.equal(cs.p.client_reference_id, o.id); assert.ok(cs.p.success_url.includes("order=" + o.id));
assert.ok(!JSON.stringify(r.body).includes("u_co"), "no Clerk ids to the browser");
// the browser saying "paid" changes nothing; Stripe does
r = await call("u_co", { action: "biz_pay_check", order: o.id }); assert.equal(r.body.order.status, "pending");
assert.equal((await call("u_other", { action: "biz_pay_check", order: o.id })).code, 404, "another company's order is hidden");
assert.equal((await invoke(me, { method: "GET", query: { placements: "1" } })).body.featured.filter((x) => x.slug === "acme").length, 0);
S.sessions[o.stripe_id].payment_status = "paid";
r = await call("u_co", { action: "biz_pay_check", order: o.id });
assert.equal(r.body.order.status, "paid"); assert.equal(r.body.order.url, "https://invoice.stripe.com/i/rcpt"); assert.equal(r.body.order.test, true);
let pl = (await invoke(me, { method: "GET", query: { placements: "1" } })).body.featured;
assert.deepEqual(pl.find((x) => x.slug === "acme"), { slug: "acme", tier: "featured", fairs: [fair.id], until: fair.date });
// teammates see the same orders; a second Featured for the same fair is refused
f.T("employers").push({ clerk_user_id: "u_mate", status: "verified", reviewed_by: "member:u_co", slug: null, domain: "acme.com", profile: { company: "Acme", kind: "recruiter" }, fairs: [] });
assert.equal((await call("u_co", { action: "biz_checkout", tier: "featured", fair: fair.id })).code, 409, "already bought");
// test orders never show on a live site
process.env.STRIPE_SECRET_KEY = "sk_live_abc"; process.env.STRIPE_LIVE = "on";
pl = (await invoke(me, { method: "GET", query: { placements: "1" } })).body.featured;
assert.equal(pl.filter((x) => x.slug === "acme").length, 0, "test order hidden when the site runs live");
r = await call("u_co", { action: "biz_checkout", tier: "spotlight", fair: fair.id });
if (P.priceLabel) assert.equal(r.code, 409, "live mode refuses while prices say TBD");
process.env.STRIPE_SECRET_KEY = "sk_test_abc"; delete process.env.STRIPE_LIVE;
console.log("✓ Pay now: server price + tax, pending → paid only from Stripe, placement shows itself, test rows stay off live");

// ── Spotlight limit counts paid orders and checkouts in progress ──
const spot = P.tiers.find((t) => t.id === "spotlight");
const limit = globalThis.btpSpot.spotLimit(fair, JSON.parse(fs.readFileSync("fair/fairs.json", "utf8")).fairs, spot).spots;
for (let i = 0; i < limit; i++) orders().push({ id: "00000000-0000-0000-0000-00000000000" + i, company_key: "x" + i, bought_by: "x", slug: "x" + i, tier: "spotlight", fair: fair.id, label: "s", amount_cents: 1,
  method: "card", status: i ? "paid" : "pending", mode: "test", until: fair.date, created_at: new Date().toISOString() });
r = await call("u_other", { action: "biz_checkout", tier: "spotlight", fair: fair.id });
assert.equal(r.code, 409); assert.match(r.body.error, /sold out/i);
orders()[orders().length - limit].created_at = new Date(Date.now() - 3600e3).toISOString();   // an abandoned checkout frees its spot
assert.equal((await call("u_other", { action: "biz_checkout", tier: "spotlight", fair: fair.id })).code, 200);
console.log(`✓ Spotlight: ${limit} spots at ${fair.id}, sold out counts paid + checkouts in progress`);

// ── Pay by invoice: address needed for tax, sent once, due in 30 days, cron turns it paid ──
const season = P.tiers.find((t) => t.scope === "school");
assert.equal((await call("u_other", { action: "biz_invoice", tier: season.id, fair: fair.id, billing: { email: "ap@other.com" } })).code, 400);
const billing = { email: "ap@other.com", name: "Other Inc", line1: "1 Main St", city: "Blacksburg", state: "va", zip: "24060" };
r = await call("u_other", { action: "biz_invoice", tier: season.id, fair: fair.id, billing, po: "PO-77" });
assert.equal(r.code, 200, JSON.stringify(r.body)); assert.match(r.body.url, /^https:\/\/invoice\.stripe\.com\//); assert.equal(r.body.due, 30);
const inv = Object.values(S.invoices).at(-1);
assert.equal(inv.p.collection_method, "send_invoice"); assert.equal(inv.p.days_until_due, "30"); assert.equal(inv.p["automatic_tax[enabled]"], "true");
assert.equal(inv.p["custom_fields[0][value]"], "PO-77"); assert.equal(inv.sent, 1, "Stripe emails it once");
assert.equal(S.calls.find((c) => c.path === "invoiceitems" && c.p.invoice === inv.id).p.amount, String(season.price * 100));
assert.equal(S.calls.filter((c) => c.path.startsWith("customers/")).at(-1).p["address[state]"], "VA");
// Dec 12 (re-audit): a second invoice for the same package + fair while one is unpaid is refused (no Spotlight hoarding, no invoice spam)
const invBefore = Object.keys(S.invoices).length;
r = await call("u_other", { action: "biz_invoice", tier: season.id, fair: fair.id, billing, po: "PO-78" });
assert.equal(r.code, 409, "one open invoice per package + fair"); assert.match(r.body.error, /open invoice/i);
assert.equal(Object.keys(S.invoices).length, invBefore, "no second Stripe invoice was made");
o = orders().find((x) => x.stripe_id === inv.id);
assert.equal(o.method, "invoice"); assert.equal(o.fair, null); assert.equal(o.school, String(fair.unitid || fair.school)); assert.equal(o.term, fair.term); assert.equal(o.po, "PO-77");
inv.status = "paid";
f.T("bot_settings").push({ bot: "remind", enabled: true });
process.env.CRON_SECRET = "cron";
r = await invoke(me, { method: "GET", query: { cron: "remind" }, headers: { authorization: "Bearer cron" } });
assert.equal(r.code, 200); assert.ok(r.body.payments.paid >= 1, JSON.stringify(r.body.payments));
assert.equal(orders().find((x) => x.stripe_id === inv.id).status, "paid");
pl = (await invoke(me, { method: "GET", query: { placements: "1" } })).body.featured;
assert.ok(pl.some((x) => x.slug === "other" && x.tier === season.id && String(x.school) === String(fair.unitid || fair.school) && x.term === fair.term), "Campus season live at every fair that term");
console.log("✓ Pay by invoice: address for tax, PO on the invoice, sent once, net 30, cron turns it paid");

// ── Stripe trouble: plain message, no Stripe details, the order is voided ──
const before = orders().length;
S.fail = 500;
r = await call("u_co", { action: "biz_checkout", tier: "spotlight", fair: FAIRS.find((x) => x.id !== fair.id)?.id || fair.id });
assert.ok(r.code >= 500); assert.ok(!JSON.stringify(r.body).includes("sk_test"), "no Stripe details leak");
assert.equal(orders().length, before + 1); assert.equal(orders().at(-1).status, "void");
r = await call("u_co", { action: "biz_pay_info" });
assert.ok(r.body.orders.every((x) => x.status !== "void")); assert.ok(r.body.orders.some((x) => x.status === "paid"));
console.log("✓ Stripe errors: plain message, order voided, not listed");

// ── the page and the fair use it ──
const page = fs.readFileSync("business/packages/index.html", "utf8");
assert.ok(page.includes("biz_checkout") && page.includes("biz_invoice") && page.includes("biz_pay_check") && page.includes("?placements=1"), "packages page pays and counts paid spots");
assert.ok(!/\bfree\b/i.test(page.replace(/<!--[\s\S]*?-->/g, "")), "business side never says free");
assert.ok(fs.readFileSync("fair/index.html", "utf8").includes("/api/me?placements=1"), "/fair shows paid placements");
assert.ok(fs.readFileSync("supabase/fair_orders.sql", "utf8").includes("enable row level security"));
console.log("✓ packages page + /fair wired to payments");
