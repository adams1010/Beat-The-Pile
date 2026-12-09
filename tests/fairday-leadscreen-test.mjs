// Dec 9 (owner): booth QR + "Fair day, step by step" on /business/fairs/, a full lead screen on /business/leads/ (tap a name),
// and the scorecard question header that crushed at tablet widths. Markup checks; the layout itself is checked by overflow-audit.
import assert from "node:assert/strict";
import fs from "node:fs";
const fairs = fs.readFileSync(new URL("../business/fairs/index.html", import.meta.url), "utf8");
const leads = fs.readFileSync(new URL("../business/leads/index.html", import.meta.url), "utf8");
const card = fs.readFileSync(new URL("../business/scorecard/index.html", import.meta.url), "utf8");

// ── booth QR + fair day ──
assert.ok(fairs.includes('src="/fair/qrcode.js"'), "QR library loaded (self-hosted)");
assert.ok(/beatthepile\.com\/co\/.*\?met=/.test(fairs), "booth QR = company page with ?met=<fair>");
for (const id of ["qrFair", "qrPrint", "qrPng", "fairDay", "tent"]) assert.ok(fairs.includes(`"${id}"`) || fairs.includes(`#${id}`), id);
assert.ok(fairs.includes("Fair day in 4 steps") && fairs.includes("btp_fairsteps_hide"), "short 4 steps on top + remembered Hide");
assert.ok(fairs.indexOf("${dayHtml()}") < fairs.indexOf('<div class="grid">'), "the 4 steps sit above the fair lists");
assert.ok(fairs.includes("More information on how fairs work") && fairs.includes('href="/business/fairs/how/"'), "side link to the full page");
assert.ok(fairs.includes("@media print"), "table sign prints on its own");
const how = fs.readFileSync(new URL("../business/fairs/how/index.html", import.meta.url), "utf8");
assert.ok(how.includes("Play the demo") && how.includes('role="tablist"'), "demo you can tap through");
assert.ok(how.includes('<table class="how">') && how.includes("Who does what"), "who-does-what table");
assert.ok(/Example student/.test(how) && how.includes("Example Co"), "examples are labeled Example (works signed out)");
assert.ok(!how.includes("—"), "no em dashes");
assert.ok(fs.readFileSync(new URL("../owners/index.html", import.meta.url), "utf8").includes("/business/fairs/how/"), "control center lists it");

// ── lead screen ──
assert.ok(leads.includes('dialog') && leads.includes("function openLead") && leads.includes("data-open"), "names open the lead screen");
assert.ok(leads.includes('action: "lead_resume"') || leads.includes("lead_resume"), "resume read through lead_resume");
assert.ok(leads.includes("/vendor/pdf-3.11.174.min.js"), "pdf.js self-hosted, no CDN");
assert.ok(leads.includes("/api/me?u="), "public profile from the profile API");
assert.ok(leads.includes("#lead-"), "deep link per lead");
assert.ok(leads.includes("No resume or public profile was shared"), "plain empty state");
assert.ok(!/cdnjs|unpkg|jsdelivr/.test(leads), "no third-party CDN");

// ── scorecard header ──
assert.ok(/\.feh\{[^}]*grid-template-columns:26px minmax\(0,1fr\) auto/.test(card), "question header is a grid that can't crush the title");
assert.ok(!/grid-template-columns:[^;}]*\b1fr/.test(card.replace(/minmax\([^)]*\)/g, "")), "no bare 1fr columns");
assert.ok(card.includes("Pick a card") && card.includes("Change it if you want") && card.includes("Save, then scan"), "3 plain steps");
// Dec 9 pm (owner: "recruiters want simple"; "put the save card button somewhere people will see it")
assert.ok(/\.topsave\{position:sticky/.test(card) && card.includes('class="topsave"'), "Save card sits in a bar pinned over the editor");
assert.equal((card.match(/data-save/g) || []).length >= 1 && !/acts: `<button class="btn lime" type="button" data-save/.test(card), true, "one Save button (not also in the header)");
assert.ok(card.includes("TEMPLATES.slice(0, 3)") && card.includes("More cards"), "3 cards up front, the rest folded");
assert.ok(card.includes('const COMMON = ["rating", "tags", "next", "note"]') && card.includes("More question types"), "4 common question types, the rest folded");
assert.ok(card.includes("More options") && card.includes("data-edit"), "a question is Edit + Remove; extras under More options");
assert.ok(card.includes('data-lay'), "tablet layout is a two-button switch");
console.log("fairday-leadscreen-test: ok");
