// Dec 4: Rippling, Breezy and JazzHR readers. Shapes copied from the live feeds probed Dec 4 (probe.yml):
// Rippling repeats a job once per place, Breezy carries the account's company name, JazzHR is a plain HTML list and an
// unknown slug redirects to jazzhr.com. The finder spots all three, and fetchCompany keeps US jobs only.
import assert from "node:assert/strict";
import { parseRippling, parseBreezy, breezyName, parseJazz, isJazzBoard, jazzName, ripplingList, breezyList, jazzList } from "../lib/fetchers/smb-boards.js";
import { scanHtml } from "../lib/discover.js";
import { fetchCompany } from "../lib/fetchers/index.js";
import { PAGE_UNCHECKABLE } from "../api/check-links.js";

// ── Rippling: one row per job + place → one job with every place ──
const rip = [
  { uuid: "u1", name: "Software Engineering Intern (Summer 2027)", department: { id: "Eng" }, url: "https://ats.rippling.com/acme/jobs/u1", workLocation: { label: "San Francisco, CA", id: "SF" } },
  { uuid: "u1", name: "Software Engineering Intern (Summer 2027)", url: "https://ats.rippling.com/acme/jobs/u1", workLocation: { label: "NY" } },
  { uuid: "u2", name: "Senior Account Executive", url: "https://ats.rippling.com/acme/jobs/u2", workLocation: { label: "Remote (United States)" } },
  { uuid: "u3", name: "Marketing Intern", url: "javascript:alert(1)", workLocation: { label: "London, United Kingdom" } },
  { name: "no id" },
];
const rj = parseRippling(rip, "acme");
assert.equal(rj.length, 3);
assert.deepEqual(rj[0], { sourceId: "u1", title: "Software Engineering Intern (Summer 2027)", url: "https://ats.rippling.com/acme/jobs/u1", postedOn: null, location: "San Francisco, CA | NY" });
assert.equal(rj[2].url, "https://ats.rippling.com/acme/jobs/u3", "a strange link is replaced with the board's own job address");
assert.equal(ripplingList("acme"), "https://api.rippling.com/platform/api/ats/v1/board/acme/jobs");

// ── Breezy ──
const bz = [
  { id: "b1", friendly_id: "b1-ops-intern", name: "Operations Intern", url: "https://acme.breezy.hr/p/b1-ops-intern", published_date: "2026-11-30T10:00:00Z",
    type: { id: "internship", name: "Internship" }, location: { country: { id: "US", name: "United States" }, state: { id: "FL", name: "Florida" }, city: "Tampa", is_remote: false },
    company: { name: "Acme &amp; Sons", friendly_id: "acme" } },
  { id: "b2", name: "Office Manager", type: { id: "other" }, locations: [
    { country: { id: "US" }, state: { id: "VA" }, city: "Richmond" }, { country: { id: "US" }, is_remote: true }] , company: { name: "Acme & Sons" } },
  { id: "b3", name: "Sales Rep", type: { id: "fullTime" }, location: { country: { id: "CA", name: "Canada" }, name: "Toronto, ON" } },
];
const bj = parseBreezy(bz, "acme");
assert.deepEqual(bj.map((j) => [j.sourceId, j.location, j.isIntern]), [["b1", "Tampa, FL", true], ["b2", "Richmond, VA | Remote, United States", false], ["b3", "Toronto, ON, Canada", false]]);
assert.equal(bj[1].url, "https://acme.breezy.hr/p/b2");
assert.equal(bj[0].postedOn, "2026-11-30T10:00:00Z");
assert.equal(breezyName(bz), "Acme & Sons");
assert.equal(breezyList("acme"), "https://acme.breezy.hr/json");

// ── JazzHR ──
const jz = `<html><head><title>University of Mary - Career Page</title></head><body><div class="job-board-list"><ul class="list-group jobs-list">
<li class="list-group-item">
  <h3 class='list-group-item-heading'> <a href="https://universityofmary.applytojob.com/apply/h9g0yeFzvO/Accountant-I-Or-II"> Accountant I or II </a> </h3>
  <ul class='list-inline list-group-item-text'> <li><i class='fa fa-map-marker'></i>Bismarck, ND</li> <li><i class='fa fa-sitemap'></i>Office of Financial Affairs</li></ul>
</li>
<li class="list-group-item">
  <h3 class='list-group-item-heading'> <a href="/apply/ga2xpmQP80/Student-Worker-Intern"> Student Worker &amp; Intern </a> </h3>
  <ul class='list-inline list-group-item-text'><li><i class='fa fa-sitemap'></i>Library</li></ul>
</li>
<li class="list-group-item"><h3><a href="https://otherco.applytojob.com/apply/zzzzzzzz/X">Not ours</a></h3></li>
<li><a href="https://universityofmary.applytojob.com/apply/h9g0yeFzvO/Accountant-I-Or-II">Apply</a></li>
</ul></div></body></html>`;
const jj = parseJazz(jz, "universityofmary");
assert.deepEqual(jj.map((j) => [j.sourceId, j.title, j.location]), [["h9g0yeFzvO", "Accountant I or II", "Bismarck, ND"], ["ga2xpmQP80", "Student Worker & Intern", ""]],
  "own jobs only, the next job's place never leaks into one with none");
assert.equal(jj[1].url, "https://universityofmary.applytojob.com/apply/ga2xpmQP80/Student-Worker-Intern");
assert.ok(isJazzBoard(jz, "https://universityofmary.applytojob.com/apply", "universityofmary"));
assert.ok(!isJazzBoard("<title>For Job Seekers | JazzHR</title>", "https://www.jazzhr.com/job-seekers", "nobody"), "unknown slug → jazzhr.com is never a board");
assert.equal(jazzName(jz), "University of Mary");
assert.equal(jazzList("x"), "https://x.applytojob.com/apply");

// ── The finder spots all three, and skips the systems' own pages ──
const found = scanHtml(`<a href="https://ats.rippling.com/acme/jobs">Jobs</a> <a href="https://ats.rippling.com/en-US/acme/jobs/u1">One</a>
  <a href="https://acme.breezy.hr/">Breezy</a> <link href="https://assets-cdn.breezy.hr/app.css"> <a href="https://www.breezy.hr/">powered by</a>
  <a href="https://acme-corp.applytojob.com/apply">JazzHR</a> <a href="https://app.applytojob.com/x">app</a>`, "https://acme.com/careers");
const got = (found?.boards || []).map((b) => b.ats + ":" + b.config.token).sort();
assert.deepEqual(got, ["breezy:acme", "jazzhr:acme-corp", "rippling:acme"]);

// ── fetchCompany: US jobs only, kinds from the board ──
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  const u = String(url);
  const body = u === ripplingList("acme") ? JSON.stringify(rip) : u === breezyList("acme") ? JSON.stringify(bz) : u === jazzList("universityofmary") ? jz : null;
  if (body === null) return new Response("nope", { status: 404 });
  const res = new Response(body, { status: 200, headers: { "content-type": u.endsWith("/apply") ? "text/html" : "application/json" } });
  Object.defineProperty(res, "url", { value: u });
  return res;
};
try {
  const r = await fetchCompany({ id: "rp-acme", company: "Acme", ats: "rippling", token: "acme" });
  assert.equal(r.raw, 3);
  assert.deepEqual(r.listings.map((l) => [l.id, l.state, l.kind]), [["rp-acme:u1", "CA,NY", "intern"]], "London intern and a senior sales job stay out");
  const b = await fetchCompany({ id: "bz-acme", company: "Acme", ats: "breezy", token: "acme" });
  assert.deepEqual(b.listings.map((l) => [l.id, l.kind]), [["bz-acme:b1", "intern"]]);
  const j = await fetchCompany({ id: "jz-mary", company: "University of Mary", ats: "jazzhr", token: "universityofmary" });
  assert.equal(j.raw, 2);
  await assert.rejects(fetchCompany({ id: "jz-gone", company: "Gone", ats: "jazzhr", token: "gone" }), /JazzHR HTTP 404/);
} finally { globalThis.fetch = realFetch; }

for (const a of ["rippling", "breezy", "jazzhr"]) assert.ok(PAGE_UNCHECKABLE.includes(a), `link checker skips ${a} (script pages / redirects)`);
console.log("✓ Rippling, Breezy and JazzHR readers: feeds, places, intern types, detection, US filter");
