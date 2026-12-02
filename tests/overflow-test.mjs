// Dec 1 (owner): "words don't fit cleanly … can't have anything like that anywhere" + "I can't scroll through the fresh jobs".
// Static checks that the fixes stay in place (the real check is scripts/overflow-audit.mjs in a browser).
import assert from "node:assert/strict";
import fs from "node:fs";
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const nav = read("nav.js"), u = read("u/index.html"), jobs = read("jobs/index.html"), tour = read("business/tour/index.html");
assert.match(nav, /html,body\{overflow-x:clip\}/, "no page may slide sideways (clip, never hidden)");
assert.doesNotMatch(nav, /html,body\{overflow-x:hidden/);
const sstrip = u.match(/\.sstrip button\{[^}]*\}/)[0];
assert.ok(!/nowrap/.test(sstrip) && /\.sstrip\{[^}]*flex-wrap:wrap/.test(u), "profile strength 'Next:' line wraps instead of running off the card");
assert.ok(/class="dnav l"/.test(jobs) && /class="dnav r"/.test(jobs), "Fresh drops have arrow buttons");
assert.ok(/addEventListener\("wheel"/.test(jobs) && /addEventListener\("dragstart"/.test(jobs), "mouse wheel + drag scroll the drops row");
assert.match(jobs, /\.drop \.nm\{[^}]*-webkit-line-clamp:3/, "drop names get up to 3 lines");
assert.doesNotMatch(jobs.match(/\.drop \.nm\{[^}]*\}/)[0], /text-overflow:ellipsis/, "no '…' on drop names");
assert.match(jobs, /join\("&nbsp;· "\)/, "a '·' separator never starts a line");
assert.match(tour, /\.layout\{grid-template-columns:minmax\(0,1fr\)\}/, "tour grid can't grow past a phone screen");
// Every grid column must be able to shrink: a bare "1fr" grows to fit its widest word and pushes the page past a phone screen.
import { execSync } from "node:child_process";
const files = execSync("git ls-files '*.html' '*.css' '*.js'", { cwd: new URL("..", import.meta.url) }).toString().split("\n")
  .filter((p) => p && !/^(vendor|tests|node_modules)\//.test(p) && p !== "home.js");
const bare = [];
for (const p of files) for (const m of read(p).matchAll(/grid-template-columns\s*:\s*([^;}"'`]+)/g)) {
  const v = m[1].replace(/minmax\([^()]*\)/g, "");
  if (/(^|[\s(])\d*\.?\d+fr\b/.test(v)) bare.push(`${p}: ${m[0]}`);
}
assert.deepEqual(bare, [], "use minmax(0,1fr), never a bare fr column:\n" + bare.join("\n"));
assert.ok(fs.existsSync(new URL("../.github/workflows/layout-check.yml", import.meta.url)), "layout check runs on every push");
console.log("✓ overflow: no sideways pages, profile strip wraps, Fresh drops scroll with a mouse, tour fits phones, no bare fr grid columns");
