// Dec 4 (owner): after a recruiter scans a student, the resume opens first, they can draw on it with a finger, and the
// conversation card sits under it. Marks live on the lead; the student's file never changes. Dec 6: the conversation card is the
// company's own scorecard (tests/scorecard-test.mjs), the pen lives in business/ink.js (Apple Pencil + pressure), 4-decimal points.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const L = await import("../lib/leads.js");
const m = L.cleanMarks({ pages: { "1": [{ c: "#D92D20", w: 3, p: [[0.1, 0.2], [0.5, 9], [0.33333, 0.4]] }, { c: "javascript:", w: 99, h: true, p: [[0.3, 0.5]] }, { c: "#1E3A8A", w: 3, p: [] }], x: [{ p: [[0, 0]] }], "0": [{ p: [[0, 0]] }] } });
assert.deepEqual(Object.keys(m.pages), ["1"], "only page numbers 1–99 (and b, the back page)");
assert.equal(m.pages[1].length, 2, "empty strokes dropped");
assert.deepEqual(m.pages[1][0].p, [[0.1, 0.2], [0.3333, 0.4]], "points outside the page dropped, 4 decimals");
assert.equal(m.pages[1][1].c, L.MARK_COLORS[0], "unknown colors become the default pen"); assert.equal(m.pages[1][1].w, 3); assert.equal(m.pages[1][1].h, true);
assert.deepEqual(L.cleanMarks(null), { v: 1, pages: {} });
const big = { pages: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [String(i + 1), Array.from({ length: 400 }, () => ({ p: Array.from({ length: 700 }, () => [0.5, 0.5]) }))])) };
const cb = L.cleanMarks(big); assert.ok(Object.keys(cb.pages).length <= 20 && cb.pages[1].length <= 600 && cb.pages[1][0].p.length <= 2000, "caps on pages, strokes, points");
const src = readFileSync(new URL("../lib/leads.js", import.meta.url), "utf8");
assert.match(src, /patch\.marks = /); assert.match(src, /MARKS_MAX/); assert.match(src, /export async function leadResume/);
assert.match(src, /Drawing on resumes switches on after one quick database update/, "works before the column exists");
const me = readFileSync(new URL("../api/me.js", import.meta.url), "utf8");
assert.match(me, /action === "lead_resume" \? await leadResume\(uid, body \|\| \{\}, deps\)/);
const page = readFileSync(new URL("../business/scan/index.html", import.meta.url), "utf8");
const order = ["id=\"lastCard\"", "id=\"resumeCard\"", "id=\"talkCard\""].map((k) => page.indexOf(k));
assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2], "student, then resume, then the conversation");
assert.match(page, /\/vendor\/pdf-3\.11\.174\.min\.js/); assert.match(page, /\/vendor\/jspdf-2\.5\.1\.umd\.min\.js/);
assert.match(readFileSync(new URL("../business/ink.js", import.meta.url), "utf8"), /touch-action:none/, "finger writing doesn't scroll the page"); assert.match(page, /navigator\.canShare/, "phones open the marked PDF in any app");
assert.match(page, /mountCard\(/, "the company's scorecard"); assert.match(page, /data-stage=/); assert.match(page, /btp_marks_/, "saved on the phone until the column exists");
assert.ok(!/alert\(/.test(page), "no browser dialogs");
assert.match(readFileSync(new URL("../business/leads/index.html", import.meta.url), "utf8"), /\/business\/scan\/\?lead=/, "Leads → Resume opens the same view");
assert.match(readFileSync(new URL("../supabase/leads_marks.sql", import.meta.url), "utf8"), /add column if not exists marks jsonb/);
console.log("✓ Scan → resume first, finger drawing saved on the lead, rating + quick notes + stage under it");

// Dec 10 (Adam): "Snap a paper resume" opens a live camera in the dialog, never the phone's file picker first
const paper = page.slice(page.indexOf("function paperOpen"), page.indexOf("function refOf"));
assert.match(paper, /getUserMedia/, "live camera in the dialog");
assert.match(paper, /id="pShoot"/, "a Take photo shutter");
assert.match(paper, /\n    openCam\(\);\n  \}/, "the camera opens as soon as the dialog does");
assert.ok(!/multiple/.test(paper), "no multi-file picker (iPhone ignores the camera for those)");
assert.match(paper, /Upload a photo or PDF instead/, "the file picker is only a small fallback");
console.log("✓ Snap a paper resume = live camera + Take photo, pages shown as pictures; upload only as a fallback");
