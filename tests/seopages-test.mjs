// Dec 7: Google-findable internship pages by major area + state (lib/seopages.js, api/listings.js ?seo=, vercel.json rewrites)
import assert from "node:assert/strict";
import fs from "node:fs";
import * as seo from "../lib/seopages.js";
import { renderSitemap } from "../lib/companypage.js";

// routes
assert.deepEqual(seo.route(""), { kind: "index" });
assert.equal(seo.route("mechanical-engineering").area.key, "mechanical");
const r = seo.route("/civil-engineering-construction/virginia/");
assert.equal(r.kind, "areaState"); assert.equal(r.area.key, "civil"); assert.equal(r.st.code, "VA");
assert.equal(seo.route("in/washington-dc").st.code, "DC");
assert.equal(seo.route("in/west-virginia").st.code, "WV");
for (const bad of ["nope", "mechanical-engineering/atlantis", "in/nowhere", "a/b/c", "retail"]) assert.equal(seo.route(bad), null, bad);
assert.equal(seo.urlFor(seo.areaByKey("software"), seo.stateByCode("NY")), "/internships/software-engineering/new-york");
assert.ok(!seo.STATES.some((s) => s.code === "PR"), "no thin Puerto Rico pages");
assert.equal(new Set(seo.AREAS.map((a) => a.slug)).size, seo.AREAS.length, "unique slugs");

// counts: a posting open in several states counts in each, remote "US" and unknown fields count nowhere
const rows = [
  ...Array.from({ length: 4 }, (_, i) => ({ id: "a" + i, field: "mechanical", state: "VA" })),
  { id: "b", field: "mechanical", state: "VA,PA" }, { id: "c", field: "mechanical", state: "US" },
  { id: "d", field: "retail", state: "VA" }, { id: "e", field: "civil", state: "PA" },
];
const g = seo.countGrid(rows);
assert.equal(g.mechanical._all, 6); assert.equal(g.mechanical.VA, 5); assert.equal(g.mechanical.PA, 1); assert.equal(g.retail, undefined);
const paths = seo.sitemapPaths(g).map((x) => x.path);
assert.ok(paths.includes("/internships") && paths.includes("/internships/mechanical-engineering") && paths.includes("/internships/mechanical-engineering/virginia") && paths.includes("/internships/in/virginia"));
assert.ok(!paths.includes("/internships/mechanical-engineering/pennsylvania"), "fewer than 3 openings: not in the sitemap");
assert.ok(!paths.some((p) => p.includes("civil")), "civil has 1: no page listed");
const sm = renderSitemap(["x-hitt"], "https://www.beatthepile.com", paths);
assert.ok(sm.includes("<loc>https://www.beatthepile.com/internships/mechanical-engineering/virginia</loc>") && sm.includes("/c/x-hitt"));

// helpers
assert.equal(seo.placeIn("Austin, TX | Reston, VA | Remote", "VA"), "Reston, VA +2 more");
assert.equal(seo.placeIn("Roanoke, Virginia", "VA"), "Roanoke, Virginia");
const many = [...Array(10)].map((_, i) => ({ company_id: "big", company: "Big", id: "x" + i })).concat([{ company_id: "small", company: "Small", id: "s" }]);
assert.deepEqual(seo.pickRows(many, 60, 4).map((x) => x.company_id), ["big", "big", "big", "big", "small"], "one company can't fill the page");

// render: real numbers, noindex when thin, no em dashes, canonical + breadcrumb
const now = new Date().toISOString();
const list = [1, 2, 3].map((i) => ({ id: "j" + i, company_id: "x-hitt", company: "HITT Contracting", title: "Field Engineer Intern " + i, location: "Richmond, VA", state: "VA", url: "https://hitt.example/j" + i, field: "civil", first_seen: now }));
const page = seo.render(seo.route("civil-engineering-construction/virginia"), { rows: list, grid: seo.countGrid(list) }).html;
assert.ok(page.includes("<h1>Civil engineering &amp; construction internships in Virginia</h1>"));
assert.ok(page.includes('rel="canonical" href="https://www.beatthepile.com/internships/civil-engineering-construction/virginia"'));
assert.ok(page.includes("3 open civil, construction") && page.includes('"@type":"BreadcrumbList"') && !page.includes("noindex"));
assert.ok(page.includes('href="/c/x-hitt"') && page.includes('rel="noopener nofollow"'));
assert.ok(!/—/.test(page), "no em dashes");
assert.ok(!page.includes("JobPosting"), "list pages never use JobPosting markup");
const thin = seo.render(seo.route("civil-engineering-construction/virginia"), { rows: list.slice(0, 2), grid: {} }).html;
assert.ok(thin.includes('content="noindex,follow"'), "fewer than 3: noindex");
const empty = seo.render(seo.route("chemical-engineering/alaska"), { rows: [], grid: {} }).html;
assert.ok(empty.includes("noindex") && empty.includes("Nothing open right now"));

// wiring
const v = JSON.parse(fs.readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
for (const s of ["/internships", "/internships/:a", "/internships/:a/:b"]) assert.ok(v.rewrites.some((x) => x.source === s && x.destination.startsWith("/api/listings?seo=")), s);
const api = fs.readFileSync(new URL("../api/listings.js", import.meta.url), "utf8");
assert.ok(api.includes("if (q0.seo != null) return seoHtml(") && api.includes("seo.sitemapPaths(await deadline(internGrid()"));
console.log("✓ seo pages: /internships by major + state, live counts, noindex when thin, in the sitemap");
// Dec 8: a crawler burst hung these pages until Vercel's 300 s limit. One grid scan per server at a time, kept 6 h,
// stale served while refreshing, and every page gives up after a short budget with a 503 + Retry-After (never a hang).
assert.ok(api.includes("gridLoad") && api.includes("GRID_TTL = 6 * 3600 * 1000") && /BUDGET_MS = \d{4,5}\b/.test(api), "grid scan shared, cached 6 h, pages on a budget");
assert.ok(api.includes("await deadline(internGrid())") && api.includes('res.setHeader("Retry-After", "120")'), "SEO pages: deadline + 503 Retry-After");
assert.ok(/deadline\(db\.select\(`listings\?select=\$\{COLS\}&\$\{LIVE\}&company_id/.test(api), "company pages are on the budget too");

