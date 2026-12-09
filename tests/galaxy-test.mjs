// /business/galaxy/ (Dec 9 2026): live counts from biz_schools only; the made-up data runs only with ?example=1 and says "Example".
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const g = fs.readFileSync(root + "business/galaxy/index.html", "utf8");
assert.ok(g.includes('action: "biz_schools"'), "galaxy reads the live school counts");
assert.ok(/EX = qs\.get\("example"\) === "1"/.test(g) && /if \(EX\) \{ D = normEx\(EXAMPLE\)/.test(g), "example data only behind ?example=1");
assert.ok(g.includes("<b>Example.</b>"), "example view is labeled Example");
assert.ok(/hi = m\.fit \? k : 0/.test(g), "lime orbits come from the server's fit flag, never guessed");
const nav = fs.readFileSync(root + "nav.js", "utf8");
assert.ok(nav.includes('["/business/galaxy/", "Galaxy", "galaxy", 1]') && nav.includes("galaxy: '<circle"), "sidebar row with its own icon");
assert.ok(fs.readFileSync(root + "orbit/index.html", "utf8").includes('href="/business/galaxy/"'), "business Orbit links it");
assert.ok(fs.readFileSync(root + "business/schools/index.html", "utf8").includes('href="/business/galaxy/"'), "Compare schools links it");
assert.ok(g.includes('action: "biz_schools", galaxy: true') && g.includes('id="goSel"'), "every school + a Go to a school picker");
assert.match(fs.readFileSync(root + "api/me.js", "utf8"), /bizSchools\(uid, Date\.now\(\), \{ all: \(body \|\| \{\}\)\.galaxy === true \}\)/);
console.log("galaxy ok");
