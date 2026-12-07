// Swipe jobs + Pay Guess (Nov 26): real jobs only, the daily pool is balanced and sane, pages wired into the site.
import assert from "node:assert/strict";
import fs from "node:fs";
const { gamePool } = await import("../scripts/pay-finder.mjs");

const row = (i, kind, pay, co = "c" + i) => ({ id: `${co}:${i}`, company_id: co, company: co.toUpperCase(), title: "Job " + i, kind, state: "VA,MD", field: "software", url: "https://x/" + i, pay });
const rows = [];
for (let i = 0; i < 400; i++) rows.push(row(i, "intern", { lo: 20, hi: 30, u: "h" }));
for (let i = 400; i < 700; i++) rows.push(row(i, "fulltime", { lo: 60000, hi: 70000, u: "y" }));
for (let i = 700; i < 900; i++) rows.push(row(i, "hourly", { lo: 16, hi: 18, u: "h" }));
rows.push(row(901, "intern", { lo: 300000, hi: 300000, u: "y" }), row(902, "hourly", { lo: 8, hi: 9, u: "h" }), row(903, "shadow", { lo: 15, hi: 15, u: "h" }));
rows.push({ ...row(5, "intern", { lo: 20, hi: 30, u: "h" }), id: "c5:dup" });   // same company + title → once
const pool = gamePool(rows);
const n = (k) => pool.filter((p) => p.kind === k).length;
assert.deepEqual([n("intern"), n("fulltime"), n("hourly"), n("shadow")], [250, 200, 150, 0], "balanced by job type");
assert.ok(pool.every((p) => p.hr >= 12 && p.hr <= 100), "no $144/hr 'interns', no below-minimum pay");
assert.equal(new Set(pool.map((p) => p.company_id + p.title)).size, pool.length, "one per company + title");
assert.deepEqual(pool.find((p) => p.kind === "fulltime").pay[2], "y");
assert.equal(pool[0].state, "VA", "first state only");
assert.deepEqual(gamePool(rows).map((p) => p.id), pool.map((p) => p.id), "same input, same pool (everyone plays the same five)");

const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const play = read("play/index.html"), jobs = read("jobs/index.html");
assert.ok(play.includes("/pay/game.json") && play.includes("btp_play") && play.includes("dayNo - 20782"), "Pay Guess: daily pool, streak storage, #1 = Nov 26 2026");
assert.ok(!play.includes("—") && play.includes('<script src="/nav.js"></script>'));
// Swipe mode lives in the Jobs search (owner, Nov 26): right = Wishlist (the saved list), left = dump, up = apply now
assert.ok(jobs.includes('id="modeSeg"') && jobs.includes('data-mode="swipe"') && jobs.includes('if (state.swipe) p.set("mode", "swipe")') && jobs.includes('state.swipe = p.get("mode") === "swipe"') && jobs.includes('data-mode="list" aria-pressed="true">List'), "List is the default (Nov 28); Swipe is the switch (?mode=swipe)");
assert.ok(jobs.includes("function lFlip(card)") && jobs.includes('LFLIP.has(j.id) ? lBack(j) : ""') && jobs.includes("data-lunflip"), "list cards flip to the job details (tap the card, Front flips back)");
assert.ok(/if \(dir === "right" && !state\.mine\.saved\.has\(j\.id\)\) toggle\("saved", j\.id\)/.test(jobs), "right swipe adds to the Wishlist via the same toggle as ♡ Save");
assert.ok(/if \(dir === "up"\) \{ window\.open\(j\.url[^}]*pendingApply = /.test(jobs), "up opens the application and asks 'Did you apply?' on return");
assert.ok(jobs.includes('toggle("applied", p.id)'), "the Did-you-apply answer works without a list card");
assert.ok(jobs.includes("♡ Wishlist <span id=\"savedN\">"), "the saved chip is the Wishlist");
assert.ok(!/>(WISHLIST|DUMP|APPLY NOW)</.test(jobs), "no ALL-CAPS labels");
assert.ok(read("swipe/index.html").includes('location.replace("/jobs/?mode=swipe"'), "old /swipe/ links forward to Swipe mode");
const nav = read("nav.js");
// Nov 29 (owner): Tools = 8 items; Dec 2 (owner: "hard to find"): + Advisor picks = 9. Swipe lives on Jobs, Pay Guess is off the menus, Vibe sits in the Match quiz, Wrapped + My Internship in My Season.
const toolsBlock = nav.slice(nav.indexOf("const TOOLS = BIZ"), nav.indexOf("];", nav.indexOf("const TOOLS = BIZ")));
const toolHrefs = [...toolsBlock.matchAll(/\["(\/[^"]*)", "/g)].map((m) => m[1]);
assert.deepEqual(toolHrefs, ["/#resumebuilder", "/interview/", "/#quiz", "/companies/", "/pay/", "/grad/", "/clubs/", "/picks/", "/about/"], "Tools = the owners' 9");
assert.ok(!read("consent.js").includes("/play/"), "Pay Guess is off the footer");
assert.ok(read("src/home.jsx").includes('href="/vibe/"'), "Match quiz links the Work Vibe quiz");
const season = read("season/index.html"); assert.ok(season.includes('href="/internship/"') && season.includes('href="/wrapped/"'), "My Season links My Internship + Wrapped");
assert.ok(read("orbit/index.html").includes('href="/#wall"'), "Orbit links Community");
assert.ok(read(".github/workflows/data-bots.yml").includes("pay/game.json"));
// Nov 26: flip card, Fresh drops, Work Vibe quiz, Fair Bingo, Season Wrapped
assert.ok(jobs.includes('fetch("/api/listings?about=" + encodeURIComponent(j.id))') && jobs.includes("swFlip(card, j)") && jobs.includes('class="face back"'), "tap flips the card; the back loads ?about=");
assert.ok(jobs.includes("if (key === SW.painted && st.querySelector(\".swcard\")) return;"), "more result pages arriving don't flip the card back");
assert.ok(jobs.includes('id="dropsL"') && jobs.includes("48 * 36e5") && !jobs.includes('class="drops"'), "Fresh drops: last 48 h of this search, a rail card (no circles)");
// Nov 29 (owner): tapping a drop opens that company's LIST view, never Swipe
assert.ok(/class="rr[^`]*href="\/jobs\/\?company=\$\{encodeURIComponent\(g\.id\)\}\$\{kindQ\}&mode=list"/.test(jobs) && !jobs.includes("SW.only") && !/drops[\s\S]{0,400}setMode\("swipe"\)/.test(jobs),
  "Fresh drops: tap = that company's list (/jobs/?company=…&mode=list), not Swipe");
const vibe = read("vibe/index.html"), fair = read("fair/index.html"), wrapped = read("wrapped/index.html");
for (const [k] of [["mechanical"], ["software"], ["science_health"], ["sales"], ["finance"], ["product_design"], ["education_social"], ["supply_chain"]]) assert.ok(vibe.includes(`["${k}"`), "vibe maps to real /jobs areas: " + k);
assert.ok(vibe.includes("&mode=swipe") && vibe.includes("/api/listings?summary=1"), "vibe → swipe deck + live counts (no made-up numbers)");
// Nov 29 (owner): Fair Bingo removed. At the door students need the company list, not a game to panic over.
assert.ok(!/bingo/i.test(fair) && !fair.includes("btp-fair"), "no Fair Bingo on the Career Fair page");
assert.ok(wrapped.includes('<span class="ex">Example</span>') && wrapped.includes("const example = !apps || apps.length < 3"), "Wrapped: your real tracker, else a labeled Example");
for (const h of [vibe, wrapped]) { assert.ok(!h.includes("—"), "no em dashes"); assert.ok(h.includes('<script src="/nav.js"></script>')); }
assert.ok(nav.includes('"/vibe/": "vibe"') && nav.includes('"/wrapped/": "wrapped"'), "own icons kept");
assert.ok(jobs.includes('store.get("btp_group") !== "all"') && jobs.includes('data-grp="co"') && jobs.includes("(LIST.swRows || LIST.rows)") && jobs.includes('class="nroles"'), "By company is the default (2+ roles = one card + N roles link); Every role switch; Swipe deals every role");
console.log("✓ fun: Pay Guess pool (balanced, sane, stable); Swipe mode in Jobs (Wishlist / dump / apply now); both in Tools + footer");
