// Dec 10 2026, HITT round 2 (on top of Maddox's Dec 9 hitt-test.mjs): keyword counts + months of relevant work on leads,
// sort by several things at once (business/leadsort.js), a real Excel file (lib/xlsx.js), recruiter-assigned interview times.
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";

env(); process.env.RESEND_API_KEY = "re_test";
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_emp: { email: "ana@hitt.com", role: "employer", first_name: "Ana" },
  u_ann: { email: "ann@vt.edu", role: "student", first_name: "Ann" },
  u_bo: { email: "bo@vt.edu", role: "student", first_name: "Bo" },
  u_cy: { email: "cy@vt.edu", role: "student", first_name: "Cy" } } });
const S = await import("../lib/scorecard.js");
const L = await import("../lib/leads.js");
const X = await import("../lib/xlsx.js");
const LS = await import("../business/leadsort.js");
const I = await import("../lib/interviews.js");
const me = (await import("../api/me.js")).default;
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const book = (t, method = "GET", body) => invoke(me, { method, query: { book: t }, body, headers: {} });

// ── 1. keyword counts + months ──
assert.deepEqual(S.keywordHits("Construction intern. Estimating for the GC; construction schedules. gc", ["construction", "estimat", "GC", "Procore"]),
  [["construction", 2], ["estimat", 1], ["GC", 1]], "counts per word, GC case-sensitive, words with no hits left out");
assert.equal("Estimating".match(S.wordRe("estimat"))[0], "Estimating", "a word stem matches the whole word (for highlighting)");
const v = L.xpView([{ title: "Project Engineer Intern", org: "Whiting-Turner Contracting", when: "2025-05 – 2025-08", desc: "construction schedules" },
  { title: "Field Engineer", org: "Clark Construction", when: "Summer 2025" }, { title: "Cashier", org: "Kroger", when: "2024-01 – 2024-03" }], ["construction", "engineer"]);
assert.equal(v.relevant, 2); assert.equal(v.relMo, 4, "overlapping relevant jobs count once (May to Aug = 4 months)");
assert.equal(v.xp[0].mo, 4); assert.equal(v.xp[2].mo, 3); assert.equal(v.xpMo, 7);
assert.deepEqual(v.kw, [["engineer", 2], ["construction", 2]].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
assert.ok(!v.xp.some((x) => "desc" in x), "descriptions still stay on the server");

// ── 2. sort by several things at once ──
const card = S.cleanScorecard({ name: "HITT", fields: [
  { id: "ov", type: "rating", scale: "stars5", label: "Overall" },
  { id: "sk", type: "grid", scale: "num5", label: "Skills", rows: [{ id: "tech", label: "Technical" }, { id: "comm", label: "Communication" }, { id: "fit", label: "Culture fit" }] },
  { id: "off", type: "rank", label: "Office preference", options: ["Falls Church, VA", "Charleston, SC", "Fort Lauderdale, FL", "Los Angeles, CA"] }] });
const rank = S.rankOf(card, {});
const K = LS.sortKeys(card, rank);
for (const k of ["name", "year", "major", "xp", "kw", "rating", "g:sk:tech", "g:sk:comm", "g:sk:fit", "o:Charleston, SC", "stage", "met"]) assert.ok(K.some((x) => x.k === k), "sort key " + k);
const P = [
  { id: 1, name: "Ann", gradYear: 2027, major: "Building Construction", rating: 4, relMo: 4, relevant: 1, kw: [["construction", 3]], prefs: ["Charleston, SC"], answers: { sk: { tech: "5" } }, at: "2026-12-09T15:00:00Z" },
  { id: 2, name: "Bo", gradYear: 2028, major: "Finance", rating: 5, prefs: ["Falls Church, VA", "Charleston, SC"], answers: { sk: { tech: "2" } }, at: "2026-12-09T16:00:00Z" },
  { id: 3, name: "Cy", gradYear: 2027, major: "Civil Engineering", rating: 5, relMo: 12, relevant: 2, kw: [["construction", 1], ["GC", 1]], answers: {}, at: "2026-12-09T14:00:00Z" },
  { id: 4, name: "Di", grad: "May 2027", major: "Building Construction", rating: 0, at: "2026-12-09T13:00:00Z" }];
const ids = (chain) => LS.sortLeads(P, chain, K).map((l) => l.id);
assert.deepEqual(ids([]), [1, 2, 3, 4], "no sort = the list's own order");
assert.deepEqual(ids([{ k: "year", d: 1 }, { k: "rating", d: -1 }]), [3, 1, 4, 2], "class year soonest, then highest rated (Di's year read from 'May 2027')");
assert.deepEqual(ids([{ k: "o:Charleston, SC", d: 1 }]), [1, 2, 3, 4], "ranked Charleston: 1st choice, then 2nd, then nobody (kept in order)");
assert.deepEqual(ids([{ k: "xp", d: -1 }, { k: "name", d: 1 }]), [3, 1, 2, 4], "most months of relevant work first");
assert.deepEqual(ids([{ k: "g:sk:tech", d: -1 }]), [1, 2, 3, 4], "a scorecard scale: Ann 5, Bo 2, the unscored last");
assert.deepEqual(ids([{ k: "major", d: 1 }, { k: "kw", d: -1 }]), [1, 4, 3, 2], "major A to Z, then most keywords");
let ch = LS.clickSort([], "year", K); assert.deepEqual(ch, [{ k: "year", d: 1 }]);
ch = LS.clickSort(ch, "rating", K); assert.deepEqual(ch, [{ k: "rating", d: -1 }, { k: "year", d: 1 }], "a column click goes first, the old sort stays behind it");
ch = LS.clickSort(ch, "rating", K); assert.equal(ch[0].d, 1, "clicking it again flips it");
ch = LS.clickSort(LS.clickSort(ch, "name", K), "major", K); assert.equal(ch.length, 3, "three sorts kept");
assert.equal(LS.sortText({ k: "year", d: 1 }, K), "Graduation, soonest first");
assert.equal(LS.sortText({ k: "o:Charleston, SC", d: 1 }, K), "Ranked Charleston, SC, 1st choice first");
assert.deepEqual(LS.fromOld("year"), [{ k: "year", d: 1 }]); assert.deepEqual(LS.fromOld("new"), []);

// ── 3. a real .xlsx ──
const bytes = X.buildXlsx({ sheets: [
  { name: "Leads", freezeCols: 1, cols: [{ h: "Name", w: 24 }, { h: "Graduation", kind: "num" }, { h: "Notes" }, { h: "Resume", kind: "link" }],
    rows: [["Ann Park", 2027, '=HYPERLINK("http://x")', "https://www.beatthepile.com/api/me?r=abc&go=1"], ["Bo <Diaz> & co", 2028, "line 1\nline 2", ""]], linkText: () => "Open resume" },
  { name: "Summary/ok?", title: "HITT career fair leads", subtitle: "Exported", filter: false, cols: [{ h: "Section" }, { h: "Students", kind: "num" }], rows: [["Total", 2]] }] });
// read the zip back (stored entries) and check the parts Excel needs
const files = {}; { let i = 0; const b = Buffer.from(bytes);
  while (b.readUInt32LE(i) === 0x04034b50) { const n = b.readUInt16LE(i + 26), e = b.readUInt16LE(i + 28), size = b.readUInt32LE(i + 18), name = b.toString("utf8", i + 30, i + 30 + n);
    assert.equal(b.readUInt16LE(i + 8), 0, "stored"); const data = b.subarray(i + 30 + n + e, i + 30 + n + e + size);
    assert.equal(zlib.crc32 ? zlib.crc32(data) : b.readUInt32LE(i + 14), b.readUInt32LE(i + 14), "crc of " + name); files[name] = data.toString("utf8"); i += 30 + n + e + size; } }
for (const n of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml", "xl/worksheets/_rels/sheet1.xml.rels"]) assert.ok(files[n], "has " + n);
const s1 = files["xl/worksheets/sheet1.xml"];
assert.match(s1, /<pane xSplit="1" ySplit="1"[^>]*state="frozen"/, "header row + name column frozen");
assert.match(s1, /<autoFilter ref="A1:D3"\/>/, "filter arrows on the header");
assert.match(s1, /<c r="B2" s="4"><v>2027<\/v><\/c>/, "numbers stay numbers");
assert.match(s1, /t="inlineStr"><is><t xml:space="preserve">=HYPERLINK\(&quot;http:\/\/x&quot;\)<\/t>/, "anything typed is text, never a formula");
assert.ok(!s1.includes("<f>"), "no formulas at all");
assert.match(s1, /Bo &lt;Diaz&gt; &amp; co/, "escaped");
assert.match(files["xl/worksheets/_rels/sheet1.xml.rels"], /Target="https:\/\/www\.beatthepile\.com\/api\/me\?r=abc&amp;go=1" TargetMode="External"/, "resume is a real link");
assert.match(s1, />Open resume</, "link shows friendly words");
assert.match(files["xl/workbook.xml"], /<sheet name="Summary ok" sheetId="2"/, "sheet names cleaned for Excel");
assert.match(files["xl/styles.xml"], /FF060A2C/, "navy header");
assert.equal(X.colName(0), "A"); assert.equal(X.colName(25), "Z"); assert.equal(X.colName(26), "AA"); assert.equal(X.colName(701), "ZZ");

// ── 4. assign interview times (on top of Maddox's invite flow) ──
f.T("employers").push({ clerk_user_id: "u_emp", slug: "hitt", status: "verified", domain: "hitt.com", email_verified_at: "2026-11-01T00:00:00Z", fairs: ["vt-x"],
  profile: { kind: "company", company: "HITT Contracting", website: "https://hitt.com", industry: "Construction & Real Estate", name: "Ana" } });
for (const [u, h, name] of [["u_ann", "ann", "Ann Park"], ["u_bo", "bodiaz", "Bo Diaz"], ["u_cy", "cyl", "Cy Lee"]])
  assert.equal((await call(u, { action: "profile", handle: h, public: true, profile: { name, school: "Virginia Tech", major: "Building Construction", gradYear: 2027,
    experience: u === "u_ann" ? [{ title: "Field Engineer Intern", org: "Clark Construction", type: "internship", start: "2025-05", end: "2025-08" }] : [] } })).code, 200);
const lead = {}; for (const h of ["ann", "bodiaz", "cyl"]) lead[h] = (await call("u_emp", { action: "lead_scan", handle: h, fair: "vt-x" })).body.lead;
assert.equal(lead.ann.relMo, 4, "months of relevant work reach the leads list"); assert.ok(lead.ann.kw.some(([w]) => w === "construction"));
const now = Date.now(), at = (h) => new Date(Math.ceil((now + h * 36e5) / 36e5) * 36e5).toISOString(), slots = [at(20), at(21), at(22)];
f.calls.emails = [];
let r = await call("u_emp", { action: "iv_create", ids: [lead.ann.id, lead.bodiaz.id], slots, assign: { [lead.ann.id]: slots[1], [lead.bodiaz.id]: slots[1] } });
assert.equal(r.code, 400, "two students can't share a time"); assert.match(r.body.error, /same time/);
r = await call("u_emp", { action: "iv_create", ids: [lead.ann.id, lead.bodiaz.id], slots, assign: { [lead.ann.id]: slots[1] } });
assert.equal(r.code, 400, "every student needs a time");
r = await call("u_emp", { action: "iv_create", ids: [lead.ann.id, lead.bodiaz.id], slots, assign: { [lead.ann.id]: slots[1], [lead.bodiaz.id]: "2030-01-01T10:00:00.000Z" } });
assert.equal(r.code, 400, "only the invite's own times");
r = await call("u_emp", { action: "iv_create", ids: [lead.ann.id, lead.bodiaz.id], slots, len: 30, title: "Project engineer interview", where: "HITT, Falls Church", tz: "America/New_York",
  assign: { [lead.ann.id]: slots[1], [lead.bodiaz.id]: slots[0] } });
assert.equal(r.code, 200); assert.equal(r.body.assigned, 2); assert.equal(r.body.emailed, 2);
const mails = f.calls.emails.filter((m) => /Your interview with HITT Contracting/.test(m.subject || ""));
assert.equal(mails.length, 2, "each student gets an email with their time");
assert.match(mails[0].html, /Add to Google Calendar/); assert.match(mails[0].html, /Pick another open time/); assert.ok(!/—/.test(mails[0].html + mails[0].subject), "no em dashes");
r = await call("u_emp", { action: "leads" });
const A = r.body.leads.find((l) => l.id === lead.ann.id), B = r.body.leads.find((l) => l.id === lead.bodiaz.id);
assert.equal(A.iv.at, slots[1]); assert.equal(B.iv.at, slots[0]); assert.equal(A.stage, "interview", "assigned = Interviewing");
const set = r.body.interviews[0];
assert.deepEqual(set.slots.map((x) => x.name), ["Bo Diaz", "Ann Park", ""], "the board shows who has which time"); assert.equal(set.waiting.length, 0);
// the student can still switch to another open time from their link
const link = I.tokenFor(lead.ann.id, set.id);
r = await book(link); assert.equal(r.code, 200); assert.equal(r.body.mine, slots[1]);
assert.deepEqual(r.body.slots.map((x) => x.open), [false, true, true], "Bo's time is taken, Ann's own and the free one are open");
r = await book(link, "POST", { at: slots[2] }); assert.equal(r.code, 200); assert.equal(r.body.mine, slots[2]);
// Maddox's pick-a-time flow is unchanged when there is no assign
r = await call("u_emp", { action: "iv_create", ids: [lead.cyl.id], slots });
assert.equal(r.code, 200); assert.equal(r.body.invited, 1); assert.ok(!("assigned" in r.body));
assert.equal((await call("u_emp", { action: "leads" })).body.leads.find((l) => l.id === lead.cyl.id).iv.at, null, "invite only, no time yet");

// ── 5. the page ──
const page = fs.readFileSync(new URL("../business/leads/index.html", import.meta.url), "utf8");
for (const s of ["/business/leadsort.js", "/lib/xlsx.js", "data-hsort", "sortBar()", "+ Then by…", "Export to Excel", "hlPage(", "kwBar(", "I assign the times", "body.assign", "btp_leads_f"]) assert.ok(page.includes(s), "leads page has " + s);
assert.ok(!/<datalist|list="/.test(page), "no native datalist");
console.log("✓ HITT round 2: keyword counts + months, multi-sort, Excel export, assigned interview times");
