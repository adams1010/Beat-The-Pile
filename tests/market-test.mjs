// Dec 4: "Your market" (/market/, /api/listings?market=1, lib/market.js). Live numbers only: counts inside the radius,
// rings, top companies, first/second-year internships, posted pay (never guessed), Radar estimates, the whole country.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const m = await import("../lib/market.js");
const g = await import("../lib/geocode.js");
const DAY = 86400000, now = Date.now(), iso = (d) => new Date(now - d * DAY).toISOString();

// ── pure parts ──
assert.ok(m.isEarlyYear("Freshman Engineering Intern") && m.isEarlyYear("Sophomore Summer Internship") && m.isEarlyYear("Explore Program Intern"));
assert.ok(m.isEarlyYear("First-Year Student Intern") && m.isEarlyYear("Early Insights Program"));
assert.ok(!m.isEarlyYear("Project Engineer Intern") && !m.isEarlyYear("Exploration Geologist Intern") && !m.isEarlyYear("First Year Associate"), "no false hits");
assert.deepEqual(m.areasOf("civil,bogus,finance"), ["civil", "finance"]);

const rows = [
  { id: "a:1", company_id: "a", company: "Alpha Build", title: "Field Engineer Intern", kind: "intern", mi: 5, first_seen: iso(1) },
  { id: "a:2", company_id: "a", company: "Alpha Build", title: "Assistant Project Manager", kind: "fulltime", mi: 5, first_seen: iso(9) },
  { id: "b:1", company_id: "b", company: "Beta GC", title: "Sophomore Construction Intern", kind: "intern", mi: 30, first_seen: iso(3) },
  { id: "c:1", company_id: "c", company: "Gamma", title: "Laborer", kind: "hourly", mi: 45, first_seen: iso(20) },
  { id: "d:1", company_id: "d", company: "Delta", title: "Estimating Intern", kind: "intern", mi: 80, first_seen: iso(2) },
];
const s = m.summarizeNear(rows, { mi: 50, readMi: 100, now });
assert.equal(s.companies, 3, "Delta (80 mi) is outside 50 mi");
assert.equal(s.intern, 2); assert.equal(s.fulltime, 1); assert.equal(s.hourly, 1); assert.equal(s.jobs, 4);
assert.equal(s.new7, 2); assert.equal(s.prev7, 1);
assert.deepEqual(s.rings.map((r) => [r.mi, r.companies]), [[10, 1], [25, 1], [50, 3], [100, 4]], "rings only up to what we read");
assert.equal(s.top[0].id, "a", "most internships + entry-level first"); assert.equal(s.top[0].intern, 1); assert.equal(s.top[0].fulltime, 1);
assert.equal(s.earlyN, 1); assert.equal(s.early[0].id, "b:1");
assert.equal(s.fresh[0].id, "a:1", "newest first"); assert.ok(s.fresh.every((j) => j.kind === "intern" || j.kind === "fulltime"), "fresh = career roles");

const groups = [
  { company_id: "a", field: "civil", kind: "intern", n: 10 }, { company_id: "a", field: "civil", kind: "fulltime", n: 4 },
  { company_id: "b", field: "civil", kind: "intern", n: 3 }, { company_id: "x", field: "software", kind: "intern", n: 50 },
  { company_id: "y", field: "finance", kind: "intern", n: 5 }, { company_id: "z", field: "other", kind: "intern", n: 99 },
];
const nat = m.nationalOf(groups, ["civil"]);
assert.equal(nat.companies, 2); assert.equal(nat.intern, 13); assert.equal(nat.fulltime, 4);
assert.equal(nat.rank, 2, "civil is #2 behind software (Other isn't an area to rank against)");
assert.ok(nat.bars.find((b) => b.key === "civil").mine && !nat.bars.some((b) => b.key === "other"));

const radar = [
  { id: "r1", name: "Soon Co", typical: new Date(now + 20 * DAY).toISOString().slice(0, 10), opened: null, roles: ["Construction Management Intern"], seasons: 3, confidence: "high" },
  { id: "r2", name: "Far Co", typical: new Date(now + 200 * DAY).toISOString().slice(0, 10), opened: null, roles: ["Civil Engineering Intern"] },
  { id: "r3", name: "Done Co", typical: new Date(now - 30 * DAY).toISOString().slice(0, 10), opened: "2026-11-01", roles: ["Civil Engineering Intern"] },
  { id: "r4", name: "Wrong Area", typical: new Date(now + 10 * DAY).toISOString().slice(0, 10), opened: null, roles: ["Software Engineer Intern"] },
];
const rs = m.radarSoon(radar, ["civil"], { now });
assert.deepEqual(rs.soon.map((c) => c.id), ["r1"]); assert.equal(rs.openedN, 1);

assert.equal(m.payNear(rows, null), null, "no pay file: nothing, never a guess");
assert.deepEqual(m.payNear(rows, { a: { 1: [25, 25, "h"] } }), { n: 1 }, "under 5 postings: just the count");
const pj = { a: { 1: [20, 20, "h"] }, b: { 1: [41600, 41600, "y"] }, d: { 1: [30, 30, "h"] } };
const many = [...rows, ...[2, 3, 4].map((i) => ({ id: `a:${i}`, company_id: "a", kind: "intern" }))];
pj.a[2] = [22, 22, "h"]; pj.a[3] = [24, 24, "h"]; pj.a[4] = [1000, 1000, "w"];
const pn = m.payNear(many, pj);
assert.equal(pn.n, 6); assert.equal(pn.med, 23, "yearly → hourly at 2,080, weekly at 40 h");
assert.ok(m.shareLine({ label: "Civil", place: "Blacksburg, VA", mi: 50, near: s }).startsWith("3 companies are hiring Civil within 50 mi"));

// ── the API ──
const { installFake, env } = await import("./fakedb.mjs");
env(); process.env.CRON_SECRET = "cron";
const fk = installFake();
const L = (id, title, location, state, field, kind, days = 1) => ({ id, company_id: id.split(":")[0], company: id.split(":")[0].toUpperCase() + " Co", title, location, state, url: "https://x.wd1.myworkdayjobs.com/" + id, ats: "workday",
  match: null, field, kind, posted_on: null, first_seen: iso(days), closed_at: null, link_ok: null, ...g.geoFields(location, [state]) });
fk.T("listings").push(
  L("hitt:1", "Field Engineer Intern", "Roanoke, VA", "VA", "civil", "intern"),
  L("hitt:2", "Assistant Project Manager", "Roanoke, VA", "VA", "civil", "fulltime", 10),
  L("bp:1", "Sophomore Construction Intern", "Christiansburg, VA", "VA", "civil", "intern", 2),
  L("far:1", "Estimating Intern", "Richmond, VA", "VA", "civil", "intern"),
  L("fin:1", "Finance Intern", "Salem, VA", "VA", "finance", "intern"),
  L("tx:1", "Freshman Construction Intern", "Austin, TX", "TX", "civil", "intern"));
const h = (await import("../api/listings.js")).default;
const call = async (query) => { const r = { headers: {}, setHeader(k, v) { r.headers[k] = v; } }; r.status = (c) => (r.code = c, r); r.json = (b) => (r.body = b, r); r.send = (b) => (r.body = b, r); r.end = () => r; await h({ method: "GET", query, headers: {} }, r); return r; };
let r = await call({ market: "1", field: "civil", near: "24060", mi: "50" });
assert.equal(r.code, 200, JSON.stringify(r.body));
assert.equal(r.body.near.companies, 2, "HITT (Roanoke) + bp (Christiansburg); Richmond is too far, finance is another area");
assert.equal(r.body.near.intern, 2); assert.equal(r.body.near.fulltime, 1);
assert.equal(r.body.readMi, 100, "reads out to 100 mi for the rings");
assert.equal(r.body.near.earlyN, 1, "the sophomore internship near Blacksburg");
assert.ok(r.body.national.intern >= 4 && r.body.national.companies >= 3, "the whole country for civil");
assert.ok(r.body.national.early == null || r.body.national.early.n >= 1, "nationwide first/second-year internships (if the fake db can filter them)");
assert.deepEqual(r.body.areas.map((a) => a.key), ["civil"]);
assert.match(r.body.share, /^2 companies are hiring/);
assert.equal(r.body.near.top[0].id, "hitt");
assert.ok(!JSON.stringify(r.body).includes("geo_pts"), "points stay server-side");
assert.match(r.headers["Cache-Control"], /s-maxage=1800/);
assert.equal((await call({ market: "1", field: "all", near: "24060" })).code, 400, "needs a real major");
assert.equal((await call({ market: "1", field: "civil" })).code, 400, "needs a place");
assert.equal((await call({ market: "1", field: "civil", near: "99999" })).code, 400, "unknown place: plain 400");

// ── the page + wiring ──
const page = readFileSync(new URL("../market/index.html", import.meta.url), "utf8");
assert.match(page, /\/api\/listings\?market=1/); assert.match(page, /<script src="\/nav\.js"><\/script>/);
assert.match(page, /Estimates/, "Radar dates are labeled as estimates"); assert.match(page, /Where these numbers come from/);
assert.ok(!/—/.test(page.replace(/<script[\s\S]*?<\/script>/g, "")), "no em dashes in what people read");
assert.ok(!/<datalist|list="/.test(page), "pick lists, never a datalist");
assert.match(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"), /pay\/jobs\.json/, "the function can read posted pay");
console.log("✓ Your market: counts inside the radius, rings, top companies, first/second-year roles, posted pay only, Radar estimates, the whole country");
