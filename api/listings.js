// /api/listings.js — what the site shows. Only listings that are still on the company's
// board AND whose link passed (or hasn't failed) the link check.
//   GET /api/listings                            → engineering listings (match = me/general), all US
//   GET /api/listings?state=VA,PA                → listings covering VA or PA (multi-site postings included)
//   GET /api/listings?state=VA&match=me          → strict ME titles only
//   GET /api/listings?companies=x-abbott,boeing  → only these companies (career-fair lists)
//   GET /api/listings?field=all | field=finance  → every major / one field (see lib/fields.js)
//   GET /api/listings?near=24060&mi=50          → within 50 miles of a ZIP (or near=Blacksburg, VA), nearest first, with .mi
//   GET /api/listings?limit=200&offset=400       → one page (default: everything, up to 20,000)
//   GET /api/listings?ids=a:1,b:2                → these exact listings INCLUDING closed ones (your saved/applied history)
//   GET /api/listings?kind=intern (default) | fulltime | hourly | shadow | all  → internships, early-career full-time, part-time & hourly, shadowing & volunteer (Nov 15), or everything.
//       Told apart by the stored, indexed listings.kind column (set by fetchCompany; Nov 13), each row carries kind.
//   GET /api/listings?summary=1                  → just counts + last update time (homepage/demo stats; tiny + cached)
//   GET /api/listings?names=1                    → just the companies with an open internship right now (any major; Radar)
//   GET /c/<id>        (→ ?page=<id>)            → the company's page as HTML (server-built so search engines can read it)
//   GET /sitemap.xml   (→ ?sitemap=1)            → main pages + every company hiring now
// Bad parameters → 400 with what's wrong. A database problem → 503 (never an empty list that looks like "no jobs").
import { CAT, categoryGroup } from "../lib/categories.js";
import { db } from "../lib/db.js";
import { FIELDS, kindOf } from "../lib/fields.js";
import { COMPANIES } from "../lib/companies.js";
import { companyPage, radarFor, sitemap } from "../lib/companypage.js";
import * as seo from "../lib/seopages.js";
import { resolvePlace, geocodeOne, miles, siteNear } from "../lib/geocode.js";
import { geoAlbersUsa } from "d3-geo";
// Same projection as map/us.json (scripts/build-map.mjs): d3 Albers USA, scale 1300, 975×610.
const PROJ = geoAlbersUsa().scale(1300).translate([487.5, 305]);
export const project = (lat, lng) => { const xy = PROJ([lng, lat]); return xy ? [Math.round(xy[0] * 10) / 10, Math.round(xy[1] * 10) / 10] : null; };
import { zipToState } from "../lib/geo.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { areasOf, areaLabels, summarizeNear, nationalOf, radarSoon, payNear, shareLine, earlyNational, RINGS } from "../lib/market.js";

const FIELD_KEYS = new Set([...FIELDS.map(([k]) => k), "other"]);
const STATES = new Set("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR".split(" "));
const LIVE = "closed_at=is.null&or=(link_ok.is.null,link_ok.eq.true)";
const COLS = "id,company_id,company,title,location,state,url,match,field,posted_on,first_seen,link_checked_at,kind,geo_kind";   // Nov 13: + geo_kind (Remote label)

export function parse(q) {
  const errs = [];
  const raw = (k) => (q[k] == null ? "" : String(q[k]));
  const states = raw("state").toUpperCase().split(",").map((x) => x.trim()).filter(Boolean);
  if (states.some((s) => s !== "ALL" && !STATES.has(s))) errs.push("state must be 2-letter US state codes, e.g. state=VA,PA");
  const match = raw("match");
  if (match && match !== "me") errs.push("match can only be 'me'");
  const field = raw("field").toLowerCase();
  // Nov 19: several areas at once ("people_hr,education_social,science_health" = Psychology), up to 6
  if (field && field !== "all" && (field.split(",").length > 6 || !field.split(",").every((f) => FIELD_KEYS.has(f)))) errs.push(`unknown field '${field.slice(0, 30)}'`);
  const companies = raw("companies").split(",").map((x) => x.trim()).filter(Boolean);
  if (companies.some((c) => !/^[a-z0-9-]{2,80}$/.test(c)) || companies.length > 400) errs.push("companies must be up to 400 company ids");
  const ids = raw("ids").split(",").map((x) => x.trim()).filter(Boolean);
  if (ids.length > 200 || ids.some((x) => !/^[a-z0-9-]+:[^,()]{1,200}$/.test(x))) errs.push("ids must be up to 200 listing ids");
  const limit = raw("limit") ? Number(raw("limit")) : null, offset = raw("offset") ? Number(raw("offset")) : 0;
  if (limit != null && !(Number.isInteger(limit) && limit >= 1 && limit <= 1000)) errs.push("limit must be 1–1000");
  if (!(Number.isInteger(offset) && offset >= 0 && offset <= 250000)) errs.push("offset must be 0–250000");   // Nov 14: 60k → 250k (we passed 60k jobs)
  // Nov 20: several places at once, split by "|" ("Blacksburg, VA|24060|Austin, TX"), up to 5
  const nearList = raw("near").split("|").map((x) => x.trim().slice(0, 60)).filter(Boolean);
  const near = [...new Set(nearList)].join("|");
  if (nearList.length > 5) errs.push("near takes up to 5 places");
  if (near && !nearList.every((x) => /^[A-Za-z0-9 .,'-]+$/.test(x))) errs.push("near must be a 5-digit ZIP or 'City, ST'");
  const mi = raw("mi") ? Number(raw("mi")) : 50;
  if (!(Number.isInteger(mi) && mi >= 5 && mi <= 300)) errs.push("mi must be 5–300");
  // Nov 13: server-side word search for big scopes (every major + every job type nationwide is too many rows to send)
  const words = raw("q").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length >= 2).slice(0, 6).map((w) => w.slice(0, 24));
  const kind = raw("kind").toLowerCase() || "intern";
  if (!["intern", "fulltime", "hourly", "shadow", "career", "all"].includes(kind)) errs.push("kind must be intern, fulltime, hourly, shadow, career or all");
  const cat = CAT[raw("cat")] ? raw("cat") : null;   // Nov 14: job category (lib/categories.js)
  // Nov 17: keyset cursor "<first_seen>~<id>" (meta.next of the previous page). Deep OFFSETs re-read every row before
  // them (offset 60,000 = 1.6 s on its own) and timed out under load; a cursor page costs the same at any depth.
  const afterRaw = raw("after"), cut = afterRaw.indexOf("~");
  const after = afterRaw ? { ts: afterRaw.slice(0, cut), id: afterRaw.slice(cut + 1) } : null;
  if (after && (cut < 1 || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?(Z|[+-]\d\d:\d\d)$/.test(after.ts) || !/^[a-z0-9-]+:[^"\\]{1,300}$/.test(after.id))) errs.push("after must be the meta.next value of the previous page");
  if (after && offset) errs.push("use after or offset, not both");
  return { errs, kind, words, cat, near: near || null, mi, states: states.filter((s) => s !== "ALL"), match: match || null, field, companies, ids, limit, offset, after, summary: raw("summary") === "1", names: raw("names") === "1" };
}

/** Homepage map: every open job (internships + early-career full-time with ?kind=all) with a real city, as dots on the
 *  US map (grouped into 6-px cells so nearby postings share one dot). A posting open in several cities is a dot in each
 *  (Nov 9). `placed` counts postings, not dots. Nothing is placed that the geocoder couldn't place (lib/geocode.js). */
async function dots(p, res) {
  // Nov 14: keyset paging by id (the old offset reader stopped at 50,000 rows, so the map said "50,000" while 76k+ were live)
  const rows = []; let last = "";
  for (let i = 0; i < 300; i++) {
    const page = await db.selectAsAdmin(`listings?select=id,geo_lat,geo_lng,geo_pts&${LIVE}${majorFilter(p)}&geo_lat=not.is.null${last ? `&id=gt.${encodeURIComponent(last)}` : ""}&order=id.asc&limit=1000`);
    rows.push(...page); if (page.length < 1000) break; last = page[page.length - 1].id;
  }
  const cells = new Map(); let placed = 0;
  for (const r of rows) {
    const pts = Array.isArray(r.geo_pts) && r.geo_pts.length ? r.geo_pts.slice(0, 25) : [[r.geo_lat, r.geo_lng]];
    let any = false;
    for (const pt of pts) {
      const xy = Array.isArray(pt) ? project(pt[0], pt[1]) : null; if (!xy) continue;
      any = true;
      const k = `${Math.round(xy[0] / 6)},${Math.round(xy[1] / 6)}`;
      const c = cells.get(k); if (c) { c[0] += xy[0]; c[1] += xy[1]; c[2]++; c[3] += pt[0]; c[4] += pt[1]; } else cells.set(k, [xy[0], xy[1], 1, pt[0], pt[1]]);
    }
    if (any) placed++;
  }
  // [x, y, jobs, lat, lng]: lat/lng (Nov 15) let the homepage map open the jobs at a dot (?near=lat,lng)
  const out = [...cells.values()].map(([x, y, n, la, ln]) => [Math.round((x / n) * 10) / 10, Math.round((y / n) * 10) / 10, n, Math.round((la / n) * 1e3) / 1e3, Math.round((ln / n) * 1e3) / 1e3]).sort((a, b) => a[2] - b[2]);
  const total = await db.count(`listings?${LIVE}${majorFilter(p)}`);
  res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");
  return res.status(200).json({ w: 975, h: 610, dots: out, placed, spots: out.reduce((n, d) => n + d[2], 0), total });
}

/** Same major filters as the main list (field / strict ME / companies), as a PostgREST query string tail. */
// internships = every title that isn't a real early-career full-time title (keeps board-flagged interns);
// full-time = early-career title and not an internship. One regex, plain filters (no or()/and() quoting).
// Nov 13: a stored column (set by fetchCompany at sync, indexed). The old title regex grew past 4,000 characters and
// timed out every field=all load (homepage + /jobs answered 503).
const KIND_ON = { intern: "&kind=eq.intern", fulltime: "&kind=eq.fulltime", hourly: "&kind=eq.hourly", shadow: "&kind=eq.shadow", career: "&kind=in.(intern,fulltime)", all: "" };   // Nov 13: + hourly (part-time & hourly), career = no hourly
// Safety net: if the database ever rejects the pattern, this instance stops filtering by kind (rows still carry kind)
// instead of failing every /jobs load. Logged as [listings] kind filter off.
let kindOk = true;
const KIND_Q = new Proxy(KIND_ON, { get: (t, k) => (kindOk ? t[k] : "") });
const kindFor = (title) => { const k = kindOf(title); return k === "fulltime" || k === "hourly" || k === "shadow" ? k : "intern"; };
const withKind = (rows) => rows.map((l) => ({ ...l, kind: l.kind || kindFor(l.title) }));   // board-flagged interns (BambooHR) stay "intern"
/** Every word must appear in the title, company or place: or() groups for a PostgREST and=(…) */
// Nov 14: ?cat= (lib/categories.js) adds one more group: or(field.in.(…),title.ilike.*word*,…)
const wordGroups = (p) => [...(p.words || []).map((w) => `or(title.ilike.*${w}*,company.ilike.*${w}*,location.ilike.*${w}*)`), ...(p.cat ? [categoryGroup(p.cat)] : [])];
const hasGroups = (p) => !!(p.words?.length || p.cat);
// Nov 17 keyset paging: rows after (first_seen, id) in "first_seen desc, id asc" order
const cursorOf = (r) => (r ? { ts: r.first_seen, id: r.id } : null);
const cursorText = (r) => (r?.first_seen && r?.id ? `${r.first_seen}~${r.id}` : null);
const afterGroup = ({ ts, id }) => { const t = encodeURIComponent(ts), i = encodeURIComponent(`"${String(id).replace(/["\\]/g, "")}"`);
  return `first_seen.lte.${t},or(first_seen.lt.${t},and(first_seen.eq.${t},id.gt.${i}))`; };   // the plain lte lets Postgres start the index scan right there
function majorFilter(p) {
  let q = KIND_Q[p.kind || "intern"];
  if (p.match) q += `&match=eq.${p.match}`;
  else if (!p.field) q += "&match=not.is.null";
  if (p.field && p.field !== "all") q += p.field.includes(",") ? `&field=in.(${p.field})` : `&field=eq.${p.field}`;
  if (p.companies.length) q += `&company_id=in.(${p.companies.join(",")})`;
  if (hasGroups(p) && !p.near && !p.states.length) q += `&and=(${wordGroups(p).join(",")})`;   // near / states: merged into their own and=(…)
  return q;
}
/** "Within N miles of a ZIP / city": nearest first, each listing with its distance (city center to city center).
 *  Only listings whose location names a real US city are on the map; remote and "4 Locations" postings are counted
 *  separately so the page can say so instead of quietly hiding or guessing them. */
/** Typed places ("Blacksburg, VA|24060") → points. {places} or {status, body} to answer with. */
function resolvePlaces(p) {
  // Nov 13: forgiving — typos ("washingdon dc"), missing commas, misspelled states, bare big-city names (lib/geocode.js resolvePlace)
  // Nov 20: up to 5 places ("near=A|B"); a job counts when it's within mi of ANY of them, and says which one is closest.
  const places = [];
  for (const typed of p.near.split("|")) {
    const R = resolvePlace(typed);
    if (R?.choices?.length) return { status: 400, cache: "s-maxage=86400", body: { error: R.fixed ? "Did you mean one of these?" : `There's more than one ${R.choices[0].split(",")[0]}. Which state?`, choices: R.choices.slice(0, 30), place: typed } };
    if (!R?.pt) return { status: 400, cache: "no-store", body: { error: `We couldn't find ${p.near.includes("|") ? `“${typed}”` : "that place"}. Try a city and state (Blacksburg, VA) or a 5-digit ZIP code.`, place: typed } };
    const q = /^\d{5}$/.test(typed) ? typed : R.q;
    const st = /^\d{5}$/.test(q) ? zipToState(q) : geocodeOne(q)?.state || null;
    places.push({ q, typed, fixedTo: R.fixed ? R.q : null, others: R.others || [], center: R.pt, state: st });
  }
  return { places };
}
/** Every live listing (p's major/kind/word filters) within mi of ANY place, each with .mi (+ .from with 2+ places, .at for multi-site). */
async function nearHits(p, places, mi = p.mi, cols = COLS) {
  const multi = places.length > 1;
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  const boxes = places.map(({ center }) => { const dLat = mi / 69, dLng = mi / (69 * Math.cos((center[0] * Math.PI) / 180));
    return `and(geo_lat.gte.${r4(center[0] - dLat)},geo_lat.lte.${r4(center[0] + dLat)},geo_lng.gte.${r4(center[1] - dLng)},geo_lng.lte.${r4(center[1] + dLng)})`; });
  const q = `listings?select=${cols},geo_pts&${LIVE}${majorFilter(p)}&and=(or(${boxes.join(",")},geo_n.gt.1)${hasGroups(p) ? "," + wordGroups(p).join(",") : ""})&order=first_seen.desc,id.asc`;
  const cand = [];
  for (let off = 0; off < 20000; off += 1000) { const page = await db.select(`${q}&limit=1000&offset=${off}`); cand.push(...page); if (page.length < 1000) break; }
  const hits = [];
  for (const l of cand) {
    let d = Infinity, from = null, near = null;
    for (const pl of places) for (const pt of l.geo_pts || []) { const m = miles(pl.center, pt); if (m < d) { d = m; from = pl.q; near = pt; } }
    if (d <= mi) {
      const { geo_pts, ...rest } = l;
      // Nov 29: a posting open in several places says which one the distance is to (`at`); the card shows that place,
      // not the first one ("Peraton · Herndon, VA · 2 mi" near Blacksburg was its Blacksburg-area site)
      const at = (geo_pts || []).length > 1 ? siteNear(l.location, near) : null;
      hits.push({ ...rest, mi: Math.round(d), ...(multi ? { from } : {}), ...(at ? { at } : {}) });
    }
  }
  return hits;
}
async function nearby(p, res) {
  const R = resolvePlaces(p);
  if (!R.places) { res.setHeader("Cache-Control", R.cache); return res.status(R.status).json(R.body); }
  const places = R.places;
  const hits = await nearHits(p, places);
  hits.sort((a, b) => a.mi - b.mi || (a.first_seen < b.first_seen ? 1 : -1));
  const states = [...new Set(places.map((x) => x.state).filter(Boolean))];
  const [remote, unplaced, lastRun] = await Promise.all([
    db.count(`listings?${LIVE}${majorFilter(p)}&geo_kind=eq.remote`),
    states.length ? db.count(`listings?${LIVE}${majorFilter(p)}&geo_kind=in.(multi,state)&or=(${states.map((s) => `state.ilike.*${s}*`).join(",")})`) : 0,
    db.select("feed_runs?select=ran_at&order=ran_at.desc&limit=1"),
  ]);
  const page = p.limit != null ? hits.slice(p.offset, p.offset + p.limit) : hits;
  const one = (x) => ({ q: x.q, typed: x.typed, fixedTo: x.fixedTo, others: x.others.slice(0, 12), mi: p.mi, lat: x.center[0], lng: x.center[1], state: x.state, xy: project(x.center[0], x.center[1]) });
  res.setHeader("Cache-Control", "s-maxage=1800, stale-while-revalidate=86400");
  return res.status(200).json({ listings: withKind(page), meta: { count: hits.length, kind: p.kind, lastSync: lastRun?.[0]?.ran_at || null,
    near: one(places[0]), places: places.map(one), states, remote, unplacedInState: unplaced,
    ...(p.limit != null ? { limit: p.limit, offset: p.offset, more: p.offset + p.limit < hits.length } : {}) } });
}

/** A repo json file (Vercel: includeFiles in vercel.json; local/tests: next to lib/), read once per instance for 10 min. */
const HERE = path.dirname(fileURLToPath(import.meta.url));   // not URL.pathname: "/C:/…" on Windows
const fileMemo = {};
function repoJson(rel) {
  const m = fileMemo[rel]; if (m && Date.now() - m.at < 600000) return m.data;
  let data = null;
  for (const f of [path.join(process.cwd(), rel), path.join(HERE, "..", rel)]) { try { if (fs.existsSync(f)) { data = JSON.parse(fs.readFileSync(f, "utf8")); break; } } catch {} }
  fileMemo[rel] = { at: Date.now(), data };
  return data;
}

/** Dec 4: "Your market" (/market/). GET ?market=1&field=civil&near=Blacksburg, VA&mi=50 → how many companies are hiring
 *  this major near this place right now (every job type, split by type), rings out to the farthest ring we read, top
 *  companies, newest roles, internships that name first/second-year students, posted pay, the whole country for the same
 *  areas, where the areas rank, and Radar estimates. Live listings only (lib/market.js). */
async function market(p, res) {
  const areas = areasOf(p.field);
  if (!areas.length) return res.status(400).json({ error: "Pick a major first" });
  if (!p.near) return res.status(400).json({ error: "Pick a place: a city and state or a ZIP code" });
  const R = resolvePlaces(p);
  if (!R.places) { res.setHeader("Cache-Control", R.cache); return res.status(R.status).json(R.body); }
  const places = R.places;
  const readMi = Math.min(300, Math.max(p.mi, 100));
  const P = { ...p, kind: "all", field: areas.join(","), words: [], cat: null };
  // Internships anywhere in the US that name first/second-year students (title words; lib/market.js EARLY_YEAR re-checks)
  const EARLY_Q = ["freshm", "sophomore", "first-year", "first year", "1st year", "underclass", "early insight", "explore intern", "explore program", "discovery program", "pre-intern", "rising junior"];
  const earlyQ = `listings?select=id,company_id,company,title,location,url,kind,first_seen&${LIVE}&kind=eq.intern&field=in.(${areas.join(",")})&or=(${EARLY_Q.map((w) => `title.ilike.*${w.replace(/ /g, "%20")}*`).join(",")})&order=first_seen.desc&limit=200`;
  const [rows, groups, lastRun, earlyUs] = await Promise.all([
    nearHits(P, places, readMi, "id,company_id,company,title,location,url,kind,first_seen,field"),
    scanAll(),
    db.select("feed_runs?select=ran_at&order=ran_at.desc&limit=1"),
    db.select(earlyQ).catch(() => null),
  ]);
  const near = summarizeNear(rows, { mi: p.mi, readMi });
  const radar = radarSoon(repoJson("radar/radar.json")?.companies, areas);
  const pay = payNear(rows.filter((r) => r.mi <= p.mi), repoJson("pay/jobs.json")?.j);
  const payUs = (repoJson("pay/stats.json")?.byField || []).filter((b) => areas.includes(b.key) && b.n >= 5);
  const label = areaLabels(areas).map((a) => a.label).join(" + ");
  const place = places.map((x) => x.q).join(" + ");
  res.setHeader("Cache-Control", "s-maxage=1800, stale-while-revalidate=86400");
  return res.status(200).json({
    areas: areaLabels(areas), place, places: places.map((x) => ({ q: x.q, typed: x.typed, fixedTo: x.fixedTo, state: x.state })),
    mi: p.mi, readMi, rings: RINGS.filter((x) => x <= readMi),
    near, national: { ...nationalOf(groups, areas), early: earlyUs ? earlyNational(earlyUs) : null }, radar, pay, payUs,
    share: shareLine({ label, place, mi: p.mi, near }),
    lastSync: lastRun?.[0]?.ran_at || null, at: new Date().toISOString(),
  });
}

/** One pass over every open internship: company_id → {company, n}, plus counts per field (major). */
// Nov 13: one plain scan of every live listing (keyset paging by id, NO regex in Postgres), kind worked out here in JS.
// Counting with the kind regex in Postgres got too slow once entry-level jobs came in (a single count took 5–8 s and timed
// out, so /api/listings?summary=1 answered 503). One scan per warm function, reused for 2 minutes.
let scanMemo = null;
async function scanAll() {
  if (scanMemo && Date.now() - scanMemo.at < 120000) return scanMemo.rows;
  // Nov 16 (Supabase egress over the free 5.5 GB): Postgres counts the groups itself (rpc listing_groups, ~1 MB) instead of
  // sending every open listing (~15 MB) on each cold cache. Each row = one company × field × match × kind, with n listings.
  // Nov 22: the count once timed out at 2 AM while the bots were writing (live-check #226: summary 503). One retry after a
  // short pause, then the last good counts (even if older than 2 min) rather than an error.
  let raw;
  try { raw = await db.rpc("listing_groups"); }
  catch (e) { await new Promise((r) => setTimeout(r, 1500));
    try { raw = await db.rpc("listing_groups"); } catch (e2) { if (scanMemo) return scanMemo.rows; throw e2; } }
  const rows = (raw || []).map(([company_id, company, field, match, kind, n]) => ({ company_id, company, field, match, kind: kind || "intern", n: n || 0 }));
  scanMemo = { at: Date.now(), rows };
  return rows;
}
async function liveScan() {
  const seen = new Map(), byField = {};
  for (const r of await scanAll()) {
    if (r.kind !== "intern") continue;
    const e = seen.get(r.company_id); if (e) e.n += r.n; else seen.set(r.company_id, { company: r.company, n: r.n });
    const f = r.field || "other"; byField[f] = (byField[f] || 0) + r.n;
  }
  return { seen, byField };
}
/** company_id → name for every company with an open internship right now (any major). */
async function hiringCompanies() {
  const { seen } = await liveScan();
  return new Map([...seen].map(([id, v]) => [id, v.company]));
}

async function liveSummary() {
      const scan = await liveScan();
      const hiringNow = scan ? scan.seen.size : null;
      const top = scan ? [...scan.seen].sort((a, b) => b[1].n - a[1].n).slice(0, 8).map(([id, v]) => ({ id, company: v.company, n: v.n })) : [];
      // the headline numbers stay internships; full-time / entry-level is counted on its own (all from the one scan above)
      const rows = await scanAll();
      let engineering = 0, me = 0, allMajors = 0, fulltime = 0, hourly = 0, shadow = 0;
      for (const r of rows) { const n = r.n; if (r.kind === "fulltime") { fulltime += n; continue; } if (r.kind === "hourly") { hourly += n; continue; } if (r.kind === "shadow") { shadow += n; continue; } allMajors += n; if (r.match) engineering += n; if (r.match === "me") me += n; }
      const [companies, lastRun] = await Promise.all([
        db.count("company_candidates?status=eq.live"),
        db.select("feed_runs?select=ran_at&order=ran_at.desc&limit=1"),
      ]);
      // companies = boards the robot proved + the hand-checked starter list
      const out = { engineering, me, allMajors, fulltime, hourly, shadow, hiringNow, top, byField: scan?.byField || null, companies: companies + COMPANIES.length, lastSync: lastRun?.[0]?.ran_at || null, at: new Date().toISOString() };
      await db.upsert("summary_cache", [{ id: "summary", data: out, at: out.at }]).catch(() => {});   // best effort: the fallback copy
      return out;
}

const plain = (res, code, title, msg) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.status(code).send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title} · Beat the Pile</title><link rel="stylesheet" href="/d.css"></head><body style="margin:0;font-family:Geist,system-ui,sans-serif"><script src="/nav.js"></script><main style="max-width:640px;margin:0 auto;padding:56px 20px"><h1 style="font-weight:600;letter-spacing:-.02em">${title}</h1><p style="color:#55627A">${msg}</p><p><a href="/jobs/" style="color:#4A7000;font-weight:600">Browse internships →</a></p></main></body></html>`);
};
/** /c/<id>: one company's page. Unknown company → 404; database trouble → 503 (never a page that pretends nothing is open). */
async function companyHtml(id, res) {
  if (!/^[a-z0-9-]{2,80}$/.test(id)) return plain(res, 404, "Company not found", "That link doesn't match a company we track.");
  let rows;
  try { rows = await deadline(db.select(`listings?select=${COLS}&${LIVE}&company_id=eq.${id}&order=first_seen.desc&limit=1000`)); }
  catch (e) { console.error("[company page]", e?.message); return busy(res, "Couldn't load this company"); }
  const name = rows[0]?.company || "";
  const radar = radarFor(id, name);
  if (!rows.length && !radar) return plain(res, 404, "Company not found", "We don't have open internships or hiring history for this company right now.");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "s-maxage=900, stale-while-revalidate=3600");
  return res.status(200).send(companyPage({ id, rows, radar }));
}

// Dec 7: Google-findable internship pages by major area and state (lib/seopages.js). /internships/<area>/<state> → ?seo=<area>/<state>.
let gridMemo = null, gridLoad = null;
// Dec 8: a crawler opened ~300 of these pages at once; every cold server scanned all open internships at the same time,
// the database slowed, and pages hung until Vercel's 300 s limit (4.7 GB-hours in one hour). Now one scan per server at a
// time (shared promise), kept 6 h, an older grid is served while a new one loads, and pages give up after BUDGET_MS.
const GRID_TTL = 6 * 3600 * 1000, BUDGET_MS = 9000;
function internGrid() {   // every open internship's field + state, counted (≈16 small requests)
  const fresh = gridMemo && Date.now() - gridMemo.at < GRID_TTL;
  if (fresh) return Promise.resolve(gridMemo.grid);
  if (!gridLoad) gridLoad = db.selectAll(`listings?select=id,field,state&${LIVE}&kind=eq.intern`)
    .then((rows) => { gridMemo = { at: Date.now(), grid: seo.countGrid(rows) }; return gridMemo.grid; })
    .finally(() => { gridLoad = null; });
  return gridMemo ? Promise.resolve(gridMemo.grid) : gridLoad;   // stale is fine for link counts; the scan refreshes it
}
const deadline = (p, ms = BUDGET_MS) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("budget")), ms))]);
const busy = (res, title) => { res.setHeader("Retry-After", "120"); res.setHeader("Cache-Control", "no-store");
  return plain(res, 503, title, "We're busy for a moment. That's on our side, not a sign there are none. Try again in a minute."); };
async function seoHtml(path, res) {
  const r = seo.route(path);
  if (!r) return plain(res, 404, "Page not found", "We don't have an internship page at that address. Try the Jobs page.");
  try {
    const grid = await deadline(internGrid());
    let rows = [];
    const base = `listings?select=${COLS}&${LIVE}&kind=eq.intern&order=first_seen.desc,id.asc&limit=1000`;
    if (r.kind === "area") rows = await deadline(db.select(`${base}&field=eq.${r.area.key}`));
    else if (r.kind === "state" || r.kind === "areaState") {
      rows = await deadline(db.select(`${base}${r.area ? `&field=eq.${r.area.key}` : ""}&state=ilike.*${r.st.code}*`));
      rows = rows.filter((x) => seo.statesOf(x).includes(r.st.code));
    }
    const out = seo.render(r, { rows, grid });
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");
    return res.status(out.status).send(out.html);
  } catch (e) { console.error("[seo page]", e?.message); return busy(res, "Couldn't load these internships"); }
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const q0 = req.query || {};
  if (q0.page != null) return companyHtml(String(q0.page).toLowerCase(), res);
  if (q0.seo != null) return seoHtml(String(q0.seo), res);
  // Dec 1: an Apply click on /jobs (keepalive GET from the page). Adds 1 to that day's total for the job's company + type
  // (supabase/apply_clicks.sql, click_add). Totals only, never who; ≤120 per visitor per hour; always answers 204 so Apply never waits.
  if (q0.click != null) {
    res.setHeader("Cache-Control", "no-store");
    const id = String(q0.click);
    if (/^[a-z0-9-]{2,80}:[^,()\s]{1,200}$/.test(id)) {
      try {
        const ip = String(req.headers?.["x-forwarded-for"] || "").split(",")[0].trim() || "?";
        const { rateOk } = await import("../lib/aiusage.js");
        if (await rateOk(`click:${ip}`, 3600, 120)) {
          const r = (await db.select(`listings?select=company_id,kind&id=eq.${encodeURIComponent(id)}&limit=1`))[0];
          if (r && r.company_id) await db.rpc("click_add", { p_company: r.company_id, p_kind: r.kind || "intern" });
        }
      } catch (e) { console.error("[click]", e?.message); }   // not set up yet / busy: never matters to the student
    }
    return res.status(204).end();
  }
  if (q0.logos === "1") {                                  // company id → proven logo (Logo Finder). Small, cached.
    try {
      const rows = await db.selectAllAsAdmin("company_candidates?select=id,domain,logo&status=eq.live&logo=not.is.null&logo=neq.none&domain=not.is.null");
      const out = {};
      for (const r of rows) out[r.id] = r.logo === "fav" ? "fav:" + r.domain : r.logo;
      res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");
      return res.status(200).json(out);
    } catch (e) { console.error("[logos]", e); return res.status(503).json({ error: "Logos unavailable" }); }
  }
  // Nov 26: the back of a swipe card — the job's own description from the employer's board + quick facts (lib/jobabout.js).
  // Cached a day per job at the CDN; a per-IP limit keeps anyone from using us to crawl employers' sites.
  if (q0.about != null) {
    const id = String(q0.about);
    if (!/^[a-z0-9-]{2,80}:[^,()\s]{1,200}$/.test(id)) return res.status(400).json({ error: "Bad job id" });
    try {
      const ip = String(req.headers?.["x-forwarded-for"] || "").split(",")[0].trim() || "?";
      const { rateOk } = await import("../lib/aiusage.js");
      if (!(await rateOk(`about:${ip}`, 600, 120))) return res.status(429).json({ error: "Slow down a little, then try again" });
      const rows = await db.select(`listings?select=id,company_id,company,url,title&id=eq.${encodeURIComponent(id)}&limit=1`);
      if (!rows.length) return res.status(404).json({ ok: false, reason: "This job is no longer on Beat the Pile." });
      const { loadCompanies } = await import("../lib/companies.js");
      const cfg = (await loadCompanies([rows[0].company_id])).find((c) => c.id === rows[0].company_id) || null;   // the list starts with the hand-verified companies
      const { aboutJob } = await import("../lib/jobabout.js");
      const out = await aboutJob({ listing: rows[0], cfg });
      if (out.ok) {   // Nov 28: AI 2-sentence "what they do + what you'd work on" (cached per job; null on any failure → the card uses gist)
        const { aiGist } = await import("../lib/jobabout.js"), { callClaude } = await import("../lib/aiusage.js");
        out.ai = await aiGist({ id, company: rows[0].company || cfg?.company || "", title: rows[0].title, text: out.text }, { db, callClaude });
      }
      res.setHeader("Cache-Control", out.ok ? "s-maxage=86400, stale-while-revalidate=172800" : "s-maxage=3600");
      return res.status(200).json(out);
    } catch (e) { console.error("[about]", e); return res.status(503).json({ ok: false, reason: "Couldn't load the details right now." }); }
  }
  if (q0.sitemap === "1") {
    try {
      const ids = [...(await hiringCompanies()).keys()].filter((id) => /^[a-z0-9-]{2,80}$/.test(id)).sort();
      let extra = [];   // Dec 7: internship pages by major + state with ≥ 3 openings (a failed count still sends the company pages)
      try { extra = seo.sitemapPaths(await deadline(internGrid(), 20000)).map((x) => x.path); } catch (e) { console.error("[sitemap seo]", e?.message); }
      res.setHeader("Content-Type", "application/xml; charset=utf-8"); res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");
      return res.status(200).send(sitemap(ids, undefined, extra));
    } catch (e) { console.error("[sitemap]", e); return res.status(503).send("Sitemap unavailable, try again later"); }
  }
  const p = parse(q0);
  if (p.errs.length) return res.status(400).json({ error: p.errs.join("; ") });

  try {
    if (p.summary) {
      res.setHeader("Cache-Control", "s-maxage=1800, stale-while-revalidate=86400");
      // Nov 27: the live count timed out under bot load (homepage said "Live numbers unavailable"). The last good totals live
      // in summary_cache, so a failed count answers with those (stale:true, short cache) instead of an error.
      try { return res.status(200).json(await liveSummary()); }
      catch (e) {
        console.error("[summary] live count failed, serving the last saved totals", e?.message || e);
        const saved = await db.select("summary_cache?id=eq.summary&select=data,at").catch(() => null);
        if (!saved?.[0]?.data) throw e;
        res.setHeader("Cache-Control", "s-maxage=120, stale-while-revalidate=86400");
        return res.status(200).json({ ...saved[0].data, stale: true });
      }
    }

    if (p.names) {                                            // every company hiring right now, any major — small enough for a phone
      res.setHeader("Cache-Control", "s-maxage=900, stale-while-revalidate=3600");
      const seen = await hiringCompanies();
      const lastRun = await db.select("feed_runs?select=ran_at&order=ran_at.desc&limit=1");
      return res.status(200).json({ companies: [...seen].map(([id, company]) => ({ id, company })), meta: { count: seen.size, lastSync: lastRun?.[0]?.ran_at || null } });
    }

    if (p.ids.length) {                                        // personal history: include closed listings, say which are closed
      res.setHeader("Cache-Control", "no-store");
      const list = p.ids.map((x) => `"${x.replace(/"/g, "")}"`).join(",");
      const rows = await db.select(`listings?select=${COLS},closed_at,link_ok&id=in.(${encodeURIComponent(list)})`);
      return res.status(200).json({ listings: withKind(rows).map((l) => ({ ...l, open: !l.closed_at && l.link_ok !== false })), meta: { count: rows.length } });
    }

    if (q0.market === "1") return await market(p, res);
    if (p.near) return await nearby(p, res);
    if (req.query?.dots === "1") return await dots(p, res);

    res.setHeader("Cache-Control", "s-maxage=1800, stale-while-revalidate=86400");
    let q = `listings?select=${COLS}&${LIVE}${KIND_Q[p.kind]}&order=first_seen.desc,id.asc`;
    // every and=(…) group goes into ONE and=(…) param (states, words/category, cursor)
    const groups = [];
    // state column holds "VA" or "WA,VA,PA" — match any requested state inside it (re-checked exactly below)
    if (p.states.length) groups.push(`or(${[...p.states.map((s) => `state.ilike.*${s}*`), "state.eq.US"].join(",")})`);
    if (hasGroups(p)) groups.push(...wordGroups(p));
    if (p.match) q += `&match=eq.${p.match}`;
    else if (!p.field) q += "&match=not.is.null";                       // engineering view (default)
    if (p.field && p.field !== "all") q += p.field.includes(",") ? `&field=in.(${p.field})` : `&field=eq.${p.field}`;
    if (p.companies.length) q += `&company_id=in.(${p.companies.join(",")})`;
    const pageQ = (after) => { const g = after ? [...groups, afterGroup(after)] : groups; return g.length ? `${q}&and=(${g.join(",")})` : q; };

    let listings = [];
    if (p.limit != null) listings = await db.select(`${pageQ(p.after)}&limit=${p.limit}${p.after ? "" : `&offset=${p.offset}`}`);
    else for (let i = 0, after = null; i < 20; i++) {           // Supabase returns ≤1000 rows per request; keyset, not deep offsets
      const page = await db.select(`${pageQ(after)}&limit=1000`);
      listings.push(...page);
      if (page.length < 1000) break;
      after = cursorOf(page[page.length - 1]);
    }
    const lastRun = await db.select("feed_runs?select=ran_at&order=ran_at.desc&limit=1");
    const rows = p.states.length ? listings.filter((l) => String(l.state).split(",").some((s) => p.states.includes(s))) : listings;
    const more = p.limit != null && listings.length === p.limit;
    return res.status(200).json({ listings: withKind(rows), meta: { count: rows.length, kind: p.kind, lastSync: lastRun?.[0]?.ran_at || null,
      ...(p.limit != null ? { limit: p.limit, offset: p.offset, more, next: more ? cursorText(listings[listings.length - 1]) : null } : {}) } });
  } catch (e) {
    console.error("[listings]", e);
    if (kindOk && /imatch|regular expression|PGRST|400/i.test(String(e?.message || e))) { kindOk = false; console.error("[listings] kind filter off"); return handler(req, res); }
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Couldn't load internships right now, try again in a minute" });
  }
}
