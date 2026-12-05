// Employer Monday recap (Dec 5 2026): opt-in only, counts only, one-click unsubscribe.
import assert from "node:assert/strict";
import fs from "node:fs";
import { recapData, buildRecap, runBizRecap } from "../lib/bizmail.js";

const results = { company: "Hartwell Engineering", weeks: [{ week: "2026-11-23", clicks: 4, scanned: 2, booth: 1, rsvp: 0 }, { week: "2026-11-30", clicks: 12, scanned: 3, booth: 2, rsvp: 1 }, { week: "2026-12-07", clicks: 1, scanned: 0, booth: 0, rsvp: 0 }],
  liveJobs: { intern: 5, fulltime: 2 }, interest: { followers: 9 }, plans: [{ name: "Spring Career Fair", school: "Virginia Tech", date: "2027-02-04", n: 6 }] };
const schools = { schools: [{ name: "Virginia Tech", open: 40, inFields: 12 }, { name: "Nobody U", open: 0, inFields: 0 }, { name: "UVA", open: 8, inFields: null }] };
const d = recapData(results, schools);
assert.equal(d.week, "2026-11-30", "last FULL week, not the one just started");
assert.equal(d.clicks, 12); assert.equal(d.met, 5); assert.equal(d.rsvp, 1); assert.equal(d.jobs, 7); assert.equal(d.followers, 9);
assert.deepEqual(d.schools.map((s) => s.name), ["Virginia Tech", "UVA"], "schools with nobody open left out");
const m = buildRecap(d, "tok_abcdefghijklmnop");
assert.match(m.subject, /^12 Apply clicks for Hartwell Engineering last week$/);
assert.ok(m.html.includes("k=bizrecap") && m.unsub.includes("unsub=tok_abcdefghijklmnop&k=bizrecap"));
assert.ok(m.html.includes("you turned on the Monday recap"), "says why they get it");
assert.ok(!/—/.test(m.html + m.text), "no em dashes");
assert.ok(m.html.includes("12 in what you hire") && !m.html.includes("null in what you hire"));
const empty = buildRecap(recapData({ company: "X", weeks: [] }, null), "t".repeat(20));
assert.match(empty.subject, /Your week on Beat the Pile, X/);
// never sends without the email key, never on other days
delete process.env.RESEND_API_KEY;
assert.equal((await runBizRecap(Date.parse("2026-12-07T15:00:00Z"))).skipped, "no RESEND_API_KEY");
process.env.RESEND_API_KEY = "test";
assert.equal((await runBizRecap(Date.parse("2026-12-08T15:00:00Z"))).skipped, "not Monday");
delete process.env.RESEND_API_KEY;
// wiring: opt-in action, cron, unsubscribe, biz_save keeps the setting
const me = fs.readFileSync(new URL("../api/me.js", import.meta.url), "utf8");
assert.ok(me.includes('action === "biz_recap" || action === "biz_recap_test"') && me.includes("runBizRecap(Date.now())") && me.includes('bizrecap = req.query.k === "bizrecap"'));
const emp = fs.readFileSync(new URL("../lib/employer.js", import.meta.url), "utf8");
assert.ok(emp.includes("...(recap ? { recap } : {})") && emp.includes("recapOn: row.profile?.recap?.on === true"));
const lib = fs.readFileSync(new URL("../lib/bizmail.js", import.meta.url), "utf8");
assert.ok(lib.includes("r.profile?.recap?.on === true && r.status === \"verified\""), "only companies that turned it on");
console.log("bizmail-test: ok");
