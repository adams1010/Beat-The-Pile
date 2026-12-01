// School research robot (Dec 2026, owner: "make sure every school has each feature").
// Runs on GitHub (school-research.yml); the Claude workspace can't reach school websites.
// For each target school (biggest ~100 campus schools + every Virginia school) it looks for, on the school's OWN
// public pages only: (1) its career center page, (2) career fair pages + date snippets near the word "fair",
// (3) a public Engage (Campus Labs) club directory and its career-related organizations.
// It never signs in, never reads Handshake/Swapcard, honors robots.txt, and only writes a research file for a person
// to review. Nothing goes live from here: fairs and clubs are added by hand, each with its source link.
// Usage: node scripts/school-research.mjs [--limit=N] [--only=unitid,unitid] > research.json
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const UA = "BeatThePileBot/1.0 (+https://www.beatthepile.com/help/; school research, robots.txt honored)";
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || "").split("=")[1];
const ONLINE = /western governors|southern new hampshire|university of phoenix|purdue university global|capella|walden|global campus|excelsior|american public university|ashford|colorado technical university|strayer|national university|\bonline\b/i;

export function targets(schools, domains, top = 100) {
  const campus = schools.filter((s) => !ONLINE.test(s[1]) && domains[String(s[0])]);
  const big = [...campus].sort((a, b) => b[5] - a[5]).slice(0, top);
  const va = campus.filter((s) => s[4] === "VA");
  const seen = new Set(), out = [];
  for (const s of [...big, ...va]) if (!seen.has(s[0])) { seen.add(s[0]); out.push({ u: s[0], name: s[1], alias: s[2], state: s[4], size: s[5], d: domains[String(s[0])] }); }
  return out;
}

const robots = new Map();
async function allowed(url) {
  const u = new URL(url);
  if (!robots.has(u.host)) robots.set(u.host, get(`${u.protocol}//${u.host}/robots.txt`, 8000, true).then((r) => parseRobots(r?.ok ? r.text : "")).catch(() => []));
  const rules = await robots.get(u.host);
  return !rules.some((p) => p && (u.pathname + u.search).startsWith(p));
}
export function parseRobots(txt) {
  const out = []; let mine = false, any = false;
  for (const raw of String(txt).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim(); if (!line) continue;
    const [k, ...v] = line.split(":"), val = v.join(":").trim(), key = k.trim().toLowerCase();
    if (key === "user-agent") { if (any) { mine = false; any = false; } mine = mine || val === "*" || /beatthepile/i.test(val); }
    else { any = true; if (mine && key === "disallow" && val) out.push(val.replace(/\*.*$/, "")); }
  }
  return out;
}

async function get(url, ms = 15000, skipRobots = false) {
  try {
    if (!skipRobots && !(await allowed(url))) return { ok: false, status: "robots" };
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,application/json;q=0.9,*/*;q=0.5" }, redirect: "follow", signal: AbortSignal.timeout(ms) });
    const ct = r.headers.get("content-type") || "";
    if (!/html|json|text/.test(ct)) return { ok: false, status: r.status };
    const text = (await r.text()).slice(0, 1_500_000);
    return { ok: r.ok, status: r.status, url: r.url, text };
  } catch (e) { return { ok: false, status: String(e.name || e.message).slice(0, 40) }; }
}

const strip = (h) => String(h).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#8211;|&ndash;/g, "-").replace(/&#8217;|&rsquo;/g, "'").replace(/\s+/g, " ").trim();
const titleOf = (h) => strip((String(h).match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "").slice(0, 120);
export function links(html, base) {
  const out = [];
  for (const m of String(html).matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try { const u = new URL(m[1].trim(), base); if (!/^https?:$/.test(u.protocol)) continue; out.push({ href: u.href.replace(/#.*$/, ""), text: strip(m[2]).slice(0, 100) }); } catch {}
  }
  return out;
}
const regDom = (h) => h.replace(/^www\./, "").split(".").slice(-2).join(".");
const onSchool = (href, d) => { try { return regDom(new URL(href).host) === regDom(d); } catch { return false; } };

const MON = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
const DATE = new RegExp(`${MON}\\s+\\d{1,2}(?:\\s*[-–]\\s*\\d{1,2})?(?:,?\\s*20\\d\\d)?|\\b\\d{1,2}/\\d{1,2}/20?\\d\\d\\b`, "i");
export function fairSnips(text, max = 8) {
  const out = [], seen = new Set();
  for (const m of text.matchAll(/(career|job|internship|engineering|business|health|teacher|education|stem|tech\w*|science|government|nonprofit)?\s*(fair|expo)\b/gi)) {
    const at = m.index, win = text.slice(Math.max(0, at - 160), at + 200);
    const here = text.slice(Math.max(0, at - 2), at + m[0].length + 12);
    if (!DATE.test(win) || /fair (use|share|housing|value|trade)\b|affair/i.test(here)) continue;
    const s = win.replace(/\s+/g, " ").trim(), k = s.slice(0, 60);
    if (seen.has(k)) continue; seen.add(k); out.push(s); if (out.length >= max) break;
  }
  return out;
}

const CAREER_TEXT = /career (center|services|development|education|success|engagement|planning|& |and )|careers? (office|hub)|center for career|career connections|hireahokie|career/i;
async function careerSite(t) {
  const d = t.d.replace(/^www\./, ""), tries = [`https://career.${d}/`, `https://careers.${d}/`, `https://careercenter.${d}/`, `https://www.${d}/career-center/`, `https://www.${d}/career-services/`, `https://www.${d}/careers/`, `https://www.${d}/career/`];
  const home = await get(`https://www.${d}/`);
  const fromHome = home.ok ? links(home.text, home.url).filter((l) => onSchool(l.href, d) && CAREER_TEXT.test(l.text) && !/jobs at|employment at|work at|human resources|hr\.|faculty position|staff position/i.test(l.text + l.href)).map((l) => l.href) : [];
  for (const u of [...new Set([...fromHome.slice(0, 4), ...tries])]) {
    const r = await get(u); if (!r.ok) continue;
    const ti = titleOf(r.text);
    if (/career/i.test(ti + r.url) && !/human resources|employment opportunities|job openings at|work at /i.test(ti)) return { url: r.url, title: ti, html: r.text };
  }
  return null;
}

async function fairs(t, site) {
  const d = t.d.replace(/^www\./, ""), out = [];
  const cand = links(site.html, site.url).filter((l) => onSchool(l.href, d) && /fair|expo/i.test(l.text + " " + l.href) && !/fair (use|housing)|affair/i.test(l.text));
  const own = { url: site.url, title: site.title, snips: fairSnips(strip(site.html), 4) };
  if (own.snips.length) out.push(own);
  for (const l of [...new Map(cand.map((c) => [c.href, c])).values()].slice(0, 5)) {
    const r = await get(l.href); if (!r.ok) continue;
    const snips = fairSnips(strip(r.text)); out.push({ url: r.url, title: titleOf(r.text), link: l.text, snips });
  }
  return out;
}

const CLUB_CAT = /professional|pre-?professional|engineering|academic|career|business|pre-?health|pre-?med|pre-?law|competition|design|stem|science|technology|computing|honor society/i;
const CLUB_NAME = /society of|association of|institute of|engineers|\bIEEE\b|\bASME\b|\bSHPE\b|\bNSBE\b|\bSWE\b|AIChE|\bASCE\b|\bAIAA\b|\bACM\b|investment|consulting|marketing|accounting|finance|pre-?med|pre-?law|pre-?health|pre-?dental|pre-?pharm|pre-?vet|pre-?PA|robotic|formula|baja|solar|rocket|hack|data science|\bAMA\b|\bDECA\b|delta sigma pi|alpha kappa psi|phi beta lambda|entrepreneur|design team|motorsport|concrete canoe|steel bridge|nursing|educat(or|ion) club|psychology club|\bPRSSA\b|journalism|real estate|supply chain|cyber/i;
async function engage(t) {
  const d = t.d.replace(/^www\./, ""), stem = d.split(".").slice(-2)[0];
  for (const host of [`${stem}.campuslabs.com`]) {
    const api = `https://${host}/engage/api/discovery/search/organizations?orderBy%5B0%5D=UpperName%20asc&top=1000&filter=&query=&skip=0`;
    const r = await get(api, 20000);
    if (!r.ok || !/^\s*\{/.test(r.text)) continue;
    let j; try { j = JSON.parse(r.text); } catch { continue; }
    const all = j.value || [];
    const orgs = all.filter((o) => CLUB_CAT.test((o.CategoryNames || []).join(" ")) || CLUB_NAME.test(o.Name || ""))
      .filter((o) => !/^(alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|omicron|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega)( |$)/i.test(o.Name || "") || CLUB_NAME.test(o.Name || ""))
      .map((o) => ({ n: o.Name, k: o.WebsiteKey, c: (o.CategoryNames || []).slice(0, 3), s: strip(o.Summary || o.Description || "").slice(0, 280) }));
    return { host, total: all.length, orgs };
  }
  return null;
}

async function one(t) {
  const site = await careerSite(t);
  const rec = { u: t.u, name: t.name, alias: t.alias, state: t.state, size: t.size, d: t.d, career: site ? { url: site.url, title: site.title } : null };
  if (site) rec.fairs = await fairs(t, site);
  rec.engage = await engage(t);
  return rec;
}

async function main() {
  const schools = JSON.parse(fs.readFileSync(ROOT + "schools/index.json", "utf8"));
  const domains = JSON.parse(fs.readFileSync(ROOT + "schools/domains.json", "utf8"));
  let list = targets(schools, domains);
  const only = arg("only"); if (only) { const want = new Set(only.split(",").map(Number)); list = targets(schools, domains, 4000).filter((t) => want.has(t.u)); }
  const lim = +arg("limit"); if (lim) list = list.slice(0, lim);
  const out = [], q = [...list], t0 = Date.now();
  await Promise.all(Array.from({ length: 10 }, async () => { while (q.length) { const t = q.shift(); try { out.push(await one(t)); } catch (e) { out.push({ u: t.u, name: t.name, error: String(e.message).slice(0, 80) }); } } }));
  out.sort((a, b) => (b.size || 0) - (a.size || 0));
  const file = arg("out") || "research.json";
  fs.writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), secs: Math.round((Date.now() - t0) / 1000), n: out.length, schools: out }));
  console.log(`schools ${out.length} · career pages ${out.filter((r) => r.career).length} · with fair dates ${out.filter((r) => (r.fairs || []).some((f) => f.snips.length)).length} · engage ${out.filter((r) => r.engage).length} · ${Math.round((Date.now() - t0) / 1000)} s`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
