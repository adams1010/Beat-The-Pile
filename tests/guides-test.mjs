// Dec 9 2026: /guides/, /report/, llms.txt, robots.txt and the homepage text that search engines and AI
// assistants read without JavaScript (scripts/build-seo.mjs, src/guides.mjs).
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildAll, liveData } from "../scripts/build-seo.mjs";
import { GUIDES, SOURCES } from "../src/guides.mjs";
import { AREAS, STATES } from "../lib/seopages.js";
import { renderSitemap } from "../lib/companypage.js";
import { urlsFor } from "../scripts/indexnow.mjs";

const ROOT = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), "utf8");
const pulse = JSON.parse(read("pulse/data.json")), pay = JSON.parse(read("pay/stats.json"));

// 1. Built files match the source + data (someone edited src/guides.mjs or the data without rebuilding).
execFileSync(process.execPath, [fileURLToPath(new URL("../scripts/build-seo.mjs", import.meta.url)), "--check"], { stdio: "pipe" });

const files = buildAll(pulse, pay);
const pages = Object.entries(files).filter(([p]) => p.endsWith(".html"));
assert.equal(pages.length, GUIDES.length + 2, "every guide + guides index + report");
const titles = new Set(), descs = new Set();
const exists = (p) => fs.existsSync(new URL(p.replace(/^\//, ""), ROOT));
for (const [p, html] of pages) {
  const path = "/" + p.replace(/index\.html$/, "");
  // 2. One h1, unique title + description, canonical = its own path, valid JSON-LD.
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${p}: one h1`);
  const title = html.match(/<title>([^<]+)<\/title>/)[1], desc = html.match(/<meta name="description" content="([^"]+)">/)[1];
  assert.ok(!titles.has(title) && !descs.has(desc), `${p}: unique title + description`); titles.add(title); descs.add(desc);
  assert.ok(desc.length >= 70 && desc.length <= 230, `${p}: description length ${desc.length}`);
  assert.ok(html.includes(`<link rel="canonical" href="https://www.beatthepile.com${path}">`), `${p}: canonical`);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  const types = ld["@graph"].map((x) => x["@type"]);
  assert.ok(types.includes("BreadcrumbList"), `${p}: breadcrumbs`);
  // 3. FAQ markup only for questions printed on the page (Google: structured data must match visible content).
  for (const f of ld["@graph"].filter((x) => x["@type"] === "FAQPage")) for (const q of f.mainEntity) {
    assert.ok(html.includes(`<h3>${q.name.replace(/&/g, "&amp;")}</h3>`), `${p}: FAQ question visible: ${q.name}`);
  }
  // 4. Less-AI rules: no em dashes anywhere a person reads.
  assert.ok(!html.includes("—"), `${p}: no em dashes`);
  // 5. Every link on our own site lands somewhere real.
  for (const [, href] of html.matchAll(/href="(\/[^"#?]*)[^"]*"/g)) {
    let ok = exists(href.endsWith("/") ? href + "index.html" : href) || exists(href + "/index.html") || href === "/";
    const m = href.match(/^\/internships(?:\/in\/([^/]+)|\/([^/]+))?$/);
    if (m) ok = (!m[1] || STATES.some((s) => s.slug === m[1])) && (!m[2] || AREAS.some((a) => a.slug === m[2]));
    if (/^\/c\/[^/]+$/.test(href)) ok = true; // company pages are served by api/listings
    if (/^\/report\/data\/[a-z-]+\.csv$/.test(href)) ok = href.slice(1) in files;
    assert.ok(ok, `${p}: link ${href} goes nowhere`);
  }
}
// 6. Every guide: short answer first, dated, discloses that we make Beat the Pile, sources are real https links.
for (const g of GUIDES) {
  const html = files[`guides/${g.slug}/index.html`];
  assert.ok(html.indexOf('class="answer"') < html.indexOf("<h2"), `${g.slug}: answer before the first heading`);
  assert.ok(/Updated \w+ \d+, \d{4} · Live numbers as of/.test(html), `${g.slug}: dated`);
  assert.ok(html.includes("We make Beat the Pile"), `${g.slug}: disclosure`);
  for (const s of g.sources) assert.ok(SOURCES[s]?.url.startsWith("https://"), `${g.slug}: source ${s}`);
  for (const r of g.related) assert.ok(GUIDES.some((x) => x.slug === r), `${g.slug}: related ${r}`);
}
// 7. Numbers are the data's numbers; company wording never claims more than the data says.
const D = liveData(pulse, pay);
assert.ok(files["report/index.html"].includes(`<b>${D.interns.toLocaleString("en-US")}</b> open internships`), "report total = pulse total");
if (!pulse.internCompanies) assert.ok(files["report/index.html"].includes("companies with open jobs"), "without internCompanies, say what the company count is");
const withCos = buildAll({ ...pulse, internCompanies: 4321 }, pay);
assert.ok(withCos["llms.txt"].includes("from 4,321 companies"), "internCompanies is used once the pulse bot writes it");
assert.ok(files["report/data/daily-totals.csv"].startsWith("date,open_internships,"), "csv header");
// 8. llms.txt, robots.txt, sitemap, homepage text, IndexNow.
assert.ok(files["llms.txt"].startsWith("# Beat the Pile\n\n> "), "llms.txt format: title + summary");
const robots = read("robots.txt");
for (const bot of ["OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Googlebot", "Bingbot"]) assert.ok(robots.includes(`User-agent: ${bot}\n`), `robots names ${bot}`);
for (const bot of ["GPTBot", "ClaudeBot", "Google-Extended", "CCBot"]) assert.ok(!robots.includes(`User-agent: ${bot}`), `training crawler ${bot} left on the default group (owners' call)`);
const groups = robots.split(/\n\n(?=(?:#[^\n]*\n)*User-agent)/).filter((g) => g.includes("User-agent"));
const rules = groups.map((g) => g.split("\n").filter((l) => /^(Allow|Disallow):/.test(l)).join("|"));
assert.ok(rules.every((r) => r === rules.at(-1) && r.includes("Disallow: /api/")), "every robots group has the same rules");
const sm = renderSitemap(["x"]);
for (const p of ["/guides/", "/report/", `/guides/${GUIDES[0].slug}/`]) assert.ok(sm.includes(`https://www.beatthepile.com${p}<`), `sitemap has ${p}`);
const home = read("index.html"), pre = home.slice(home.indexOf('<div id="root">'), home.indexOf("</main></div>"));
assert.ok(pre.includes("How Beat the Pile works") && pre.includes('href="/report/"') && pre.includes('href="/guides/"'), "homepage text for crawlers links the guides + report");
const org = JSON.parse(home.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1])["@graph"].find((x) => x["@type"] === "Organization");
assert.ok(org.founder.length === 2 && org.email && org.description, "Organization has founders, contact and description");
const key = read("scripts/indexnow.mjs").match(/const KEY = "([0-9a-f]{32})"/)[1];
assert.equal(read(`${key}.txt`), key, "IndexNow key file served at /<key>.txt");
assert.deepEqual(urlsFor(["guides/avoid-ghost-jobs/index.html", "pulse/data.json"]), ["https://www.beatthepile.com/guides/avoid-ghost-jobs/"], "only public pages are pinged");
console.log(`✓ guides: ${GUIDES.length} guides + report + llms.txt fresh, one h1, unique titles, valid JSON-LD, visible FAQs, no em dashes, links land, robots/sitemap/homepage/IndexNow wired`);
