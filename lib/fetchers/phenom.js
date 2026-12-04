// lib/fetchers/phenom.js — Phenom career sites (Dec 4 2026): BAE Systems, Bechtel, Cisco, GE Aerospace, MITRE, Merck,
// P&G, Philips, Trane… on the company's OWN domain (jobs.baesystems.com/global/en). Many of these companies' Workday boards
// are blocked for us (paused clusters), but their Phenom site is the same jobs on a site they run.
// We read only the public search page a browser gets (GET /search-results?from=N, allowed by their robots.txt): the page
// carries the results as JSON ("eagerLoadRefineSearch"). Never the POST /widgets data call (it needs the page's session token).
// The keyword in the URL doesn't filter the server-rendered list, so we page through the whole board (≤ MAX_JOBS) and our
// own rules in fetchCompany keep internships / entry-level / hourly.
import { get, mapLimit } from "../http.js";

export const MAX_JOBS = 2500;
const AT_ONCE = 4;

/** base = "https://jobs.baesystems.com/global/en" (origin + region + language, no trailing slash) */
export const phenomBase = (cfg) => String(cfg.base || "").replace(/\/+$/, "");
export const phenomSearch = (cfg, from) => `${phenomBase(cfg)}/search-results?from=${from}&s=1`;

/** The JSON object that follows `"eagerLoadRefineSearch":` (balanced braces, strings respected). */
export function eagerJson(html) {
  const t = String(html || "");
  const k = t.indexOf('"eagerLoadRefineSearch"');
  if (k < 0) return null;
  const s = t.indexOf("{", k);
  if (s < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = s; i < t.length && i < s + 3_000_000; i++) {
    const ch = t[i];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth === 0) { try { return JSON.parse(t.slice(s, i + 1)); } catch { return null; } } }
  }
  return null;
}

const slug = (s) => String(s || "").normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 90);

/** One search page → { jobs, total, size } (size = how many this page carried) */
export function parsePhenom(html, cfg) {
  const d = eagerJson(html);
  if (!d || !d.data) return { jobs: [], total: null, size: 0, ok: false };
  const list = Array.isArray(d.data.jobs) ? d.data.jobs : [];
  const base = phenomBase(cfg);
  const jobs = list.filter((j) => j && j.title && (j.jobId || j.reqId) && String(j.visibilityType || "External").toLowerCase() !== "internal").map((j) => {
    const id = String(j.jobId || j.reqId);
    const places = Array.isArray(j.multi_location) && j.multi_location.length ? j.multi_location : [j.cityStateCountry || j.location || [j.city, j.state, j.country].filter(Boolean).join(", ")];
    return {
      sourceId: id,
      title: String(j.title).replace(/\s+/g, " ").trim(),
      location: [...new Set(places.filter(Boolean).map((p) => String(p).trim()))].join(" | "),
      url: `${base}/job/${encodeURIComponent(id)}/${slug(j.title)}`,
      postedOn: j.postedDate || j.dateCreated || null,
    };
  });
  return { jobs, total: Number.isFinite(+d.totalHits) ? +d.totalHits : null, size: list.length, ok: true };
}

export async function fetchPhenom(cfg, { fetchPage = null } = {}) {
  const load = fetchPage || (async (url) => {
    const r = await get(url, { timeoutMs: 20000, headers: { Accept: "text/html" } });
    if (!r.ok) throw new Error(`${cfg.id}: Phenom HTTP ${r.status}`);
    return r.text();
  });
  const first = parsePhenom(await load(phenomSearch(cfg, 0)), cfg);
  if (!first.ok) throw new Error(`${cfg.id}: Phenom search page had no results data`);
  const all = new Map(first.jobs.map((j) => [j.sourceId, j]));
  const size = first.size || 10, total = Math.min(first.total ?? first.size, MAX_JOBS);
  const froms = [];
  for (let f = size; f < total; f += size) froms.push(f);
  let failed = 0;
  await mapLimit(froms, AT_ONCE, async (f) => {
    try { parsePhenom(await load(phenomSearch(cfg, f)), cfg).jobs.forEach((j) => all.set(j.sourceId, j)); }
    catch { failed++; }
  });
  const out = [...all.values()];
  if (failed) out.partial = true;
  if (failed > Math.max(3, froms.length / 3)) throw new Error(`${cfg.id}: Phenom, ${failed} of ${froms.length + 1} pages failed`);
  return out;
}
