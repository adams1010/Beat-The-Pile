// My Internship (/internship/): cleaning, phases, save/remove, "your people" privacy, AI bullets prompt.
import assert from "node:assert/strict";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const { jwk, tok } = makeKeys();
installFake({ jwk, clerkUsers: { u_ana: { email: "ana@vt.edu", role: "student" }, u_ben: { email: "ben@vt.edu", role: "student" },
  u_cal: { email: "cal@vt.edu", role: "student" }, u_dee: { email: "dee@vt.edu", role: "student" } } });
const me = (await import("../api/me.js")).default;
const { cleanInternship, phaseOf } = await import("../lib/internship.js");
const { FEATURES } = await import("../api/generate.js");
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });

// cleaning
assert.equal(cleanInternship({ role: "x" }), null, "company required");
const c = cleanInternship({ company: "  Boeing ", start: "2027-06-01", end: "nope", companyId: "Bad Id!", checks: { accept: true, "x y": true, terms: "yes" },
  log: [{ id: "w-1", week: "2027-06-06", did: "Built a jig" }, { did: "", learned: "", win: "" }], visible: "true" });
assert.equal(c.company, "Boeing"); assert.equal(c.start, "2027-06-01"); assert.equal(c.end, null); assert.equal(c.companyId, null);
assert.deepEqual(c.checks, { accept: true }); assert.equal(c.log.length, 1); assert.equal(c.visible, false);
console.log("✓ internship cleaning: company required, dates/ids/checks/log validated, visible only when true");

// phases
const D = 864e5, s = Date.parse("2027-06-01");
assert.equal(phaseOf({}), "after-offer");
assert.equal(phaseOf({ start: "2027-06-01" }, s - 30 * D), "after-offer");
assert.equal(phaseOf({ start: "2027-06-01" }, s - 3 * D), "before-start");
assert.equal(phaseOf({ start: "2027-06-01" }, s + 2 * D), "first-week");
assert.equal(phaseOf({ start: "2027-06-01", end: "2027-08-10" }, s + 30 * D), "middle");
assert.equal(phaseOf({ start: "2027-06-01", end: "2027-08-10" }, Date.parse("2027-08-01")), "wrap-up");
console.log("✓ internship phases follow the dates");

// save / view / remove
assert.equal((await call("u_ana", { action: "intern_save", internship: { role: "x" } })).code, 400);
let r = await call("u_ana", { action: "intern_save", internship: { company: "Boeing", role: "ME Intern", start: "2027-06-01", visible: true } });
assert.equal(r.code, 200); assert.equal(r.body.internship.company, "Boeing"); assert.equal(r.body.internship.visible, true);

// your people: public profiles only
for (const [sub, h, pub, extra] of [["u_ben", "ben", true, { experience: [{ title: "Intern", org: "Boeing", when: "Summer 2025" }] }],
  ["u_cal", "cal", true, {}], ["u_dee", "dee", false, { experience: [{ title: "Intern", org: "Boeing" }] }]])
  assert.equal((await call(sub, { action: "profile", handle: h, public: pub, profile: { name: h.toUpperCase(), school: "Virginia Tech", ...extra } })).code, 200);
await call("u_ana", { action: "profile", handle: "ana", public: true, profile: { name: "Ana" } });
await call("u_cal", { action: "intern_save", internship: { company: "The Boeing Company", role: "Intern", visible: true } });
await call("u_dee", { action: "intern_save", internship: { company: "Boeing", visible: true } });
r = await call("u_ana", { action: "intern_peers" });
assert.equal(r.code, 200);
assert.deepEqual(r.body.alumni.map((p) => p.handle), ["ben"], "alumni = public profiles with Boeing experience (dee is private)");
assert.ok(r.body.incoming.every((p) => p.handle !== "dee" && p.handle !== "ana"), "private and self never shown");
assert.ok(!JSON.stringify(r.body).includes("u_"), "no Clerk ids leak");
r = await call("u_cal", { action: "intern_peers" });
assert.ok(r.body.incoming.some((p) => p.handle === "ana"), "ana opted in, so incoming interns see her");
await call("u_ana", { action: "intern_save", internship: { company: "Boeing", visible: false } });
r = await call("u_cal", { action: "intern_peers" });
assert.ok(!r.body.incoming.some((p) => p.handle === "ana"), "switch off hides her");
r = await call("u_ana", { action: "intern_save", internship: null });
assert.equal(r.code, 200); assert.equal(r.body.internship, null);
console.log("✓ intern_save/intern_peers: save, remove, public-only people, opt-in incoming interns, no ids");

// AI bullets: needs real log text; prompt forbids inventing
assert.throws(() => FEATURES.intern_bullets({ entries: [] }));
const p = FEATURES.intern_bullets({ role: "ME Intern", company: "Boeing", entries: [{ did: "Designed a fixture for wing panel drilling", win: "cut setup time" }] });
assert.match(p.prompt, /never invent/); assert.match(p.prompt, /fixture/);
console.log("✓ intern_bullets: needs log entries, copy-only prompt");

{ // Nov 29 (owner: "it says I have an internship I don't"): the page's own load/save code, run against a fake device store.
  // An old copy left on another device must never bring back an internship that was removed from the account.
  const fs = await import("node:fs");
  const page = fs.readFileSync(new URL("../internship/index.html", import.meta.url), "utf8");
  const grab = (re) => { const m = page.match(re); assert.ok(m, "internship page code moved: " + re); return m[0]; };
  const defs = grab(/const keepLocal = [\s\S]*?(?=\n  async function removeIx)/), load = grab(/let local = null;[\s\S]*?render\(\);/);
  const run = async (server, stored, ready = true) => {
    const store = new Map(stored ? [["btp_internship", JSON.stringify(stored)]] : []);
    const ls = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    const sent = [], biz = { api: async (b) => { sent.push(b.internship); return { internship: b.internship }; } };
    const getIX = new Function("localStorage", "biz", "ME", "alert",
      `let LOCAL = ME.internshipReady === false, IX = null; const render = () => {};\n${defs}\n${load}\nreturn () => IX;`)(ls, biz, { internship: server, internshipReady: ready }, () => {});
    await new Promise((r) => setTimeout(r, 0));
    const left = store.get("btp_internship");
    return { IX: getIX(), sent, left: left ? JSON.parse(left) : null };
  };
  let r = await run(null, { company: "Boeing" });                       // removed on the phone, old copy on the laptop
  assert.equal(r.IX, null); assert.deepEqual(r.sent, []); assert.equal(r.left, null, "old device copy dropped, never re-uploaded");
  r = await run(null, { company: "Boeing", _pending: true });           // saved here while the server wasn't ready
  assert.deepEqual(r.sent, [{ company: "Boeing" }]); assert.equal(r.IX.company, "Boeing"); assert.equal(r.left, null, "moved up once, then the account is the only copy");
  r = await run({ company: "Lockheed Martin" }, { company: "Boeing" }); // the account wins over any device copy
  assert.equal(r.IX.company, "Lockheed Martin"); assert.deepEqual(r.sent, []); assert.equal(r.left, null);
  r = await run(null, { company: "Boeing", _pending: true }, false);    // server not ready: the device copy is used as is
  assert.equal(r.IX.company, "Boeing"); assert.equal("_pending" in r.IX, false); assert.deepEqual(r.sent, []);
  assert.ok(page.includes('id="hedit"') && page.includes('id="hrm"') && /\$\("#hrm"\)\.onclick = removeIx/.test(page), "Edit details + Remove internship sit in the header");
  console.log("✓ My Internship page: a removed internship never comes back from another device; Edit/Remove in the header");
}
