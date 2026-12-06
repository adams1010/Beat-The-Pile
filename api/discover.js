// /api/discover.js — the discovery robot (Vercel cron 2x/day + GitHub Actions every 15 min).
// Each run: refresh the candidate list, then try ~24 queued companies: find their job board,
// prove it's theirs, and enable it. Results (good or bad, with reasons) go to company_candidates.
import { CANDIDATES } from "../lib/candidates.js";
import { COMPANIES, boardKey, boardKeys } from "../lib/companies.js";
import { discoverOne, findAltBoard } from "../lib/discover.js";
import { isPaused } from "../lib/fetchers/workday.js";
import { db, isAuthorizedCron } from "../lib/db.js";
import { botOn, logRun } from "../lib/bots.js";
import { mapLimit, get } from "../lib/http.js";
import { fetchAggPostings, pickAggCompanies } from "../lib/aggfinder.js";
import { SIMPLIFY_URL, SIMPLIFY_NEWGRAD_URL, pickCompanies, normName, keyFor } from "../lib/simplify.js";
import BACKLOG from "../data/backlog.json" with { type: "json" };
import WANTED from "../data/wanted.json" with { type: "json" };
import MORE from "../data/more-employers.json" with { type: "json" };

export const config = { maxDuration: 60 };

const PER_RUN = 60;               // most checks finish in a few seconds (queued companies come with a board link)
const START_BUDGET_MS = 22000;   // don't start a company after this
const HARD_STOP_MS = 50000;      // give up on any company still running (Vercel kills the function at 60s)
const READERS_UPDATED_AT = "2026-12-05T14:00:00Z";   // Dec 5 pm: + Gem, ApplicantPro   // Dec 5: + Phenom, UKG on *.rec.pro.ukg.net, Oracle links with :443   // Dec 4: + Rippling, Breezy, JazzHR   // Nov 23: Taleo links that only show apply/account pages (+ portal id), Jibe on jibeapply.com   // Nov 20 night: misfiled iCIMS/Eightfold (staff logins, \u002F links, Eightfold on own domain)   // Nov 20: + Jobvite   // Nov 13: re-test Ashby/iCIMS/Eightfold/SmartRecruiters/ADP/Taleo companies parked as "needs a new scraper"   // bump when a new reader ships → re-test companies parked before it
// Failed checks are retried after 14 days — 7 in peak hiring season (Aug–Feb), when boards fill up fast — up to 6 tries.
const inSeason = (d = new Date()) => { const m = d.getUTCMonth(); return m >= 7 || m <= 1; };
const RETRY_AFTER_DAYS = inSeason() ? 7 : 14;
const MAX_TRIES = 6;
const RATE_RETRY_HOURS = 3;          // Nov 23: a 429 is "slow down", not "down"
const BUSY_RETRY_HOURS = 48;         // Nov 14: 5xx = the board was down (Workday maintenance), not gone. Nov 17: 6 → 48 h; every 6 h ~100 boards/run failed again on Vercel CPU
const BOARD_ERROR_RETRY_DAYS = 2;    // Nov 10: a board that errored is usually a hiccup — try again in 2 days, not 1–2 weeks
const RESCUE_AT = "2026-11-10T18:00:00Z";   // Nov 10: held-back boards with no website on file get one re-check with the website rescue

export default async function handler(req, res) {
  if (!isAuthorizedCron(req)) return res.status(401).json({ error: "Unauthorized" });
  const t0 = Date.now();
  const marks = [];
  const mark = (name) => { marks.push(`${name}:${Date.now() - t0}ms`); return req.query?.stage && marks.length >= +req.query.stage; };

  // 0) Once a day (07:00–07:59 UTC, or ?import=1): look for brand-new companies on the SimplifyJobs list.
  //    That run only imports; the new companies are then checked by the normal runs (same proof rules).
  const hour = new Date().getUTCHours();
  // Nov 17: GitHub often skips the 07:xx scheduled run (no import Nov 16 or 17), so any run from 07:00 on catches up
  // when the last import is over 20 h old. One tiny bot_runs read per run.
  // Dec 6 (owner: newest job must never be more than 4 h old): the SimplifyJobs lists change all day, so import every
  // 4 hours instead of once a day. Adzuna/Jooble (free daily quotas) still run once a day: the first import from 07:00 UTC.
  const IMPORT_H = 4;
  const importDue = async () => {
    try {
      const last = await db.selectAsAdmin(`bot_runs?select=ran_at&bot=eq.import&ran_at=gt.${new Date(Date.now() - IMPORT_H * 36e5).toISOString()}&limit=1`);
      return Array.isArray(last) && last.length === 0;
    } catch { return hour === 7; }
  };
  if (req.query?.import === "1" || (await importDue() && await botOn("import"))) {
    try {
      const r = await get(SIMPLIFY_URL, { timeoutMs: 20000 });
      if (!r.ok) throw new Error(`list answered ${r.status}`);
      const listings = await r.json();
      const rows = await db.selectAllAsAdmin("company_candidates?select=id,company,ats,config");
      const names = new Set([...rows, ...COMPANIES].map((c) => normName(c.company)));
      const boards = new Set(COMPANIES.flatMap(boardKeys));
      for (const x of rows) if (x.ats && x.config) boardKeys({ ats: x.ats, ...x.config }).forEach((k) => boards.add(k));
      const fresh = pickCompanies(listings, names, boards, { anyMajor: true });   // all majors (Nov 2026)
      // + the new-grad list (Nov 9). A failure there never costs the internship import.
      let ng = [];
      try {
        const r2 = await get(SIMPLIFY_NEWGRAD_URL, { timeoutMs: 20000 });
        if (r2.ok) { for (const f of fresh) names.add(normName(f.company));
          ng = pickCompanies(await r2.json(), names, boards, { newGrad: true }); }
      } catch (e) { console.error("[import new-grad]", e.message); }
      fresh.push(...ng);
      // + Adzuna / Jooble (Nov 18): employer NAMES only, never their listings; the finder proves each real board first.
      let agg = { adzuna: 0, jooble: 0, errors: [] };
      const aggDue = req.query?.import === "1" || (hour >= 7 && hour < 7 + IMPORT_H);   // once a day (one 4-hour import window)
      if (aggDue) try {
        const env = process.env, got = await fetchAggPostings({ adzunaId: env.ADZUNA_APP_ID, adzunaKey: env.ADZUNA_APP_KEY, joobleKey: env.JOOBLE_KEY });
        for (const f of fresh) names.add(normName(f.company));
        const a1 = pickAggCompanies(got.adzuna, names, "Adzuna (company name only)", 250);
        for (const f of a1) names.add(normName(f.company));
        const a2 = pickAggCompanies(got.jooble, names, "Jooble (company name only)", 250);
        agg = { adzuna: a1.length, jooble: a2.length, errors: got.errors.slice(0, 3) };
        fresh.push(...a1, ...a2);
      } catch (e) { console.error("[import adzuna/jooble]", e.message); agg.errors.push(String(e.message || e).slice(0, 80)); }
      for (let i = 0; i < fresh.length; i += 200) await db.insertIgnore("company_candidates", fresh.slice(i, i + 200));
      await logRun("import", true, fresh.length ? `Found ${fresh.length} new companies: ${fresh.slice(0, 5).map((f) => f.company).join(", ")}${fresh.length > 5 ? "…" : ""}` : "No new companies today", { imported: fresh.length, newGrad: ng.length, adzuna: agg.adzuna, jooble: agg.jooble, ...(agg.errors.length ? { aggErrors: agg.errors.join(" · ") } : {}) });
      return res.status(200).json({ imported: fresh.length, companies: fresh.slice(0, 50).map((f) => f.company) });
    } catch (e) {
      await logRun("import", false, "Import failed: " + String(e.message || e).slice(0, 150));
      if (req.query?.import === "1") return res.status(500).json({ error: "Import failed: " + String(e.message || e).slice(0, 200) });
      // scheduled import failed → just carry on with a normal discovery run
    }
  }

  // Switched off on /bots → stop here (the nightly import above has its own switch)
  if (!(await botOn("finder"))) return res.status(200).json({ off: true, bot: "finder" });

  // 1) Sync the candidate list into the table (adds new rows; keeps each row's status/results)
  try {
    // Two batches so a link pasted on /discovery (stored only in the DB) is never wiped by a code row without one
    const row = (c) => ({ id: c.id, company: c.company, domain: c.domain || null, key: c.key || null, source: c.source || null });
    const withHint = CANDIDATES.filter((c) => c.hint).map((c) => ({ ...row(c), hint: c.hint }));
    const noHint = CANDIDATES.filter((c) => !c.hint).map(row);
    if (withHint.length) await db.upsert("company_candidates", withHint);
    if (noHint.length) await db.upsert("company_candidates", noHint);
  } catch (e) {
    return res.status(500).json({ error: "Couldn't update company_candidates, run supabase/discovery.sql first. " + e.message });
  }

  if (mark("upsert")) return res.status(200).json({ marks });
  // 1b) New or changed hint (e.g. from a browser pass) → re-test now instead of waiting 2 weeks.
  //     Still goes through the same proof check; a hint can't make anything go live by itself.
  const hinted = await db.selectAllAsAdmin("company_candidates?select=id,hint,config,status&hint=not.is.null&status=neq.live&status=neq.pending");
  const requeue = hinted.filter((r) => r.hint && (r.config?.triedHint ?? null) !== r.hint).map((r) => r.id);
  if (requeue.length) {
    await db.update(`company_candidates?id=in.(${requeue.map(encodeURIComponent).join(",")})`, { status: "pending", checked_at: null });
  }

  if (mark("hints")) return res.status(200).json({ marks });
  // 1c) A job system we just learned to read → re-test every company parked as "unsupported" on it
  const NOW_READABLE = /\b(iCIMS|Oracle|Ashby|Eightfold|SmartRecruiters|Paylocity|ADP|Jibe|Taleo|UKG|BambooHR|Workable|Avature|Jobvite|JazzHR|Rippling|Breezy|Gem|ApplicantPro)\b/;   // add a system here when a new reader ships
  // Only companies parked BEFORE the latest readers shipped — otherwise ones that are still unreadable loop forever
  const parked = await db.selectAllAsAdmin(`company_candidates?select=id,detail&status=eq.unsupported&checked_at=lt.${READERS_UPDATED_AT}`);
  const unpark = parked.filter((r) => NOW_READABLE.test(r.detail || "")).map((r) => r.id);
  if (unpark.length) {
    await db.update(`company_candidates?id=in.(${unpark.map(encodeURIComponent).join(",")})`, { status: "pending", checked_at: null });
  }

  // 1c') Rescue (once): boards held back before the website rescue shipped, with a board link but no website on file
  const held = await db.selectAllAsAdmin(`company_candidates?select=id&status=eq.identity_failed&domain=is.null&hint=not.is.null&checked_at=lt.${RESCUE_AT}`);
  for (let i = 0; i < held.length; i += 150) {
    const ids = held.slice(i, i + 150).map((r) => r.id);
    await db.update(`company_candidates?id=in.(${ids.map(encodeURIComponent).join(",")})`, { status: "pending", checked_at: null });
  }
  if (held.length) marks.push(`rescue:${held.length}`);
  if (mark("unpark")) return res.status(200).json({ marks });
  // 1d) Queue running low → pull the next companies from the backlog (data/backlog.json), so the finder never idles.
  //     Same proof rules: a backlog company only goes live if the robot proves the board is theirs.
  let promoted = [];
  try { promoted = await refillFromBacklog(); } catch (e) { marks.push("backlog-error:" + String(e.message).slice(0, 80)); }
  // 2) Boards already live (hand-verified + previously discovered) → never add the same board twice
  const liveRows = await db.selectAllAsAdmin("company_candidates?select=id,ats,config&enabled=eq.true");
  const taken = new Map(COMPANIES.flatMap((c) => boardKeys(c).map((k) => [k, c.company])));
  for (const r of liveRows) if (r.ats && r.config) boardKeys({ ats: r.ats, ...r.config }).forEach((k) => taken.set(k, r.id));

  if (mark("taken")) return res.status(200).json({ marks });
  // 2b) Dec 1: live companies stuck on a paused Workday cluster → look for another board of theirs (runs beside step 3)
  const altRun = altBoards(t0, taken).catch((e) => { marks.push("alt-error:" + String(e.message).slice(0, 80)); return []; });
  // 3) Next batch: never-tried first; failures get retried after RETRY_AFTER_DAYS (max MAX_TRIES tries)
  const cutoff = new Date(Date.now() - RETRY_AFTER_DAYS * 86400000).toISOString();
  const cutoffErr = new Date(Date.now() - BOARD_ERROR_RETRY_DAYS * 86400000).toISOString();
  // Nov 14: a board that answered 5xx (Workday maintenance, a 521 from its firewall) was just down: try again after 6 hours
  const cutoffBusy = new Date(Date.now() - BUSY_RETRY_HOURS * 3600000).toISOString();
  // Nov 23: 429 = Workday said "too many requests right now" (25 of the 128 central employers on their first check): try again in 3 h
  const cutoff429 = new Date(Date.now() - RATE_RETRY_HOURS * 3600000).toISOString();
  const rows = await db.selectAsAdmin(
    `company_candidates?select=*&or=(status.eq.pending,and(status.in.(error,blocked,no_board,board_error),checked_at.lt.${cutoff},attempts.lt.${MAX_TRIES}),and(status.eq.board_error,checked_at.lt.${cutoffErr},attempts.lt.${MAX_TRIES}),and(status.eq.board_error,detail.ilike.*answered%205*,checked_at.lt.${cutoffBusy},attempts.lt.${MAX_TRIES}),and(status.eq.board_error,detail.ilike.*answered%20429*,checked_at.lt.${cutoff429},attempts.lt.${MAX_TRIES}))` +
    `&order=priority.desc,checked_at.asc.nullsfirst&limit=${Math.min(+req.query?.n || PER_RUN, PER_RUN)}`
  );

  if (mark("select")) return res.status(200).json({ marks, rows: rows.length });
  const results = await mapLimit(rows, 6, async (c) => {   // Nov 12: 12 at once (with the wider Workday early-career paging) starved the DB connection — saves timed out; 6 at once saves fine
    if (Date.now() - t0 > START_BUDGET_MS) return { id: c.id, skipped: true };
    let r;
    // Each company gets ~25s of its own (never past the hard stop), so slow careers sites can't sink the whole run
    const deadline = Math.min(Date.now() + 25000, t0 + HARD_STOP_MS - 12000);
    const left = t0 + HARD_STOP_MS - Date.now();
    try {
      r = await Promise.race([discoverOne(c, { deadline }),
        new Promise((ok) => setTimeout(() => ok({ status: "no_board", detail: `Careers site too slow to check, retried in ${RETRY_AFTER_DAYS} days` }), left))]);
    }
    catch (e) { r = { status: "error", detail: String(e.message || e).slice(0, 300) }; }

    if (r.status === "live") {
      const k = boardKey({ ats: r.ats, ...r.config });
      if (taken.has(k) && taken.get(k) !== c.id) r = { status: "duplicate", detail: `Same board as ${taken.get(k)}, already listed` };
      else taken.set(k, c.id);
    }
    const now = new Date().toISOString();
    // Nov 12: a DB connect timeout here used to throw out of mapLimit and crash the whole run (FUNCTION_INVOCATION_FAILED,
    // no logRun, finder silent for 30+ h). Retry once; if it still fails, report this company as not saved and carry on.
    const save = (patch) => db.update(`company_candidates?id=eq.${encodeURIComponent(c.id)}`, patch);
    const patch = {
      status: r.status,
      ats: r.ats || null,
      // live: keep a name fix made earlier (config.listAs) unless this check found a better one
      config: r.status === "live" ? { ...r.config, ...(c.config?.listAs && !r.config?.listAs ? { listAs: c.config.listAs } : {}) } : { triedHint: c.hint || null },   // failed: remember which hint failed
      enabled: r.status === "live",
      detail: r.detail || null,
      intern_count: r.intern_count ?? null,
      ...(r.domain && !c.domain ? { domain: r.domain } : {}),   // website we found for a company known only by a dead link
      attempts: (c.attempts || 0) + 1,
      checked_at: now,
      ...(r.status === "live" ? { verified_at: now } : {}),
    };
    try { await save(patch); }
    catch (e1) {
      await new Promise((ok) => setTimeout(ok, 1500));
      try { await save(patch); }
      catch (e2) { console.error(`[discover] ${c.id}: couldn't save result: ${e2.message}`); return { company: c.company, status: "save_failed", detail: String(e2.message || e2).slice(0, 120) }; }
    }
    return { company: c.company, status: r.status, detail: r.detail };
  });

  mark("discover");
  const alt = await altRun;
  const altLive = alt.filter((r) => r.status === "live").map((r) => r.company);
  const altMsg = alt.length ? ` · paused Workday: checked ${alt.length} for another board, ${altLive.length} found${altLive.length ? ` (${altLive.slice(0, 3).join(", ")})` : ""}` : "";
  const done = results.filter((r) => !r.skipped);
  const live = done.filter((r) => r.status === "live").map((r) => r.company);
  if (done.length || promoted.length || alt.length) await logRun("finder", true,
    `Checked ${done.length} companies · ${live.length} went live${live.length ? ` (${live.slice(0, 4).join(", ")}${live.length > 4 ? "…" : ""})` : ""}${promoted.length ? ` · +${promoted.length} queued from backlog` : ""}${altMsg}`,
    { tried: done.length, live: live.length, backlog: promoted.length, altTried: alt.length, altLive: altLive.length, statuses: done.reduce((m, r) => (m[r.status] = (m[r.status] || 0) + 1, m), {}) });
  else await logRun("finder", true, "Queue empty, nothing to check", { tried: 0 });
  return res.status(200).json({
    tried: done.length + alt.length, marks, alt, ms: Date.now() - t0, addedFromBacklog: promoted.length,
    wentLive: done.filter((r) => r.status === "live").map((r) => r.company),
    results: done,
  });
}

// ── Paused Workday → another board (Dec 1, owner: "be safe but get as many jobs/internships as we can") ──
// Workday's main clusters block our servers (HTML 429 on the first request), so ~1,280 live companies read nothing.
// Each run takes a few of them, biggest first, and looks on THEIR OWN website for a different board we can read
// (Workday boards skipped, so the paused cluster is never asked). Same proof rules as any new company. A proven
// board replaces the Workday one for reading; the Workday config is kept in config.wdOld so it can come back if
// Workday ever lets us in again. Checked at most once per ALT_RETRY_DAYS per company.
export const ALT_PER_RUN = 3, ALT_RETRY_DAYS = 14;
export function pickAltRows(rows, now = Date.now(), n = ALT_PER_RUN) {
  const cut = now - ALT_RETRY_DAYS * 864e5;
  return rows.filter((r) => r.ats === "workday" && r.domain && isPaused(r.config || {}, now)
      && !(Date.parse(r.config?.altAt || "") > cut))
    .sort((a, b) => (b.intern_count || 0) - (a.intern_count || 0) || String(a.id).localeCompare(String(b.id)))
    .slice(0, n);
}
async function altBoards(t0, taken) {
  const rows = pickAltRows(await db.selectAllAsAdmin("company_candidates?select=id,company,domain,key,ats,config,intern_count&enabled=eq.true&ats=eq.workday&domain=not.is.null"));
  return mapLimit(rows, 2, async (c) => {
    if (Date.now() - t0 > START_BUDGET_MS) return { id: c.id, skipped: true };
    const deadline = Math.min(Date.now() + 20000, t0 + HARD_STOP_MS - 12000), left = t0 + HARD_STOP_MS - Date.now();
    let r;
    try { r = await Promise.race([findAltBoard(c, { deadline }), new Promise((ok) => setTimeout(() => ok({ status: "no_board", detail: "Careers site too slow to check" }), left))]); }
    catch (e) { r = { status: "error", detail: String(e.message || e).slice(0, 200) }; }
    if (r.status === "live" && r.ats === "workday") r = { status: "no_board", detail: "Only found Workday" };   // never (skipped), belt and braces
    if (r.status === "live") {
      const k = boardKey({ ats: r.ats, ...r.config });
      if (taken.has(k) && taken.get(k) !== c.id) r = { status: "duplicate", detail: `Same board as ${taken.get(k)}, already listed` };
      else taken.set(k, c.id);
    }
    const now = new Date().toISOString();
    const { altAt, altWhy, wdOld, ...wd } = c.config || {};
    const patch = r.status === "live"
      ? { ats: r.ats, config: { ...r.config, ...(wd.listAs && !r.config?.listAs ? { listAs: wd.listAs } : {}), wdOld: { ats: "workday", ...wd }, altAt: now },
          intern_count: r.intern_count ?? c.intern_count ?? null, detail: `Workday board paused (Workday blocks our servers); reading their ${r.ats} board instead · ${r.detail || ""}`.slice(0, 300), verified_at: now }
      : { config: { ...c.config, altAt: now, altWhy: String(r.detail || r.status).slice(0, 160) } };
    try { await db.update(`company_candidates?id=eq.${encodeURIComponent(c.id)}`, patch); }
    catch (e) { return { company: c.company, status: "save_failed", detail: String(e.message || e).slice(0, 120) }; }
    return { company: c.company, status: r.status, ats: r.ats || null, detail: r.detail };
  }).then((list) => list.filter((r) => !r.skipped));
}

// ── Backlog refill ──
const REFILL_BELOW = PER_RUN * 2, REFILL_SIZE = 60;
const slug = (s) => String(s).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
// Nov 17: the v1 salvage rows wait at priority 1 and never count as "queue full" — the backlog/wanted list still refills ahead of them.
export async function refillFromBacklog() {
  const pending = await db.selectAsAdmin(`company_candidates?select=id&status=eq.pending&priority=gt.1&limit=${REFILL_BELOW}`);
  if (pending.length >= REFILL_BELOW) return [];
  const rows = await db.selectAllAsAdmin("company_candidates?select=id,company,ats,config");
  const ids = new Set(rows.map((r) => r.id));
  const names = new Set([...rows, ...COMPANIES].map((c) => normName(c.company)));
  // Exact name only. A prefix match blocked parents behind subsidiaries (Amazon ⟵ "Amazon (Project Leo)", Sony ⟵ "Sony Interactive")
  // and unrelated names (Squarespace ⟵ "Square"). Real duplicates are still caught: the same board is never listed twice (step 2).
  const known = (n) => names.has(n);
  const next = [];
  // Nov 13: big employers that hire for entry-level jobs (hospital systems, banks, insurers…) go first — data/wanted.json
  const wanted = (WANTED.companies || []).map((b) => ({ ...b, src: "Wanted list (big entry-level employers)" }));
  // Dec 1 (owner: "lets do all 3"): then colleges as employers + SEC-listed public companies (data/more-employers.json,
  // scripts/build-more-employers.mjs), so the finder keeps working once wanted + the SimplifyJobs backlog are done.
  for (const b of [...wanted, ...(BACKLOG.companies || []), ...(MORE.companies || [])]) {
    const n = normName(b.company), id = "s-" + slug(b.company);
    if (n.length < 3 || ids.has(id) || known(n)) continue;
    next.push({ id, company: b.company, domain: b.domain || null, key: b.key || keyFor(b.company), hint: b.hint || null, source: b.src || "Backlog (SimplifyJobs history)", status: "pending", priority: b.priority ?? 10 });
    names.add(n); ids.add(id);
    if (next.length >= REFILL_SIZE) break;
  }
  if (next.length) await db.insertIgnore("company_candidates", next);
  return next;
}
