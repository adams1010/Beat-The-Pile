// scripts/build-radar-soon.mjs — a small slice of radar/radar.json for the /jobs Radar card (Dec 6, owner:
// "more obvious on the side about radar"). radar.json is ~850 KB, too big for every /jobs visit; this keeps only
// companies expected to open in the next 120 days or that opened in the last 21, with the job areas of their
// past internship titles (fieldOf) so the card can show your major first. Run after build-radar.mjs.
import fs from "node:fs";
import { fieldOf } from "../lib/fields.js";

export function soonSlice(d, now = Date.now()) {
  const day = 864e5, today = new Date(now).toISOString().slice(0, 10);
  const until = new Date(now + 120 * day).toISOString().slice(0, 10), since = new Date(now - 21 * day).toISOString().slice(0, 10);
  const out = [];
  for (const c of d.companies || []) {
    const name = String(c.name || "").trim(); if (!name) continue;
    const f = [...new Set((c.roles || []).map((t) => fieldOf(t)).filter((x) => x && x !== "other"))];
    if (c.opened && c.opened >= since && c.opened <= today) out.push({ id: c.id || null, n: name, o: c.opened, f });
    else if (!c.opened && c.typical && c.typical >= today && c.typical <= until && c.seasons >= 2)
      out.push({ id: c.id || null, n: name, t: c.typical, c: c.confidence, f });
  }
  out.sort((a, b) => (a.t || "9").localeCompare(b.t || "9") || (b.o || "").localeCompare(a.o || ""));
  return { built: d.built, season: d.season, companies: out };
}

if (process.argv[1] && process.argv[1].endsWith("build-radar-soon.mjs")) {
  const d = JSON.parse(fs.readFileSync("radar/radar.json", "utf8"));
  const s = soonSlice(d);
  fs.writeFileSync("radar/soon.json", JSON.stringify(s));
  console.log(`radar soon: ${s.companies.filter((c) => c.t).length} expected · ${s.companies.filter((c) => c.o).length} just opened`);
}
