// Dec 1: live companies on a paused Workday cluster → the finder looks for ANOTHER board of theirs (never asks Workday).
import assert from "node:assert/strict";
delete process.env.WD_PAUSE;   // run.sh turns the pause off; this test needs it on
process.env.INTERNIQ_DB_URL = "https://fake.supabase.co"; process.env.INTERNIQ_DB_SERVICE_KEY = "svc"; process.env.INTERNIQ_DB_ANON_KEY = "anon"; process.env.CRON_SECRET = "s";
const R = "../";
const T = new Map(), asked = [];
const mk = (s, b) => ({ ok: s < 400, status: s, url: "", headers: { get: () => null }, text: async () => (b === undefined ? "" : JSON.stringify(b)), json: async () => b });
const web = {
  "https://www.acme.com/careers": `<a href="https://acme.wd1.myworkdayjobs.com/External">old</a> <a href="https://boards.greenhouse.io/acmeco">jobs</a>`,
  "https://www.solo.com/careers": `<a href="https://solo.wd5.myworkdayjobs.com/Careers">jobs</a>`,
};
globalThis.fetch = async (url, o = {}) => {
  const u = String(url); asked.push(u);
  if (u.includes("/rest/v1/")) {
    const x = new URL(u), table = x.pathname.split("/").pop(), m = o.method || "GET";
    if (table !== "company_candidates") return mk(200, []);
    if (m === "POST") return mk(201);
    if (m === "PATCH") { const id = decodeURIComponent(x.searchParams.get("id").replace(/^eq\./, "")); if (T.get(id)) Object.assign(T.get(id), JSON.parse(o.body)); return mk(204); }
    if (x.searchParams.get("enabled") === "eq.true") return mk(200, [...T.values()].filter((r) => r.enabled));
    return mk(200, []);
  }
  if (web[u]) return { ok: true, status: 200, url: u, headers: { get: () => null }, text: async () => web[u] };
  if (u === "https://boards-api.greenhouse.io/v1/boards/acmeco/jobs") return mk(200, { jobs: [{ title: "Software Engineering Intern" }, { title: "Analyst" }] });
  return { ok: false, status: 404, url: u, headers: { get: () => null }, text: async () => "nf", json: async () => ({}) };
};

const { pickAltRows, ALT_RETRY_DAYS } = await import(R + "api/discover.js");
const { findAltBoard } = await import(R + "lib/discover.js");
const now = Date.parse("2026-12-01T12:00:00Z");
const wd = (id, host, extra = {}) => ({ id, ats: "workday", domain: id + ".com", intern_count: 1, config: { host, tenant: id, site: "S" }, ...extra });

// 1) who gets picked: paused cluster + website on file + not checked lately, biggest first
const picked = pickAltRows([
  wd("small", "small.wd1.myworkdayjobs.com"),
  wd("big", "big.wd5.myworkdayjobs.com", { intern_count: 40 }),
  wd("open", "open.wd503.myworkdayjobs.com", { intern_count: 99 }),                  // cluster still reads fine
  wd("nosite", "nosite.wd1.myworkdayjobs.com", { domain: null, intern_count: 50 }),
  wd("recent", "recent.wd3.myworkdayjobs.com", { intern_count: 60, config: { host: "recent.wd3.myworkdayjobs.com", altAt: new Date(now - 864e5).toISOString() } }),
  wd("old", "old.wd12.myworkdayjobs.com", { intern_count: 20, config: { host: "old.wd12.myworkdayjobs.com", altAt: new Date(now - (ALT_RETRY_DAYS + 1) * 864e5).toISOString() } }),
  { id: "gh", ats: "greenhouse", domain: "gh.com", config: { token: "gh" }, intern_count: 70 },
], now, 10).map((r) => r.id);
assert.deepEqual(picked, ["big", "old", "small"]);

// 2) findAltBoard skips Workday entirely and proves the other board from their own site
asked.length = 0;
const r1 = await findAltBoard({ id: "acme", company: "Acme", domain: "acme.com", key: "acme", hint: "https://acme.wd1.myworkdayjobs.com/External" });
assert.equal(r1.status, "live"); assert.equal(r1.ats, "greenhouse"); assert.equal(r1.config.token, "acmeco");
assert.ok(!asked.some((u) => /myworkdayjobs\.com/.test(u)), "never asks Workday");
const r2 = await findAltBoard({ id: "solo", company: "Solo", domain: "solo.com", key: "solo" });
assert.notEqual(r2.status, "live");
assert.ok(!asked.some((u) => /myworkdayjobs\.com/.test(u)), "never asks Workday");
assert.equal((await findAltBoard({ company: "X" })).status, "no_domain");

// 3) the finder: switches Acme to its Greenhouse board, keeps the Workday config, marks Solo as checked
T.set("acme", { id: "acme", company: "Acme", domain: "acme.com", key: "acme", ats: "workday", enabled: true, status: "live", intern_count: 3, config: { host: "acme.wd1.myworkdayjobs.com", tenant: "acme", site: "External", listAs: "Acme Corp" } });
T.set("solo", { id: "solo", company: "Solo", domain: "solo.com", key: "solo", ats: "workday", enabled: true, status: "live", intern_count: 1, config: { host: "solo.wd5.myworkdayjobs.com", tenant: "solo", site: "Careers" } });
const cand = await import(R + "lib/candidates.js"); cand.CANDIDATES.length = 0;
const handler = (await import(R + "api/discover.js")).default;
const res = () => { const o = {}; o.status = (s) => (o.code = s, o); o.json = (b) => (o.body = b, o); return o; };
asked.length = 0;
const out = res(); await handler({ headers: { authorization: "Bearer s" }, query: {} }, out);
assert.equal(out.code, 200, JSON.stringify(out.body));
const a = T.get("acme"), s = T.get("solo");
assert.equal(a.ats, "greenhouse"); assert.equal(a.status, "live"); assert.equal(a.config.token, "acmeco");
assert.equal(a.config.wdOld.ats, "workday"); assert.equal(a.config.wdOld.tenant, "acme"); assert.equal(a.config.listAs, "Acme Corp");
assert.ok(a.config.altAt && /reading their greenhouse board/.test(a.detail));
assert.equal(s.ats, "workday"); assert.equal(s.config.tenant, "solo"); assert.ok(s.config.altAt && s.config.altWhy);
assert.ok(out.body.tried >= 2, "alt checks keep the finder chain going");
assert.ok(!asked.some((u) => /myworkdayjobs\.com/.test(u)), "finder never asks a paused Workday cluster");
// next run: both were just checked → nothing picked
assert.equal(pickAltRows([...T.values()]).length, 0);
console.log("altboard ok");
