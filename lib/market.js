// lib/market.js: "Your market" (Dec 4 2026, owner: "build the your market feature and be ambitious").
// How many companies are hiring YOUR major near YOU right now, from live listings only. Pure functions (no database):
// api/listings.js ?market=1 feeds them the near rows, the per-company counts (rpc listing_groups), radar/radar.json
// and pay/jobs.json. Every number on /market/ comes from here; nothing is estimated except the Radar dates, which are
// labeled as estimates on the page. Tests: tests/market-test.mjs.
import { FIELD_LABELS, FIELD_LIST, fieldOf } from "./fields.js";

const DAY = 86400000;
export const KINDS = ["intern", "fulltime", "hourly", "shadow"];
/** Ring sizes drawn on the page (only the ones inside the radius we read). */
export const RINGS = [10, 25, 50, 100, 150, 200, 300];

// Internships that say outright they take first- and second-year students. Most internships don't say either way,
// so the page shows these as "say it outright", never as "the only ones open to you".
export const EARLY_YEAR = /\b(freshm[ae]n|sophomores?|first[- ]year (student|intern|program)|underclass\w*|early[- ]insights?|explore (intern|program)|discovery (intern|program)|pre[- ]?internship|rising (sophomores?|juniors?)|1st[- ]year)\b/i;
export const isEarlyYear = (title = "") => EARLY_YEAR.test(title);

export const areasOf = (field) => String(field || "").split(",").map((x) => x.trim()).filter((x) => FIELD_LABELS[x]);
export const areaLabels = (areas) => areas.map((k) => ({ key: k, label: FIELD_LABELS[k] }));

const companyName = (s) => String(s || "").trim();
const quantile = (xs, q) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return Math.round((s[lo] + (s[hi] - s[lo]) * (i - lo)) * 100) / 100; };

/**
 * rows: near listings with .mi (distance to the closest place), .kind, .company_id, .company, .title, .first_seen.
 * mi: the student's radius. Returns the headline counts inside mi, ring counts for every ring ≤ readMi, the top
 * companies, the newest roles, and the internships that name first- or second-year students.
 */
export function summarizeNear(rows, { mi = 50, readMi = mi, now = Date.now() } = {}) {
  const inside = rows.filter((r) => r.mi <= mi);
  const by = { intern: 0, fulltime: 0, hourly: 0, shadow: 0 };
  const cos = new Map();
  let new7 = 0, prev7 = 0;
  for (const r of inside) {
    const k = KINDS.includes(r.kind) ? r.kind : "intern";
    by[k]++;
    const t = Date.parse(r.first_seen || "");
    if (t > now - 7 * DAY) new7++; else if (t > now - 14 * DAY) prev7++;
    let c = cos.get(r.company_id);
    if (!c) cos.set(r.company_id, (c = { id: r.company_id, company: companyName(r.company), n: 0, intern: 0, fulltime: 0, hourly: 0, shadow: 0, mi: r.mi, new7: 0, roles: [] }));
    c.n++; c[k]++; c.mi = Math.min(c.mi, r.mi); if (t > now - 7 * DAY) c.new7++;
    if (c.roles.length < 3 && !c.roles.includes(r.title)) c.roles.push(r.title);
  }
  const all = [...cos.values()];
  // most career roles (internships + entry-level) first: those are what a student is choosing between
  const top = all.sort((a, b) => (b.intern + b.fulltime) - (a.intern + a.fulltime) || b.n - a.n || a.mi - b.mi).slice(0, 12);
  const rings = RINGS.filter((x) => x <= readMi).map((x) => {
    const set = new Set(); let jobs = 0, career = 0;
    for (const r of rows) if (r.mi <= x) { set.add(r.company_id); jobs++; if (r.kind === "intern" || r.kind === "fulltime") career++; }
    return { mi: x, companies: set.size, jobs, career };
  });
  const early = inside.filter((r) => (r.kind || "intern") === "intern" && isEarlyYear(r.title))
    .sort((a, b) => a.mi - b.mi).slice(0, 12).map(pick);
  const fresh = inside.filter((r) => r.kind === "intern" || r.kind === "fulltime")
    .sort((a, b) => String(b.first_seen).localeCompare(String(a.first_seen))).slice(0, 8).map(pick);
  return { companies: cos.size, jobs: inside.length, ...by, new7, prev7, rings, top, early, earlyN: inside.filter((r) => (r.kind || "intern") === "intern" && isEarlyYear(r.title)).length, fresh };
}
const pick = (r) => ({ id: r.id, title: r.title, company: companyName(r.company), company_id: r.company_id, kind: r.kind || "intern", mi: r.mi, url: r.url, first_seen: r.first_seen, location: r.at || r.location });

/**
 * groups: rpc listing_groups rows {company_id, field, kind, n}. The whole country, for the student's areas,
 * plus where the student's areas rank among every area by open internships.
 */
export function nationalOf(groups, areas) {
  const want = new Set(areas);
  const cos = new Set(), by = { intern: 0, fulltime: 0, hourly: 0, shadow: 0 }, perArea = {};
  for (const g of groups) {
    const f = g.field || "other", k = KINDS.includes(g.kind) ? g.kind : "intern";
    if (k === "intern") perArea[f] = (perArea[f] || 0) + (g.n || 0);
    if (!want.has(f)) continue;
    by[k] += g.n || 0; cos.add(g.company_id);
  }
  const seen = new Set();
  const bars = FIELD_LIST.filter(([k]) => k !== "other" && k !== "retail" && k !== "hospitality" && !seen.has(k) && seen.add(k))
    .map(([key, label]) => ({ key, label, intern: perArea[key] || 0, mine: want.has(key) }))
    .sort((a, b) => b.intern - a.intern);
  const mineBars = bars.filter((b) => b.mine);
  const best = mineBars[0] || null;
  return { companies: cos.size, ...by, bars, rank: best ? bars.indexOf(best) + 1 : null, of: bars.length, rankArea: best?.label || null };
}

/**
 * Companies the Opening Radar expects to open internships in the next `days` days (estimates, labeled on the page),
 * whose past internship titles fall in the student's areas. Companies that already opened this season are counted.
 */
export function radarSoon(companies, areas, { now = Date.now(), days = 75, max = 10 } = {}) {
  const want = new Set(areas);
  const fits = (c) => (c.roles || []).some((t) => want.has(fieldOf(t)));
  const soon = [], opened = [];
  for (const c of companies || []) {
    if (!fits(c)) continue;
    if (c.opened) { opened.push(c); continue; }
    const t = Date.parse(c.typical || "");
    if (!(t >= now - 7 * DAY && t <= now + days * DAY)) continue;
    soon.push({ id: c.id, name: companyName(c.name), typical: c.typical, confidence: c.confidence || "low", seasons: c.seasons || 1 });
  }
  soon.sort((a, b) => a.typical.localeCompare(b.typical) || (b.seasons - a.seasons));
  return { soon: soon.slice(0, max), soonN: soon.length, openedN: opened.length };
}

/** Pay EMPLOYERS POSTED for the internships near you (pay/jobs.json), per hour. Null under 5 postings: too few to say. */
export function payNear(rows, payJobs) {
  if (!payJobs) return null;
  const xs = [];
  for (const r of rows) {
    if ((r.kind || "intern") !== "intern") continue;
    const cut = String(r.id).indexOf(":"); if (cut < 1) continue;
    const p = payJobs[r.company_id]?.[String(r.id).slice(cut + 1)]; if (!p) continue;
    const [lo, hi, u] = p, mid = (lo + hi) / 2;
    const hr = u === "h" ? mid : u === "y" ? mid / 2080 : u === "m" ? mid / 173 : u === "w" ? mid / 40 : null;
    if (hr && hr >= 7.25 && hr <= 150) xs.push(hr);
  }
  if (xs.length < 5) return { n: xs.length };
  return { n: xs.length, p25: quantile(xs, 0.25), med: quantile(xs, 0.5), p75: quantile(xs, 0.75) };
}

/** Internships anywhere in the US that name first/second-year students: count + one per company (newest first). */
export function earlyNational(rows) {
  const ok = (rows || []).filter((r) => isEarlyYear(r.title));
  const seen = new Set(), list = [];
  for (const r of ok) { if (seen.has(r.company_id)) continue; seen.add(r.company_id); list.push(pick(r)); if (list.length === 10) break; }
  return { n: ok.length, companies: new Set(ok.map((r) => r.company_id)).size, list };
}

/** One short line for the share button, real numbers only. */
export function shareLine({ label, place, mi, near }) {
  if (!near || !near.companies) return `Checking who's hiring ${label} near ${place} on Beat the Pile`;
  const career = near.intern + near.fulltime;
  return `${near.companies} ${near.companies === 1 ? "company is" : "companies are"} hiring ${label} within ${mi} mi of ${place} right now` +
    (career ? ` (${career} internships and entry-level jobs)` : "") + ". Found on Beat the Pile";
}
