// Builds /schools/colors.json = the two main colors of every school a student can pick (sign-up, /u/ profile), for the
// small "school touches" in nav.js (Dec 6 2026, owner: "every school that is an option to sign up for").
//
//   node scripts/build-school-colors.mjs <cache dir>        (fetches what the cache doesn't have yet, then builds)
//
// Where each school's colors come from, best first:
//   1. data/school-colors-checked.json: checked by hand against the school's own brand page (url kept as the source)
//   2. Wikipedia's Module:College color/data: athletic colors with a citation each, found through the team name the
//      school's infobox links or names (e.g. Virginia Tech → "Virginia Tech Hokies" → 861F41 + E87722)
//   3. the color boxes in the school's Wikipedia infobox ("colors = {{color box|#861F41}} …"), in their order
//   4. color names written in that infobox ("Maroon and gold") → standard web values for those names
// No colors found = no entry (the school keeps the regular Beat the Pile look). Nothing is guessed from a logo or a name.
// US schools: IPEDS id → Wikipedia article through Wikidata (P1771), else the article named like the school, kept only
// when its infobox names the school's state. Schools outside the US (schools/world.json): the article named like the
// school, kept only when it names the school's country. Keys: US = unitid, world = "w:" + norm(name) (same norm as nav.js).
//
// Output: { key: [short name, main "#RRGGBB", second "#RRGGBB", source] }. Source = a https url (hand-checked) or
// the Wikipedia article title.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { shortSchool } from "../lib/schools.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ARGS = process.argv.slice(2), US_ONLY = ARGS.includes("--us-only");   // --us-only: skip schools/world.json (keeps its old entries)
const CACHE = ARGS.find((a) => !a.startsWith("--")) || path.join(ROOT, ".school-colors-cache");
fs.mkdirSync(CACHE, { recursive: true });
const UA = { "User-Agent": "btp-build/1.0 (school colors build)" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const C = (f) => path.join(CACHE, f);

export const norm = (n) => String(n || "").toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

// ── fetching (polite: one request at a time, 50 articles per request, honors 429 Retry-After) ──
async function wikidataMap(){
  if (fs.existsSync(C("map.json"))) return readJ(C("map.json"));
  const q = `SELECT ?ipeds ?art WHERE { ?item wdt:P1771 ?ipeds. ?art schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>. }`;
  for (let t = 0; t < 5; t++) {
    const r = await fetch("https://query.wikidata.org/sparql?query=" + encodeURIComponent(q), { headers: { ...UA, Accept: "application/sparql-results+json" } });
    if (r.ok) { const j = await r.json(), m = {};
      for (const b of j.results.bindings) m[b.ipeds.value] = decodeURIComponent(b.art.value.replace("https://en.wikipedia.org/wiki/", "")).replace(/_/g, " ");
      fs.writeFileSync(C("map.json"), JSON.stringify(m)); return m; }
    await sleep(20000);
  }
  throw new Error("Wikidata didn't answer");
}
async function infoboxes(file, rows){   // rows = [[key, title, extra]]
  const out = readJ(C(file), {}), todo = rows.filter(([k]) => !(k in out));
  for (let i = 0; i < todo.length; i += 50) {
    const chunk = todo.slice(i, i + 50);
    const body = new URLSearchParams({ action: "query", format: "json", formatversion: "2", prop: "revisions", rvprop: "content", rvslots: "main", redirects: "1", maxlag: "5", titles: chunk.map((r) => r[1]).join("|") });
    let j = null;
    for (let t = 0; t < 8 && !j; t++) {
      try { const r = await fetch("https://en.wikipedia.org/w/api.php", { method: "POST", headers: { ...UA, "Content-Type": "application/x-www-form-urlencoded" }, body });
        if (r.status === 429 || r.status >= 500) { await sleep((+r.headers.get("retry-after") || 15) * 1000); continue; }
        const x = await r.json(); if (x.error) { await sleep(10000); continue; } j = x; } catch { await sleep(5000); }
    }
    if (!j) continue;
    const map = new Map(); for (const n of [...(j.query.normalized || []), ...(j.query.redirects || [])]) map.set(n.from, n.to);
    const pages = new Map((j.query.pages || []).map((p) => [p.title, p]));
    for (const [k, title, extra] of chunk) {
      let tt = title; for (let q = 0; q < 3 && map.has(tt); q++) tt = map.get(tt);
      const w = pages.get(tt)?.revisions?.[0]?.slots?.main?.content || "", cut = w.search(/\n==[^=]/);
      const head = w.slice(0, cut > 0 ? cut : 30000).slice(0, 30000);
      out[k] = /colou?rs\s*=/.test(head) ? { t: tt, x: extra, w: head } : 0;
    }
    if ((i / 50) % 10 === 0) { fs.writeFileSync(C(file), JSON.stringify(out)); console.log(file, i + chunk.length, "/", todo.length); }
    await sleep(1000);
  }
  fs.writeFileSync(C(file), JSON.stringify(out));
  return out;
}
// which titles have an article at all (cheap: no page text), so the slow text requests only ask for real articles
async function existing(file, rows){
  const have = readJ(C(file), null); if (have) return rows.filter(([k]) => have.includes(k));
  const keep = [];
  for (let i = 0; i < rows.length; i += 50) {
    const chunk = rows.slice(i, i + 50);
    const body = new URLSearchParams({ action: "query", format: "json", formatversion: "2", prop: "pageprops", ppprop: "disambiguation", redirects: "1", titles: chunk.map((r) => r[1]).join("|") });
    let j = null;
    for (let t = 0; t < 8 && !j; t++) {
      try { const r = await fetch("https://en.wikipedia.org/w/api.php", { method: "POST", headers: { ...UA, "Content-Type": "application/x-www-form-urlencoded" }, body });
        if (r.status === 429 || r.status >= 500) { await sleep((+r.headers.get("retry-after") || 15) * 1000); continue; } j = await r.json(); } catch { await sleep(5000); }
    }
    if (!j) { keep.push(...chunk.map((r) => r[0])); continue; }
    const map = new Map(); for (const n of [...(j.query.normalized || []), ...(j.query.redirects || [])]) map.set(n.from, n.to);
    const pages = new Map((j.query.pages || []).map((p) => [p.title, p]));
    for (const [k, title] of chunk) { let tt = title; for (let q = 0; q < 3 && map.has(tt); q++) tt = map.get(tt);
      const p = pages.get(tt); if (p && !p.missing && !p.invalid && !(p.pageprops && "disambiguation" in p.pageprops)) keep.push(k); }
    if ((i / 50) % 20 === 0) console.log(file, i + chunk.length, "/", rows.length);
    await sleep(300);
  }
  fs.writeFileSync(C(file), JSON.stringify(keep));
  return rows.filter(([k]) => keep.includes(k));
}
async function collegeColors(){
  let lua = fs.existsSync(C("college-color.lua")) ? fs.readFileSync(C("college-color.lua"), "utf8") : "";
  for (let t = 0; t < 5 && !lua.startsWith("return"); t++) {
    const r = await fetch("https://en.wikipedia.org/w/index.php?title=Module:College_color/data&action=raw", { headers: UA });
    lua = r.ok ? await r.text() : ""; if (!lua.startsWith("return")) await sleep(20000);
  }
  if (!lua.startsWith("return")) throw new Error("Module:College color/data didn't load");
  fs.writeFileSync(C("college-color.lua"), lua);
  return parseCollegeColors(lua);
}

// ── parsing ──
// Module:College color/data rows: ["Team"] = {"861F41", "FFFFFF", "E87722", name1="…", name3="…", cite=…} or an alias
// ["Old name"] = "Team". The named slots are the school's real colors (the others are text/background helpers).
export function parseCollegeColors(lua){
  const teams = new Map(), alias = new Map();
  for (const line of lua.split("\n")) {
    let m = line.match(/^\s*\["([^"]+)"\]\s*=\s*"([^"]+)"/); if (m) { alias.set(m[1], m[2]); continue; }
    m = line.match(/^\s*\["([^"]+)"\]\s*=\s*\{(.*)\}/); if (!m) continue;
    const hexes = [...m[2].matchAll(/(?:^|,)\s*"([0-9A-Fa-f]{6})"/g)].map((x) => x[1].toUpperCase());
    if (!hexes.length) continue;
    const named = [1, 2, 3, 4].filter((n) => new RegExp(`name${n}\\s*=`).test(m[2])).map((n) => hexes[n - 1]).filter(Boolean);
    const cols = named.length ? named : [hexes[0], hexes[2] || hexes[1]].filter(Boolean);
    teams.set(m[1], cols.map((h) => "#" + h));
  }
  const get = (t) => { for (let i = 0; i < 4 && alias.has(t); i++) t = alias.get(t); return teams.get(t) || null; };
  return { get, size: teams.size };
}

// standard web values for color names written in infoboxes (only used when the infobox has no color boxes)
export const NAMED = {
  "chicago maroon": "#861F41", "burnt orange": "#CC5500", "vegas gold": "#C5B358", "old gold": "#CFB53B", "athletic gold": "#FFB81C",
  "columbia blue": "#9BDDFF", "carolina blue": "#4B9CD3", "powder blue": "#B0E0E6", "sky blue": "#87CEEB", "light blue": "#ADD8E6",
  "royal blue": "#4169E1", "navy blue": "#000080", "dark blue": "#00008B", "kelly green": "#4CBB17", "forest green": "#228B22",
  "hunter green": "#355E3B", "dark green": "#006400", "cardinal red": "#C41E3A", "scarlet": "#FF2400", "crimson": "#DC143C", "cardinal": "#C41E3A",
  "garnet": "#733635", "maroon": "#800000", "burgundy": "#800020", "wine": "#722F37", "navy": "#000080", "midnight blue": "#191970",
  "purple": "#800080", "violet": "#8F00FF", "lavender": "#E6E6FA", "gold": "#FFD700", "yellow": "#FFFF00", "orange": "#FFA500",
  "red": "#FF0000", "blue": "#0000FF", "green": "#008000", "black": "#000000", "white": "#FFFFFF", "silver": "#C0C0C0",
  "gray": "#808080", "grey": "#808080", "teal": "#008080", "turquoise": "#40E0D0", "brown": "#964B00", "tan": "#D2B48C",
  "copper": "#B87333", "bronze": "#CD7F32", "pink": "#FFC0CB", "cream": "#FFFDD0", "ivory": "#FFFFF0", "emerald": "#50C878",
  "aqua": "#00FFFF", "cyan": "#00FFFF", "magenta": "#FF00FF", "olive": "#808000", "azure": "#007FFF", "cobalt": "#0047AB",
  "sapphire": "#0F52BA", "ruby": "#E0115F", "jade": "#00A86B", "amber": "#FFBF00", "rust": "#B7410E", "charcoal": "#36454F",
};
const NAME_RE = new RegExp(`\\b(${Object.keys(NAMED).sort((a, b) => b.length - a.length).join("|")})\\b`, "gi");
// CSS names a {{color box|…}} may use (Wikipedia renders them with these values)
const CSS = { ...NAMED, darkgray: "#A9A9A9", darkgrey: "#A9A9A9", lightgray: "#D3D3D3", lightgrey: "#D3D3D3", darkred: "#8B0000",
  darkblue: "#00008B", darkgreen: "#006400", navyblue: "#000080", royalblue: "#4169E1", forestgreen: "#228B22", gold: "#FFD700",
  goldenrod: "#DAA520", darkorange: "#FF8C00", orangered: "#FF4500", firebrick: "#B22222", darkviolet: "#9400D3", indigo: "#4B0082",
  rebeccapurple: "#663399", steelblue: "#4682B4", dodgerblue: "#1E90FF", deepskyblue: "#00BFFF", lightskyblue: "#87CEFA",
  seagreen: "#2E8B57", limegreen: "#32CD32", lime: "#00FF00", darkslategray: "#2F4F4F", slategray: "#708090", khaki: "#F0E68C",
  beige: "#F5F5DC", wheat: "#F5DEB3", chocolate: "#D2691E", sienna: "#A0522D", saddlebrown: "#8B4513", tomato: "#FF6347",
  coral: "#FF7F50", salmon: "#FA8072", orchid: "#DA70D6", plum: "#DDA0DD", mediumblue: "#0000CD", cornflowerblue: "#6495ED" };
const hexOf = (v) => { v = String(v || "").trim().toLowerCase().replace(/\s+/g, " ");
  let m = v.match(/^#?([0-9a-f]{6})$/); if (m) return "#" + m[1].toUpperCase();
  m = v.match(/^#([0-9a-f]{3})$/); if (m) return "#" + m[1].split("").map((c) => c + c).join("").toUpperCase();
  return CSS[v] || CSS[v.replace(/ /g, "")] || null; };

// the infobox "colors =" value, without refs/comments
export function colorsField(w){
  const m = w.match(/\|\s*colou?rs\s*=([\s\S]*?)(?=\n\s*\||\n\}\})/i); if (!m) return "";
  return m[1].replace(/<!--[\s\S]*?-->/g, "").replace(/<ref[^>]*\/>/gi, "").replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "").trim();
}
// team names the infobox points at (for Module:College color): color templates first, then the nickname/athletics links
export function teamNames(w, field){
  const out = [];
  for (const m of field.matchAll(/\{\{\s*college colou?r[^|}]*\|([^}]*)\}\}/gi)) {
    const parts = m[1].split("|").map((p) => p.trim()); const t = parts.find((p) => /^team\s*=/i.test(p));
    out.push((t ? t.replace(/^team\s*=\s*/i, "") : parts.find((p) => !p.includes("="))) || "");
  }
  for (const f of ["athletics_nickname", "nickname", "athletics", "sports_nickname", "mascot"]) {
    const m = w.match(new RegExp(`\\|\\s*${f}\\s*=([^\\n]*)`, "i")); if (!m) continue;
    for (const l of m[1].matchAll(/\[\[([^\]|#]+)/g)) out.push(l[1].trim());
  }
  return out.filter(Boolean);
}
// the colors written in the infobox field, in order: color boxes (hex or CSS name), else color names in the text
export function fieldColors(field){
  const boxes = [];
  for (const m of field.matchAll(/\{\{\s*(?:colou?r ?box|colorbox|colour box|legend inline|legend)\s*\|([^|}]+)/gi)) { const h = hexOf(m[1]); if (h) boxes.push(h); }
  for (const m of field.matchAll(/(?:^|[\s:;"'=])#([0-9a-fA-F]{6})\b/g)) { const h = "#" + m[1].toUpperCase(); if (!boxes.includes(h)) boxes.push(h); }
  if (boxes.length) return { cols: boxes, how: "box" };
  const text = field.replace(/\{\{[\s\S]*?\}\}/g, " ").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1");
  const names = [...text.matchAll(NAME_RE)].map((m) => NAMED[m[1].toLowerCase()]);
  return { cols: names, how: "name" };
}
const lum = (h) => { const n = parseInt(h.slice(1), 16), f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f((n >> 16) & 255) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };
const con = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// two colors: the first, then the first one that looks different from it (else white)
export function pair(cols){
  const u = [...new Set(cols.filter(Boolean))]; if (!u.length) return null;
  const main = u[0], second = u.slice(1).find((c) => con(c, main) > 1.15) || u[1] || "#FFFFFF";
  if (main === "#FFFFFF" && second === "#FFFFFF") return null;
  return main === "#FFFFFF" ? [second, main] : [main, second];   // white is never the main color
}
export function shortName(title){ return String(title).replace(/\s*\([^)]*\)\s*$/, "").trim(); }
export function colorsFor(entry, cc){
  if (!entry || !entry.w) return null;
  const field = colorsField(entry.w);
  for (const t of teamNames(entry.w, field)) { const c = cc && cc.get(t); if (c) { const p = pair(c); if (p) return { p, how: "team" }; } }
  const f = fieldColors(field); const p = pair(f.cols); return p ? { p, how: f.how } : null;
}

const STATES = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico", GU: "Guam", VI: "Virgin Islands", AS: "American Samoa", MP: "Northern Mariana Islands", FM: "Micronesia", MH: "Marshall Islands", PW: "Palau" };

async function main(){
  const us = readJ(path.join(ROOT, "schools/index.json"), []), world = readJ(path.join(ROOT, "schools/world.json"), []);
  const checked = readJ(path.join(ROOT, "data/school-colors-checked.json"), {});
  const map = await wikidataMap();
  const ids = new Set(us.map((r) => String(r[0])));
  const viaWd = await infoboxes("us.json", us.filter((r) => map[r[0]]).map((r) => [String(r[0]), map[r[0]], r[4]]));
  const byName = us.filter((r) => !map[r[0]]).map((r) => [String(r[0]), r[1], r[4]]);
  const viaName = await infoboxes("us-name.json", await existing("us-name-exist.json", byName));
  const wRows = world.map(([n, c]) => ["w:" + norm(n), n, c]);
  const ww = US_ONLY ? {} : await infoboxes("world.json", await existing("world-exist.json", wRows));
  const old = readJ(path.join(ROOT, "schools/colors.json"), {});
  const cc = await collegeColors();
  const out = {}, how = { checked: 0, team: 0, box: 0, name: 0 };
  for (const r of us) {
    const id = String(r[0]);
    if (checked[id]) { out[id] = checked[id]; how.checked++; continue; }
    let e = viaWd[id];
    if (!e && viaName[id]) { const st = STATES[r[4]]; if (st && viaName[id].w.includes(st)) e = viaName[id]; }   // same name, same state
    const c = colorsFor(e, cc); if (!c) continue;
    const a = shortSchool(id), b = shortName(e.t);   // the chip's name: our short name ("Virginia Tech") when it's shorter
    out[id] = [a && a !== String(id) && a.length < b.length ? a : b, c.p[0], c.p[1], e.t]; how[c.how]++;
  }
  for (const [n, country] of world) {
    const k = "w:" + norm(n), e = ww[k];
    if (US_ONLY) { if (old[k]) out[k] = old[k]; continue; }
    if (!e || out[k]) continue;
    if (!country || !e.w.includes(country)) continue;   // the article must name the school's country
    const c = colorsFor(e, cc); if (!c) continue;
    out[k] = [shortName(e.t), c.p[0], c.p[1], e.t]; how[c.how]++;
  }
  const sorted = Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]));
  fs.writeFileSync(path.join(ROOT, "schools/colors.json"), JSON.stringify(sorted));
  const nUs = Object.keys(out).filter((k) => ids.has(k)).length;
  console.log(`US ${nUs}/${us.length} · world ${Object.keys(out).length - nUs}/${world.length} ·`, how, "·", cc.size, "teams in Module:College color");
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
