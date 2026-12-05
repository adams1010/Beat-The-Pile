// ApplicantPro reader (Dec 5 2026): sitemap → job pages → schema.org JobPosting.
import assert from "node:assert/strict";
import fs from "node:fs";
import { apIds, apParseJob, fetchApplicantPro, apJobUrl } from "../lib/fetchers/smb-boards.js";

const xml = `<urlset><url><loc>https://www.applicantpro.com/openings/psomas/jobs/4129793</loc></url><url><loc>https://psomas.applicantpro.com/jobs/4291997.html</loc></url><url><loc>https://psomas.applicantpro.com/jobs/4293292.html</loc></url><url><loc>https://psomas.applicantpro.com/jobs/</loc></url></urlset>`;
assert.deepEqual(apIds(xml), ["4293292", "4291997", "4129793"], "newest first, either host form, the list page left out");
const ld = (o) => `<html><script type="application/ld+json">${JSON.stringify(o)}</script></html>`;
const intern = ld({ "@context": "http://schema.org/", "@type": "JobPosting", title: "Civil Engineering Intern &amp; Summer 2027", datePosted: "2026-12-01",
  employmentType: ["INTERN"], hiringOrganization: { name: "Psomas" }, jobLocation: [{ address: { addressLocality: "Los Angeles", addressRegion: "CA" } }] });
const j = apParseJob(intern, "psomas", "4293292", Date.parse("2026-12-05"));
assert.deepEqual(j, { sourceId: "4293292", title: "Civil Engineering Intern & Summer 2027", location: "Los Angeles, CA", url: "https://psomas.applicantpro.com/jobs/4293292.html", postedOn: "2026-12-01", isIntern: true, org: "Psomas" });
assert.equal(apParseJob(ld({ "@type": "JobPosting", title: "Old", validThrough: "2026-01-01" }), "psomas", "1", Date.parse("2026-12-05")), null, "expired");
assert.equal(apParseJob("<html>Job listings</html>", "psomas", "1"), null);
assert.equal(apParseJob(ld({ "@type": "JobPosting", title: "Remote Drafter", jobLocationType: "TELECOMMUTE" }), "x", "2").location, "Remote, United States");
// the fetcher: closed jobs redirect to the list and are skipped
const pages = { "https://psomas.applicantpro.com/job_site_map.xml": { ok: true, status: 200, text: async () => xml },
  [apJobUrl("psomas", "4293292")]: { ok: true, status: 200, url: apJobUrl("psomas", "4293292"), text: async () => intern },
  [apJobUrl("psomas", "4291997")]: { ok: true, status: 200, url: "https://psomas.applicantpro.com/jobs/", text: async () => "<html></html>" },
  [apJobUrl("psomas", "4129793")]: { ok: false, status: 404, text: async () => "" } };
const jobs = await fetchApplicantPro({ id: "s-psomas", token: "psomas" }, { fetchPage: async (u) => pages[u] || { ok: false, status: 404, text: async () => "" } });
assert.deepEqual(jobs.map((x) => x.sourceId), ["4293292"]);
assert.ok(!("org" in jobs[0]));
const disc = fs.readFileSync(new URL("../lib/discover.js", import.meta.url), "utf8");
assert.ok(disc.includes('add({ ats: "applicantpro", config: { token: slug } })') && disc.includes('b.ats === "applicantpro") return verifySmb'));
assert.ok(fs.readFileSync(new URL("../lib/fetchers/index.js", import.meta.url), "utf8").includes("applicantpro: fetchApplicantPro"));
console.log("applicantpro-test: ok");
