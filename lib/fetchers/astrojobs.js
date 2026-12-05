// lib/fetchers/astrojobs.js — HealthChannels' own job sites (Dec 5 2026, pre-med push): ScribeAmerica
// (jobs.scribeamerica.com, the biggest medical-scribe employer) and Enabli Health (jobs.enablihealth.com). They run on
// Astro: the public search page (allowed by their robots.txt) carries every open job as the search component's props,
// in Astro's serialized form ([0, value] = a value, [1, [...]] = a list). We read that one page; no API, no tokens.
import { get } from "../http.js";

export const astroBase = (cfg) => String(cfg.base || "").replace(/\/+$/, "");

const unesc = (s) => String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Astro island props → plain values. */
export function astroDecode(v) {
  if (Array.isArray(v) && v.length === 2 && typeof v[0] === "number") {
    const [t, x] = v;
    if (t === 1 && Array.isArray(x)) return x.map(astroDecode);
    if (t === 0 && x && typeof x === "object" && !Array.isArray(x)) return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, astroDecode(y)]));
    return x;
  }
  if (v && typeof v === "object" && !Array.isArray(v)) return Object.fromEntries(Object.entries(v).map(([k, y]) => [k, astroDecode(y)]));
  return v;
}

/** Every object in the props that looks like a job ({jobPath, title}). */
function collect(node, out) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { node.forEach((n) => collect(n, out)); return; }
  if (typeof node.jobPath === "string" && typeof node.title === "string") out.push(node);
  for (const v of Object.values(node)) if (v && typeof v === "object") collect(v, out);
}

export function parseAstroJobs(html, cfg) {
  const t = String(html || "");
  const islands = [...t.matchAll(/<astro-island\b[^>]*component-url="[^"]*Search[^"]*"[^>]*\bprops="([^"]*)"/g)];
  if (!islands.length) return { ok: false, jobs: [] };
  const raw = [];
  for (const m of islands) { try { collect(astroDecode(JSON.parse(unesc(m[1]))), raw); } catch { /* next island */ } }
  const base = astroBase(cfg), seen = new Set(), jobs = [];
  for (const j of raw) {
    const path = String(j.jobPath || "").replace(/^\/+/, "");
    if (!path || seen.has(path)) continue;
    seen.add(path);
    const remote = /^yes$/i.test(String(j.remote || "")) || /\bremote|telehealth\b/i.test(j.title);
    const place = [j.city, j.state].filter((x) => x && x !== "undefined").join(", ");
    jobs.push({
      sourceId: String(j.reqNumber || path).replace(/[^\w.-]+/g, "-").slice(0, 80),
      title: String(j.title).replace(/\s+/g, " ").trim(),
      location: remote && !place ? "Remote, United States" : remote ? `${place} | Remote, United States` : place,
      url: `${base}/careers/${path}`,
      postedOn: j.postingDate && j.postingDate !== "undefined" ? j.postingDate : null,
    });
  }
  return { ok: true, jobs };
}

export async function fetchAstroJobs(cfg, { fetchPage = null } = {}) {
  const url = `${astroBase(cfg)}/search-results`;
  const html = fetchPage ? await fetchPage(url) : await (async () => {
    const r = await get(url, { timeoutMs: 45000, headers: { Accept: "text/html" } });
    if (!r.ok) throw new Error(`${cfg.id}: job site HTTP ${r.status}`);
    return r.text();
  })();
  const p = parseAstroJobs(html, cfg);
  if (!p.ok) throw new Error(`${cfg.id}: job site page had no job data`);
  return p.jobs;
}
