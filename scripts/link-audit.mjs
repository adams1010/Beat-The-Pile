// Dec 2 2026 (owner: "go through an in-depth search to make sure all clicks go to the perfect place").
// Opens every page as a signed-out visitor, a student and an employer (layout-preview.mjs serves the site on the fake database),
// collects every link, then checks: the path exists (file, folder or one of vercel.json's rewrites), a #section exists on the
// page it points at, homepage #screens are real screens, and pages that should send a role elsewhere do (employers off student
// pages, students never stuck on a business home). Usage: node scripts/link-audit.mjs http://localhost:8790 [--json]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const puppeteer = (await import(createRequire(path.join(ROOT, "package.json")).resolve("puppeteer-core"))).default;
const BASE = process.argv[2] || "http://localhost:8790", JSON_OUT = process.argv.includes("--json");
const CHROME = process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => fs.existsSync(p));

const SKIP = /^(node_modules|\.git|tests|scripts|lib|api|data|supabase|vendor|fonts|icons|brand|i18n|docs|src|\.github|\.turbo-cache)$/;
const pages = ["/"];
(function walk(d, rel) { for (const f of fs.readdirSync(d, { withFileTypes: true })) {
  if (!f.isDirectory() || (!rel && SKIP.test(f.name))) continue;
  const r = rel + f.name + "/"; if (fs.existsSync(path.join(d, f.name, "index.html"))) pages.push("/" + r); walk(path.join(d, f.name), r);
} })(ROOT, "");
const ROUTES = (fs.readFileSync(path.join(ROOT, "src/home.jsx"), "utf8").match(/const ROUTES\s*=\s*\[([^\]]*)\]/) || [, ""])[1].match(/"([a-z]+)"/g)?.map((x) => x.slice(1, -1)) || [];

const exists = (p) => {
  if (/^\/(u|co)\/[a-z0-9-]+\/?$/i.test(p) || /^\/(r|c)\/[^/]+$/.test(p) || /^\/internships(\/[a-z0-9-]+){0,2}\/?$/.test(p) || p === "/sitemap.xml" || p.startsWith("/api/")) return true;
  const f = path.join(ROOT, decodeURIComponent(p)); if (!f.startsWith(ROOT)) return false;
  try { return fs.statSync(f).isDirectory() ? fs.existsSync(path.join(f, "index.html")) : true; } catch { return false; }
};
const STUDENT_ONLY = ["/", "/jobs/", "/season/", "/fair/", "/radar/", "/demo/", "/u/", "/business/", "/internship/", "/tracker/"];

const b = await puppeteer.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const tokens = { student: await (await fetch(BASE + "/__token")).text(), employer: await (await fetch(BASE + "/__token?as=employer")).text() };
async function open(mode, url, wait = 1400){
  const pg = await b.newPage(); await pg.setViewport({ width: 1280, height: 900 });
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e.message).slice(0, 160)));
  await pg.evaluateOnNewDocument((mode, tk) => {
    localStorage.setItem("btp_consent", "necessary");
    if (mode === "out") return;
    localStorage.setItem("btp_role", mode === "employer" ? "employer" : "student"); localStorage.setItem("btp_me", "1");
    const role = mode === "employer" ? "employer" : "student";
    const user = { id: "u", firstName: "Test", fullName: "Test User", imageUrl: "", primaryEmailAddress: { emailAddress: "test@example.com" }, emailAddresses: [], unsafeMetadata: { role }, publicMetadata: {}, update: async () => ({}), reload: async () => ({}) };
    const session = { id: "s", getToken: async () => tk, user };
    const C = { loaded: true, load: async () => {}, user, session, client: { activeSessions: [session], signedInSessions: [session], sessions: [session] }, addListener: () => () => {}, openSignIn: () => {}, signOut: async () => {}, setActive: async () => {} };
    Object.defineProperty(window, "Clerk", { configurable: true, get: () => C, set: () => {} });
  }, mode, tokens[mode] || "");
  try { await pg.goto(BASE + url, { waitUntil: "networkidle2", timeout: 20000 }); } catch {}
  await new Promise((r) => setTimeout(r, wait));
  return { pg, errs };
}
const problems = [], links = new Map(), landed = [];
const add = (k, v) => problems.push({ kind: k, ...v });
for (const mode of ["out", "student", "employer"]) {
  for (const p of pages) {
    if (/^\/(bots|discovery|owners|business\/admin|heard|status)\//.test(p) && mode !== "student") continue;   // owner/one-off pages: once is enough
    const { pg, errs } = await open(mode, p);
    const at = new URL(pg.url()).pathname; landed.push({ mode, p, at });
    if (mode === "employer" && STUDENT_ONLY.includes(p) && at !== "/business/home/") add("employer not sent home", { mode, page: p, at });
    if (mode !== "employer" && at.startsWith("/business/home") && p !== "/business/home/") add("student sent to business home", { mode, page: p, at });
    for (const e of errs) add("script error", { mode, page: p, error: e });
    const hrefs = await pg.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => ({ href: a.getAttribute("href"), text: (a.textContent || a.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 50) })));
    for (const h of hrefs) {
      if (!h.href || /^(mailto:|tel:|sms:|javascript:|data:|blob:)/i.test(h.href)) continue;
      let u; try { u = new URL(h.href, BASE + at); } catch { add("bad link", { mode, page: p, ...h }); continue; }
      if (u.origin !== new URL(BASE).origin) { if (/beatthepile\.com$/.test(u.hostname)) u = new URL(u.pathname + u.search + u.hash, BASE); else continue; }
      if (h.href === "#" ) continue;
      const key = mode + " " + u.pathname + u.hash; if (!links.has(key)) links.set(key, { mode, path: u.pathname, hash: u.hash.slice(1), from: p, text: h.text, search: u.search });
    }
    await pg.close();
  }
}
// paths
for (const L of links.values()) if (!exists(L.path)) add("dead link", { mode: L.mode, from: L.from, to: L.path, text: L.text });
// #sections
const checked = new Set();
for (const L of links.values()) {
  if (!L.hash || !exists(L.path) || L.path.startsWith("/api/")) continue;
  if (L.hash === "main") continue;                                            // the skip link: nav.js jumps to whatever follows the bar
  if (/^\/(owners|business\/admin|bots|discovery)\//.test(L.path)) continue;  // owner-only pages don't render on the fake database
  if (L.mode === "out" && /^\/(u|season|tracker|business\/(?!$|tour|claim|setup))/.test(L.path)) continue;   // needs sign-in: that page asks first
  if (L.mode === "student" && /^\/business\/(?!$|tour|claim|setup)/.test(L.path)) continue;   // employer tools: a student is asked to switch first
  if (L.path === "/") { if (!ROUTES.includes(L.hash)) add("homepage screen missing", { mode: L.mode, from: L.from, to: "/#" + L.hash, text: L.text }); continue; }
  const k = L.mode + L.path + "#" + L.hash; if (checked.has(k)) continue; checked.add(k);
  const { pg } = await open(L.mode, L.path + L.search + "#" + L.hash, 300);
  // pages build their sections after their data loads: wait up to 8 s for the target to appear
  const ok = await pg.waitForFunction((id) => !!document.getElementById(decodeURIComponent(id)) || !!document.querySelector(`[name="${CSS.escape(decodeURIComponent(id))}"]`), { timeout: 8000 }, L.hash).then(() => true, () => false);
  const at = new URL(pg.url()).pathname; await pg.close();
  if (!ok && at === L.path) add("section missing", { mode: L.mode, from: L.from, to: L.path + "#" + L.hash, text: L.text });
}
await b.close();
const out = { pages: pages.length, links: links.size, problems };
if (JSON_OUT) console.log(JSON.stringify(out, null, 1));
else { console.log(`${pages.length} pages × 3 views, ${links.size} distinct links checked`); for (const p of problems) console.log("✗", p.kind, JSON.stringify(Object.fromEntries(Object.entries(p).filter(([k]) => k !== "kind")))); if (!problems.length) console.log("✓ every link lands on a real page and section"); }
process.exit(problems.length ? 1 : 0);
