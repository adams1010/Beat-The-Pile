// lib/companies.js — the ONLY place companies come from.
// Each entry is one company's own job system. A feed can only produce jobs for the
// company named here, so the company name on a listing can never be wrong.
//
// enabled:false = board URL not verified yet. Flip to true after you open the board
// and run `node scripts/test-fetchers.mjs <id>` successfully.

export const COMPANIES = [
  // ── US federal government (Nov 16): USAJOBS, every agency's official job board (OPM). Needs USAJOBS_KEY/USAJOBS_EMAIL. ──
  { id: "usajobs", company: "US Federal Government", ats: "usajobs", token: "federal", enabled: true },
  // ── Amazon (Nov 26): amazon.jobs, Amazon's own job site, so the company is proven by source. Not hiring.amazon.com (blocks bots). ──
  { id: "amazon", company: "Amazon", ats: "amazon", token: "amazon", enabled: true },
  // ── SAP SuccessFactors career sites ─────────────────────────────────────────
  { id: "volvo-group",  company: "Volvo Group (Volvo / Mack Trucks)", ats: "successfactors", base: "https://jobs.volvogroup.com",              enabled: true },
  { id: "bwxt",         company: "BWX Technologies (BWXT)",           ats: "successfactors", base: "https://careers.bwxt.com",               enabled: true },
  { id: "westinghouse", company: "Westinghouse Electric",             ats: "successfactors", base: "https://careers.westinghousenuclear.com", enabled: true },
  { id: "l3harris",     company: "L3Harris",                          ats: "successfactors", base: "https://jobs.l3harris.com",              enabled: true },
  { id: "hii-nns",      company: "HII Newport News Shipbuilding",     ats: "successfactors", base: "https://careers.huntingtoningalls.com",  enabled: true },

  // ── Workday ─────────────────────────────────────────────────────────────────
  { id: "boeing",       company: "Boeing",                            ats: "workday", host: "boeing.wd1.myworkdayjobs.com",     tenant: "boeing",     site: "EXTERNAL_CAREERS",              enabled: true },
  // Verified live Nov 1 2026 (intern filter found, postings returned):
  // Dec 4 (owner "Northrop isn't on Beat the Pile"): Northrop moved its careers site from Workday (ngc.wd1, blocked for us since
  // Nov 15) to Eightfold on its own domain jobs.northropgrumman.com (northropgrumman.com/jobs redirects there; Eightfold group "ngc.com").
  // Probed Dec 4: 759 jobs, 28 internships, 24 s.
  { id: "northrop",     company: "Northrop Grumman",                  ats: "eightfold", host: "jobs.northropgrumman.com", domain: "ngc.com", enabled: true },
  { id: "rtx",          company: "RTX (Raytheon / Collins / Pratt)",  ats: "workday", host: "globalhr.wd5.myworkdayjobs.com",   tenant: "globalhr",   site: "REC_RTX_Ext_Gateway",           enabled: true },
  { id: "jnj",          company: "Johnson & Johnson",                 ats: "workday", host: "jj.wd5.myworkdayjobs.com",         tenant: "jj",         site: "JJ",                            enabled: true },
  // Dec 4: Merck + Philips moved off their blocked Workday boards to their own Phenom career sites (same jobs, sites they run)
  { id: "merck",        company: "Merck",                             ats: "phenom", base: "https://jobs.merck.com/us/en", wdOld: { host: "msd.wd5.myworkdayjobs.com", tenant: "msd", site: "SearchJobs" }, enabled: true },
  { id: "philips",      company: "Philips",                           ats: "phenom", base: "https://www.careers.philips.com/na/en", wdOld: { host: "philips.wd3.myworkdayjobs.com", tenant: "philips", site: "jobs-and-careers" }, enabled: true },

  // ── Big names added Dec 4 (owner: "big names like that have to be included"); each read from the company's OWN careers site ──
  { id: "bechtel",      company: "Bechtel",                           ats: "phenom", base: "https://jobs.bechtel.com/us/en", enabled: true },
  { id: "eaton",        company: "Eaton",                             ats: "eightfold", host: "eaton.eightfold.ai", domain: "eaton.com", enabled: true },   // jobs.eaton.com redirects here
  // Dec 5 (pre-med push): HealthChannels' own job sites, ScribeAmerica = the biggest medical-scribe employer (lib/fetchers/astrojobs.js)
  { id: "scribeamerica", company: "ScribeAmerica", ats: "astrojobs", base: "https://jobs.scribeamerica.com/us/en", enabled: true },
  { id: "enabli-health", company: "Enabli Health", ats: "astrojobs", base: "https://jobs.enablihealth.com/us/en", enabled: true },
  { id: "ornl",         company: "Oak Ridge National Laboratory",     ats: "successfactors", base: "https://jobs.ornl.gov", enabled: true },

  // ── Greenhouse / Lever (add startups here once you confirm their board token) ─
  // { id: "gecko", company: "Gecko Robotics", ats: "greenhouse", token: "geckorobotics", enabled: false },
];

// Default view on /jobs. Every US internship is stored; students can pick other states on the page.
export const DEFAULT_STATES = ["VA", "PA"];

/** One fingerprint per job board, so the same board can never be added twice under two names. */
export function boardKey(c) {
  if (c.ats === "workday") return `workday:${c.tenant}/${c.site}`.toLowerCase();
  if (c.ats === "oracle") return `oracle:${c.host}/${c.site}`.toLowerCase();
  if (c.ats === "jibe") { try { return "jibe:" + new URL(c.base).hostname.toLowerCase(); } catch { return "jibe:" + c.base; } }
  if (c.ats === "eightfold") return `eightfold:${c.host}/${c.domain}`.toLowerCase();
  if (c.ats === "icims") { try { return "icims:" + new URL(c.base).hostname.toLowerCase(); } catch { return "icims:" + c.base; } }
  if (c.ats === "astrojobs") { try { return "astrojobs:" + new URL(c.base).hostname.toLowerCase(); } catch { return "astrojobs:" + c.base; } }
  if (c.ats === "phenom") { try { const u = new URL(c.base); return "phenom:" + (u.hostname + u.pathname).toLowerCase().replace(/\/+$/, ""); } catch { return "phenom:" + c.base; } }
  if (c.ats === "avature") return `avature:${c.host}/${c.portal}`.toLowerCase();
  if (c.ats === "taleo") return `taleo:${c.host}/${c.section}`.toLowerCase();
  if (c.ats === "ukg") { const m = String(c.base || "").match(/(?:ultipro\.com|rec\.pro\.ukg\.net)\/([A-Za-z0-9]+)\/JobBoard\/([0-9a-f-]{36})/i); return m ? `ukg:${m[1]}/${m[2]}`.toLowerCase() : `ukg:${c.base}`; }
  if (c.ats === "successfactors") { try { return "sf:" + new URL(c.base).hostname.toLowerCase(); } catch { return "sf:" + c.base; } }
  return `${c.ats}:${c.token}`.toLowerCase();
}

/** Every board a company owns: its current one + the Workday board it moved off (`wdOld`), so that old board is never
 *  added again under another name (Dec 4: Merck/Philips/Trane… moved to Phenom while their Workday clusters are paused). */
export function boardKeys(c) {
  const out = [boardKey(c)];
  if (c && c.wdOld && c.wdOld.tenant) out.push(boardKey({ ats: "workday", ...c.wdOld }));
  return out;
}

/**
 * Hand-verified companies above + companies the discovery robot proved and enabled
 * (table company_candidates). Turn one off any time: set enabled=false in Supabase.
 */
// Nov 16 (Supabase egress): pass `ids` to load only those companies (Turbo saves, link checks) instead of every enabled one.
export async function loadCompanies(only) {
  let found = [];
  try {
    const { db } = await import("./db.js");
    const want = Array.isArray(only) ? [...new Set(only.filter((x) => /^[A-Za-z0-9_.:-]{1,120}$/.test(String(x))))] : null;
    const rows = want
      ? (want.length ? (await Promise.all(Array.from({ length: Math.ceil(want.length / 150) }, (_, i) => want.slice(i * 150, i * 150 + 150))
          .map((chunk) => db.selectAsAdmin(`company_candidates?select=id,company,ats,config&enabled=eq.true&id=in.(${chunk.map((x) => encodeURIComponent(`"${x}"`)).join(",")})`)))).flat() : [])
      : await db.selectAllAsAdmin("company_candidates?select=id,company,ats,config&enabled=eq.true");
    found = rows.filter((r) => r.ats && r.config).map((r) => ({ id: r.id, company: r.company, ats: r.ats, ...r.config, enabled: true, discovered: true }));
  } catch { /* table not created yet → hand-verified list only */ }
  const ids = new Set(COMPANIES.map((c) => c.id));
  const boards = new Set(COMPANIES.flatMap(boardKeys));
  return [...COMPANIES, ...found.filter((f) => !ids.has(f.id) && !boards.has(boardKey(f)))];
}
