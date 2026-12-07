// Nov 25 (owner): Appearance = Default (regular navy look, engine off) · Light (light-blue "sky", top bar stays navy) · Dark
// (only the light parts go dark). The color engine lives inside nav.js (runs before first paint).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const nav = readFileSync(new URL("../nav.js", import.meta.url), "utf8");
assert.ok(nav.includes('const THEMES = [["default", "Default"], ["light", "Light"], ["dark", "Dark"]];'), "three options: Default, Light, Dark");
assert.ok(nav.includes('return THEMES.some(([k]) => k === v) ? v : "default"'), "Default is the default");
assert.ok(nav.includes('id="btpThemeSel"') && nav.includes("btp_look"), "menu dropdown, saved per device");
assert.ok(!/filter:\s*invert/.test(nav) && !nav.includes("mix-blend-mode"), "no whole-page flip or overlay");
assert.ok(nav.includes('t === "light" ? "sky" : t === "dark" ? "dark" : null') && nav.includes('KEEP = ".btpnav,.btptab,[data-btp-keep]"'), "Light = sky, top bar + keep areas untouched");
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
// Dec 6 (owner: "very subtle… an 'oh look it's Tech oriented' for little things"): school TOUCHES, not a recolor. The
// engine has no school mode; nav.js only adds a stripe under the top bar, the current tab's underline and a chip.
assert.ok(!nav.includes("schoolPal") && !nav.includes("SCHOOL_COLORS") && !nav.includes('MODE === "school"'), "no whole-site school recolor");
const s0 = nav.indexOf("  const SCH = (() => {"), s1 = nav.indexOf("  })();", s0) + 7;
assert.ok(s0 > 0 && s1 > s0, "school touches found in nav.js");
const SCH = Function("location", "localStorage", "document", "fetch", `${nav.slice(s0, s1)}; return SCH;`)(
  { pathname: "/" }, { getItem: () => null, setItem() {} }, { documentElement: { classList: { toggle() {} }, style: { setProperty() {}, removeProperty() {} } }, getElementById: () => null }, () => Promise.resolve({ ok: false }));
const NAVY = [6, 10, 44];
const rgb = (s) => s.match(/\d+/g).map(Number);
const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const con = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const vt = SCH.touch("#861F41", "#E5751F");
assert.equal(vt.a, "rgb(134,31,65)", "VT stripe: maroon");
assert.equal(vt.b, "rgb(229,117,31)", "VT stripe ends in burnt orange");
assert.equal(vt.u, "rgb(229,117,31)", "VT current-tab underline: burnt orange");
const uva = SCH.touch("#232D4B", "#E57200");
assert.equal(uva.a, "rgb(229,114,0)", "UVA navy is invisible on our navy: orange stripe");
const vcu = SCH.touch("#000000", "#FFB300");
assert.equal(vcu.a, "rgb(255,179,0)", "VCU black → gold stripe");
// every school in colors.json: the stripe shows on the navy bar, the underline is 3:1, phone tab text 4.5:1
const colors = JSON.parse(readFileSync(new URL("../schools/colors.json", import.meta.url), "utf8"));
const keys = Object.keys(colors);
assert.ok(keys.length > 1500, "colors for most schools");
assert.deepEqual(colors["233921"].slice(0, 3), ["Virginia Tech", "#861F41", "#E5751F"], "VT from its own brand page");
for (const k of keys) {
  const [name, main, second, src] = colors[k];
  assert.ok(/^\d{6}$/.test(k) || /^w:[a-z0-9 ]+$/.test(k), "key " + k);
  assert.ok(name && name.length <= 120, k); assert.match(main, /^#[0-9A-F]{6}$/, k); assert.match(second, /^#[0-9A-F]{6}$/, k);
  assert.ok(typeof src === "string" && src.length, k + " has a source");
  const t = SCH.touch(main, second);
  assert.ok(con(rgb(t.a), NAVY) >= 1.6 && con(rgb(t.b), NAVY) >= 1.6, `${name}: stripe shows on the navy bar`);
  if (t.u) assert.ok(con(rgb(t.u), NAVY) >= 3, `${name}: underline 3:1`);
  if (t.t) assert.ok(con(rgb(t.t), NAVY) >= 4.5, `${name}: tab text 4.5:1`);
}
assert.equal(SCH.norm("Université Laval"), "universite laval", "world schools keyed by plain name");
assert.ok(nav.includes('get("btp_role") === "employer" || location.pathname.startsWith("/business/")'), "never on the business side");
assert.ok(nav.includes('btp_school_touch') && nav.includes('id="btpSchTog"'), "students can turn it off");
console.log("✓ colors: Default = regular navy; Light = light blue; Dark = only light parts go dark; school touches (stripe, underline, chip) readable for every school in colors.json");
