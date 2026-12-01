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
console.log("✓ overflow: no sideways pages, profile strip wraps, Fresh drops scroll with a mouse, tour fits phones");
