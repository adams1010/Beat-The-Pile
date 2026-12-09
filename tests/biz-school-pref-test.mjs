// Dec 9 (owner: "it keeps going to Kennesaw State when I've clearly clicked VT… don't resort to the nearest one"):
// the business side remembers ONE school (btp_biz_school) and never falls back to the soonest fair anywhere.
import assert from "node:assert/strict";
import fs from "node:fs";
const r = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const biz = r("business/biz.js"), home = r("business/home/index.html"), pk = r("business/packages/index.html"), fairs = r("business/fairs/index.html");
assert.ok(biz.includes("function pickFair") && biz.includes("btp_biz_school"), "one remembered school");
assert.ok(!/mine\[0\] \|\| up\[0\]/.test(home), "home never picks the soonest fair anywhere");
assert.ok(!/\|\| own \|\| up\[0\]/.test(pk), "packages never picks the soonest fair anywhere");
assert.ok(pk.includes("biz.keepSchool(gf.school)") && fairs.includes("biz.keepSchool(v)"), "picking a school saves it");
assert.ok(biz.includes("keepSchool(k); f.innerHTML"), "school dropdowns (Scan, Leads) save it too");
// pickFair: saved fair → your fairs → remembered school → nothing
const store = {}; globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
globalThis.window = {}; globalThis.document = { querySelector: () => null, addEventListener() {}, getElementById: () => null, createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }), head: { appendChild() {} } };
globalThis.addEventListener = () => {}; globalThis.MutationObserver = class { observe() {} }; globalThis.matchMedia = () => ({ matches: false, addEventListener() {} }); globalThis.location = { pathname: "/business/", search: "" };
new Function(biz)();
const F = [{ id: "ksu", school: "Kennesaw State", date: "2030-01-19" }, { id: "vt1", school: "Virginia Tech", date: "2030-02-10" }, { id: "vt2", school: "Virginia Tech", date: "2030-02-18" }];
const B = window.biz;
assert.equal(B.pickFair(F, [], ""), null, "nothing picked → nothing (ask), never Kennesaw");
B.keepSchool("Virginia Tech");
assert.equal(B.pickFair(F, [], "").id, "vt1", "remembered school wins");
assert.equal(B.pickFair(F, ["vt2"], "").id, "vt2", "your ticked fair first");
assert.equal(B.pickFair(F, [], "ksu").id, "ksu", "an explicit saved fair still wins");
console.log("biz-school-pref-test: ok");
