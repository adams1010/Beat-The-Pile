// Nov 30 (owner: "a way to easily show employers or professors what the employers will see, organized, and exactly how it works").
// /business/tour/: 12 chapters, a school order (?for=school), Present mode, print. Every screen picture is labeled Example,
// the CSV columns match lib/leads.js, prices come from business/packages.json, and the business-side copy rules hold.
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const t = read("business/tour/index.html");
const { CSV_COLUMNS } = await import("../lib/leads.js");

const ids = [...t.matchAll(/<section class="ch[^"]*" id="([a-z]+)"/g)].map((m) => m[1]);
assert.deepEqual(ids, ["jobs", "handshake", "page", "fair", "booth", "leads", "ats", "report", "touch", "control", "cost", "picks", "schools", "start"], "14 chapters");
for (const id of ids) assert.ok(t.includes(`"${id}"`), `${id} is in a chapter order`);
const order = t.match(/school: \[([^\]]+)\]/)[1];
assert.ok(order.trim().startsWith('"schools", "picks", "control"') && !order.includes('"cost"'), "schools see their chapter and what students control first, no prices");

// every screen picture is an example, with made-up people
const shots = (t.match(/<div class="shot">/g) || []).length;
assert.ok(shots >= 8); assert.equal((t.match(/<div class="shot"><span class="ex">Example<\/span>/g) || []).length, shots, "every screen labeled Example");
assert.ok(!/\b(Lockheed|Boeing Co|HITT Contracting)\b/.test(t.replace(/placeholder="[^"]*"/g, "")), "no real company shown as a customer");

// live parts: CSV columns = lib/leads.js, prices from packages.json, lookup on the public API
assert.ok(t.replace(/\s+/g, " ").includes(CSV_COLUMNS.map((c) => JSON.stringify(c)).join(", ")), "CSV columns match lib/leads.js");
assert.ok(t.includes('fetch("/business/packages.json")') && !/\$(149|249|349)\b/.test(t), "prices only from packages.json");
assert.ok(t.includes("/api/listings?names=1") && t.includes("/api/listings?companies="), "live company lookup");

// copy rules for the business side
const text = t.replace(/<script[\s\S]*?<\/script>/g, (m) => m.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "")).replace(/<style[\s\S]*?<\/style>/g, "").replace(/<!--[\s\S]*?-->/g, "");
assert.ok(!/\bfree\b|no fee/i.test(text), "no 'free' wording");
assert.ok(!text.includes("—"), "no em dashes");
assert.ok(!/students never pay|never charged/i.test(text), "never promises students are never charged");
assert.ok(t.includes("25 new conversations a day") && t.includes("groups of 3 or more"), "real rules, said plainly");

// present mode + print + links in
assert.ok(t.includes('id="present"') && t.includes("ArrowRight") && t.includes("Escape") && t.includes("@media print"));
assert.ok(read("business/index.html").includes('href="/business/tour/"'), "linked from /business/");
assert.ok(read("lib/companypage.js").includes('"/business/tour/"'), "in the sitemap");
assert.ok(read("business/tour/index.html").includes('id="pjump"') && read("business/tour/index.html").includes('class="quick"'), "present mode jumps to any chapter; live pages one tap away");
console.log("✓ employer tour: 14 chapters, school order, every screen an Example, live CSV/prices/lookup, copy rules, present + print");
