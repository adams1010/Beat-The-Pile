// /fair "Your route" (Nov 30, owner: "it doesn't actually give me the route… it should map it out for me").
// Runs the page's own route code against the real booth numbers in fair/fairs.json.
import assert from "node:assert/strict";
import fs from "node:fs";
const page = fs.readFileSync(new URL("../fair/index.html", import.meta.url), "utf8");
const FAIRS = JSON.parse(fs.readFileSync(new URL("../fair/fairs.json", import.meta.url), "utf8")).fairs;
const grab = (re) => { const m = page.match(re); assert.ok(m, "fair page code moved: " + re); return m[0]; };
const code = [grab(/const esc = [^\n]*/), grab(/function boothParts\(b\)\{[\s\S]*?\n  \}/), grab(/const aisleCmp = [^\n]*/),
  grab(/function routeOrder\(stops\)\{[\s\S]*?\n  \}/), grab(/function nextStop\(order, skip\)\{[\s\S]*?\n  \}/), grab(/function routeMap\(order, all\)\{[\s\S]*?\n  \}/)].join("\n");
const { boothParts, routeOrder, nextStop, routeMap } = new Function(`${code}\nreturn { boothParts, routeOrder, nextStop, routeMap };`)();

// booth numbers → aisle + spot
assert.deepEqual(boothParts("311"), { aisle: "3", spot: 11 });
assert.deepEqual(boothParts("1002"), { aisle: "10", spot: 2 });
assert.deepEqual(boothParts("A12"), { aisle: "A", spot: 12 });
assert.deepEqual(boothParts("b-4"), { aisle: "B", spot: 4 });
assert.deepEqual(boothParts("12"), { aisle: null, spot: 12 });
assert.equal(boothParts("Hall C"), null); assert.equal(boothParts(""), null);

// the real Spring 2026 Construction fair: 87 booths, aisles 1xx to 10xx
const fair = FAIRS.find((f) => f.id === "vt-construction"), byName = (n) => ({ ...fair.companies.find((c) => c.name === n) });
assert.ok(fair.companies.filter((c) => c.booth).length >= 80);
const plan = ["Clark Construction", "Hensel Phelps", "Gilbane", "Barton Malow", "HITT Contracting"].map(byName);
plan.push({ name: "No Booth Co", id: "x-none" });
const order = routeOrder(plan).map((c) => c.booth ? c.booth : c.name);
// aisle 1 down (106, 109), aisle 4 back up (410), aisle 8 down (802, 805): never doubling back; no booth = last
assert.deepEqual(order, ["106", "109", "410", "802", "805", "No Booth Co"]);
// snaking: the 2nd aisle visited runs backwards
assert.deepEqual(routeOrder([{ booth: "402" }, { booth: "411" }, { booth: "101" }, { booth: "113" }]).map((c) => c.booth), ["101", "113", "411", "402"]);
// letter aisles and plain numbers
assert.deepEqual(routeOrder(["B3", "A10", "A2", "C1", "B9"].map((booth) => ({ booth }))).map((c) => c.booth), ["A2", "A10", "B9", "B3", "C1"]);
assert.deepEqual(routeOrder(["12", "3", "40"].map((booth) => ({ booth }))).map((c) => c.booth), ["3", "12", "40"]);

// walking: next = first not talked to and not skipped; skipped ones come back at the end; all done = null
const stops = routeOrder(plan);
assert.equal(nextStop(stops, new Set()).booth, "106");
stops[0].talked = true; assert.equal(nextStop(stops, new Set()).booth, "109");
assert.equal(nextStop(stops, new Set([stops[1].id])).booth, "410", "skip");
assert.equal(nextStop(stops, new Set(stops.map((c) => c.id || c.name))).booth, "109", "everything skipped → back to the first left");
assert.equal(nextStop(stops.map((c) => ({ ...c, talked: true })), new Set()), null);

// the map: one lane per aisle the fair uses, a numbered dot per stop with a booth, a dashed path between them
const all = fair.companies.map((c) => ({ ...c }));
const svg = routeMap(stops, all);
assert.ok(svg.includes("<svg") && svg.includes('role="img"') && svg.includes("aria-label="));
assert.equal((svg.match(/<rect /g) || []).length, 9, "aisles 1-8 and 10");
assert.equal((svg.match(/<circle /g) || []).length, 5, "5 stops with booths (the one without isn't drawn)");
assert.ok(svg.includes("<polyline") && svg.includes('stroke-dasharray="6 5"'));
assert.ok(svg.includes('fill="#9AA5B8"'), "talked-to stops turn grey");
assert.equal(routeMap(stops, [{ booth: "12" }, { booth: "14" }]), "", "no aisles in the numbers = no map (the list still orders them)");
assert.ok(!/NaN|undefined/.test(svg));

// page wiring
assert.ok(page.includes("#tab-fair.walking > :not(#cos){display:none"), "walking hides everything but the next stop");
for (const a of ["data-walk", "data-walk-exit", "data-walk-talk", "data-walk-skip", "data-walk-brief", "data-walk-qr", "data-boothsave"]) assert.ok(page.includes(a), a);
assert.ok(/\[data-walk-talk\]"\) && c\) return openNote\(c\.name/.test(page), "Talked to them opens the note sheet, so it lands in Follow-ups");
assert.ok(page.includes('"btp_booths_" + (S.fair && S.fair.id)'), "typed booths stay on this phone, per fair");
assert.ok(page.includes("official: !!c.booth, booth: c.booth || typed["), "a school's booth number always wins over a typed one");
const expo = FAIRS.find((f) => f.id === "vt-expo");
assert.ok(/^https:\/\/sec\.vt\.edu\//.test(expo.map) && /Swapcard/.test(expo.boothNote), "the Expo's official map + where its booths are posted");
const ui = page.slice(page.indexOf("// ── Your route"), page.indexOf("function walkHtml")) + grab(/function walkHtml\(list\)\{[\s\S]*?\n  \}/);
assert.ok(!/—/.test(ui), "no em dashes");
console.log("✓ fair route: real booths → snaking walking order, map with numbered stops, typed booths, next-stop walking");
