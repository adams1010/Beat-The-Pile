// lib/payments.js (Dec 11 2026, Adam: "Site checkout + pay by invoice"): employers pay for career fair packages with Stripe.
//
//   Pay now        → a Stripe Checkout Session made HERE (never a static link): verified companies only, the fair must be
//                    upcoming, Spotlight spots are checked, tax is added by Stripe Tax, card or bank (whatever the Stripe
//                    dashboard turns on). The buyer can't change what they pay for: it's all set on the server.
//   Pay by invoice → a Stripe Invoice, due in 30 days, emailed by Stripe (schools, POs, accounts payable).
//   Either way a `fair_orders` row (supabase/fair_orders.sql) is written FIRST, as pending. It turns paid when Stripe says so:
//   the packages page checks right after checkout (biz_pay_check), and the daily cron (/api/remind) checks every pending one.
//   A paid order IS the placement: placements() merges paid orders with fair/featured.json (hand-added rows), so nobody has to
//   edit a file after a payment any more.
//
// Safety: no npm package (plain fetch, like lib/db.js). Only STRIPE_SECRET_KEY is read, from Vercel env; it is never logged or
// returned. A live key (sk_live_ / rk_live_) is REFUSED unless STRIPE_LIVE=on, so a pasted live key can't start charging people
// by accident. Test orders (mode "test") never show to students on a live site: placements() shows test rows only while the
// server itself runs on a test key (a Preview deploy).
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { db } from "./db.js";
import { loadEmp, isBlocked } from "./employer.js";
import "./spotlight.js";   // sets globalThis.btpSpot (Spotlight spots = 10% of the fair's employers, at least 3)

const read = (rel) => JSON.parse(fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8"));
let PKG = null, FAIRS = null;
export const packages = () => (PKG ||= read("../business/packages.json"));
const fairs = () => (FAIRS ||= read("../fair/fairs.json").fairs || []);
const handFeatured = () => { try { return read("../fair/featured.json").featured || []; } catch { return []; } };
export const _reset = () => { PKG = null; FAIRS = null; };   // tests

export class PayError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

/** "test" | "live" | null (no key, or a live key without STRIPE_LIVE=on). */
export function payMode() {
  const k = String(process.env.STRIPE_SECRET_KEY || "");
  if (/^(sk|rk)_test_/.test(k)) return "test";
  if (/^(sk|rk)_live_/.test(k)) return process.env.STRIPE_LIVE === "on" ? "live" : null;
  return null;
}

/** Stripe wants form fields: {a:{b:1}, c:[{d:2}]} → a[b]=1&c[0][d]=2 */
export function form(obj, pre = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined || v === null) continue;
    const key = pre ? `${pre}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => (x && typeof x === "object" ? form(x, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(x))));
    else if (typeof v === "object") form(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function stripe(path, { method = "GET", params, idem } = {}) {
  if (!payMode()) throw new PayError("Online payments aren't switched on yet.", 503);
  const h = { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` };
  let url = `https://api.stripe.com/v1/${path}`, body;
  if (method === "GET") { const q = form(params).toString(); if (q) url += "?" + q; }
  else { h["Content-Type"] = "application/x-www-form-urlencoded"; body = form(params).toString(); if (idem) h["Idempotency-Key"] = idem; }
  const res = await fetch(url, { method, headers: h, body });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {   // never pass Stripe's raw error to the browser; log the type/code only
    console.error("[stripe]", method, path.split("/")[0], res.status, j?.error?.type, j?.error?.code);
    throw new PayError(j?.error?.code === "customer_tax_location_invalid" ? "Stripe couldn't work out tax for that address. Check the address and try again."
      : "Payments are having trouble right now. Try again in a few minutes.", res.status >= 500 ? 503 : 502);
  }
  return j;
}

const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
const enc = encodeURIComponent;
const isMissingTable = (e) => /PGRST205|42P01|does not exist|Could not find the table/i.test(String(e?.message));
async function orders(path) {
  try { return await db.selectAsAdmin(`fair_orders?${path}`); }
  catch (e) { if (isMissingTable(e)) throw new PayError("Online payments are being set up. Try again soon.", 503); throw e; }
}

/** What was bought, checked against packages.json + fairs.json. Throws PayError. */
export function whatFor(tierId, fairId, now = Date.now()) {
  const P = packages(), t = (P.tiers || []).find((x) => x.id === tierId);
  if (!t) throw new PayError("Pick a package.");
  const f = fairs().find((x) => x.id === fairId);
  if (!f) throw new PayError("Pick a career fair.");
  if (!f.date || f.date < today(now)) throw new PayError("That fair has already happened. Pick an upcoming one.");
  const cents = Math.round(Number(t.price) * 100);
  if (!(cents >= 100)) throw new PayError("That package has no price yet.", 409);
  if (payMode() === "live" && P.priceLabel) throw new PayError("Prices aren't final yet. Email " + P.contact + " and we'll set it up.", 409);
  const season = t.scope === "school";
  return { t, f, cents, season, school: season ? String(f.unitid || f.school) : null, term: season ? String(f.term || "") : null,
    label: season ? `${t.name} · every ${f.school} fair, ${f.term || "this term"}` : `${t.name} · ${f.name}, ${f.when || f.date}`,
    // a fair package stays up through the fair; Campus season through the last fair listed at that school that term
    until: season ? fairs().filter((x) => String(x.unitid || x.school) === String(f.unitid || f.school) && x.term === f.term).map((x) => x.date).sort().pop() || f.date : f.date };
}

const live = (x, d) => x && (!x.until || x.until >= d);
const covers = (x, f) => (x.fairs || []).includes(f.id) || (x.school != null && String(x.school) === String(f.unitid || f.school) && x.term === f.term);
const rowToPlacement = (o) => ({ slug: o.slug, tier: o.tier, ...(o.fair ? { fairs: [o.fair] } : {}), ...(o.school ? { school: /^\d+$/.test(o.school) ? Number(o.school) : o.school, term: o.term } : {}), until: o.until || undefined });

/** Every live placement students should see: hand-added rows (fair/featured.json) + paid orders. Public: slugs are public already. */
export async function placements(now = Date.now()) {
  const d = today(now), mode = payMode();
  let rows = [];
  try { rows = await db.selectAsAdmin(`fair_orders?select=slug,tier,fair,school,term,until,mode&status=eq.paid&until=gte.${d}&order=created_at.asc&limit=1000`); }
  catch (e) { if (!isMissingTable(e)) throw e; }
  const paid = rows.filter((o) => o.mode === "live" || (o.mode === "test" && mode === "test")).map(rowToPlacement);
  return [...handFeatured(), ...paid].filter((x) => live(x, d));
}

/** Spotlight spots still open at a fair, counting paid orders and ones being paid right now (a checkout or an open invoice). */
async function spotsLeft(f, t, now) {
  const lim = globalThis.btpSpot.spotLimit(f, fairs(), t).spots, d = today(now);
  const taken = handFeatured().filter((x) => live(x, d) && x.tier === "spotlight" && covers(x, f)).length;
  const held = (await orders(`select=status,method,created_at,mode&tier=eq.spotlight&fair=eq.${enc(f.id)}&status=in.(paid,pending)&limit=1000`))
    .filter((o) => o.mode === payMode() && (o.status === "paid" || o.method === "invoice" || now - Date.parse(o.created_at) < 35 * 60e3)).length;
  return lim - taken - held;
}

async function company(uid) {
  if (!payMode()) throw new PayError("Online payments aren't switched on yet.", 503);
  const row = await loadEmp(uid);
  if (!row || row.status !== "verified" || isBlocked(row) || !row.slug) throw new PayError("Packages are for verified company pages. Finish verification first.", 403);
  return row;
}

async function customerFor(row, email, extra = {}) {
  const prev = (await orders(`select=stripe_customer&company_key=eq.${enc(row.clerk_user_id)}&mode=eq.${payMode()}&stripe_customer=not.is.null&order=created_at.desc&limit=1`))[0];
  if (prev?.stripe_customer) {
    if (Object.keys(extra).length) await stripe(`customers/${enc(prev.stripe_customer)}`, { method: "POST", params: extra });
    return prev.stripe_customer;
  }
  const c = await stripe("customers", { method: "POST", idem: "cus-" + row.clerk_user_id + "-" + payMode(),
    params: { name: String(row.profile?.company || row.slug).slice(0, 120), email: email || undefined, metadata: { slug: row.slug }, ...extra } });
  return c.id;
}

const site = () => String(process.env.SITE_URL || "https://www.beatthepile.com").replace(/\/+$/, "");
const tax = () => process.env.STRIPE_TAX !== "off";
const pub = (o) => ({ id: o.id, tier: o.tier, fair: o.fair, school: o.school, term: o.term, label: o.label, amount: o.amount_cents / 100, method: o.method,
  status: o.status, url: o.url || null, created: o.created_at, paidAt: o.paid_at || null, test: o.mode === "test" });

async function newOrder(row, uid, w, method) {
  if (w.t.share && (await spotsLeft(w.f, w.t, Date.now())) <= 0) throw new PayError("Spotlight is sold out at this fair. Featured has no limit.", 409);
  const dup = (await orders(`select=id,status&company_key=eq.${enc(row.clerk_user_id)}&tier=eq.${enc(w.t.id)}&${w.season ? `school=eq.${enc(w.school)}&term=eq.${enc(w.term)}` : `fair=eq.${enc(w.f.id)}`}&status=eq.paid&mode=eq.${payMode()}&limit=1`))[0];
  if (dup) throw new PayError("You already have this package for that fair.", 409);
  // Dec 12 (re-audit): one OPEN order per package + fair. Before, a company could open invoice after invoice (each one holds a
  // Spotlight spot until paid, and Stripe emails each to any address typed), so unpaid invoices could sell out Spotlight for
  // everyone else. An open checkout (under 35 minutes old) or an unpaid invoice now has to be paid or voided first.
  const open = (await orders(`select=id,method,created_at&company_key=eq.${enc(row.clerk_user_id)}&tier=eq.${enc(w.t.id)}&${w.season ? `school=eq.${enc(w.school)}&term=eq.${enc(w.term)}` : `fair=eq.${enc(w.f.id)}`}&status=eq.pending&mode=eq.${payMode()}&limit=5`))
    .filter((o) => o.method === "invoice" || Date.now() - Date.parse(o.created_at) < 35 * 60e3);
  if (open.length) throw new PayError(open[0].method === "invoice" ? "There's already an open invoice for this package. Pay it from Your packages, or email us to cancel it." : "A checkout for this package is already open. Finish it, or try again in half an hour.", 409);
  const o = { id: crypto.randomUUID(), company_key: row.clerk_user_id, bought_by: uid, slug: row.slug, tier: w.t.id, fair: w.season ? null : w.f.id, school: w.school, term: w.term,
    label: w.label.slice(0, 200), amount_cents: w.cents, method, status: "pending", mode: payMode(), until: w.until, created_at: new Date().toISOString() };
  await db.insert("fair_orders", [o]);
  return o;
}

/** POST {action:"biz_checkout", tier, fair} → { url } (Stripe Checkout) */
export async function checkout(uid, body, { email } = {}) {
  const row = await company(uid), w = whatFor(String(body.tier || ""), String(body.fair || ""));
  const o = await newOrder(row, uid, w, "card");
  const back = `${site()}/business/packages/?fair=${enc(w.f.id)}`;
  try {
    const cus = await customerFor(row, email);
    const s = await stripe("checkout/sessions", { method: "POST", idem: "cs-" + o.id, params: {
      mode: "payment", customer: cus, client_reference_id: o.id, metadata: { order: o.id, slug: row.slug, tier: w.t.id },
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: w.cents, tax_behavior: "exclusive", product_data: { name: w.label.slice(0, 250), metadata: { tier: w.t.id } } } }],
      automatic_tax: { enabled: tax() }, billing_address_collection: "required", customer_update: { address: "auto", name: "auto" },
      tax_id_collection: { enabled: true }, invoice_creation: { enabled: true, invoice_data: { description: w.label.slice(0, 500), metadata: { order: o.id } } },
      payment_intent_data: { metadata: { order: o.id }, description: w.label.slice(0, 500) },
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      success_url: `${back}&order=${o.id}`, cancel_url: `${back}&canceled=1` } });
    await db.update(`fair_orders?id=eq.${o.id}`, { stripe_id: s.id, stripe_customer: cus, updated_at: new Date().toISOString() });
    return { url: s.url, order: o.id };
  } catch (e) { await db.update(`fair_orders?id=eq.${o.id}`, { status: "void", updated_at: new Date().toISOString() }).catch(() => {}); throw e; }
}

const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const US_STATE = /^[A-Z]{2}$/, ZIP = /^\d{5}(-\d{4})?$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;

/** POST {action:"biz_invoice", tier, fair, billing:{email,name,line1,line2,city,state,zip}, po} → { url } (the Stripe invoice page) */
export async function invoice(uid, body) {
  const row = await company(uid), w = whatFor(String(body.tier || ""), String(body.fair || ""));
  const b = body.billing || {}, email = clean(b.email, 254), name = clean(b.name, 120), state = clean(b.state, 2).toUpperCase(), zip = clean(b.zip, 10);
  if (!EMAIL.test(email)) throw new PayError("Add the email the invoice should go to.");
  if (!name || !clean(b.line1, 120) || !clean(b.city, 80) || !US_STATE.test(state) || !ZIP.test(zip)) throw new PayError("Add the billing name and full address (US). Stripe needs it to work out tax.");
  const o = await newOrder(row, uid, w, "invoice");
  try {
    const cus = await customerFor(row, email, { email, name, address: { line1: clean(b.line1, 120), line2: clean(b.line2, 120) || undefined, city: clean(b.city, 80), state, postal_code: zip, country: "US" } });
    const po = clean(body.po, 40);
    const inv = await stripe("invoices", { method: "POST", idem: "in-" + o.id, params: {
      customer: cus, collection_method: "send_invoice", days_until_due: 30, auto_advance: false, pending_invoice_items_behavior: "exclude",
      automatic_tax: { enabled: tax() }, description: w.label.slice(0, 500), metadata: { order: o.id, slug: row.slug, tier: w.t.id },
      custom_fields: po ? [{ name: "PO number", value: po }] : undefined } });
    await stripe("invoiceitems", { method: "POST", idem: "ii-" + o.id, params: { customer: cus, invoice: inv.id, currency: "usd", amount: w.cents, description: w.label.slice(0, 500), tax_behavior: "exclusive" } });
    const fin = await stripe(`invoices/${inv.id}/finalize`, { method: "POST", idem: "fin-" + o.id, params: { auto_advance: false } });   // we send it ourselves, once, on the next line
    await stripe(`invoices/${inv.id}/send`, { method: "POST", idem: "send-" + o.id });
    await db.update(`fair_orders?id=eq.${o.id}`, { stripe_id: inv.id, stripe_customer: cus, url: fin.hosted_invoice_url || null, po: po || null, updated_at: new Date().toISOString() });
    return { url: fin.hosted_invoice_url, order: o.id, sentTo: email, due: 30 };
  } catch (e) { await db.update(`fair_orders?id=eq.${o.id}`, { status: "void", updated_at: new Date().toISOString() }).catch(() => {}); throw e; }
}

/** Ask Stripe where one order stands and save it. Stripe is the only truth: nothing the browser says turns an order paid. */
export async function refresh(o) {
  if (!o?.stripe_id || o.mode !== payMode()) return o;
  let status = o.status, url = o.url, paidAt = o.paid_at;
  if (o.stripe_id.startsWith("cs_")) {
    const s = await stripe(`checkout/sessions/${enc(o.stripe_id)}`, { params: { expand: ["invoice"] } });
    if (s.payment_status === "paid" || s.payment_status === "no_payment_required") status = "paid";
    else if (s.status === "expired") status = "expired";
    if (s.invoice && typeof s.invoice === "object") url = s.invoice.hosted_invoice_url || url;
  } else if (o.stripe_id.startsWith("in_")) {
    const i = await stripe(`invoices/${enc(o.stripe_id)}`);
    status = i.status === "paid" ? "paid" : i.status === "void" || i.status === "uncollectible" ? "void" : status;
    url = i.hosted_invoice_url || url;
  }
  if (status === "paid" && !paidAt) paidAt = new Date().toISOString();
  if (status !== o.status || url !== o.url) await db.update(`fair_orders?id=eq.${o.id}`, { status, url, paid_at: paidAt, updated_at: new Date().toISOString() });
  return { ...o, status, url, paid_at: paidAt };
}

/** POST {action:"biz_pay_check", order} → that order, checked with Stripe. Only orders of your own company. */
export async function payCheck(uid, body) {
  const row = await company(uid), id = String(body.order || "");
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new PayError("Unknown order.", 404);
  const o = (await orders(`select=*&id=eq.${id}&company_key=eq.${enc(row.clerk_user_id)}&limit=1`))[0];
  if (!o) throw new PayError("Unknown order.", 404);
  return { order: pub(o.status === "pending" ? await refresh(o) : o) };
}

/** POST {action:"biz_pay_info"} → { on, mode, orders } (your company's orders, newest first) */
export async function payInfo(uid) {
  const mode = payMode();
  const row = await loadEmp(uid).catch(() => null);
  let mine = [];
  if (row?.clerk_user_id && row.status === "verified") {
    try { mine = await db.selectAsAdmin(`fair_orders?select=*&company_key=eq.${enc(row.clerk_user_id)}&status=neq.void&order=created_at.desc&limit=50`); }
    catch (e) { if (!isMissingTable(e)) throw e; return { on: false, mode, orders: [], notReady: true }; }
  }
  return { on: !!mode, mode, orders: mine.filter((o) => o.mode === mode || o.mode === "live").map(pub) };
}

/** Daily cron: every pending order from the last 60 days, asked once. */
export async function reconcile(now = Date.now()) {
  if (!payMode()) return { skipped: true };
  let rows = [];
  try { rows = await db.selectAsAdmin(`fair_orders?select=*&status=eq.pending&mode=eq.${payMode()}&created_at=gte.${new Date(now - 60 * 864e5).toISOString()}&order=created_at.asc&limit=200`); }
  catch (e) { if (isMissingTable(e)) return { skipped: true }; throw e; }
  let paid = 0, closed = 0, failed = 0;
  for (const o of rows) {
    try { const r = await refresh(o); if (r.status === "paid") paid++; else if (r.status !== "pending") closed++; }
    catch { failed++; }
  }
  return { checked: rows.length, paid, closed, failed };
}
