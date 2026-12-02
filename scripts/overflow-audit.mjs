// Finds anything wider than the screen, and text spilling out of its own box, in a real browser.
// Dec 1 (owner: "words don't fit cleanly… make sure things like that never come up").
//   npm i --no-save puppeteer-core
//   node scripts/overflow-audit.mjs <base url> <widths, e.g. 320,390,1280> [--signed-in] [page …]
// No pages given = every page in the repo. --signed-in = a fake Clerk sign-in using the token from
// <base>/__token (scripts/layout-preview.mjs), so signed-in screens (own profile, Tracker, Orbit…) are checked too;
// --employer = signed in as the preview's verified company page (business pages); --advisor = as its verified advisor (/advisors/).
// Chrome: $CHROME, else /usr/bin/google-chrome. Exit code 1 when anything is found (CI fails).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2), employer = args.includes("--employer"), advisor = args.includes("--advisor"), signedIn = employer || advisor || args.includes("--signed-in");
const [BASE, widthsArg = "390", ...rest] = args.filter((a) => !a.startsWith("--"));
const WIDTHS = widthsArg.split(",").map(Number);
const allPages = () => ["/", ...fs.readdirSync(ROOT, { recursive: true }).map(String)
  .filter((p) => p.endsWith("index.html") && !/^(node_modules|vendor|tests|marketing)\b/.test(p) && p !== "index.html")
  .map((p) => "/" + p.replace(/\\/g, "/").replace(/index\.html$/, ""))].sort();
const PAGES = rest.length ? rest : allPages();

const token = signedIn ? await (await fetch(BASE + "/__token" + (employer ? "?as=employer" : advisor ? "?as=advisor" : ""))).text() : null;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
let problems = 0;
for (const W of WIDTHS) for (const p of PAGES) {
  const pg = await browser.newPage();
  await pg.setViewport({ width: W, height: 844, isMobile: W < 700, hasTouch: W < 700, deviceScaleFactor: 1 });
  await pg.evaluateOnNewDocument((tk, role) => {
    try { localStorage.setItem("btp_consent", "necessary"); } catch {}
    if (!tk) return;
    try { localStorage.setItem("btp_role", role); localStorage.setItem("btp_me", JSON.stringify({ name: "Alexandria Montgomery-Vanderbilt" })); } catch {}
    const user = { id: "user_layout_test", firstName: "Alexandria", lastName: "Montgomery-Vanderbilt", fullName: "Alexandria Montgomery-Vanderbilt", imageUrl: "", hasImage: false,
      primaryEmailAddress: { emailAddress: "alexandria@example.com" }, emailAddresses: [{ emailAddress: "alexandria@example.com" }],
      unsafeMetadata: { role }, publicMetadata: {}, createdAt: new Date(), update: async () => ({}) };
    const session = { id: "sess_layout", getToken: async () => tk, user };
    const C = { loaded: true, load: async () => {}, user, session, client: { activeSessions: [session], signedInSessions: [session], sessions: [session] },
      addListener: () => () => {}, openSignIn: () => {}, signOut: async () => {}, setActive: async () => {}, mountSignIn: () => {}, mountSignUp: () => {}, openUserProfile: () => {} };
    Object.defineProperty(window, "Clerk", { configurable: true, get: () => C, set: () => {} });   // the real Clerk script can't replace it
  }, token, employer ? "employer" : "student");
  const errs = []; pg.on("pageerror", (e) => errs.push(e.message));
  try { await pg.goto(BASE + p, { waitUntil: "networkidle2", timeout: 25000 }); } catch (e) { console.log(`${W}px ${p}: didn't finish loading (${e.message.slice(0, 50)})`); }
  await new Promise((r) => setTimeout(r, 2000));
  const bad = await pg.evaluate((process_ellipsis) => {
    const vw = innerWidth, out = [];
    const clipped = (el) => { for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(a).overflowX)) return true; return false; };
    const name = (el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.classList.length ? "." + [...el.classList].join(".") : "");
    for (const el of document.querySelectorAll("body *")) {
      if (el.closest("[hidden],[aria-hidden=true],dialog:not([open]),script,style,svg,noscript")) continue;
      const s = getComputedStyle(el); if (s.display === "none" || s.visibility === "hidden" || el.offsetParent === null && s.position !== "fixed") continue;
      const txt = (el.innerText || "").trim(); if (!txt && el.tagName !== "IMG") continue;
      const rc = el.getBoundingClientRect(); if (!rc.width || !rc.height) continue;
      if (rc.right > vw + 1 && !clipped(el)) out.push(`past the screen edge by ${Math.round(rc.right - vw)}px: ${name(el)} "${txt.slice(0, 50).replace(/\s+/g, " ")}"`);
      else if (s.textOverflow === "ellipsis" && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && process_ellipsis)
        out.push(`cut off with "…": ${name(el)} "${txt.slice(0, 50).replace(/\s+/g, " ")}"`);
      else if (s.overflowX === "visible" && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 3 && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
        out.push(`text spills ${el.scrollWidth - el.clientWidth}px out of ${name(el)} "${txt.slice(0, 50).replace(/\s+/g, " ")}"`);
    }
    if (document.documentElement.scrollWidth > vw + 1) out.unshift(`page is ${document.documentElement.scrollWidth}px wide on a ${vw}px screen`);
    return [...new Set(out)].slice(0, 15);
  }, !!process.env.ELLIPSIS);
  if (bad.length) { problems += bad.length; console.log(`✗ ${W}px ${p}\n   ` + bad.join("\n   ")); }
  if (errs.length && process.env.SHOW_ERRORS) console.log(`  (page errors on ${p}: ${errs.slice(0, 2).join(" | ").slice(0, 200)})`);
  await pg.close();
}
await browser.close();
console.log(problems ? `${problems} layout problem(s) found` : `✓ ${PAGES.length} pages × ${WIDTHS.join("/")}px: nothing wider than the screen, no spilling text${signedIn ? " (signed in)" : ""}`);
process.exit(problems ? 1 : 0);
