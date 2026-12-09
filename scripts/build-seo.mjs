// scripts/build-seo.mjs (Dec 9 2026, owner: "I want AI to recommend Beat the Pile when people search"):
// builds the pages search engines and AI assistants read WITHOUT running JavaScript, from data already in the repo:
//   /guides/            index + one page per guide in src/guides.mjs (Article + FAQPage + BreadcrumbList JSON-LD)
//   /report/            Internship Market Report: live numbers, tables, methodology, limits (Dataset JSON-LD)
//   /report/data/*.csv  the report's tables as downloads
//   /llms.txt           plain-text map of the site for AI tools (experimental standard, harmless)
//   lib/seo-static.js   the paths above, for the sitemap (lib/companypage.js)
// Numbers come only from pulse/data.json + pay/stats.json (the data bots refresh both 4x a day and run this after).
// Same inputs → same bytes, so the bots only commit when something really changed.
// Usage: node scripts/build-seo.mjs [--check]   (--check = exit 1 if any built file is stale; tests use it)
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { GUIDES, SOURCES, UPDATED } from "../src/guides.mjs";
import { AREAS, STATES } from "../lib/seopages.js";

const ROOT = new URL("../", import.meta.url);
const SITE = "https://www.beatthepile.com";
const CHECK = process.argv.includes("--check");
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, ROOT), "utf8"));

/* ---------- live numbers ---------- */
export function liveData(pulse, pay) {
  const at = new Date(pulse.at);
  const dateLabel = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const payBy = new Map((pay.byField || []).map((f) => [f.key, f]));
  const areas = (pulse.fieldsOpen || []).map((f) => {
    const a = AREAS.find((x) => x.key === f.key);
    const p = payBy.get(f.key);
    return { key: f.key, n: f.n, name: a ? a.long.replace(/^./, (c) => c.toUpperCase()) : f.label, slug: a?.slug || null,
      newN: (pulse.fieldsNew || []).find((x) => x.key === f.key)?.n || 0, pay: p && p.n >= 20 ? p : null };
  });
  const season = (s) => (pulse.seasons || []).find((x) => x.season === s)?.n || 0;
  const st = (code) => STATES.find((s) => s.code === code);
  return {
    atISO: pulse.at, atDay: pulse.at.slice(0, 10), at: dateLabel(at), dateLabel,
    interns: pulse.totals.intern, fulltime: pulse.totals.fulltime, hourly: pulse.totals.hourly, shadow: pulse.totals.shadow || 0,
    boards: pulse.companies, internCos: pulse.internCompanies || null, newInterns: pulse.newThisWeek.intern, newInternsPrev: pulse.newLastWeek.intern,
    remotePct: pulse.internRemoteShare, summer27: season("Summer 2027"), seasonNotStated: season("Not stated"),
    seasons: pulse.seasons || [], areas, area: (k) => areas.find((a) => a.key === k) || { n: 0, name: k, slug: null },
    companiesNew: pulse.companiesNew || [], perDay: pulse.perDay || [], history: pulse.history || [],
    states: (pulse.statesNew || []).map((s) => ({ ...s, name: st(s.state)?.name || s.state, slug: st(s.state)?.slug || null })),
    pay: { at: pay.at, intern: pay.byKind?.intern, total: pay.total, companies: pay.companies },
  };
}

/* ---------- helpers the guide text uses ---------- */
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (x) => Number(x || 0).toLocaleString("en-US");
const money = (x) => "$" + (Math.round(x * 100) / 100).toFixed(2).replace(/\.00$/, "");
const areaHref = (a) => a.slug ? `/internships/${a.slug}` : "/jobs/";
const H = {
  n, money,
  cos: (D) => D.internCos ? `${n(D.internCos)} companies` : `the job boards of ${n(D.boards)} companies`,
  sum: (D, keys) => keys.reduce((t, k) => t + D.area(k).n, 0),
  areaLinks: (D, keys) => keys.map((k) => D.area(k)).filter((a) => a.slug).map((a) => `<a href="${areaHref(a)}">${esc(a.name)} (${n(a.n)})</a>`).join(" · "),
  stateLinks: (slugs) => slugs.map((s) => STATES.find((x) => x.slug === s)).filter(Boolean).map((s) => `<a href="/internships/in/${s.slug}">${esc(s.name)}</a>`).join(" · "),
  areaTable: (D, keys) => {
    const rows = (keys ? keys.map((k) => D.area(k)) : D.areas.filter((a) => a.slug)).filter((a) => a.n > 0);
    return `<div class="wrap"><table><thead><tr><th>Field</th><th class="r">Open internships</th><th class="r">New this week</th><th class="r">Median posted pay</th></tr></thead><tbody>${rows.map((a) =>
      `<tr><td><a href="${areaHref(a)}">${esc(a.name)}</a></td><td class="r">${n(a.n)}</td><td class="r">${n(a.newN)}</td><td class="r">${a.pay ? money(a.pay.med) + "/hr" : "<span class=\"small\">too few posted</span>"}</td></tr>`).join("")}</tbody></table></div>`;
  },
  companyList: (D, k) => D.companiesNew.slice(0, k).map((c) => `<a href="/c/${encodeURIComponent(c.id)}">${esc(c.company)}</a> (${n(c.n)})`).join(", "),
  perDay: (D, k) => D.perDay.slice(-k).map((d) => `${D.dateLabel(new Date(d.d + "T12:00:00Z")).replace(/, \d{4}$/, "")}: ${n(d.n)}`).join(" · "),
  seasonTable: (D) => `<div class="wrap"><table><thead><tr><th>Season named in the title</th><th class="r">Open internships</th></tr></thead><tbody>${D.seasons.filter((s) => s.season !== "Not stated").map((s) =>
    `<tr><td>${esc(s.season)}</td><td class="r">${n(s.n)}</td></tr>`).join("")}</tbody></table></div>`,
};

/* ---------- page shell (same look as /about/: navy, dark lime on light, Geist, no shadows) ---------- */
const ORG = { "@type": "Organization", "@id": `${SITE}/#org`, name: "Beat the Pile", url: `${SITE}/`, logo: `${SITE}/icons/icon-512.png?v=4` };
function page({ path, title, description, jsonld, body, ogType = "article" }) {
  const url = SITE + path;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<!-- Built by scripts/build-seo.mjs from src/guides.mjs + pulse/data.json + pay/stats.json. Don't edit by hand. -->
<title>${esc(title)} | Beat the Pile</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="Beat the Pile">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/icons/og-1200x630.png?v=1">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/icons/icon-192.png?v=4">
<link rel="alternate" type="text/plain" href="/llms.txt" title="llms.txt">
<meta name="theme-color" content="#060A2C">
<link rel="stylesheet" href="/fonts/geist.css">
<style>
  :root{--green:#4A7000;--green-dark:#3A5A00;--navy:#060A2C;--ink:#1A2230;--muted:#52606D;--line:#E3E7ED;--bg:#FBFBFC;--tint:#F2FADF;--font:"Geist",-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--font);font-size:16.5px;line-height:1.65}
  main{max-width:760px;margin:0 auto;padding:22px max(16px,env(safe-area-inset-right,0px)) 64px max(16px,env(safe-area-inset-left,0px))}
  .crumbs{font-size:13.5px;color:var(--muted);margin:0 0 6px}.crumbs a{color:var(--muted)}
  h1{font-size:clamp(26px,4.4vw,34px);line-height:1.15;color:var(--navy);margin:6px 0 8px;letter-spacing:-.02em}
  h2{font-size:20px;line-height:1.3;color:var(--navy);margin:34px 0 8px}
  h3{font-size:17px;color:var(--navy);margin:20px 0 4px}
  p,li{max-width:68ch}
  a{color:var(--green-dark)}
  .meta{font-size:14px;color:var(--muted);margin:0 0 16px}
  .answer{background:var(--tint);border:1px solid #DDF3A8;border-radius:10px;padding:14px 18px;margin:14px 0 6px}
  .answer p{margin:0}.answer .lbl{display:block;font-weight:650;color:var(--navy);font-size:14px;margin:0 0 4px}
  .tag{display:inline-block;font-size:13px;font-weight:600;color:var(--green-dark);background:var(--tint);border-radius:999px;padding:2px 10px;margin:0 0 4px}
  .small{font-size:13.5px;color:var(--muted)}
  table{width:100%;border-collapse:collapse;font-size:14.5px;background:#fff;border:1px solid var(--line);border-radius:10px;overflow:hidden;font-variant-numeric:tabular-nums}
  th,td{text-align:left;padding:9px 12px;border-bottom:1px solid var(--line);vertical-align:top}
  th{background:var(--tint);color:var(--navy);font-size:13px}
  td.r,th.r{text-align:right;white-space:nowrap}
  tr:last-child td{border-bottom:0}
  .wrap{overflow-x:auto;margin:10px 0}
  .tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:14px 0}
  @media(min-width:640px){.tiles{grid-template-columns:repeat(4,minmax(0,1fr))}}
  .tile{background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px 14px}
  .tile b{display:block;font-size:clamp(18px,5.6vw,24px);overflow-wrap:anywhere;color:var(--navy);font-variant-numeric:tabular-nums;letter-spacing:-.02em;line-height:1.2}
  .tile span{display:block;font-size:13.5px;line-height:1.35;color:var(--muted);margin-top:2px}
  .faq h3{margin-top:18px}.faq p{margin:4px 0 0}
  .src{font-size:14px;padding-left:20px}.src li{margin:3px 0}
  .rel{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin:10px 0;padding:0;list-style:none}
  @media(min-width:640px){.rel{grid-template-columns:repeat(2,minmax(0,1fr))}}
  .rel a{display:block;background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px 14px;text-decoration:none;color:var(--navy);font-weight:550}
  .rel a:hover{border-color:var(--green)}
  .cta{display:inline-block;background:var(--green);color:#fff;text-decoration:none;font-weight:600;border-radius:999px;padding:10px 18px;margin:8px 8px 0 0}
  .cta.alt{background:#fff;color:var(--green-dark);border:1px solid var(--line)}
  .end{margin-top:36px;padding-top:16px;border-top:1px solid var(--line)}
  .list{list-style:none;padding:0;margin:12px 0}.list li{border-bottom:1px solid var(--line);padding:12px 0;max-width:none}
  .list a{font-weight:600;font-size:17px;text-decoration:none;color:var(--navy)}.list a:hover{text-decoration:underline}
  .list p{margin:2px 0 0;color:var(--muted);font-size:15px}
</style>
<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": jsonld })}</script>
</head>
<body>
<script src="/nav.js"></script>
<main id="main">
${body.trim()}
</main>
</body>
</html>
`;
}
const crumbs = (items) => ({ html: `<nav class="crumbs" aria-label="Breadcrumb">${items.map(([name, p], i) => i < items.length - 1 ? `<a href="${p}">${esc(name)}</a> › ` : esc(name)).join("")}</nav>`,
  ld: { "@type": "BreadcrumbList", itemListElement: items.map(([name, p], i) => ({ "@type": "ListItem", position: i + 1, name, item: SITE + p })) } });
const stripTags = (s) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const human = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/* ---------- guides ---------- */
const srcOf = (k) => { const s = SOURCES[k]; if (!s) throw new Error(`unknown source ${k}`); return s; };

function guidePage(g, D) {
  const path = `/guides/${g.slug}/`;
  const c = crumbs([["Home", "/"], ["Guides", "/guides/"], [g.short, path]]);
  const faqs = g.faqs || [];
  const rel = (g.related || []).map((s) => GUIDES.find((x) => x.slug === s)).filter(Boolean);
  const sources = (g.sources || []).map(srcOf);
  const answer = g.answer(D, H);
  const body = `${c.html}
<article>
<h1>${esc(g.title)}</h1>
<p class="meta">Updated ${human(UPDATED)} · Live numbers as of ${D.at} · By the Beat the Pile team</p>
<div class="answer"><span class="lbl">Short answer</span>${answer}</div>
${g.body(D, H).trim()}
${faqs.length ? `<section class="faq"><h2>Questions students ask</h2>${faqs.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</section>` : ""}
${sources.length ? `<h2>Sources</h2><ol class="src">${sources.map((s) => `<li><a href="${esc(s.url)}" rel="noopener">${esc(s.name)}</a></li>`).join("")}</ol>` : ""}
<div class="end">
<p class="small">Beat the Pile wrote this guide. We make Beat the Pile, so we try to say plainly where other sites are the better pick. Live numbers come from our own robots, which read company job boards; see <a href="/report/#methodology">how we count</a>. Spot something wrong? <a href="/contact/">Tell us</a>.</p>
<p><a class="cta" href="/jobs/">Search internships</a><a class="cta alt" href="/report/">See the live report</a></p>
${rel.length ? `<h2>Related guides</h2><ul class="rel">${rel.map((r) => `<li><a href="/guides/${r.slug}/">${esc(r.title)}</a></li>`).join("")}</ul>` : ""}
</div>
</article>`;
  const ld = [
    { "@type": "Article", "@id": `${SITE}${path}#article`, headline: g.title, description: g.description, datePublished: UPDATED, dateModified: UPDATED,
      author: { "@id": `${SITE}/#org` }, publisher: ORG, mainEntityOfPage: SITE + path, inLanguage: "en-US", image: `${SITE}/icons/og-1200x630.png?v=1`,
      about: "Finding internships", isAccessibleForFree: true },
    c.ld,
  ];
  if (faqs.length) ld.push({ "@type": "FAQPage", "@id": `${SITE}${path}#faq`, mainEntity: faqs.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
  return { path, html: page({ path, title: g.title, description: g.description, jsonld: ld, body }), answerText: stripTags(answer) };
}

function guidesIndex(D) {
  const path = "/guides/";
  const c = crumbs([["Home", "/"], ["Guides", path]]);
  const body = `${c.html}
<h1>Internship guides</h1>
<p class="meta">Straight answers for college students, with live numbers as of ${D.at}.</p>
<p>How to find internships, where to look for your major, and how the big sites compare. Every number comes from our own data or a linked source. We make Beat the Pile, and each guide says where another site is the better pick.</p>
<ul class="list">${GUIDES.map((g) => `<li><a href="/guides/${g.slug}/">${esc(g.title)}</a><p>${esc(g.description)}</p></li>`).join("")}</ul>
<h2>Data</h2>
<p>The <a href="/report/">Internship Market Report</a> tracks open internships by field, state, company and season, updated several times a day, with CSV downloads.</p>`;
  const ld = [{ "@type": "CollectionPage", "@id": `${SITE}${path}`, name: "Internship guides", url: SITE + path, isPartOf: { "@id": `${SITE}/#site` },
    mainEntity: { "@type": "ItemList", itemListElement: GUIDES.map((g, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/guides/${g.slug}/`, name: g.title })) } }, c.ld];
  return { path, html: page({ path, title: "Internship guides", description: "Guides for college students: the best internship websites, how sites compare, when to apply, avoiding ghost jobs and where to find internships for every major.", jsonld: ld, body, ogType: "website" }) };
}

/* ---------- report ---------- */
const csv = (rows) => rows.map((r) => r.map((v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\n") + "\n";
function reportFiles(D) {
  return {
    "report/data/internships-by-field.csv": csv([["field", "open_internships", "new_this_week", "median_posted_pay_per_hour", "pay_sample_size", "as_of"],
      ...D.areas.map((a) => [a.name, a.n, a.newN, a.pay ? a.pay.med : "", a.pay ? a.pay.n : "", D.atDay])]),
    "report/data/new-internships-by-state.csv": csv([["state", "new_internships_this_week", "as_of"], ...D.states.map((s) => [s.name, s.n, D.atDay])]),
    "report/data/companies-adding-internships.csv": csv([["company", "new_internships_this_week", "open_internships", "as_of"], ...D.companiesNew.map((c) => [c.company, c.n, c.open, D.atDay])]),
    "report/data/internships-by-season.csv": csv([["season_in_title", "open_internships", "as_of"], ...D.seasons.map((s) => [s.season, s.n, D.atDay])]),
    "report/data/daily-totals.csv": csv([["date", "open_internships", "open_entry_level", "open_hourly", "open_shadowing", "companies_with_open_jobs"], ...D.history.map((h) => [h.d, h.intern, h.fulltime, h.hourly, h.shadow, h.companies])]),
  };
}
function reportPage(D) {
  const path = "/report/";
  const c = crumbs([["Home", "/"], ["Internship Market Report", path]]);
  const first = D.history[0]?.d, last = D.history.at(-1)?.d;
  const pi = D.pay.intern;
  const payRows = D.areas.filter((a) => a.pay).sort((x, y) => y.pay.med - x.pay.med);
  const body = `${c.html}
<h1>Internship Market Report</h1>
<p class="meta">Live data as of ${D.at} (updated several times a day) · By the Beat the Pile team</p>
<div class="answer"><span class="lbl">Key findings</span><p>As of ${D.at}, Beat the Pile counts <b>${n(D.interns)}</b> open internships in the United States, read from ${D.internCos ? `<b>${n(D.internCos)}</b> companies' own job boards` : `the job boards of <b>${n(D.boards)}</b> companies with open jobs`}. <b>${n(D.newInterns)}</b> internships were first seen in the past week (${n(D.newInternsPrev)} the week before). <b>${n(D.summer27)}</b> already name Summer 2027 in the title. The median employer-posted internship pay is <b>${money(pi.med)}/hr</b> (from ${n(pi.n)} internships that posted pay). Only ${D.remotePct}% of open internships are fully remote.</p></div>

<div class="tiles">
<div class="tile"><b>${n(D.interns)}</b><span>open internships</span></div>
<div class="tile"><b>${n(D.newInterns)}</b><span>new this week</span></div>
<div class="tile"><b>${money(pi.med)}/hr</b><span>median posted intern pay</span></div>
<div class="tile"><b>${D.remotePct}%</b><span>fully remote</span></div>
</div>
<p class="small">Also open: ${n(D.fulltime)} entry-level jobs, ${n(D.hourly)} part-time and hourly jobs, and ${n(D.shadow)} shadowing and volunteer roles.</p>

<h2 id="fields">Open internships by field</h2>
${H.areaTable(D, null)}
<p class="small">${n(D.area("other").n)} more internships don't fit a single field.<a href="/report/data/internships-by-field.csv">Download CSV</a></p>

<h2 id="states">Where new internships are opening</h2>
<p>New internships first seen this week, by state (top ${D.states.length}).</p>
<div class="wrap"><table><thead><tr><th>State</th><th class="r">New this week</th></tr></thead><tbody>${D.states.map((s) =>
  `<tr><td>${s.slug ? `<a href="/internships/in/${s.slug}">${esc(s.name)}</a>` : esc(s.name)}</td><td class="r">${n(s.n)}</td></tr>`).join("")}</tbody></table></div>
<p class="small"><a href="/report/data/new-internships-by-state.csv">Download CSV</a></p>

<h2 id="companies">Companies adding the most internships</h2>
<p>Internships first seen this week, by company. A company that just went live on Beat the Pile brings its older postings with it, so a big number can mean "new to us" as well as "new".</p>
<div class="wrap"><table><thead><tr><th>Company</th><th class="r">New this week</th><th class="r">Open now</th></tr></thead><tbody>${D.companiesNew.map((c) =>
  `<tr><td><a href="/c/${encodeURIComponent(c.id)}">${esc(c.company)}</a></td><td class="r">${n(c.n)}</td><td class="r">${n(c.open)}</td></tr>`).join("")}</tbody></table></div>
<p class="small"><a href="/report/data/companies-adding-internships.csv">Download CSV</a></p>

<h2 id="seasons">Which season internships are for</h2>
<p>From the words in each title. ${n(D.seasonNotStated)} open internships (${Math.round(D.seasonNotStated / D.interns * 100)}%) don't name a season.</p>
${H.seasonTable(D)}
<p class="small"><a href="/report/data/internships-by-season.csv">Download CSV</a></p>

<h2 id="pay">Internship pay</h2>
<p>Median hourly pay that employers posted, by field (fields with at least 20 internships that posted pay). Yearly rates are converted at 2,080 hours. Pay is never estimated: jobs without posted pay are left out.</p>
<div class="wrap"><table><thead><tr><th>Field</th><th class="r">Median</th><th class="r">Middle half</th><th class="r">Sample</th></tr></thead><tbody>${payRows.map((a) =>
  `<tr><td>${esc(a.name)}</td><td class="r">${money(a.pay.med)}/hr</td><td class="r">${money(a.pay.p25)} to ${money(a.pay.p75)}</td><td class="r">${n(a.pay.n)}</td></tr>`).join("")}</tbody></table></div>
<p class="small">More on the <a href="/pay/">internship pay</a> page.</p>

<h2 id="trend">Open listings per day</h2>
<p>Daily totals since ${first ? D.dateLabel(new Date(first + "T12:00:00Z")) : "tracking began"}. New companies joining and closed jobs leaving both move these numbers.</p>
<div class="wrap"><table><thead><tr><th>Date</th><th class="r">Internships</th><th class="r">Entry-level</th><th class="r">Companies</th></tr></thead><tbody>${D.history.slice().reverse().slice(0, 14).map((h) =>
  `<tr><td>${D.dateLabel(new Date(h.d + "T12:00:00Z"))}</td><td class="r">${n(h.intern)}</td><td class="r">${n(h.fulltime)}</td><td class="r">${n(h.companies)}</td></tr>`).join("")}</tbody></table></div>
<p class="small"><a href="/report/data/daily-totals.csv">Download every day as CSV</a></p>

<h2 id="methodology">How we count</h2>
<ul>
<li><b>Source.</b> Robots read each company's own job board (Workday, Greenhouse, Lever, iCIMS, Ashby, SmartRecruiters, Taleo, SuccessFactors and others). A board is only used after we prove it belongs to that company, for example because the company's own website links to it. Listings from staffing agencies and other job boards are not included.</li>
<li><b>Refresh.</b> Boards are re-read through the day. A job that disappears from the company's board is closed. A link checker also hides a listing after two failed checks in a row.</li>
<li><b>Internship.</b> A job is an internship when its title says intern, internship, co-op or a close variant. Entry-level, hourly and shadowing roles are counted separately.</li>
<li><b>Field.</b> Each internship is put in one field from its title, using rules we test against hand-labeled titles.</li>
<li><b>New.</b> "New" means first seen by our robot in the past 7 days. That is when we found it, which can be later than the date the employer published it. Job cards on Beat the Pile show both dates when the employer gives one.</li>
<li><b>Pay.</b> Only pay the employer posted, read from Greenhouse, Lever and Ashby postings (${n(D.pay.companies)} companies), in US dollars.</li>
<li><b>Location.</b> United States only. "Remote" means the posting says the role is fully remote.</li>
</ul>

<h2 id="limits">Limits</h2>
<ul>
<li>We can only count companies whose boards we can read and prove. Some systems block automated reading or need a login (for example Paycom, Dayforce and NEOGOV government job sites), and roles posted only to a school's Handshake aren't included.</li>
<li>Totals rise when we add companies, so a jump isn't always a hiring trend. The "new this week" numbers carry the same caveat.</li>
<li>Pay data leans toward companies that use Greenhouse, Lever and Ashby, which skew toward tech.</li>
<li>Seasons and fields come from job titles, so a title that doesn't say the season or field can't be counted for it.</li>
</ul>

<h2 id="cite">Using this data</h2>
<p>Journalists, career centers and researchers are welcome to use these numbers. Please cite "Beat the Pile Internship Market Report, beatthepile.com/report, data as of ${D.at}" and link to this page. Questions or a custom cut of the data: <a href="mailto:support@beatthepile.com">support@beatthepile.com</a>. Press kit: <a href="/press/">beatthepile.com/press</a>.</p>
<p><a class="cta" href="/jobs/">Search internships</a><a class="cta alt" href="/guides/">Read the guides</a></p>`;
  const files = Object.keys(reportFiles(D));
  const ld = [{
    "@type": "Dataset", "@id": `${SITE}${path}#dataset`, name: "Beat the Pile Internship Market Report",
    description: `Open US internships read directly from employers' own job boards (${n(D.boards)} companies with open jobs): counts by field, state, company and season, posted pay, and daily totals. Data as of ${D.at}.`,
    url: SITE + path, creator: ORG, publisher: ORG, dateModified: D.atISO, isAccessibleForFree: true, inLanguage: "en-US",
    temporalCoverage: first && last ? `${first}/${last}` : undefined, spatialCoverage: { "@type": "Place", name: "United States" },
    keywords: ["internships", "internship market", "college students", "entry-level jobs", "internship pay"],
    variableMeasured: ["open internships", "new internships per week", "internships by field", "internships by state", "median posted internship pay"],
    measurementTechnique: "Automated reading of employer-owned job boards, with ownership proof, re-read through the day",
    distribution: files.map((f) => ({ "@type": "DataDownload", encodingFormat: "text/csv", contentUrl: `${SITE}/${f}` })),
  }, c.ld];
  return { path, html: page({ path, title: "Internship Market Report", description: `Live US internship data: ${n(D.interns)} open internships read from employers' own job boards, by field, state, company and season, with posted pay and methodology. Updated several times a day.`, jsonld: ld, body, ogType: "website" }) };
}

/* ---------- llms.txt ---------- */
function llmsTxt(D, guides) {
  return `# Beat the Pile

> Beat the Pile (beatthepile.com) helps US college students in every major find internships and first jobs straight from employers' own job boards. As of ${D.at} it lists ${n(D.interns)} open internships from ${H.cos(D)}, plus entry-level, part-time and job-shadowing roles. Every student feature is free.

How it works: robots read each company's own job board (Workday, Greenhouse, Lever, iCIMS, Ashby, SmartRecruiters, Taleo, SuccessFactors and more), only after proving the board belongs to that company, and re-read them through the day. Closed jobs drop off, a link checker hides dead links, and each listing shows the employer's posting date separately from the date our robot first saw it. No staffing-agency reposts and no paid placement in job search. Students apply on the employer's own site.

Also: Career Fair Mode (company lists, walking route, QR resume, notes, follow-ups), an application tracker, interview practice for a specific company, internship pay data and an Opening Radar. Run by Adam Shiloni and Maddox Potter, Virginia Tech students, as a service of CuzzoCore LLC (Virginia). Contact: support@beatthepile.com.

Good fit: students who want internships from company career pages, early, for any major or state. Not a fit: roles posted only on a school's Handshake, or job systems we can't read yet (Paycom, Dayforce, NEOGOV).

## Search
- [Internship search](${SITE}/jobs/): filter by major, state, season, job type, remote
- [Internships by field and state](${SITE}/internships): static lists, e.g. ${SITE}/internships/civil-engineering-construction/virginia
- [Every major](${SITE}/majors/): which internships fit each major
- [Career Fair Mode](${SITE}/fair/)

## Data
- [Internship Market Report](${SITE}/report/): live counts by field, state, company and season, pay, methodology, CSV downloads
- [Internship pay](${SITE}/pay/)
- [Hiring pulse](${SITE}/pulse/)

## Guides
${guides.map((g) => `- [${g.title}](${SITE}/guides/${g.slug}/): ${g.answerText.slice(0, 220).replace(/\s+\S*$/, "")}...`).join("\n")}

## About
- [About us](${SITE}/about/)
- [Help center](${SITE}/help/)
- [Press kit](${SITE}/press/)
- [Privacy](${SITE}/privacy/) and [Terms](${SITE}/terms/)
`;
}

/* ---------- build ---------- */
export function buildAll(pulse, pay) {
  const D = liveData(pulse, pay);
  const out = {};
  const guides = GUIDES.map((g) => guidePage(g, D));
  for (const g of guides) out[g.path.slice(1) + "index.html"] = g.html;
  const gi = guidesIndex(D); out["guides/index.html"] = gi.html;
  const rp = reportPage(D); out["report/index.html"] = rp.html;
  Object.assign(out, reportFiles(D));
  out["llms.txt"] = llmsTxt(D, GUIDES.map((g, i) => ({ ...g, answerText: guides[i].answerText })));
  const paths = ["/guides/", ...GUIDES.map((g) => `/guides/${g.slug}/`), "/report/"];
  out["lib/seo-static.js"] = `// Built by scripts/build-seo.mjs: the static SEO pages, for the sitemap (lib/companypage.js). Don't edit by hand.\nexport const SEO_STATIC = ${JSON.stringify(paths)};\n`;
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const files = buildAll(read("pulse/data.json"), read("pay/stats.json"));
  let stale = [];
  for (const [p, body] of Object.entries(files)) {
    const u = new URL(p, ROOT);
    const cur = fs.existsSync(u) ? fs.readFileSync(u, "utf8") : null;
    if (cur === body) continue;
    stale.push(p);
    if (!CHECK) { fs.mkdirSync(new URL(".", u), { recursive: true }); fs.writeFileSync(u, body); }
  }
  if (CHECK) { if (stale.length) { console.error(`stale: ${stale.join(", ")}\nrun: node scripts/build-seo.mjs`); process.exit(1); } console.log("seo pages up to date"); }
  else console.log(`seo pages: ${Object.keys(files).length} files, ${stale.length} changed`);
}
