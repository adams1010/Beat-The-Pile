// Dec 4 (owner: "messages and notifications get lost on Orbit"): one bell next to your picture on every page (students and
// employers) with the number on it, a list of orbit requests + newest conversations, and requests + messages at the TOP of Orbit.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const nav = readFileSync(new URL("../nav.js", import.meta.url), "utf8");
assert.match(nav, /<details class="bell" id="btpBell" hidden>/, "the bell sits in the top bar");
assert.ok(nav.indexOf('id="btpBell"') < nav.indexOf('id="btpAcct"'), "right before your picture (the usual spot)");
assert.match(nav, /bellLoad\(\)/); assert.match(nav, /post\("orbit_inbox"\)/); assert.match(nav, /cnt\.asks/);
assert.match(nav, /\/business\/messages\/\?chat=/, "employers go to their Messages page"); assert.match(nav, /\/orbit\/\?chat=/);
assert.match(nav, /const on = !!b\.closest\("#btpBell"\)/, "only the bell shows the number (no repeat on the Orbit tab)");
assert.match(nav, /bl\.hidden = !signedIn/, "signed-out visitors don't see it");
const orbit = readFileSync(new URL("../orbit/index.html", import.meta.url), "utf8");
assert.equal((orbit.match(/\$\{inboxRow\(o, /g) || []).length, 2, "both the student and the employer Orbit show requests + messages");
assert.ok(orbit.indexOf("${inboxRow(o, ") > orbit.indexOf('<div class="sky" data-btp-keep>'), "right below the orbit itself (owner, Dec 6)");
assert.ok(orbit.indexOf("${inboxRow(o, ") < orbit.indexOf('<div class="grid grid2">', orbit.indexOf("${inboxRow(o, ")), "before the people lists");
assert.match(orbit, /id="requests"/); assert.match(orbit, /#\(messages\|requests\)/);
console.log("✓ Bell next to your picture on every page; requests + messages right below the orbit");
