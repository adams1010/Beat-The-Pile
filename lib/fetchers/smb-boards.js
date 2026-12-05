// lib/fetchers/smb-boards.js — Dec 4 2026: three job systems small and mid-size US employers use, each read through
// the same public feed or page the company's own careers page shows (no key, no sign-in):
//   Rippling  api.rippling.com/platform/api/ats/v1/board/{slug}/jobs   (JSON, one row per job + place; robots: only /internal/ is off)
//   Breezy    {slug}.breezy.hr/json                                    (JSON, every open job; robots: only css/fonts/js are off)
//   JazzHR    {slug}.applytojob.com/apply                              (plain HTML list of every open job; robots: only /cb is off)
// Probed Dec 4 from GitHub: Rippling's own board 739 rows → 417 jobs; Breezy JSON carries the company's registered name;
// JazzHR University of Mary 28 jobs, CT State 61 jobs, one page each. A JazzHR slug that isn't a customer redirects to
// jazzhr.com (never a board); a Rippling slug that isn't one answers 404 "Job Board not found".
// Every fetcher returns [{ sourceId, title, location, url, postedOn, isIntern? }] like the others.
import { get } from "../http.js";

const text = (s) => String(s || "")
  .replace(/<[^>]+>/g, " ")
  .replace(/&amp;/g, "&").replace(/&#0?39;|&apos;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
  .replace(/\s+/g, " ").trim();
const json = async (url, label) => {
  const r = await get(url, { timeoutMs: 15000, headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`${label} HTTP ${r.status}`);
  return r.json();
};

// ── Rippling ──
export const ripplingList = (slug) => `https://api.rippling.com/platform/api/ats/v1/board/${encodeURIComponent(slug)}/jobs`;
export const ripplingJob = (slug, uuid) => `${ripplingList(slug)}/${encodeURIComponent(uuid)}`;
/** One row per job AND place in the feed ("RI", "New York, NY", "Remote (United States)") → one job with every place. */
export function parseRippling(rows, slug) {
  const out = new Map();
  for (const j of Array.isArray(rows) ? rows : []) {
    if (!j || !j.uuid || !j.name) continue;
    const loc = text(j.workLocation?.label || j.workLocation?.id || "");
    const e = out.get(j.uuid) || { sourceId: String(j.uuid), title: text(j.name), locs: [],
      url: /^https:\/\/ats\.rippling\.com\//.test(String(j.url || "")) ? j.url : `https://ats.rippling.com/${slug}/jobs/${j.uuid}`, postedOn: null };
    if (loc && !e.locs.includes(loc)) e.locs.push(loc);
    out.set(j.uuid, e);
  }
  return [...out.values()].map(({ locs, ...j }) => ({ ...j, location: locs.join(" | ") }));
}
export async function fetchRippling(cfg) {
  return parseRippling(await json(ripplingList(cfg.token), `${cfg.id}: Rippling`), cfg.token);
}

// ── Breezy HR ──
export const breezyList = (slug) => `https://${slug}.breezy.hr/json`;
const breezyPlace = (l) => {
  if (!l) return "";
  const us = /^us$/i.test(l.country?.id || "") || /united states/i.test(l.country?.name || "");
  if (us && l.is_remote && !l.city) return "Remote, United States";
  if (us) return [l.city, l.state?.id || l.state?.name].filter(Boolean).join(", ") || (l.is_remote ? "Remote, United States" : "United States");
  return [l.name || l.city, l.country?.name].filter(Boolean).join(", ");
};
export function parseBreezy(rows, slug) {
  const out = [];
  for (const j of Array.isArray(rows) ? rows : []) {
    if (!j || !j.id || !j.name) continue;
    const locs = [...new Set((Array.isArray(j.locations) && j.locations.length ? j.locations : [j.location]).map(breezyPlace).filter(Boolean))];
    const url = /^https:\/\/[a-z0-9-]+\.breezy\.hr\//i.test(String(j.url || "")) ? j.url : `https://${slug}.breezy.hr/p/${encodeURIComponent(j.friendly_id || j.id)}`;
    out.push({ sourceId: String(j.id), title: text(j.name), location: locs.join(" | "), url, postedOn: j.published_date || null,
               isIntern: /intern/i.test(String(j.type?.id || "") + " " + String(j.type?.name || "")) });
  }
  return out;
}
/** The account's registered company name (every job carries it). */
export const breezyName = (rows) => text((Array.isArray(rows) ? rows : []).map((j) => j?.company?.name).find(Boolean) || "");
export async function fetchBreezy(cfg) {
  return parseBreezy(await json(breezyList(cfg.token), `${cfg.id}: Breezy`), cfg.token);
}

// ── JazzHR ──
export const jazzList = (slug) => `https://${slug}.applytojob.com/apply`;
/** A real board stays on {slug}.applytojob.com; an unknown slug redirects to jazzhr.com. */
export function isJazzBoard(html = "", finalUrl = "", slug = "") {
  let host = "";
  try { host = new URL(finalUrl).hostname.toLowerCase(); } catch {}
  if (finalUrl && slug && host !== `${slug}.applytojob.com`.toLowerCase()) return false;
  return /list-group-item-heading|resumator|jobs-list|job-board-list/i.test(html) && !/<title>[^<]*\|\s*JazzHR\s*<\/title>/i.test(html);
}
/** "University of Mary - Career Page" → "University of Mary". */
export function jazzName(html = "") {
  const t = text((html.match(/<title>([^<]+)<\/title>/i) || [])[1] || "");
  if (!t || /jazzhr/i.test(t)) return "";
  return t.replace(/\s*[-|–]\s*(career page|careers?|jobs|job openings|open positions)\s*$/i, "").trim();
}
export function parseJazz(html = "", slug = "") {
  const out = new Map();
  const re = /<a[^>]*href="((?:https?:\/\/[a-z0-9-]+\.applytojob\.com)?\/apply\/([A-Za-z0-9]{6,20})\/[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  const hits = [...html.matchAll(re)];
  hits.forEach((m, i) => {
    const id = m[2];
    if (out.has(id) || /^(jobs|apply|login|feed)$/i.test(id)) return;
    const href = (m[1].startsWith("http") ? m[1] : `https://${slug}.applytojob.com${m[1]}`).replace(/^http:/i, "https:");
    if (slug && !href.toLowerCase().startsWith(`https://${slug}.applytojob.com/`.toLowerCase())) return;   // own board's jobs only
    const title = text(m[3]);
    if (!title || /^(apply|apply now|view|view job|learn more|details?)$/i.test(title)) return;
    const end = i + 1 < hits.length ? hits[i + 1].index : m.index + m[0].length + 1500;
    const after = html.slice(m.index + m[0].length, Math.min(end, m.index + m[0].length + 1500));
    const loc = (after.match(/fa-map-marker[^>]*>\s*(?:<\/i>)?\s*([^<]+)/i) || [])[1] || "";
    out.set(id, { sourceId: id, title, location: text(loc), url: href, postedOn: null });
  });
  return [...out.values()];
}
export async function fetchJazz(cfg) {
  const r = await get(jazzList(cfg.token), { timeoutMs: 15000, headers: { Accept: "text/html" } });
  if (!r.ok) throw new Error(`${cfg.id}: JazzHR HTTP ${r.status}`);
  const html = await r.text();
  if (!isJazzBoard(html, r.url, cfg.token)) throw new Error(`${cfg.id}: JazzHR board "${cfg.token}" is gone`);
  return parseJazz(html, cfg.token);
}

// ── Gem (Dec 5) ──
// jobs.gem.com/{slug} is the board; api.gem.com/job_board/v0/{slug}/job_posts is the same public JSON the board page loads
// (no key; an unknown slug answers 404 "Job board with vanity URL path … not found"; jobs.gem.com has no robots.txt rules).
// The board page's og:title / <title> is "<Company> Jobs".
export const gemList = (slug) => `https://api.gem.com/job_board/v0/${encodeURIComponent(slug)}/job_posts`;
export const gemPage = (slug) => `https://jobs.gem.com/${encodeURIComponent(slug)}`;
const gemPlace = (j) => {
  const names = [];
  const push = (v) => { const s = text(typeof v === "string" ? v : v?.name || v?.location?.name || ""); if (s && !names.includes(s)) names.push(s); };
  push(j.location);
  for (const o of Array.isArray(j.offices) ? j.offices : []) push(o?.location?.name ? o.location : o);
  if (!names.length && /remote/i.test(String(j.location_type || ""))) names.push("Remote");
  return names.join(" | ");
};
export function parseGem(rows, slug) {
  const out = [];
  for (const j of Array.isArray(rows) ? rows : []) {
    if (!j || !j.id || !j.title) continue;
    const url = /^https:\/\/jobs\.gem\.com\//i.test(String(j.absolute_url || "")) ? j.absolute_url : `${gemPage(slug)}/${encodeURIComponent(j.id)}`;
    out.push({ sourceId: String(j.id), title: text(j.title), location: gemPlace(j), url, postedOn: j.first_published_at || j.created_at || null,
               isIntern: /intern/i.test(String(j.employment_type || "")) });
  }
  return out;
}
/** "<Company> Jobs" / "<Company> Careers" from the board page → the company's own name for its board. */
export function gemName(html = "") {
  const t = String(html).match(/property="og:title"\s+content="([^"]{2,120})"/i)?.[1] || String(html).match(/<title>([^<]{2,120})<\/title>/i)?.[1] || "";
  return text(t).replace(/\s*[-|·–]?\s*(jobs|careers|job board|open roles)\s*$/i, "").trim();
}
export async function fetchGem(cfg) {
  return parseGem(await json(gemList(cfg.token), `${cfg.id}: Gem`), cfg.token);
}

// ── ApplicantPro (Dec 5) ──
// {slug}.applicantpro.com: the job list is a script-built widget, but every customer publishes a sitemap for search engines
// (job_site_map.xml, listed in feeds.applicantpro.com/site_map_index.xml) and every job page carries a schema.org
// JobPosting (Google for Jobs). So: sitemap → job pages → JSON-LD. Old jobs stay in the sitemap but their pages redirect
// back to /jobs/ (no JobPosting) and are skipped; validThrough in the past is skipped too. Newest ids first, ≤ AP_MAX pages.
export const AP_MAX = 250;
export const apSitemap = (slug) => `https://${slug}.applicantpro.com/job_site_map.xml`;
export const apJobUrl = (slug, id) => `https://${slug}.applicantpro.com/jobs/${id}.html`;
/** Job ids from the sitemap (either host form), newest (highest id) first. */
export function apIds(xml) {
  const ids = new Set();
  for (const m of String(xml || "").matchAll(/<loc>[^<]*?\/jobs\/(\d{4,12})(?:\.html)?\/?<\/loc>/gi)) ids.add(m[1]);
  return [...ids].sort((a, b) => Number(b) - Number(a));
}
/** The JobPosting on one job page → a job, or null (closed, redirected, not a posting). */
export function apParseJob(html, slug, id, now = Date.now()) {
  for (const m of String(html || "").matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let d; try { d = JSON.parse(m[1]); } catch { continue; }
    for (const p of [].concat(d, d?.["@graph"] || [])) {
      if (!p || p["@type"] !== "JobPosting" || !p.title) continue;
      if (p.validThrough && Date.parse(p.validThrough) < now) return null;
      const locs = [].concat(p.jobLocation || []).map((l) => { const a = l?.address || {}; return [text(a.addressLocality), text(a.addressRegion)].filter(Boolean).join(", "); }).filter(Boolean);
      const remote = /TELECOMMUTE/i.test(String(p.jobLocationType || ""));
      return { sourceId: String(id), title: text(p.title), location: locs.join(" | ") || (remote ? "Remote, United States" : ""), url: apJobUrl(slug, id),
        postedOn: p.datePosted || null, isIntern: /INTERN/i.test([].concat(p.employmentType || []).join(" ")), org: text(p.hiringOrganization?.name || "") };
    }
  }
  return null;
}
export async function fetchApplicantPro(cfg, { fetchPage } = {}) {
  const page = fetchPage || ((u) => get(u, { timeoutMs: 15000, headers: { Accept: "text/html,application/xml" } }));
  const r = await page(apSitemap(cfg.token));
  if (!r.ok) throw new Error(`${cfg.id}: ApplicantPro sitemap HTTP ${r.status}`);
  const ids = apIds(await r.text()).slice(0, AP_MAX), out = [];
  let i = 0, fails = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < ids.length) {
      const id = ids[i++];
      try {
        const x = await page(apJobUrl(cfg.token, id));
        if (!x.ok) { if (x.status >= 500 || x.status === 429) fails++; continue; }
        if (x.url && !/\/jobs\/\d+/.test(x.url)) continue;          // a closed job redirects to the list
        const j = apParseJob(await x.text(), cfg.token, id); if (j) { const { org, ...job } = j; out.push(job); }
      } catch { fails++; }
    }
  }));
  if (ids.length && fails > Math.max(3, ids.length / 3)) throw new Error(`${cfg.id}: ApplicantPro answered ${fails} errors`);
  return out;
}
/** For the finder's proof: the employer name on the newest live posting. */
export async function apOwnName(slug) {
  const r = await get(apSitemap(slug), { timeoutMs: 12000 }).catch(() => null); if (!r || !r.ok) return { ok: false, status: r?.status || 0 };
  const ids = apIds(await r.text()).slice(0, 6); let name = "", jobs = 0;
  for (const id of ids) {
    const x = await get(apJobUrl(slug, id), { timeoutMs: 10000 }).catch(() => null);
    if (!x || !x.ok || (x.url && !/\/jobs\/\d+/.test(x.url))) continue;
    const j = apParseJob(await x.text(), slug, id); if (j) { jobs++; name ||= j.org; }
  }
  return { ok: true, name, ids: ids.length, jobs };
}
