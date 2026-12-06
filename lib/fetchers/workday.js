import { EARLY_QUERIES, EARLY_MAX_PAGES, isEarlyCareer, isInternship, isHourlyRole, isShadowRole } from "../fields.js";
// lib/fetchers/workday.js — Workday career sites via their public JSON endpoint.
// POST https://{host}/wday/cxs/{tenant}/{site}/jobs  (max 20 per page)
//
// Most Workday boards have a built-in "Intern" / "Co-op" job-type filter. We find it and use it,
// which returns ONLY real internships (e.g. Northrop: 28 interns out of 3,700 jobs). Keyword search
// for "intern" is a fallback — it's noisy (matches "International", "Internal", etc.).
import { postJson, get, mapLimit } from "../http.js";
import { extractState, classify } from "../filter.js";

const PAGE = 20;
const MAX_PAGES = 30;
export const FULL_MAX = typeof process !== "undefined" && process.env && process.env.BTP_TURBO ? 2000 : 0;   // Nov 23: read whole boards up to this size (Turbo only)           // 600 internships per company is far more than any board has
const FALLBACK_QUERIES = ["intern", "co-op"];
const MORE_INTERN_QUERIES = ["internship", "co op", "summer"];   // Dec 6: more internship words; a failure here never costs the board

// Most boards live at {tenant}.wdN.myworkdayjobs.com; some use wdN.myworkdaysite.com/recruiting/{tenant}/{site} (apiBase/jobBase set).
const api = (c) => c.apiBase || `https://${c.host}/wday/cxs/${c.tenant}/${c.site}`;
export const jobUrl = (c, externalPath) => (c.jobBase || `https://${c.host}/en-US/${c.site}`) + externalPath;

const INTERN_FACET = /\b(intern|interns|internship|co-?op|student)\b/i;
const NOT_INTERN_FACET = /non-?intern/i;

/** Walk Workday's (sometimes nested) facets and collect every "Intern"/"Co-op" job-type value. Exported for tests. */
export function findInternFacets(facets = []) {
  const applied = {};
  const walk = (node, param) => {
    for (const v of node.values || []) {
      if (v.values) { walk(v, v.facetParameter || param); continue; }
      if (/location/i.test(param)) continue;                        // "...International Airport" etc.
      if (INTERN_FACET.test(v.descriptor || "") && !NOT_INTERN_FACET.test(v.descriptor || "")) {
        (applied[param] = applied[param] || []).push(v.id);
      }
    }
  };
  for (const f of facets) walk(f, f.facetParameter);
  return applied;
}

// Workday rate-limits per server cluster (wd1, wd5, …), not per company: 14 companies at once on the same cluster
// drew HTTP 429s from Vercel (Nov 2026: 55 companies a day). So: at most 10 requests at a time per cluster, and a 429 waits
// and retries (twice, honoring Retry-After up to 4s) instead of failing the whole company.
const PER_CLUSTER = 10, slots = new Map();   // Nov 6: 3 and 6 cut companies/run from ~341 to ~248; 10 still caps a burst
const clusterOf = (cfg) => (String(cfg.apiBase || cfg.host || "").match(/\b(wd\d+)\b/i) || [, "wd"])[1].toLowerCase();
async function withSlot(key, fn) {
  const s = slots.get(key) || { busy: 0, wait: [] }; slots.set(key, s);
  if (s.busy >= PER_CLUSTER) await new Promise((ok) => s.wait.push(ok));
  s.busy++;
  try { return await fn(); } finally { s.busy--; const next = s.wait.shift(); if (next) next(); }
}
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
export const _wdTest = { clusterOf, slots, PER_CLUSTER };

// If a cluster still says 429 after the retries, leave it alone for 90s: the companies on it are skipped this run
// (not counted as failures) and stay first in line for the next one. Hammering a busy cluster only makes it worse.
const COOL_MS = +(typeof process !== "undefined" && process.env?.WD_COOL_MS) || 90e3, cooled = new Map();   // WD_COOL_MS: tests only
// Nov 25 (owner: "cool off Workday"): these clusters refuse our bot servers on the first request (HTML 429 since Nov 15-16).
// Leave them completely alone until PAUSE_UNTIL, then a single probe decides whether to come back (slowly). Every other
// cluster (wd501/503/504…) keeps working as before. Set WD_PAUSE=off to ignore the pause (tests, one-off probes).
// Nov 29 (owner chose "skip them for now"): the Nov 29 probe still got 429 on the very first request after 3.5 days of silence,
// so this is a block on our servers, not a speed limit. No end date now; a monthly scheduled task sends ONE request to decide.
export const PAUSED_CLUSTERS = ["wd1", "wd3", "wd5", "wd12", "wd103", "wd108"], PAUSE_UNTIL = "2099-01-01T00:00:00Z";
export const pauseText = () => PAUSE_UNTIL.startsWith("2099") ? "blocks our servers (paused, re-checked monthly)" : `is on a cool-off until ${PAUSE_UNTIL.slice(0, 10)}`;
export const isPaused = (cfg, now = Date.now()) => !(typeof process !== "undefined" && process.env?.WD_PAUSE === "off") && now < Date.parse(PAUSE_UNTIL) && PAUSED_CLUSTERS.includes(clusterOf(cfg));
function pausedError(cfg) { const e = new Error(`${cfg.id}: Workday ${clusterOf(cfg)} ${pauseText()} (cool-off)`); e.paused = true; return e; }
function busyError(cfg) { const e = new Error(`${cfg.id}: Workday busy (${clusterOf(cfg)}), will retry next run`); e.busy = true; return e; }
_wdTest.cooled = cooled;

async function page(cfg, body) {
  const key = clusterOf(cfg);
  for (let attempt = 0; ; attempt++) {
    if (isPaused(cfg)) throw pausedError(cfg);
    if ((cooled.get(key) || 0) > Date.now()) throw busyError(cfg);
    const res = await withSlot(key, () => postJson(`${api(cfg)}/jobs`, body));
    if (res.status === 429 && attempt >= 2) { cooled.set(key, Date.now() + COOL_MS); throw busyError(cfg); }
    if (res.status === 429 && attempt < 2) {
      const ra = Number(res.headers?.get?.("retry-after")) || 0;
      await sleep(Math.min(4000, ra ? ra * 1000 : 1200 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`${cfg.id}: Workday HTTP ${res.status}`);
    // Nov 14: Workday's weekly maintenance answers 200 with an HTML page; that's "down", never "no jobs"
    if (typeof res.text !== "function") return res.json();
    const raw = await res.text();
    try { return JSON.parse(raw); } catch { throw new Error(`${cfg.id}: Workday HTTP 503 (${/currently unavailable/i.test(raw) ? "Workday maintenance" : "not a job feed"})`); }
  }
}

export async function fetchWorkday(cfg) {
  const found = new Map();
  let partial = false;   // Nov 14: a search or detail lookup that failed for a passing reason → this read is incomplete, so sync closes nothing
  const passing = (e) => e?.busy || /HTTP 5\d\d|HTTP 429|abort|timed? ?out|fetch failed|ECONN|socket/i.test(String(e?.message || e));
  const add = (posts) => {
    for (const j of posts) {
      if (!j.externalPath) continue;
      found.set(j.externalPath, {
        sourceId: j.externalPath.split("_").pop() || j.externalPath,
        externalPath: j.externalPath,
        title: j.title || "",
        location: j.locationsText || "",
        url: jobUrl(cfg, j.externalPath),
        postedOn: j.postedOn || null, // e.g. "Posted 3 Days Ago"
      });
    }
  };

  const first = await page(cfg, { appliedFacets: {}, limit: 1, offset: 0, searchText: "" });
  const facets = findInternFacets(first.facets);

  if (Object.keys(facets).length) {
    for (let p = 0; p < MAX_PAGES; p++) {
      const d = await page(cfg, { appliedFacets: facets, limit: PAGE, offset: p * PAGE, searchText: "" });
      const posts = d.jobPostings || [];
      add(posts);
      if (posts.length < PAGE || (d.total && (p + 1) * PAGE >= d.total)) break;
    }
  } else {
    for (const searchText of FALLBACK_QUERIES) {
      for (let p = 0; p < 15; p++) {
        const d = await page(cfg, { appliedFacets: {}, limit: PAGE, offset: p * PAGE, searchText });
        const posts = d.jobPostings || [];
        add(posts);
        if (posts.length < PAGE || (d.total && (p + 1) * PAGE >= d.total)) break;
      }
    }
    for (const searchText of MORE_INTERN_QUERIES) {
      for (let p = 0; p < 6; p++) {
        let d; try { d = await page(cfg, { appliedFacets: {}, limit: PAGE, offset: p * PAGE, searchText }); } catch (e) { if (passing(e)) partial = true; break; }
        const posts = (d.jobPostings || []).filter((x) => isInternship(x.title || ""));
        add(posts);
        if ((d.jobPostings || []).length < PAGE || !posts.length) break;
      }
    }
  }

  const keep = (x) => isEarlyCareer(x.title) || isInternship(x.title) || isHourlyRole(x.title) || isShadowRole(x.title);
  // Nov 23: boards up to FULL_MAX jobs are read whole in Turbo Sync (GitHub). The keyword searches below found only a
  // slice of hospital boards: Intermountain kept 25 of 1,464 jobs while ~1 in 3 fit (transporters, EVS, aides, sitters…).
  // A 1,000-job board is 50 requests, about what the ~60 keyword searches cost anyway. Bigger boards keep the searches.
  const total = Number(first.total) || 0;
  if (FULL_MAX && total > 0 && total <= FULL_MAX) {
    await mapLimit([...Array(Math.ceil(total / PAGE)).keys()], 3, async (p) => {
      try { add(((await page(cfg, { appliedFacets: {}, limit: PAGE, offset: p * PAGE, searchText: "" })).jobPostings || []).filter(keep)); }
      catch (e) { if (passing(e)) partial = true; else throw e; }
    });
  } else
  // Early-career full-time roles aren't behind the intern facet: a few keyword searches, EARLY_PAGES pages each
  // Nov 13: 4 searches at a time (21 searches now; most find nothing and cost one request)
  await mapLimit(EARLY_QUERIES, 4, async (searchText) => {
    for (let p = 0; p < EARLY_MAX_PAGES; p++) {
      let d; try { d = await page(cfg, { appliedFacets: {}, limit: PAGE, offset: p * PAGE, searchText }); } catch (e) { if (passing(e)) partial = true; break; }
      const posts = (d.jobPostings || []).filter(keep);   // + student roles (Nov 12)
      add(posts);
      // Nov 10: keep paging only while a page still holds early-career roles (a dud search costs one request)
      if ((d.jobPostings || []).length < PAGE || !posts.length) break;
    }
  });

  // "3 Locations" hides the real locations — look those up in the job detail,
  // but only for postings we'd actually show (keeps big boards fast).
  const jobs = [...found.values()];
  await mapLimit(jobs.filter((j) => (classify(j.title) || isInternship(j.title) || isEarlyCareer(j.title) || isHourlyRole(j.title) || isShadowRole(j.title)) && !extractState(j.location)), 4, async (j) => {
    try {
      const d = await fetchWorkdayDetail(cfg, j.externalPath);
      if (d) j.location = d.locations.join(" | ");
    } catch (e) { if (passing(e)) partial = true; /* keep "N Locations"; it will be dropped by the state filter */ }
  });
  if (partial) jobs.partial = true;
  return jobs;
}

/** Job detail; null if Workday says the posting no longer exists. Used by the link checker too. */
export async function fetchWorkdayDetail(cfg, externalPath) {
  const res = await get(`${api(cfg)}${externalPath}`, { headers: { Accept: "application/json" } });
  if (res.status === 404 || res.status === 410) return null;
  if (!res.ok) throw new Error(`Workday detail HTTP ${res.status}`);
  const d = await res.json();
  const info = d.jobPostingInfo;
  if (!info) return null;
  return {
    canApply: info.canApply !== false,
    locations: [info.location, ...(info.additionalLocations || [])].filter(Boolean),
  };
}
