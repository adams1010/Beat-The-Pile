// Hourly (GitHub school-adds.yml): approved "Add your school" items → the static files every page reads
// (fair/fairs.json, clubs/index.json + clubs/<file>.json, schools/career.json). Reads only the public feed
// GET /api/discovery?schooladds=1, so it needs no secret. Writes only files that changed.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { mergeSchoolAdds } from "../lib/schooladds.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BASE = process.env.BTP_BASE || "https://www.beatthepile.com";
const rd = (p, dflt) => { try { return JSON.parse(fs.readFileSync(ROOT + p, "utf8")); } catch { return dflt; } };

export async function run(items) {
  const fairs = rd("fair/fairs.json"), clubsIndex = rd("clubs/index.json"), career = rd("schools/career.json", {});
  const clubFiles = {};
  for (const s of clubsIndex.schools) clubFiles[s.file] = rd(`clubs/${s.file}`, null) || undefined;
  const changed = mergeSchoolAdds({ fairs, clubsIndex, clubFiles, career }, items);
  const wr = (p, o) => fs.writeFileSync(ROOT + p, JSON.stringify(o, null, 1) + "\n");
  if (changed.includes("fairs")) { fairs.updated = new Date().toISOString().slice(0, 10); wr("fair/fairs.json", fairs); }
  if (changed.includes("career")) wr("schools/career.json", career);
  if (changed.includes("index")) wr("clubs/index.json", clubsIndex);
  for (const f of changed.filter((c) => c.endsWith(".json"))) wr(`clubs/${f}`, clubFiles[f]);
  return changed;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = await fetch(`${BASE}/api/discovery?schooladds=1`, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) { console.error("feed answered", r.status); process.exit(1); }
  const { items = [] } = await r.json();
  const changed = await run(items);
  console.log(`approved ${items.length} · changed: ${changed.join(", ") || "nothing"}`);
}
