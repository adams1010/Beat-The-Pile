// Company colors (Dec 9 2026, Maddox: "like the student school colors, subtle"): saved colors are clean hex only, the
// business chrome paints them (stripe, sidebar marker, chip), Beat the Pile's own page keeps our colors, off switch exists.
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
process.env.BTP_OFFLINE_TEST = "1";
const { cleanBizProfile } = await import("../lib/employer.js");
assert.deepEqual(cleanBizProfile({ colors: ["#F26522", "#ffffff", "#000000"] }).colors, ["#f26522", "#ffffff"], "two colors, lowercased");
assert.deepEqual(cleanBizProfile({ colors: ["red", "url(x)", "#12345"] }).colors, [], "only #rrggbb");
assert.deepEqual(cleanBizProfile({}).colors, []);
const root = fileURLToPath(new URL("..", import.meta.url)), read = (f) => fs.readFileSync(root + f, "utf8");
const nav = read("nav.js"), bz = read("business/biz.js");
assert.ok(nav.includes("window.btpBizColors = CO") && nav.includes('get("btp_role") === "employer"') && nav.includes("btp_co_touch"), "business accounts only, with an off switch");
assert.ok(/html\.btp-co \.btpnav::after/.test(nav) && nav.includes("html.btp-co.btp-biz{--co-mark:var(--co-u,#B0F701)}") && nav.includes("box-shadow:inset ${bar} 0 0 var(--co-mark,#B0F701)"), "stripe + sidebar marker, lime when the color doesn't show on navy");
assert.ok(/own = \/\^beat the pile\$\/i/.test(bz) && bz.includes("logoColors(p.logo)") && bz.includes('"pick:"'), "picked colors first, else the logo; our own page keeps our colors");
assert.ok(read("business/company/index.html").includes('id="bc1"') && read("business/company/index.html").includes("p.colors = BC ? [...BC] : []"), "editor saves the picked colors");
console.log("company colors ok");
