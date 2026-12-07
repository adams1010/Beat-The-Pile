// Dec 7 (owner: "pages Google can find, like 'mechanical engineering internships in Virginia'"): server-rendered
// internship pages by major area and state, so students who have never heard of us find live openings from a search.
//   /internships                     every area + every state (links)
//   /internships/<area>              that area across the US, by state
//   /internships/<area>/<state>      that area in that state: the live list, top companies, other areas there
//   /internships/in/<state>          every area in that state
// Every number is a live count of open internships (kind intern, not closed, link not dead). No estimates, no made-up
// text. Pages with fewer than MIN_INDEX openings still answer (people may follow a link) but say noindex, and the
// sitemap only lists pages at or above it, so Google never sees a pile of near-empty pages.
import { STATE_NAMES } from "./filter.js";

export const MIN_INDEX = 3;
/** Job areas (lib/fields.js keys) with the words people actually search for. Retail/hospitality/other = hourly-only or a catch-all: not here. */
export const AREAS = [
  ["mechanical", "mechanical-engineering", "Mechanical engineering", "Mechanical & aerospace engineering"],
  ["software", "software-engineering", "Software engineering", "Software & computer science"],
  ["electrical", "electrical-engineering", "Electrical engineering", "Electrical & computer engineering"],
  ["civil", "civil-engineering-construction", "Civil engineering & construction", "Civil, construction & architecture"],
  ["chemical", "chemical-engineering", "Chemical engineering", "Chemical & materials engineering"],
  ["industrial", "industrial-engineering", "Industrial engineering", "Industrial & manufacturing engineering"],
  ["engineering", "engineering", "Engineering", "Engineering (general)"],
  ["data", "data-science", "Data science", "Data & AI"],
  ["cyber_it", "cybersecurity-it", "Cybersecurity & IT", "Cybersecurity & IT"],
  ["product_design", "product-design", "Product & design", "Product management & design"],
  ["finance", "finance-accounting", "Finance & accounting", "Finance, accounting & insurance"],
  ["consulting", "consulting", "Consulting", "Consulting & strategy"],
  ["marketing", "marketing", "Marketing", "Marketing, media & communications"],
  ["sales", "sales", "Sales", "Sales & business development"],
  ["supply_chain", "supply-chain", "Supply chain", "Supply chain, operations & projects"],
  ["people_hr", "human-resources", "Human resources", "HR & people"],
  ["legal_policy", "legal-policy-government", "Legal, policy & government", "Legal, policy & government"],
  ["science_health", "science-healthcare", "Science & healthcare", "Science, health & environment"],
  ["education_social", "education", "Education", "Education & social impact"],
  ["exercise_sport", "exercise-science-sports", "Exercise science & sports", "Exercise science, sports & rehab"],
].map(([key, slug, name, long]) => ({ key, slug, name, long }));
const BY_SLUG = new Map(AREAS.map((a) => [a.slug, a])), BY_KEY = new Map(AREAS.map((a) => [a.key, a]));
export const areaBySlug = (s) => BY_SLUG.get(String(s || "").toLowerCase()) || null;
export const areaByKey = (k) => BY_KEY.get(k) || null;

/** States + DC (no PR: few listings, and "in Puerto Rico" pages would be thin). */
export const STATES = Object.entries(STATE_NAMES).filter(([c]) => c !== "PR").map(([code, name]) => ({
  code, name: code === "DC" ? "Washington, DC" : name, slug: code === "DC" ? "washington-dc" : String(name).toLowerCase().replace(/[^a-z]+/g, "-"),
})).sort((a, b) => a.name.localeCompare(b.name));
const ST_SLUG = new Map(STATES.map((s) => [s.slug, s])), ST_CODE = new Map(STATES.map((s) => [s.code, s]));
export const stateBySlug = (s) => ST_SLUG.get(String(s || "").toLowerCase()) || null;
export const stateByCode = (c) => ST_CODE.get(String(c || "").toUpperCase()) || null;

/** "WA,VA,PA" → ["WA","VA","PA"] (a posting open in several states counts in each). "US" = remote anywhere: not a state page. */
export const statesOf = (row) => String(row?.state || "").toUpperCase().split(",").map((x) => x.trim()).filter((c) => ST_CODE.has(c));

/** Route text after /internships → what to render, or null = 404. */
export function route(path) {
  const parts = String(path || "").toLowerCase().replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
  if (parts.length === 0) return { kind: "index" };
  if (parts.length === 2 && parts[0] === "in") { const st = stateBySlug(parts[1]); return st ? { kind: "state", st } : null; }
  const area = areaBySlug(parts[0]); if (!area) return null;
  if (parts.length === 1) return { kind: "area", area };
  if (parts.length === 2) { const st = stateBySlug(parts[1]); return st ? { kind: "areaState", area, st } : null; }
  return null;
}
export const urlFor = (area, st) => area && st ? `/internships/${area.slug}/${st.slug}` : area ? `/internships/${area.slug}` : st ? `/internships/in/${st.slug}` : "/internships";

/** counts[areaKey][stateCode] = open internships, from rows {field, state}. Pure. */
export function countGrid(rows) {
  const g = {};
  for (const r of rows || []) {
    if (!BY_KEY.has(r.field)) continue;
    const a = g[r.field] || (g[r.field] = { _all: 0 }); a._all++;
    for (const c of new Set(statesOf(r))) a[c] = (a[c] || 0) + 1;
  }
  return g;
}
/** Every page worth listing in the sitemap (≥ MIN_INDEX openings), with its count. */
export function sitemapPaths(grid) {
  const out = [{ path: "/internships", n: 1e9 }];
  const byState = {};
  for (const a of AREAS) {
    const g = grid[a.key]; if (!g || g._all < MIN_INDEX) continue;
    out.push({ path: urlFor(a), n: g._all });
    for (const s of STATES) { const n = g[s.code] || 0; byState[s.code] = (byState[s.code] || 0) + n; if (n >= MIN_INDEX) out.push({ path: urlFor(a, s), n }); }
  }
  for (const s of STATES) if ((byState[s.code] || 0) >= MIN_INDEX) out.push({ path: urlFor(null, s), n: byState[s.code] });
  return out;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ago = (t) => { const d = Math.floor((Date.now() - new Date(t)) / 864e5); return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 30 ? `${d} days ago` : `${Math.round(d / 30)} mo ago`; };
const plural = (n, w) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;
/** First place of a posting, in the state the page is about when there's a choice ("Reston, VA | Austin, TX" → "Reston, VA" on Virginia). */
export function placeIn(location, code) {
  const parts = String(location || "").split(/\s*[|;]\s*/).map((x) => x.replace(/,\s*(US|USA|United States( of America)?)\b.*$/i, "").trim()).filter(Boolean);
  if (!parts.length) return "";
  const re = code ? new RegExp(`\\b${code}\\b|\\b${(ST_CODE.get(code)?.name || "").replace(/[^A-Za-z ]/g, "")}\\b`, "i") : null;
  const hit = re ? parts.find((p) => re.test(p)) : null;
  const first = hit || parts[0];
  return parts.length > 1 ? `${first} +${parts.length - 1} more` : first;
}

/** One company per few rows: the list shows the newest roles, at most PER_CO from any one company, so one employer can't fill the page. */
export function pickRows(rows, limit = 60, perCo = 4) {
  const seen = new Map(), out = [];
  for (const r of rows) { const k = r.company_id || r.company; const n = seen.get(k) || 0; if (n >= perCo) continue; seen.set(k, n + 1); out.push(r); if (out.length >= limit) break; }
  return out;
}
export function topCompanies(rows, n = 12) {
  const m = new Map();
  for (const r of rows) { const k = r.company_id || r.company; const c = m.get(k) || { id: r.company_id, name: r.company, n: 0 }; c.n++; m.set(k, c); }
  return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, n);
}

const CSS = `:root{--ink:#060A2C;--muted:#4C5872;--line:#DCE2EC}
  body{margin:0;background:#EEF1F6;color:var(--ink);font-family:Geist,system-ui,sans-serif}
  .wrap{max-width:1180px;margin:0 auto;padding:0 20px}
  .hero{background:#060A2C;color:#fff;padding:6px 0 26px}
  .hero h1{font-size:clamp(26px,4vw,38px);line-height:1.15;margin:6px 0 10px;letter-spacing:-.01em}
  .hero p{color:#C9D2E3;margin:0;font-size:16px;line-height:1.5;max-width:760px}
  .crumb{font-size:13px;color:#8D9AB3;margin:0 0 10px;padding-top:18px} .crumb a{color:#AEB9CC;text-decoration:none} .crumb a:hover{text-decoration:underline}
  .acts{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
  .b{display:inline-block;border-radius:999px;padding:10px 18px;font-weight:600;font-size:15px;text-decoration:none}
  .b.go{background:#B0F701;color:#060A2C} .b.gh{border:1px solid #3B4566;color:#fff}
  .stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:12px;margin:20px 0}
  .stat{background:#fff;border-radius:12px;padding:14px 16px} .stat b{display:block;font-size:24px;font-variant-numeric:tabular-nums} .stat span{font-size:13px;color:var(--muted)}
  .grid{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:16px;align-items:start;margin-bottom:28px}
  @media (max-width:900px){.grid{grid-template-columns:minmax(0,1fr)}}
  .panel{background:#fff;border-radius:12px;padding:18px 20px;margin-bottom:16px}
  .panel h2{font-size:18px;margin:0 0 4px} .note{font-size:13px;color:var(--muted);margin:0 0 10px}
  .role{display:flex;justify-content:space-between;gap:12px;padding:11px 0;border-top:1px solid #EEF1F6} .role:first-of-type{border-top:0}
  .role .tt{font-weight:600;color:var(--ink);text-decoration:none;overflow-wrap:anywhere} .role .tt:hover{color:#4A7000;text-decoration:underline}
  .role .lc{font-size:13px;color:var(--muted);margin-top:3px;overflow-wrap:anywhere} .role .lc a{color:var(--muted)}
  .role .wh{font-size:12px;color:var(--muted);white-space:nowrap;font-variant-numeric:tabular-nums} .role .wh.new{color:#4A7000;font-weight:600}
  .row{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-top:1px solid #EEF1F6;font-size:14px} .row:first-of-type{border-top:0}
  .row a{color:var(--ink);text-decoration:none;min-width:0;overflow-wrap:anywhere} .row a:hover{color:#4A7000;text-decoration:underline} .row span{color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
  .chips{display:flex;flex-wrap:wrap;gap:8px} .chips a{border:1px solid var(--line);border-radius:999px;padding:6px 12px;font-size:14px;color:var(--ink);text-decoration:none;background:#fff}
  .chips a:hover{border-color:#4A7000;color:#4A7000} .chips a small{color:var(--muted);margin-left:4px;font-variant-numeric:tabular-nums}
  .cols{columns:3 220px;column-gap:24px} .cols a{display:block;padding:5px 0;color:var(--ink);text-decoration:none;font-size:14px;break-inside:avoid} .cols a:hover{color:#4A7000;text-decoration:underline}
  .cols a small{color:var(--muted);margin-left:4px;font-variant-numeric:tabular-nums}
  .more{display:inline-block;margin-top:12px;font-size:14px;font-weight:600;color:#4A7000;text-decoration:none}
  .empty{color:var(--muted);margin:0;font-size:15px;line-height:1.5}`;

function shell({ title, desc, canonical, noindex, crumbs, h1, lead, acts, body, site }) {
  const ld = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: crumbs.map(([name, href], i) => ({ "@type": "ListItem", position: i + 1, name, item: site + href })) };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(site + canonical)}">${noindex ? '\n<meta name="robots" content="noindex,follow">' : ""}
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(site + canonical)}">
<meta property="og:image" content="${site}/icons/og-1200x630.png?v=2"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico?v=4"><link rel="stylesheet" href="/fonts/geist.css"><link rel="stylesheet" href="/d.css">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>
<style>${CSS}</style></head><body>
<script src="/nav.js"></script>
<section class="hero"><div class="wrap">
<p class="crumb">${crumbs.map(([n, h], i) => i === crumbs.length - 1 ? esc(n) : `<a href="${esc(h)}">${esc(n)}</a>`).join(" / ")}</p>
<h1>${esc(h1)}</h1><p>${lead}</p>${acts ? `<div class="acts">${acts}</div>` : ""}
</div></section>
<main id="main"><div class="wrap">${body}</div></main>
<script src="/ph.js" defer></script><script src="/feedback.js" defer></script>
</body></html>`;
}

const roleHtml = (r, code) => {
  const isNew = Date.now() - new Date(r.first_seen) < 2 * 864e5, place = placeIn(r.location, code);
  return `<div class="role"><div style="min-width:0"><a class="tt" href="${esc(r.url)}" target="_blank" rel="noopener nofollow">${esc(r.title)}</a><div class="lc">${r.company_id ? `<a href="/c/${esc(encodeURIComponent(r.company_id))}">${esc(r.company)}</a>` : esc(r.company)}${place ? ` · ${esc(place)}` : ""}</div></div><span class="wh${isNew ? " new" : ""}">${isNew ? "New" : "found " + esc(ago(r.first_seen))}</span></div>`;
};
const companiesHtml = (cos, where) => cos.length ? `<section class="panel"><h2>Companies hiring${where ? " " + esc(where) : ""}</h2><p class="note">Open internships, live</p>
  ${cos.map((c) => `<div class="row">${c.id ? `<a href="/c/${esc(encodeURIComponent(c.id))}">${esc(c.name)}</a>` : `<span style="color:var(--ink)">${esc(c.name)}</span>`}<span>${c.n}</span></div>`).join("")}</section>` : "";
const jobsLink = (area, st) => `/jobs/?major=${area ? encodeURIComponent(area.key) : "all"}&state=${st ? st.code : "all"}&kind=intern`;

/**
 * Render a page. data = { rows (open internships, newest first, for this area/state), grid (countGrid of every open internship), total }.
 * Returns { status, html }.
 */
export function render(r, { rows = [], grid = {} } = {}, site = "https://www.beatthepile.com") {
  const now = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" });
  if (r.kind === "index") {
    const areaList = AREAS.map((a) => ({ a, n: grid[a.key]?._all || 0 })).filter((x) => x.n > 0).sort((x, y) => y.n - x.n);
    const stTot = Object.fromEntries(STATES.map((s) => [s.code, AREAS.reduce((t, a) => t + (grid[a.key]?.[s.code] || 0), 0)]));
    const total = areaList.reduce((t, x) => t + x.n, 0);
    const body = `<section class="stats"><div class="stat"><b>${total.toLocaleString("en-US")}</b><span>open internships, all majors</span></div><div class="stat"><b>${areaList.length}</b><span>major areas</span></div><div class="stat"><b>${STATES.filter((s) => stTot[s.code]).length}</b><span>states with openings</span></div></section>
<section class="panel"><h2>Internships by major</h2><p class="note">Live counts · updated ${esc(now)}</p><div class="chips">${areaList.map(({ a, n }) => `<a href="${urlFor(a)}">${esc(a.name)}<small>${n.toLocaleString("en-US")}</small></a>`).join("")}</div></section>
<section class="panel"><h2>Internships by state</h2><p class="note">A posting open in several states counts in each</p><div class="cols">${STATES.filter((s) => stTot[s.code]).map((s) => `<a href="${urlFor(null, s)}">${esc(s.name)}<small>${stTot[s.code].toLocaleString("en-US")}</small></a>`).join("")}</div></section>`;
    return { status: 200, html: shell({ site, title: "Internships by major and state, updated daily | Beat the Pile", desc: `${total.toLocaleString("en-US")} open internships for every major, pulled straight from each company's own job board. Browse by major and by state.`,
      canonical: "/internships", crumbs: [["Beat the Pile", "/"], ["Internships", "/internships"]], h1: "Internships by major and state",
      lead: `${total.toLocaleString("en-US")} open internships right now, pulled straight from each company's own job board. No reposts, no recruiters. When a company takes a job down, it drops off here too.`,
      acts: `<a class="b go" href="/jobs/">Search every internship</a>`, body }) };
  }
  if (r.kind === "area") {
    const g = grid[r.area.key] || { _all: 0 }, n = g._all;
    const sts = STATES.map((s) => ({ s, n: g[s.code] || 0 })).filter((x) => x.n).sort((x, y) => y.n - x.n);
    const cos = topCompanies(rows, 15), shown = pickRows(rows, 40);
    const body = `<section class="stats"><div class="stat"><b>${n.toLocaleString("en-US")}</b><span>open internships</span></div><div class="stat"><b>${topCompanies(rows, 1e6).length.toLocaleString("en-US")}</b><span>companies</span></div><div class="stat"><b>${sts.length}</b><span>states</span></div></section>
<div class="grid"><div>
<section class="panel"><h2>${esc(r.area.name)} internships by state</h2><p class="note">Live counts · updated ${esc(now)}</p><div class="cols">${sts.map(({ s, n }) => `<a href="${urlFor(r.area, s)}">${esc(s.name)}<small>${n}</small></a>`).join("")}</div></section>
<section class="panel"><h2>Newest ${esc(r.area.name.toLowerCase())} internships</h2><p class="note">Apply links go to each company's own job board</p>${shown.length ? shown.map((x) => roleHtml(x)).join("") : `<p class="empty">Nothing open right now. New postings show up here within hours.</p>`}
<a class="more" href="${jobsLink(r.area)}">See all ${n.toLocaleString("en-US")} on the Jobs page →</a></section>
</div><aside>${companiesHtml(cos)}<section class="panel"><h2>Other majors</h2><div class="chips">${AREAS.filter((a) => a !== r.area && (grid[a.key]?._all || 0) >= MIN_INDEX).map((a) => `<a href="${urlFor(a)}">${esc(a.name)}</a>`).join("")}</div></section></aside></div>`;
    return { status: 200, html: shell({ site, noindex: n < MIN_INDEX, title: `${r.area.name} internships${n ? ` (${n.toLocaleString("en-US")} open)` : ""} | Beat the Pile`,
      desc: `${n.toLocaleString("en-US")} open ${r.area.long.toLowerCase()} internships across ${sts.length} states, pulled straight from each company's own job board. Updated ${now}.`,
      canonical: urlFor(r.area), crumbs: [["Beat the Pile", "/"], ["Internships", "/internships"], [r.area.name, urlFor(r.area)]], h1: `${r.area.name} internships`,
      lead: n ? `${n.toLocaleString("en-US")} open ${esc(r.area.long.toLowerCase())} internships in ${sts.length} state${sts.length === 1 ? "" : "s"}, straight from each company's own job board. Updated ${esc(now)}.` : "No open internships in this area right now. New postings show up within hours.",
      acts: `<a class="b go" href="${jobsLink(r.area)}">Search them on Jobs</a><a class="b gh" href="/market/">How many are near you?</a>`, body }) };
  }
  if (r.kind === "state") {
    const tot = AREAS.map((a) => ({ a, n: grid[a.key]?.[r.st.code] || 0 })).filter((x) => x.n).sort((x, y) => y.n - x.n);
    const n = rows.length, cos = topCompanies(rows, 15), shown = pickRows(rows, 40);
    const body = `<section class="stats"><div class="stat"><b>${n.toLocaleString("en-US")}</b><span>open internships</span></div><div class="stat"><b>${topCompanies(rows, 1e6).length.toLocaleString("en-US")}</b><span>companies</span></div><div class="stat"><b>${tot.length}</b><span>major areas</span></div></section>
<div class="grid"><div>
<section class="panel"><h2>Internships in ${esc(r.st.name)} by major</h2><p class="note">Live counts · updated ${esc(now)}</p><div class="chips">${tot.map(({ a, n }) => `<a href="${urlFor(a, r.st)}">${esc(a.name)}<small>${n}</small></a>`).join("")}</div></section>
<section class="panel"><h2>Newest internships in ${esc(r.st.name)}</h2><p class="note">Apply links go to each company's own job board</p>${shown.length ? shown.map((x) => roleHtml(x, r.st.code)).join("") : `<p class="empty">Nothing open in ${esc(r.st.name)} right now.</p>`}
<a class="more" href="${jobsLink(null, r.st)}">See every internship in ${esc(r.st.name)} on Jobs →</a></section>
</div><aside>${companiesHtml(cos, "in " + r.st.name)}</aside></div>`;
    return { status: 200, html: shell({ site, noindex: n < MIN_INDEX, title: `Internships in ${r.st.name}${n ? ` (${n.toLocaleString("en-US")} open)` : ""} | Beat the Pile`,
      desc: `${n.toLocaleString("en-US")} open internships in ${r.st.name} for every major, pulled straight from each company's own job board. Updated ${now}.`,
      canonical: urlFor(null, r.st), crumbs: [["Beat the Pile", "/"], ["Internships", "/internships"], [r.st.name, urlFor(null, r.st)]], h1: `Internships in ${r.st.name}`,
      lead: n ? `${n.toLocaleString("en-US")} open internships in ${esc(r.st.name)} at ${topCompanies(rows, 1e6).length.toLocaleString("en-US")} companies, straight from each company's own job board. Updated ${esc(now)}.` : `No open internships in ${esc(r.st.name)} right now.`,
      acts: `<a class="b go" href="${jobsLink(null, r.st)}">Search them on Jobs</a>`, body }) };
  }
  // areaState
  const n = rows.length, cos = topCompanies(rows, 12), shown = pickRows(rows, 60), all = topCompanies(rows, 1e6).length;
  const g = grid[r.area.key] || {};
  const otherStates = STATES.filter((s) => s !== r.st && (g[s.code] || 0) >= MIN_INDEX).sort((a, b) => (g[b.code] || 0) - (g[a.code] || 0)).slice(0, 12);
  const otherAreas = AREAS.filter((a) => a !== r.area && (grid[a.key]?.[r.st.code] || 0) >= MIN_INDEX);
  const body = `<section class="stats"><div class="stat"><b>${n.toLocaleString("en-US")}</b><span>open internships</span></div><div class="stat"><b>${all}</b><span>compan${all === 1 ? "y" : "ies"}</span></div><div class="stat"><b>${rows.filter((x) => Date.now() - new Date(x.first_seen) < 7 * 864e5).length}</b><span>found this week</span></div></section>
<div class="grid"><div>
<section class="panel"><h2>Open ${esc(r.area.name.toLowerCase())} internships in ${esc(r.st.name)}</h2><p class="note">Newest first · apply links go to each company's own job board · updated ${esc(now)}</p>
${shown.length ? shown.map((x) => roleHtml(x, r.st.code)).join("") : `<p class="empty">Nothing open right now. New postings show up here within hours of the company posting them.</p>`}
${n > shown.length ? `<a class="more" href="${jobsLink(r.area, r.st)}">See all ${n} on the Jobs page →</a>` : `<a class="more" href="${jobsLink(r.area, r.st)}">Save, track and filter them on Jobs →</a>`}</section>
</div><aside>${companiesHtml(cos, "in " + r.st.name)}
${otherStates.length ? `<section class="panel"><h2>${esc(r.area.name)} in other states</h2><div class="chips">${otherStates.map((s) => `<a href="${urlFor(r.area, s)}">${esc(s.name)}<small>${g[s.code]}</small></a>`).join("")}</div><a class="more" href="${urlFor(r.area)}">Every state →</a></section>` : ""}
${otherAreas.length ? `<section class="panel"><h2>Other majors in ${esc(r.st.name)}</h2><div class="chips">${otherAreas.map((a) => `<a href="${urlFor(a, r.st)}">${esc(a.name)}</a>`).join("")}</div></section>` : ""}
</aside></div>`;
  return { status: 200, html: shell({ site, noindex: n < MIN_INDEX, title: `${r.area.name} internships in ${r.st.name}${n ? ` (${n} open)` : ""} | Beat the Pile`,
    desc: n ? `${n} open ${r.area.long.toLowerCase()} internships in ${r.st.name} at ${all} compan${all === 1 ? "y" : "ies"}${cos[0] ? ` including ${cos.slice(0, 3).map((c) => c.name).join(", ")}` : ""}. Straight from each company's own job board, updated ${now}.`
      : `${r.area.long} internships in ${r.st.name}: none open right now. New postings show up within hours.`,
    canonical: urlFor(r.area, r.st), crumbs: [["Beat the Pile", "/"], ["Internships", "/internships"], [r.area.name, urlFor(r.area)], [r.st.name, urlFor(r.area, r.st)]],
    h1: `${r.area.name} internships in ${r.st.name}`,
    lead: n ? `${n} open ${esc(r.area.long.toLowerCase())} internship${n === 1 ? "" : "s"} in ${esc(r.st.name)} at ${all} compan${all === 1 ? "y" : "ies"}, pulled straight from each company's own job board. No reposts, no recruiters.` : `No open ${esc(r.area.long.toLowerCase())} internships in ${esc(r.st.name)} right now. New postings show up here within hours.`,
    acts: `<a class="b go" href="${jobsLink(r.area, r.st)}">Search and save them</a><a class="b gh" href="/fair/">Career fairs</a>`, body }) };
}
