// Dec 9 2026, after the HITT meeting: (1) a "Rank in order" scorecard question (office preference) that lead lists filter by,
// (2) experience + "relevant experience" on scanned leads (the company's words, else its industry's), (3) next-day interview
// scheduling: invite → the student's own link (/book/) → first come, first served → confirmations; (4) the leads page has the
// new filters, Who-you-met report, interviews card and CSV columns.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env(); process.env.RESEND_API_KEY = "re_test";
const { jwk, tok } = makeKeys();
const f = installFake({ jwk, clerkUsers: {
  u_emp: { email: "ana@hitt.com", role: "employer", first_name: "Ana" },
  u_ann: { email: "ann@vt.edu", role: "student", first_name: "Ann" },
  u_bo: { email: "bo@vt.edu", role: "student", first_name: "Bo" } } });
const S = await import("../lib/scorecard.js");
const I = await import("../lib/interviews.js");
const me = (await import("../api/me.js")).default;
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });
const book = (t, method = "GET", body) => invoke(me, { method, query: { book: t }, body, headers: {} });

// ── 1. scorecard: rank questions ──
assert.ok(S.TYPES.rank, "rank type exists");
const tpl = S.TEMPLATES.find((t) => t.id === "offices"); assert.ok(tpl, "Offices and fit template");
const card = S.cleanScorecard({ name: "HITT", relevant: "construction, general contractor, , GC", fields: [
  { id: "ov", type: "rating", scale: "stars5", label: "How was it?" },
  { id: "off", type: "rank", label: "Office preference", options: ["Falls Church, VA", "Charleston, SC", "Fort Lauderdale, FL", "Los Angeles, CA"] }] });
assert.deepEqual(card.relevant, ["construction", "general contractor", "GC"], "relevant words cleaned");
const ids = card.fields[1].options.map((o) => o.id);
const p = S.cleanAnswerPatch(card, { off: [ids[1], ids[2], ids[1], "nope"] });
assert.deepEqual(p.off, [ids[1], ids[2]], "rank keeps order, drops repeats and unknown ids");
assert.deepEqual(S.rankOf(card, p).picks, ["Charleston, SC", "Fort Lauderdale, FL"]);
assert.match(S.summaryText(card, p), /Office preference: 1\. Charleston, SC, 2\. Fort Lauderdale, FL/);
assert.equal(S.cleanAnswerPatch(card, { off: [] }).off, null, "empty rank clears it");

// relevant experience
const xp = [{ title: "Project Engineer Intern", org: "Whiting-Turner Contracting" }, { title: "Cashier", org: "Kroger" }, { title: "Intern", org: "GC Partners" }, { title: "Lifeguard", org: "Town pool", desc: "gc" }];
assert.deepEqual(S.relevantXp(xp, S.relevantWords({}, "Construction & Real Estate")).map((x) => x.org), ["Whiting-Turner Contracting", "GC Partners"], "industry words; GC is case-sensitive");
assert.deepEqual(S.relevantXp(xp, S.relevantWords({ relevant: ["kroger"] }, "Construction & Real Estate")).map((x) => x.org), ["Kroger"], "the company's own words win");
assert.equal(S.relevantXp(xp, S.relevantWords({}, "Unknown")).length, 0, "no words = nothing relevant");
assert.ok(S.isInternship({ title: "Summer Co-op" }) && S.isInternship({ type: "internship", title: "x" }) && !S.isInternship({ title: "Cashier" }));

// ── 2. leads carry experience, relevant tags, office picks ──
f.T("employers").push({ clerk_user_id: "u_emp", slug: "hitt", status: "verified", domain: "hitt.com", email_verified_at: "2026-11-01T00:00:00Z", fairs: ["vt-x"],
  profile: { kind: "company", company: "HITT Contracting", website: "https://hitt.com", industry: "Construction & Real Estate", name: "Ana", hiring: { locations: "Falls Church, VA · Charleston, SC · Remote" } } });
assert.equal((await call("u_ann", { action: "profile", handle: "ann", public: true, profile: { name: "Ann Park", school: "Virginia Tech", major: "Building Construction", gradYear: 2027,
  experience: [{ title: "Field Engineer Intern", org: "Clark Construction", type: "internship", when: "Summer 2026" }, { title: "Barista", org: "Starbucks", type: "parttime" }] } })).code, 200);
assert.equal((await call("u_bo", { action: "profile", handle: "bodiaz", public: true, profile: { name: "Bo Diaz", school: "Virginia Tech", major: "Finance", gradYear: 2028 } })).code, 200);
let r = await call("u_emp", { action: "scorecard_get" });
assert.deepEqual(r.body.offices, ["Falls Church, VA", "Charleston, SC"], "offices from the company page's Locations (Remote left out)");
assert.ok(r.body.industryWords.includes("construction"));
assert.equal((await call("u_emp", { action: "scorecard_save", scorecard: card })).code, 200);
const sAnn = await call("u_emp", { action: "lead_scan", handle: "ann", fair: "vt-x" });
assert.equal(sAnn.code, 200);
const sBo = await call("u_emp", { action: "lead_scan", handle: "bodiaz", fair: "vt-x" });
const ann = sAnn.body.lead, bo = sBo.body.lead;
assert.equal(ann.relevant, 1); assert.equal(ann.interned, true);
assert.equal(ann.xp.find((x) => x.rel).org, "Clark Construction"); assert.ok(!("desc" in ann.xp[0]), "descriptions stay on the server");
assert.equal(bo.xp.length, 0); assert.ok(!bo.relevant);
r = await call("u_emp", { action: "lead_update", id: ann.id, card: { off: [ids[1], ids[0]], ov: "5" } });
assert.deepEqual(r.body.lead.prefs, ["Charleston, SC", "Falls Church, VA"]); assert.equal(r.body.lead.rating, 5);
r = await call("u_emp", { action: "leads" });
assert.equal(r.body.rank.label, "Office preference"); assert.equal(r.body.rank.options.length, 4);
assert.equal(r.body.wordsFrom, "card"); assert.deepEqual(r.body.interviews, []);
assert.ok(!JSON.stringify(r.body).includes("u_ann"), "no Clerk ids to the browser");

// ── 3. interviews ──
const now = Date.now(), at = (h) => new Date(Math.ceil((now + h * 36e5) / 36e5) * 36e5).toISOString();
const slots = [at(20), at(21), at(22)];
assert.equal((await call("u_emp", { action: "iv_create", ids: [ann.id, bo.id], slots: [] })).code, 400, "needs a time");
assert.equal((await call("u_emp", { action: "iv_create", ids: [], slots })).code, 400, "needs a student");
assert.equal((await call("u_ann", { action: "iv_create", ids: [ann.id], slots })).code, 403, "students can't");
f.calls.emails = [];
r = await call("u_emp", { action: "iv_create", ids: [ann.id, bo.id], slots: [...slots, new Date(now - 36e5).toISOString()], len: 30, title: "Project engineer intern interview", where: "HITT, 2900 Fairview Park Dr", tz: "America/New_York", note: "Ask for Ana." });
assert.equal(r.code, 200, JSON.stringify(r.body)); assert.equal(r.body.invited, 2); assert.equal(r.body.emailed, 2); assert.equal(r.body.messaged, 2);
const setId = r.body.set;
const emp = f.T("employers").find((x) => x.clerk_user_id === "u_emp");
assert.equal(emp.profile.interviews[0].slots.length, 3, "past times dropped");
assert.equal(f.T("orbit_messages").filter((m) => m.sender === "u_emp").length, 2);
const mail = f.calls.emails.find((e) => e.to[0] === "ann@vt.edu"); assert.ok(mail, "invite email"); assert.match(mail.html, /Pick a time/);
const link = mail.html.match(/\/book\/\?t=([\w-]+)/)[1];
assert.ok(I.readToken(link)); assert.equal(I.readToken(link.slice(0, -1) + (link.endsWith("A") ? "B" : "A")), null, "tampered link refused");
assert.equal(f.T("fair_leads").find((x) => x.id === ann.id).stage, "contacted", "invited → Contacted");
// biz_save keeps the invites
assert.equal((await call("u_emp", { action: "biz_save", profile: { ...emp.profile, company: "HITT Contracting" } })).code, 200);
assert.equal(f.T("employers").find((x) => x.clerk_user_id === "u_emp").profile.interviews.length, 1, "biz_save keeps interview invites");

// student opens the link: GET never books
r = await book(link); assert.equal(r.code, 200); assert.equal(r.body.company, "HITT Contracting"); assert.equal(r.body.slots.length, 3); assert.equal(r.body.mine, null);
assert.ok(!JSON.stringify(r.body).includes("u_emp") && !JSON.stringify(r.body).includes("u_ann"), "no Clerk ids on the booking page");
assert.equal((await book("1-abcdef12-" + "x".repeat(22))).code, 404);
f.calls.emails = [];
r = await book(link, "POST", { at: slots[0] }); assert.equal(r.code, 200); assert.equal(r.body.mine, slots[0]); assert.match(r.body.gcal, /calendar\.google\.com/);
assert.equal(f.calls.emails.length, 2, "confirmation to the student + the recruiter");
assert.ok(f.calls.emails.some((e) => e.to[0] === "ana@hitt.com" && /booked/.test(e.subject)));
assert.equal(f.T("fair_leads").find((x) => x.id === ann.id).stage, "interview", "booked → Interviewing");
// Bo can't take Ann's time
const boLink = I.tokenFor(bo.id, setId);
r = await book(boLink); assert.equal(r.body.slots.find((x) => x.at === slots[0]).open, false);
assert.equal((await book(boLink, "POST", { at: slots[0] })).code, 409, "taken time refused");
assert.equal((await book(boLink, "POST", { at: "2020-01-01T00:00:00.000Z" })).code, 409, "not one of the times");
assert.equal((await book(boLink, "POST", { at: slots[1] })).code, 200);
// Ann changes her time, then cancels
r = await book(link, "POST", { at: slots[2] }); assert.equal(r.body.mine, slots[2]);
r = await book(boLink); assert.equal(r.body.slots.find((x) => x.at === slots[0]).open, true, "the old time opens up again");
f.calls.emails = [];
r = await book(link, "POST", { cancel: true }); assert.equal(r.code, 200); assert.equal(r.body.mine, null);
assert.ok(f.calls.emails.some((e) => /canceled/.test(e.subject)), "recruiter told about the cancel");
// the leads list shows it all
r = await call("u_emp", { action: "leads" });
const set = r.body.interviews[0]; assert.equal(set.id, setId); assert.equal(set.slots.filter((x) => x.lead).length, 1);
assert.equal(set.slots.find((x) => x.lead).name, "Bo Diaz"); assert.deepEqual(set.waiting.map((w) => w.name), ["Ann Park"]);
assert.equal(r.body.leads.find((l) => l.id === bo.id).iv.at, slots[1]);
assert.ok(!JSON.stringify(r.body).includes("owner"), "the invite owner (a Clerk id) stays on the server");
// booked students aren't re-invited
r = await call("u_emp", { action: "iv_create", ids: [bo.id], slots });
assert.equal(r.code, 400, "everyone picked already has an interview");
// close: no new bookings
assert.equal((await call("u_emp", { action: "iv_close", set: setId })).code, 200);
assert.equal((await book(link, "POST", { at: slots[0] })).code, 409, "closed invite");
// a newer invite replaces the old link
assert.equal((await call("u_emp", { action: "iv_create", ids: [ann.id], slots })).code, 200);
assert.equal((await book(link)).code, 410, "old link says it was replaced");

// ── 4. the pages ──
const leads = fs.readFileSync(new URL("../business/leads/index.html", import.meta.url), "utf8");
for (const s of ["moreBar()", "Relevant experience", "Has had an internship", "1st choice: ", "Graduating soonest", "metHtml(pick)", "Download this report (CSV)", "ivCard()", "Schedule interviews", "iv_create", "iv_close", "btp_leads_f", "#interviews"]) assert.ok(leads.includes(s), "leads page has " + s);
const bookPage = fs.readFileSync(new URL("../book/index.html", import.meta.url), "utf8");
assert.match(bookPage, /noindex/); assert.match(bookPage, /\/api\/me\?book=/); assert.match(bookPage, /method: "POST"/);
const ui = fs.readFileSync(new URL("../business/scorecard-ui.js", import.meta.url), "utf8"); assert.match(ui, /data-rank/);
const ed = fs.readFileSync(new URL("../business/scorecard/index.html", import.meta.url), "utf8"); assert.match(ed, /id="crel"/); assert.match(ed, /officeOpts/);
console.log("✓ HITT asks: office ranking, relevant experience, lead filters + Who you met, interview scheduling");
