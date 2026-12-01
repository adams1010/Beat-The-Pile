// Finds anything wider than a phone screen, or text spilling out of its box. Needs Chrome + puppeteer-core:
//   npm i --no-save puppeteer-core && node scripts/overflow-audit.mjs https://www.beatthepile.com 360 / /jobs/ /fair/ ...
// (executablePath below = /usr/bin/google-chrome; change it on Windows.)
import puppeteer from "puppeteer-core";
const BASE = process.argv[2], W = +process.argv[3] || 390;
const pages = process.argv.slice(4);
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const out = [];
for (const p of pages) {
  const pg = await b.newPage();
  await pg.setViewport({ width: W, height: 844, isMobile: W < 700, hasTouch: W < 700, deviceScaleFactor: 1 });
  await pg.evaluateOnNewDocument(() => { try { localStorage.setItem("btp_consent", "necessary"); } catch {} });
  try { await pg.goto(BASE + p, { waitUntil: "networkidle2", timeout: 45000 }); } catch (e) { out.push(`${p}: load ${e.message.slice(0,60)}`); }
  await new Promise((r) => setTimeout(r, 2500));
  const r = await pg.evaluate(() => {
    const vw = innerWidth, bad = [];
    const scroller = (el) => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const s = getComputedStyle(a); if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) return true; } return false; };
    const visible = (el) => { const s = getComputedStyle(el); return s.display !== "none" && s.visibility !== "hidden" && el.offsetParent !== null; };
    for (const el of document.querySelectorAll("body *")) {
      if (!visible(el) || el.closest("[hidden],dialog:not([open]),script,style,svg")) continue;
      const rc = el.getBoundingClientRect(); if (!rc.width || !rc.height) continue;
      if (rc.right > vw + 1 && !scroller(el)) if ((el.innerText||"").trim() || el.tagName==="IMG") bad.push(`past edge +${Math.round(rc.right - vw)}px: ${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}.${[...el.classList].join(".")} "${(el.innerText || "").trim().slice(0, 50).replace(/\s+/g, " ")}"`);
      // text spilling out of its own box
      const s = getComputedStyle(el);
      if ((el.innerText||"").trim() && el.scrollWidth > el.clientWidth + 2 && s.overflowX === "visible" && el.clientWidth > 0 && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
        bad.push(`text spills ${el.scrollWidth - el.clientWidth}px: ${el.tagName.toLowerCase()}.${[...el.classList].join(".")} "${(el.innerText || "").trim().slice(0, 50).replace(/\s+/g, " ")}"`);
    }
    return { sw: document.documentElement.scrollWidth, vw, bad: [...new Set(bad)].slice(0, 12) };
  });
  out.push(`${p}  page ${r.sw}/${r.vw}${r.sw > r.vw ? "  ← SIDEWAYS SCROLL" : ""}${r.bad.length ? "\n   " + r.bad.join("\n   ") : ""}`);
  await pg.close();
}
console.log(out.join("\n")); await b.close();
