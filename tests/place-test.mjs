// lib/place.js (Nov 29, owner: "fix the messy locations"): employer location text → "City, ST" on Jobs and the homepage.
// Every case below is a real string from live listings (Nov 29) unless marked.
import assert from "node:assert/strict";
import fs from "node:fs";
await import("../lib/place.js");
const { cleanPlace, placeList } = globalThis.btpPlace;
const cases = {
  // building or street in front, country and ZIP after
  "FSB Plaza, Rochester, NY, US": "Rochester, NY",
  "Hotel Indigo, Orange Beach, Alabama": "Orange Beach, AL",
  "OT372: SS - SEATTLE, WA 3315 South 116th Street #149, Seattle, WA, 98168 USA": "Seattle, WA",
  "Grand Chain, IL, US, 62941": "Grand Chain, IL",
  "Salem, VA, US, 24153": "Salem, VA",
  "Fairlawn, VA, United States, US": "Fairlawn, VA",
  "Austin, TX 78701": "Austin, TX",                                   // made up
  // a city named after a state keeps its name (the old cleaner made these "VA Beach", "CO Springs", "WA, DC"…)
  "Virginia Beach, Virginia": "Virginia Beach, VA",
  "Colorado Springs, CO, United States, US": "Colorado Springs, CO",
  "Oklahoma City, OK": "Oklahoma City, OK",
  "California City, CA, US, 93505": "California City, CA",
  "Wyoming, MI, United States, US": "Wyoming, MI",
  "Washington, DC": "Washington, DC",
  "New York, New York, United States": "New York, NY",
  "New York, NY": "New York, NY",
  "Kansas City, Missouri": "Kansas City, MO",
  // state names after the city → codes, said once
  "Bellevue, WA, Washington, United States": "Bellevue, WA",
  "Pittsburgh, PA, Pennsylvania": "Pittsburgh, PA",
  "Blacksburg, Virginia": "Blacksburg, VA",
  "Austin, Tx": "Austin, TX",
  // other layouts
  "US-Washington-Bellevue": "Bellevue, WA",
  "USA - Pennsylvania - West Point": "West Point, PA",
  "US-VA-STERLING-291 ~ 22640 Davis Dr": "Sterling, VA",
  "(USA) TX SAN ANTONIO 04939 SAM'S CLUB": "San Antonio, TX",
  "(USA) GA LITHIA SPRINGS 04993 ECOMM WHSE LOGISTICS": "Lithia Springs, GA",
  "Kokomo Technical Center - Indiana": "Kokomo Technical Center, IN",
  "Plano TX": "Plano, TX",
  // shouting
  "ST. LOUIS, MO": "St. Louis, MO",
  "BURNSVILLE, MN, USA": "Burnsville, MN",
  "NYC": "NYC",                                                        // short codes stay
  // a whole state
  "Connecticut, CT": "Connecticut",
  "Oregon, United States": "Oregon",
  "TN, United States, US": "Tennessee",
  "United States, New York, United States": "New York",
  // never blank, never invented
  "United States, US": "United States",
  "Remote, United States": "Remote",
  "Mt, PA": "Mt, PA",
};
for (const [raw, want] of Object.entries(cases)) {
  assert.equal(cleanPlace(raw), want, raw);
  assert.equal(cleanPlace(want), want, "cleaning twice changes nothing: " + want);
}
assert.equal(cleanPlace(""), ""); assert.equal(cleanPlace(null), "");
assert.deepEqual(placeList("Herndon, VA | Blacksburg, Virginia | Hybrid | Herndon, Virginia"), ["Herndon, VA", "Blacksburg, VA"], "each site once, work-mode words out");
assert.deepEqual(placeList("Remote"), []);

// one cleaner for both pages: Jobs and the homepage load it before their own scripts
const jobs = fs.readFileSync(new URL("../jobs/index.html", import.meta.url), "utf8"), home = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
assert.ok(jobs.indexOf('<script src="/lib/place.js"></script>') > 0 && jobs.indexOf('<script src="/lib/place.js"></script>') < jobs.indexOf("function cleanOne(s)"));
assert.ok(/function cleanOne\(s\)\{ return \(window\.btpPlace && window\.btpPlace\.cleanPlace\(s\)\)/.test(jobs), "Jobs uses the shared cleaner");
assert.ok(jobs.includes("if (state.near && j.at) return cleanOne(j.at);"), "near searches show the site the distance is to");
assert.ok(home.indexOf('<script src="/lib/place.js"></script>') < home.indexOf('<script src="/home.js"></script>'), "homepage loads it before home.js");
const src = fs.readFileSync(new URL("../src/home.jsx", import.meta.url), "utf8");
assert.ok((src.match(/D_loc\(/g) || []).length >= 5, "homepage locations go through D_loc");
assert.ok(!/—/.test(fs.readFileSync(new URL("../lib/place.js", import.meta.url), "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n")), "no em dashes in output code");
console.log(`✓ place: ${Object.keys(cases).length} real location formats → "City, ST" (shared by Jobs + homepage), near shows the matched site`);
