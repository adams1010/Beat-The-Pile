// Homepage under the majors (Nov 29, owner: "fill the empty space"): New internships + Career fairs coming up. Real data only.
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("../src/home.jsx", import.meta.url), "utf8");
const built = fs.readFileSync(new URL("../home.js", import.meta.url), "utf8");
const FAIRS = JSON.parse(fs.readFileSync(new URL("../fair/fairs.json", import.meta.url), "utf8")).fairs;
const fnSrc = src.match(/function D_upcomingFairs\(fairs,own,today\)\{[\s\S]*?\n\}/);
assert.ok(fnSrc, "D_upcomingFairs moved");
const upcoming = new Function(`${fnSrc[0]}; return D_upcomingFairs;`)();

const VT = "233921", today = "2026-01-01";   // fixed date: every fair in the file is still "coming up"
let r = upcoming(FAIRS, VT, today);
assert.ok(r.mine && r.list.length > 0 && r.list.length <= 4, "a Virginia Tech student gets up to 4 VT fairs");
assert.ok(r.list.every((f) => String(f.unitid) === VT), "only their own school's fairs (no NC State for a VT student)");
assert.ok(r.list.every((f, i) => !i || r.list[i - 1].date <= f.date), "soonest first");
r = upcoming(FAIRS, null, today);
assert.ok(!r.mine && r.list.length === 4, "school unknown: the next 4 anywhere (the page names each school)");
assert.deepEqual(upcoming(FAIRS, "999999", today).list.map((f) => f.id), r.list.map((f) => f.id), "a school with no fairs with us: the next ones anywhere");
assert.deepEqual(upcoming(FAIRS, VT, "2099-01-01").list, [], "nothing coming up = no card");
assert.ok(upcoming(FAIRS, null, "2026-12-15").list.every((f) => f.date >= "2026-12-15"), "past fairs never show");

// New internships = the NEXT 6 newest (the hero map shows the first 3 from the same request), each links to its posting
assert.ok(src.includes("(fresh||[]).slice(3,9)") && src.includes("if(out.length===9)break;") && src.includes("<HomeMore fresh={fresh}/>"));
assert.ok(/New internships[\s\S]{0,400}href=\{j\.url\} target="_blank" rel="noopener noreferrer"/.test(src), "job rows open the employer's own posting");
assert.ok(src.includes("href={`/fair/?fair=${encodeURIComponent(f.id)}`}"), "fair rows open that fair in Career Fair");
assert.ok(built.includes("Career fairs coming up") && built.includes("New internships"), "home.js rebuilt");
assert.ok(!/—/.test(src.match(/function HomeMore[\s\S]*?\n\}/)[0]), "no em dashes");
console.log("✓ homepage: New internships (next 6, no repeats of the hero) + Career fairs coming up (your school only when known)");

// Nov 30 (owner): "Claim yours" (founding spots) only for people without an account; the spots-left line still shows to everyone
assert.ok(src.includes('const hasAcct=()=>{try{return !!(localStorage.getItem("btp_me")||localStorage.getItem("btp_role")||(window.Clerk&&window.Clerk.user));}'), "account on this device or signed in");
assert.ok(src.includes('{!acct&&<a href="/start/"') && /Claim yours →<\/a>\}<\/p>\}/.test(src), "Claim yours hidden for existing accounts");
assert.ok(/\{found&&found\.left>0&&<p className="d-found"/.test(src), "the founding-spots count itself still shows to everyone (Nov 19 night)");
assert.ok(built.includes("Claim yours") && /acct && \/\*#__PURE__\*\/React\.createElement\("a"|acct && React\.createElement\("a"/.test(built), "home.js rebuilt");
console.log("✓ homepage: no Claim yours for students who already signed up");
// Dec 3 (owner): phones don't show New internships / Career fairs coming up
{ const fs = await import("node:fs"); const ix = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  if (!/@media \(max-width:640px\)\{\.d-two\{display:none\}\}/.test(ix)) throw new Error("HomeMore must be hidden on phones");
  console.log("✓ HomeMore hidden on phones"); }
