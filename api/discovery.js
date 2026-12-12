import { rateOk } from "../lib/aiusage.js";
// /api/discovery.js — the /discovery page's data.
//   GET  → public progress feed (every candidate company, its status, and any link already tried)
//   POST → admin only (Beat the Pile owner, signed in with Clerk):
//          { id, hint }                 paste a job-board link for a company the robot couldn't find
//          { company, domain, hint? }   add a brand-new company to the robot's list
//          A pasted link is never trusted by itself — the robot re-checks it and must still prove it's theirs.
import { db, isAuthorizedCron } from "../lib/db.js";
import { COMPANIES } from "../lib/companies.js";
import { normName, keyFor } from "../lib/simplify.js";
import { verifyClerkJWT, bearer } from "../lib/auth.js";
import { BOTS, BOT_IDS, logRun, botHealth, STALE_MIN, RESTART } from "../lib/bots.js";
import { aiSummary } from "../lib/aiusage.js";
import BACKLOG from "../data/backlog.json" with { type: "json" };

const STALE_DAYS = 7;   // Nov 25: open jobs not re-checked for this long are hidden until a read sees them again
import { ownerOf } from "../lib/admins.js";
import { logAdmin } from "../lib/adminlog.js";
import { submitSchoolAdd, approvedSchoolAdds } from "../lib/schooladds.js";
const slug = (s) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const cleanUrl = (u) => { try { const x = new URL(String(u).trim()); return /^https?:$/.test(x.protocol) ? x.toString() : null; } catch { return null; } };
const cleanDomain = (d) => String(d || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
const WEEK = { at: 0, data: null };   // /bots "This week" cache (per server, 10 min)
const AUD = { at: 0, data: null };    // /bots "Audience" cache (per server, 10 min)

async function adminEmail(req) {
  const uid = await verifyClerkJWT(bearer(req));
  if (!uid) return null;
  const r = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(uid)}`, { headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` } });
  if (!r.ok) return null;
  const u = await r.json();
  return ownerOf(u);   // Dec 12: verified owner email (+ two-step sign-in when OWNER_MFA=on)
}

const BIG_STATS = new Set(["gaps", "unlock"]);
export default async function handler(req, res) {
  if (req.method === "POST") {
    res.setHeader("Cache-Control", "no-store");
    let fb = req.body; if (typeof fb === "string") { try { fb = JSON.parse(fb); } catch { fb = {}; } }
    // Public "Report a problem" button (any page). Stored privately; nobody can read it back through the API.
    if (fb?.action === "feedback") {
      const clip = (v, n) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
      const message = clip(fb.message, 2000);
      if (message.length < 3) return res.status(400).json({ error: "Tell us a bit more" });
      // Nov 17 audit: public form → per-IP limit so a bot can't flood the table
      const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "?";
      try { if (!(await rateOk(`feedback:${ip}`, 600, 10))) return res.status(429).json({ error: "Thanks! That's a lot of reports at once. Try again in a few minutes." }); }
      catch { return res.status(503).json({ error: "Try again in a minute" }); }
      await db.insert("feedback", [{ page: clip(fb.page, 120), kind: clip(fb.kind, 40), message, contact: clip(fb.contact, 120) || null, listing_id: clip(fb.listingId, 200) || null }]);
      return res.status(200).json({ ok: true });
    }
    // Dec 2026: "Add your school" (any US college): a fair, a club or the career center page. Waits for an owner.
    if (fb?.action === "school_add") {
      const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "?";
      if (fb.website) return res.status(200).json({ ok: true });            // honeypot: bots fill every field
      try { if (!(await rateOk(`schooladd:${ip}`, 3600, 12))) return res.status(429).json({ error: "Thanks! That's a lot at once. Try again in an hour." }); }
      catch { return res.status(503).json({ error: "Try again in a minute" }); }
      try { const r = await submitSchoolAdd(db, fb); return res.status(r.error ? 400 : 200).json(r); }
      catch { return res.status(503).json({ error: "Couldn't send that right now. Try again in a minute." }); }
    }
    let who;
    // The nightly browser pass (GitHub Actions, holds CRON_SECRET) may also suggest links — they get the same proof checks
    if (isAuthorizedCron(req)) who = "robot";
    else try { who = await adminEmail(req); } catch { return res.status(503).json({ error: "Sign-in check unavailable" }); }
    let b = req.body; if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } }
    // Dec 12 (re-audit): owner edits here (bot switches, AI budget, robot list) go in the owner audit log too, refused tries included
    if (who !== "robot" && (who || bearer(req))) await logAdmin({ actor: (await verifyClerkJWT(bearer(req)).catch(() => null)) || "?", action: "discovery_" + String(b?.action || "edit").replace(/[^a-z_]/gi, "").slice(0, 40), body: b, ip: String(req.headers?.["x-forwarded-for"] || "").split(",")[0].trim(), allowed: !!who });
    if (!who) return res.status(403).json({ error: "Only the Beat the Pile owner can edit the robot's list" });
    // ── Bot control room ──
    if (b?.action === "bot") {                            // owner flips a bot on/off on /bots
      if (who === "robot" || !BOT_IDS.includes(b.bot)) return res.status(400).json({ error: "Unknown bot" });
      await db.upsert("bot_settings", [{ bot: b.bot, enabled: b.on === true, updated_at: new Date().toISOString(), updated_by: who }], "bot");
      return res.status(200).json({ ok: true, bot: b.bot, enabled: b.on === true });
    }
    if (b?.action === "aicap") {                          // owner sets the monthly AI budget (0 = AI off)
      const cap = Math.round(Number(b.cap) * 100) / 100;
      if (who === "robot" || !(cap >= 0 && cap <= 500)) return res.status(400).json({ error: "Pick a budget between $0 and $500" });
      await db.upsert("bot_settings", [{ bot: "ai", enabled: cap > 0, cap_usd: cap, updated_at: new Date().toISOString(), updated_by: who }], "bot");
      return res.status(200).json({ ok: true, cap });
    }
    if (b?.action === "scout") {                          // Board Scout (GitHub) hands over boards that have internships
      if (who !== "robot") return res.status(403).json({ error: "Robot only" });
      const items = (Array.isArray(b.items) ? b.items : []).slice(0, 300);
      const rows = await db.selectAllAsAdmin("company_candidates?select=id,company");
      const ids = new Set(rows.map((r) => r.id));
      const names = new Set([...rows, ...COMPANIES].map((r) => normName(r.company)));
      const add = [];
      for (const it of items) {
        const company = String(it.company || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 80);
        const hint = cleanUrl(it.hint);
        const n = normName(company), id = "b-" + slug(company).slice(0, 60);
        if (company.length < 2 || n.length < 2 || !hint || ids.has(id) || names.has(n)) continue;
        const dom = it.domain ? cleanDomain(it.domain) : null;            // the website the board itself links to (Paylocity/UKG)
        add.push({ id, company, domain: dom && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(dom) ? dom : null, key: keyFor(company), hint, source: `Board Scout (${String(it.ats || "").slice(0, 20)})`, status: "pending",
                   priority: Math.max(0, Math.min(95, Math.round(Number(it.priority) || 0))) });
        ids.add(id); names.add(n);
      }
      for (let i = 0; i < add.length; i += 200) await db.insertIgnore("company_candidates", add.slice(i, i + 200));
      return res.status(200).json({ ok: true, received: items.length, added: add.length });
    }
    if (b?.action === "logos") {                          // 🖼 Logo Finder (GitHub) reports proven websites + icons
      if (who !== "robot") return res.status(403).json({ error: "Robot only" });
      const items = (Array.isArray(b.items) ? b.items : []).slice(0, 300), now = new Date().toISOString();
      let saved = 0;
      for (const it of items) {
        const id = String(it.id || ""); if (!/^[a-z0-9-]{2,90}$/.test(id)) continue;
        const domain = it.domain ? cleanDomain(it.domain) : null;
        const logo = it.logo === "fav" || it.logo === "none" ? it.logo : (/^https:\/\//.test(String(it.logo || "")) ? cleanUrl(it.logo) : null);
        if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) continue;
        const patch = { logo: domain ? (logo && logo !== "none" ? logo : "fav") : "none", logo_checked_at: now };
        if (domain) patch.domain = domain;
        await db.update(`company_candidates?id=eq.${encodeURIComponent(id)}`, patch); saved++;
      }
      return res.status(200).json({ ok: true, saved });
    }
    // ⚡ Turbo Sync (Nov 13, GitHub turbo-sync.yml → scripts/turbo-sync.mjs): GitHub reads the job boards (no 60-second
    // limit, many at once) and Vercel only stores the results. Robot only. Board configs aren't secret.
    if (b?.action === "turbo_list") {
      if (who !== "robot") return res.status(403).json({ error: "Robot only" });
      const { syncOrder } = await import("./sync.js");
      const list = await syncOrder();
      // Nov 25 (owner chose "hide after 7 days"): a job we couldn't re-read for STALE_DAYS (its board refused us, e.g. Workday
      // answering 429 to GitHub) is hidden by closing it. A read that sees it again reopens it (saveResult upserts closed_at null).
      // Healthy boards refresh last_seen at least every ~32 h (20 h re-upsert + 12 h Turbo re-send), so 7 days is never a false alarm.
      let staleHidden = null;
      try { await db.update(`listings?closed_at=is.null&last_seen=lt.${new Date(Date.now() - STALE_DAYS * 864e5).toISOString()}`, { closed_at: new Date().toISOString() }); staleHidden = "ok"; }
      catch (e) { staleHidden = "failed"; }
      return res.status(200).json({ runStart: new Date().toISOString(), staleHidden, companies: list.map(({ enabled, discovered, ...c }) => c) });
    }
    // 🗂 Careers Finder (Nov 21, GitHub cc-careers.yml → scripts/cc-careers.mjs): parked companies' careers pages from
    // Common Crawl's archive. Robot only. Nothing goes live here: a result only becomes a new HINT, and the finder
    // re-checks it with the usual proof rules (lib/discover.js). Company websites aren't secret.
    if (b?.action === "parked_list") {
      if (who !== "robot") return res.status(403).json({ error: "Robot only" });
      const rows = await db.selectAllAsAdmin("company_candidates?select=id,company,domain,status&status=in.(no_board,blocked)&domain=not.is.null");
      return res.status(200).json({ companies: rows });
    }
    if (b?.action === "parked_cc") {
      if (who !== "robot") return res.status(403).json({ error: "Robot only" });
      const { ccHint } = await import("../lib/ccfind.js");
      const list = (Array.isArray(b.results) ? b.results : []).slice(0, 200).filter((r) => r && typeof r.id === "string");
      if (!list.length) return res.status(200).json({ queued: 0 });
      const rows = await db.selectAllAsAdmin(`company_candidates?select=id,domain,status,hint,config&id=in.(${list.map((r) => encodeURIComponent(r.id)).join(",")})`);
      const byId = new Map(rows.map((r) => [r.id, r]));
      let queued = 0;
      for (const r of list) {
        const row = byId.get(r.id);
        if (!row || !["no_board", "blocked"].includes(row.status)) continue;
        const h = ccHint(row, r);
        if (!h) continue;
        await db.update(`company_candidates?id=eq.${encodeURIComponent(row.id)}`, { hint: h.hint, config: h.config, status: "pending", checked_at: null });
        queued++;
      }
      return res.status(200).json({ queued });
    }
    if (b?.action === "turbo_save") {
      if (who !== "robot") return res.status(403).json({ error: "Robot only" });
      const { saveResult } = await import("./sync.js");
      const { loadCompanies } = await import("../lib/companies.js");
      const runStart = typeof b.runStart === "string" && !Number.isNaN(Date.parse(b.runStart)) ? new Date(b.runStart).toISOString() : null;
      if (!runStart || !Array.isArray(b.results)) return res.status(400).json({ error: "runStart and results needed" });
      const byId = new Map((await loadCompanies(b.results.slice(0, 60).map((r) => r && r.id).filter(Boolean))).filter((c) => c.enabled).map((c) => [c.id, c]));
      const out = [];
      for (const r of b.results.slice(0, 60)) {
        const cfg = byId.get(r?.id);
        if (!cfg) { out.push({ id: r?.id, skipped: "unknown or disabled company" }); continue; }
        let got;
        if (r.error) got = { error: Object.assign(new Error(String(r.error).slice(0, 500)), r.busy ? { busy: true } : {}) };
        else {
          // only rows for THIS company, with the company name from our own config (never from the payload)
          const listings = (Array.isArray(r.listings) ? r.listings : []).filter((l) => l && typeof l.id === "string" && l.id.startsWith(cfg.id + ":") && typeof l.title === "string" && typeof l.url === "string")
            .map((l) => ({ ...l, company_id: cfg.id, company: cfg.ats === "usajobs" && typeof l.company === "string" && l.company.trim() ? l.company.trim().slice(0, 120) : cfg.listAs || cfg.company }));   // usajobs: the agency
          got = { raw: Math.max(0, +r.raw || 0), listings, partial: r.partial === true };
        }
        const e = await saveResult(cfg, runStart, got);
        out.push({ id: cfg.id, ok: !!e.ok, kept: e.kept_count || 0, busy: !!e.busy, error: e.error || null });
      }
      return res.status(200).json({ saved: out.length, results: out });
    }
    if (b?.action === "botlog") {                         // GitHub-run bots (browser pass, radar) report their runs
      if (who !== "robot" || !BOT_IDS.includes(b.bot)) return res.status(403).json({ error: "Robot only" });
      await logRun(b.bot, b.ok !== false, String(b.summary || "").slice(0, 300), b.stats && typeof b.stats === "object" ? b.stats : null);
      return res.status(200).json({ ok: true });
    }
    try {
      if (b?.id) {                                        // link for an existing company
        const hint = cleanUrl(b.hint);
        if (!hint) return res.status(400).json({ error: "That doesn't look like a link (needs https://…)" });
        await db.update(`company_candidates?id=eq.${encodeURIComponent(b.id)}`, { hint, status: "pending", checked_at: null,
          ...(who === "robot" ? {} : { pasted_at: new Date().toISOString() }),   // Nov 25: an owner pasted this one, off their queue for good
          detail: who === "robot" ? "Browser pass found a job board, robot will verify it" : "Link added, robot will check it within the hour" });
        return res.status(200).json({ ok: true });
      }
      const company = String(b?.company || "").trim().slice(0, 80);
      const domain = cleanDomain(b?.domain);
      const hint = b?.hint ? cleanUrl(b.hint) : null;
      if (company.length < 2 || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return res.status(400).json({ error: "Need a company name and its website (like acme.com)" });
      const key = slug(company).replace(/-(inc|llc|corp|corporation|company|co|group)$/g, "").replace(/-/g, "");
      await db.insert("company_candidates", [{ id: "x-" + slug(company), company, domain, key, hint, source: "Added on /discovery", status: "pending" }]);
      return res.status(200).json({ ok: true });
    } catch (e) {
      const dup = /duplicate|23505/.test(String(e.message));
      if (!dup) console.error("[discovery save]", e);
      return res.status(dup ? 409 : 500).json({ error: dup ? "That company is already on the list" : "Couldn't save" });
    }
  }

  res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=300");
  if (req.query?.boards !== undefined) {
    // Board Scout: which boards/companies we already know (so it only probes new ones)
    try {
      const rows = await db.selectAllAsAdmin("company_candidates?select=company,ats,config,hint");
      const known = new Set();
      const take = (ats, c) => {
        if (!ats || !c) return;
        if (ats === "workday" && c.tenant) known.add(`workday:${String(c.tenant).toLowerCase()}`);
        if (["greenhouse", "lever", "ashby", "smartrecruiters"].includes(ats) && c.token) known.add(`${ats}:${String(c.token).toLowerCase()}`);
        if (ats === "icims" && c.base) { try { known.add("icims:" + new URL(c.base).hostname.split(".")[0].toLowerCase()); } catch {} }
      };
      for (const r of rows) take(r.ats, r.config);
      for (const c of COMPANIES) take(c.ats, c);
      return res.status(200).json({ boards: [...known], names: [...new Set([...rows, ...COMPANIES].map((r) => normName(r.company)))] });
    } catch (e) { console.error("[discovery boards]", e); return res.status(500).json({ error: "Couldn't load boards" }); }
  }
  if (req.query?.logos === "todo") {                      // Logo Finder's work list (robot only)
    if (!isAuthorizedCron(req)) return res.status(403).json({ error: "Robot only" });
    try {
      const lim = Math.max(1, Math.min(600, +req.query.limit || 400));
      const old = new Date(Date.now() - 30 * 864e5).toISOString();
      const rows = await db.selectAsAdmin(`company_candidates?select=id,company,domain,ats,config,hint&status=eq.live&or=(logo_checked_at.is.null,and(logo.eq.none,logo_checked_at.lt.${old}))&order=intern_count.desc.nullslast&limit=${lim}`);
      // one listing link per company: if their job board lives on their own domain, that's the strongest lead
      const urls = {};
      for (let i = 0; i < rows.length; i += 80) {
        const ids = rows.slice(i, i + 80).map((r) => r.id).join(",");
        const ls = await db.selectAsAdmin(`listings?select=company_id,url&company_id=in.(${ids})&limit=400`);
        for (const l of ls) (urls[l.company_id] ||= []).length < 2 && urls[l.company_id].push(l.url);
      }
      return res.status(200).json({ companies: rows.map((r) => ({ ...r, urls: [...(urls[r.id] || []), r.hint].filter(Boolean) })) });
    } catch (e) { console.error("[discovery logos]", e); return res.status(500).json({ error: "Couldn't load the list" }); }
  }
  if (req.query?.health !== undefined) {
    // Watchdog (robot only): is every switched-on bot running and succeeding? Light query: last 3 days of run logs.
    res.setHeader("Cache-Control", "no-store");
    if (!isAuthorizedCron(req)) return res.status(403).json({ error: "Robot only" });
    try {
      const [settings, runs] = await Promise.all([db.selectAsAdmin("bot_settings?select=bot,enabled"),
        db.selectAsAdmin(`bot_runs?select=bot,ran_at,ok,summary&ran_at=gt.${new Date(Date.now() - 6 * 864e5).toISOString()}&order=ran_at.desc&limit=3000`)]);
      const off = new Set(settings.filter((s) => s.enabled === false).map((s) => s.bot));
      const lastWatch = runs.find((r) => r.bot === "watchdog");
      return res.status(200).json({ lastWatchdog: lastWatch ? { at: lastWatch.ran_at, summary: lastWatch.summary } : null, bots: BOTS.filter((b) => !off.has(b.id) && b.id !== "watchdog").map((b) => ({ ...botHealth(b.id, runs.filter((r) => r.bot === b.id)), name: b.name, staleMin: STALE_MIN[b.id], restart: RESTART[b.id] })) });
    } catch (e) { console.error("[discovery health]", e); return res.status(503).json({ error: "Couldn't read bot health" }); }
  }
  // Dec 2026: approved "Add your school" items (public facts + their official link; never who sent them).
  if (req.query?.schooladds !== undefined) {
    try { const items = await approvedSchoolAdds(db); res.setHeader("Cache-Control", "public, max-age=120, s-maxage=600"); return res.status(200).json({ items }); }
    catch { return res.status(503).json({ error: "Couldn't load school additions" }); }
  }
  if (req.query?.bots !== undefined) {
    // Control room. Public callers (GitHub bots reading their switch) get ONLY the on/off switches.
    // Owners (Clerk admin sign-in) and the robot (CRON_SECRET) get everything: users, AI spend, run logs.
    res.setHeader("Cache-Control", "no-store");
    let owner = isAuthorizedCron(req);
    if (!owner && bearer(req)) owner = !!(await adminEmail(req).catch(() => null));
    if (!owner) {
      try {
        const settings = await db.selectAsAdmin("bot_settings?select=bot,enabled");
        const on = Object.fromEntries(settings.map((x) => [x.bot, x.enabled !== false]));
        return res.status(200).json({ public: true, bots: BOTS.map((x) => ({ id: x.id, name: x.name, enabled: on[x.id] !== false })) });
      } catch { return res.status(503).json({ error: "Couldn't load bot switches" }); }
    }
    // Nov 24 (owner): "This week" on /bots. One Postgres function (supabase/week_stats.sql) counts it all; its own request so a
    // slow count never holds up the switches; kept 10 min per server so refreshing /bots doesn't rescan the listings table.
    if (req.query.week !== undefined) {
      if (WEEK.at && Date.now() - WEEK.at < 10 * 6e4) return res.status(200).json(WEEK.data);
      try { WEEK.data = await db.rpc("bot_week_stats"); WEEK.at = Date.now(); return res.status(200).json(WEEK.data); }
      catch (e) {
        const missing = /bot_week_stats|PGRST202|42883|Could not find the function/i.test(String(e?.message));
        console.error("[discovery week]", e?.message);
        return res.status(503).json({ error: missing ? "Run supabase/week_stats.sql in Supabase first." : "Couldn't count this week's numbers. Try again in a minute." });
      }
    }
    // Dec 1 (Maddox): "Audience" on /bots: students, reach, engagement, apply clicks, business side (lib/audience.js).
    // Counts only. Its own request (Clerk paging can take a few seconds); kept 10 min per server.
    if (req.query.audience !== undefined) {
      if (AUD.at && Date.now() - AUD.at < 10 * 6e4) return res.status(200).json(AUD.data);
      try { const { audience } = await import("../lib/audience.js"); AUD.data = await audience(); AUD.at = Date.now(); return res.status(200).json(AUD.data); }
      catch (e) { console.error("[discovery audience]", e?.message); return res.status(503).json({ error: "Couldn't count the audience numbers. Try again in a minute." }); }
    }
    try {
      const [settings, runs, cands, ai, listings, users, feedback] = await Promise.all([
        db.selectAsAdmin("bot_settings?select=bot,enabled,updated_at,updated_by"),
        db.selectAsAdmin(`bot_runs?select=bot,ran_at,ok,summary,stats&ran_at=gt.${new Date(Date.now() - 7 * 864e5).toISOString()}&order=ran_at.desc&limit=1500`),
        db.selectAllAsAdmin("company_candidates?select=id,company,status,verified_at,checked_at,detail"),
        aiSummary().catch(() => null),
        // Nov 16: counted in Postgres (rpc listing_groups) instead of pulling every open listing on each /bots refresh (Supabase egress)
        db.rpc("listing_groups").then((g) => (g || []).map(([company_id, , field, match, kind, n, new24]) => ({ company_id, field, match, kind, n, new24 }))).catch(() => []),
        db.selectAllAsAdmin("user_jobs?select=clerk_user_id,updated_at,apps,starred,resume_path&order=clerk_user_id.asc").catch(() => []),
        db.selectAsAdmin("feedback?select=created_at,handled_at&limit=10000").catch(() => []),
      ]);
      // Whole-system numbers for the live map + "where to spend time"
      const unsupportedBy = {};
      for (const c of cands) if (c.status === "unsupported") { const m = /Uses (.+?)(?:,| —) needs/.exec(c.detail || ""); const k = m ? m[1] : "Other"; unsupportedBy[k] = (unsupportedBy[k] || 0) + 1; }
      const week = Date.now() - 7 * 864e5;
      const eng = listings.filter((l) => l.match), sum = (a, k = "n") => a.reduce((t, l) => t + (l[k] || 0), 0);
      const byField = {}; for (const l of listings) byField[l.field || "untagged"] = (byField[l.field || "untagged"] || 0) + l.n;
      const system = {
        listings: sum(eng), me: sum(eng.filter((l) => l.match === "me")), allMajors: sum(listings), byField,
        companiesWithJobs: new Set(eng.map((l) => l.company_id)).size,
        newListings24h: sum(eng, "new24"),
        users: users.length, activeUsers7d: users.filter((u) => Date.parse(u.updated_at) > week).length,
        applications: users.reduce((n, u) => n + (Array.isArray(u.apps) ? u.apps.length : 0), 0),
        resumes: users.filter((u) => u.resume_path).length,
        feedback: feedback.length, feedback7d: feedback.filter((f) => Date.parse(f.created_at) > week && !f.handled_at).length, feedbackOpen: feedback.filter((f) => !f.handled_at).length,
        unsupportedBy,
      };
      const on = Object.fromEntries(settings.map((x) => [x.bot, x]));
      const counts = {}; for (const c of cands) counts[c.status] = (counts[c.status] || 0) + 1;
      const slugify = (n) => "s-" + String(n).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
      const ids = new Set(cands.map((c) => c.id));
      // Same rule as the finder's refill (api/discover.js): skip ids and exact names already in the queue
      const names = new Set(cands.map((c) => normName(c.company)));
      const backlogLeft = (BACKLOG.companies || []).filter((x) => { const n = normName(x.company); return n.length >= 3 && !ids.has(slugify(x.company)) && !names.has(n); }).length;
      const day = Date.now() - 864e5;
      const recentLive = cands.filter((c) => c.status === "live" && c.verified_at).sort((a, z) => String(z.verified_at).localeCompare(String(a.verified_at))).slice(0, 8).map((c) => ({ company: c.company, at: c.verified_at }));
      return res.status(200).json({
        ai, system,
        bots: BOTS.map((x) => ({ ...x, enabled: on[x.id]?.enabled !== false, changedAt: on[x.id]?.updated_at || null, changedBy: on[x.id]?.updated_by || null,
          // Nov 25: the analyst bots' reports are big; only the newest keeps its full report (older runs keep their totals for trends)
          runs: runs.filter((r) => r.bot === x.id).slice(0, 30).map((r, i) => i && BIG_STATS.has(x.id) && r.stats ? { ...r, stats: { at: r.stats.at, totals: r.stats.totals } } : r) })),
        finder: { counts, queue: counts.pending || 0, backlogLeft, backlogTotal: (BACKLOG.companies || []).length,
          checked24h: cands.filter((c) => c.checked_at && Date.parse(c.checked_at) > day).length,
          live24h: cands.filter((c) => c.status === "live" && c.verified_at && Date.parse(c.verified_at) > day).length, recentLive },
      });
    } catch (e) { console.error("[discovery bots]", e); return res.status(500).json({ error: "Couldn't load the control room" }); }
  }
  try {
    const rows = await db.selectAll("company_candidates?select=id,company,domain,hint,status,ats,detail,intern_count,attempts,checked_at,verified_at,source,priority,pasted_at&order=company.asc,id.asc");
    if (req.query.fresh) res.setHeader("Cache-Control", "no-store");   // the owner queue right after pasting must not come from the CDN
    const counts = {};
    for (const r of rows) counts[r.status] = (counts[r.status] || 0) + 1;
    return res.status(200).json({
      handVerified: COMPANIES.filter((c) => c.enabled).map((c) => c.company),
      counts,
      rows,
    });
  } catch (e) {
    console.error("[discovery]", e);
    return res.status(500).json({ error: "Couldn't load the company list" });
  }
}
