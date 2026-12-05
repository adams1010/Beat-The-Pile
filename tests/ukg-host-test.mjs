// Dec 5: UKG boards on the newer *.rec.pro.ukg.net hosts (Halff, Lease Crutcher Lewis, Dassault Falcon Jet) and Oracle
// career-site links written with ":443" (STO Building Group) are found by the finder and keyed like the old ones.
import assert from "node:assert/strict";
import { scanHtml } from "../lib/discover.js";
import { boardKey } from "../lib/companies.js";

const page = `<a href="https://halff.rec.pro.ukg.net/HAL1501HAIC/JobBoard/44c6b7ed-cc49-4627-8bf6-667350b560ee/?q=&o=postedDateDesc">Jobs</a>
<a href="https://fa-exrr-saasfaprod1.fa.ocs.oraclecloud.com:443/hcmUI/CandidateExperience/en/sites/stobg">Careers</a>
<a href="https://recruiting2.ultipro.com/ABC1001/JobBoard/11111111-2222-3333-4444-555555555555">Old UKG</a>`;
const b = scanHtml(page, "https://www.halff.com/careers/").boards;
const ukg = b.filter((x) => x.ats === "ukg").map((x) => x.config.base);
assert.ok(ukg.includes("https://halff.rec.pro.ukg.net/HAL1501HAIC/JobBoard/44c6b7ed-cc49-4627-8bf6-667350b560ee"), ukg.join(" "));
assert.ok(ukg.includes("https://recruiting2.ultipro.com/ABC1001/JobBoard/11111111-2222-3333-4444-555555555555"));
const ora = b.find((x) => x.ats === "oracle");
assert.ok(ora && /saasfaprod1\.fa\.ocs\.oraclecloud\.com$/.test(ora.config.host) && ora.config.site === "stobg", JSON.stringify(ora));
assert.equal(boardKey({ ats: "ukg", base: "https://halff.rec.pro.ukg.net/HAL1501HAIC/JobBoard/44c6b7ed-cc49-4627-8bf6-667350b560ee" }), "ukg:hal1501haic/44c6b7ed-cc49-4627-8bf6-667350b560ee");
console.log("ukg host ok");
