// Builds data/more-employers.json (Dec 1 2026, owner: "lets do all 3"): two more lists for the Company Finder to work through
// once wanted.json and the SimplifyJobs backlog are done. Names + websites only; nothing goes live until the finder proves
// the company's own job board (same proof rules as everyone else).
//  1. Colleges as employers: every US campus school in schools/index.json with a website (schools/domains.json) and 200+
//     degrees a year (they post student jobs, research assistant and entry-level staff jobs). Online-only schools left out.
//  2. Public companies: every SEC-listed US company in companies/names.json (tickers), minus SPACs, funds, trusts, ADRs and
//     foreign over-the-counter listings. No website on file: the finder finds it (guessDomain: the site must carry the full name).
// Run: node scripts/build-more-employers.mjs
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const rd = (p) => JSON.parse(fs.readFileSync(ROOT + p, "utf8"));

export const ONLINE = /western governors|southern new hampshire|university of phoenix|purdue university global|capella|walden|global campus|excelsior|american public university|ashford|colorado technical university|strayer|\bonline\b/i;
export function colleges(schools, domains) {
  return schools.filter((s) => s[5] >= 200 && domains[String(s[0])] && !ONLINE.test(s[1]))
    .sort((a, b) => b[5] - a[5])
    .map((s) => ({ company: s[1].replace(/-Main Campus$| Campus Immersion$/, ""), domain: String(domains[String(s[0])]).replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, ""), unitid: s[0],
      priority: Math.min(30, 12 + Math.round(Math.log10(s[5]) * 4)), src: "Colleges as employers (IPEDS)" }));
}
const NOT_EMPLOYER = /\b(acquisition|acquisitions|spac|fund|funds|etf|trust|trusts|royalt\w*|warrants?|units?|adr|ads|depositary|capital corp|bdc|income|municipal|portfolio|index|notes?|preferred|merger|blank check|shell)\b|\/\s*adr|\bL\.?P\.?$/i;
export function publicCompanies(names) {
  return names.filter((x) => x.length > 1)
    .filter(([name]) => !NOT_EMPLOYER.test(name) && /[a-z]{3}/i.test(name) && name.length <= 60)
    // a foreign OTC listing has only 5-letter tickers ending in F or Y; keep anything with a normal US ticker
    .filter(([, ...tk]) => tk.some((t) => /^[A-Z]{1,4}$/.test(t) || (/^[A-Z]{5}$/.test(t) && !/[FY]$/.test(t))))
    .map(([name]) => ({ company: name, priority: 8, src: "Public companies (SEC list)" }));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const c = colleges(rd("schools/index.json"), rd("schools/domains.json"));
  const p = publicCompanies(rd("companies/names.json"));
  fs.writeFileSync(ROOT + "data/more-employers.json", JSON.stringify({ built: new Date().toISOString().slice(0, 10), why: "Colleges as employers (IPEDS, 200+ degrees/yr, with a website) + SEC-listed US public companies. The finder proves every board before anything shows.", count: c.length + p.length, companies: [...c, ...p] }) + "\n");
  console.log(`colleges ${c.length} · public companies ${p.length}`);
}
