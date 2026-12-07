// Nov 25 (owner): Appearance = Default (regular navy look, engine off) · Light (light-blue "sky", top bar stays navy) · Dark
// (only the light parts go dark). The color engine lives inside nav.js (runs before first paint).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const nav = readFileSync(new URL("../nav.js", import.meta.url), "utf8");
assert.ok(nav.includes('const THEMES = [["default", "Default"], ["light", "Light"], ["dark", "Dark"]];'), "three options: Default, Light, Dark");
assert.ok(nav.includes('return THEMES.some(([k]) => k === v) ? v : "default"'), "Default is the default");
assert.ok(nav.includes('id="btpThemeSel"') && nav.includes("btp_look"), "menu dropdown, saved per device");
assert.ok(!/filter:\s*invert/.test(nav) && !nav.includes("mix-blend-mode"), "no whole-page flip or overlay");
assert.ok(nav.includes(`t === "light" ? "sky" : t === "dark" ? "dark" : sc ? "school" : null`) && nav.includes('KEEP = ".btpnav,.btptab,[data-btp-keep]"'), "Light = sky, top bar + keep areas untouched");
// pull the engine out of nav.js and test its color rules
const a = nav.indexOf("  (function () {\n    if (window.btpThemeEngine) return;".replace(/\n/g, nav.includes("\r\n") ? "\r\n" : "\n"));
const b = nav.indexOf("})();", a) + 5; assert.ok(a > 0 && b > a, "engine found in nav.js");
const w = {}; new Function("window", "document", "getComputedStyle", "MutationObserver", "requestAnimationFrame", "SVGElement", "addEventListener", nav.slice(a, b))(
  w, { createElement: () => ({}), documentElement: {}, styleSheets: [], addEventListener() {} }, () => ({}), function () {}, () => 0, function () {}, () => {});
const T = w.btpThemeEngine._t;
T.setP("sky");
assert.deepEqual(T.skyBg([6, 10, 44, 1]), { v: "rgb(220,231,248)", conv: true }, "navy panel → light blue");
assert.deepEqual(T.skyBg([238, 241, 246, 1]), { v: "rgb(233,241,252)", conv: false }, "grey page → light blue page");
assert.equal(T.skyBg([255, 255, 255, 1]), null, "white cards stay white");
assert.equal(T.skyBg([176, 247, 1, 1]), null, "lime buttons stay");
assert.equal(T.skyBg([74, 112, 0, 1]), null, "green buttons stay");
assert.equal(T.skyFg([176, 247, 1, 1]), "rgb(58,90,0)", "lime text → dark green");
assert.equal(T.skyFg([255, 255, 255, 1]), "rgb(20,34,74)", "white text → ink");
T.setP("dark");
assert.equal(T.darkBg([255, 255, 255, 1]), "rgb(24,27,34)", "dark: white card → surface");
assert.equal(T.darkBg([6, 10, 44, 1]), null, "dark: navy stays");
assert.equal(T.lightFg([6, 10, 44, 1]), "rgb(231,234,240)", "dark: navy ink → light text");
// Dec 6 (owner): school colors. Every listed school must give readable pairs; VT stays maroon + its real orange.
const NAVJS = nav;
const sc = Function(`return (${NAVJS.slice(NAVJS.indexOf("const SCHOOL_COLORS = {") + 22, NAVJS.indexOf("};", NAVJS.indexOf("const SCHOOL_COLORS = {")) + 1)})`)();
assert.ok(Object.keys(sc).length >= 35, "school list");
const hexToRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
for (const [id, [name, main, second, src]] of Object.entries(sc)) {
  assert.match(main, /^#[0-9A-F]{6}$/i, name); assert.match(second, /^#[0-9A-F]{6}$/i, name);
  assert.ok(src === null || /^https:\/\//.test(src), name + " source");
  const P = T.schoolPal(main, second), W = [255, 255, 255], INK = [6, 10, 44];
  assert.ok(T.contrast(P.base, W) >= 5.5, `${name}: white text on the main color`);
  assert.ok(T.contrast(P.btn, W) >= 4.5 && T.contrast(P.btn, [238, 241, 246]) >= 4.5, `${name}: buttons and links`);
  assert.ok(T.contrast(P.acc, P.base) >= 4.5, `${name}: small second-color text on the main color`);
  assert.ok(T.contrast(P.accBg, P.base) >= 3, `${name}: second-color buttons on the main color`);
  assert.ok(T.contrast(P.accBg, P.ink) >= 4.5, `${name}: text on second-color buttons`);
}
const vt = T.schoolPal("#861F41", "#E5751F");
assert.deepEqual(vt.base, [134, 31, 65], "VT maroon kept as is");
assert.deepEqual(vt.accBg, [229, 117, 31], "VT burnt orange kept as is on buttons");
T.setP("school", sc[233921]);
assert.equal(T.schoolBg([6, 10, 44, 1]), "rgb(134,31,65)", "navy panel → VT maroon");
assert.equal(T.schoolBg([176, 247, 1, 1]), "rgb(229,117,31)", "lime button → VT orange");
assert.equal(T.schoolBg([255, 255, 255, 1]), null, "white cards stay white");
assert.ok(nav.includes('if (!localStorage.getItem("btp_look_pick") && v === "default" && mySchool()) return "school"'), "school colors until they pick a look");
assert.ok(nav.includes('localStorage.getItem("btp_role") === "employer" || /^\\/business\\//.test(location.pathname)'), "never on the business side");
console.log("✓ colors: Default = regular navy; Light = light blue; Dark = only light parts go dark; school colors readable for every listed school");
