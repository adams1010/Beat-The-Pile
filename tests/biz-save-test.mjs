// Business side (Nov 30, owner): saving the company page or recruiter profile goes back to Business home, which says it saved.
import assert from "node:assert/strict";
import fs from "node:fs";
const co = fs.readFileSync(new URL("../business/company/index.html", import.meta.url), "utf8");
const home = fs.readFileSync(new URL("../business/home/index.html", import.meta.url), "utf8");
assert.ok(/function doneSaving\(msg\)\{[\s\S]*?sessionStorage\.setItem\("btp_biz_flash", msg\)[\s\S]*?location\.href = "\/business\/home\/";/.test(co), "save → Business home");
assert.ok(co.includes('doneSaving("Company page saved")') && co.includes('doneSaving("Profile saved")'), "both Save buttons (company page + recruiter profile)");
assert.ok(!/B\._jobs = keep; (editor|recEditor)\(\); \$\("#msg"\)/.test(co), "a successful save no longer stays on the editor");
assert.ok(/catch \(e\) \{ b\.disabled = false; \$\("#msg"\)\.className = "msg err"/.test(co), "a failed save stays put and shows the error");
assert.ok(/sessionStorage\.getItem\("btp_biz_flash"\); sessionStorage\.removeItem\("btp_biz_flash"\)/.test(home) && home.includes('["Company page saved", "Profile saved"].includes(m)'), "home shows only our own fixed wording, once");
assert.ok(home.includes('${FLASH ? `<div class="banner ok" role="status">${esc(FLASH)}</div>` : ""}'));
console.log("✓ business: Save on the company page / recruiter profile → Business home with a saved note");
