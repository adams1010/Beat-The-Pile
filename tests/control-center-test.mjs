// Dec 2: the owners' control center (/owners/). Every page of the site is listed there, only owners get in,
// and the admin page's sections can be linked to directly.
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, makeKeys, invoke, env } from "./fakedb.mjs";
env();
const { jwk, tok } = makeKeys();
installFake({ jwk, clerkUsers: { u_own: { email: "owner@example.com", role: "student" }, u_stu: { email: "sam@vt.edu", role: "student" } } });
const me = (await import("../api/me.js")).default;
const call = (sub, body) => invoke(me, { method: "POST", body, headers: { authorization: "Bearer " + tok(sub) } });

assert.equal((await call("u_own", { action: "owner_check" })).body.owner, true, "owners get in");
assert.equal((await call("u_stu", { action: "owner_check" })).body.owner, false, "students don't");

const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const cc = read("owners/index.html");
assert.ok(cc.includes('content="noindex, nofollow"') && cc.includes('action: "owner_check"'), "hidden from search, owners only");
const dirs = (base) => fs.readdirSync(new URL("../" + base, import.meta.url), { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(new URL(`../${base}${d.name}/index.html`, import.meta.url))).map((d) => `/${base}${d.name}/`);
const pages = [...dirs(""), ...dirs("business/")].filter((p) => !["/owners/", "/business/"].includes(p) || p === "/business/");
const missing = pages.filter((p) => p !== "/owners/" && !cc.includes(`"${p}`));
assert.deepEqual(missing, [], "every page folder is listed in the control center");
for (const id of ["emp", "fbAdmin", "saAdmin", "staffAdmin", "heardAdmin", "interestAdmin", "myAccts"]) {
  assert.ok(cc.includes(`/business/admin/#${id}`), `control center links admin section ${id}`);
  assert.ok(read("business/admin/index.html").includes(`href="#${id}"`), `admin page jumps to ${id}`);
}
assert.ok(read("nav.js").includes('href="/owners/">Owner control center</a>'), "account menu links it for owners");
assert.ok(!read("lib/companypage.js").includes('"/owners/"'), "not in the sitemap");
console.log("✓ control center: owners only, every page listed, admin sections linkable, in the owners' account menu");
