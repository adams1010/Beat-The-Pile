// Dec 12 (security directive §7): the script lockdown (CSP) runs in report-only mode first. vercel.json must carry exactly
// lib/csp.js's policy, the enforced header must stay, and reports must never keep a query string or a full URL.
import assert from "node:assert/strict";
import fs from "node:fs";
const C = await import("../lib/csp.js");
const v = JSON.parse(fs.readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
const H = v.headers.find((x) => x.source === "/(.*)").headers;
const ro = H.find((h) => h.key === "Content-Security-Policy-Report-Only");
assert.ok(ro, "report-only CSP header present");
assert.equal(ro.value, C.cspPolicy(), "vercel.json report-only header == lib/csp.js (regenerate it from cspPolicy())");
assert.ok(H.find((h) => h.key === "Content-Security-Policy").value.includes("frame-ancestors 'self'"), "enforced header kept");
const p = ro.value;
for (const d of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'", "report-uri /api/config?csp=1"]) assert.ok(p.includes(d), d);
assert.ok(!p.includes("unsafe-eval"), "never unsafe-eval (pdf.js runs with isEvalSupported:false)");
assert.ok(!/script-src[^;]*\shttps:(\s|;)/.test(p) && !/script-src[^;]*\*(\s|;)/.test(p), "scripts only from named hosts");
assert.ok(!/connect-src[^;]*\shttps:(\s|;)/.test(p), "connect-src only to named hosts");

// reports: origins + paths only
assert.equal(C.stripUrl("https://evil.example/a/b?token=SECRET#x"), "https://evil.example/a/b");
assert.equal(C.stripUrl("inline"), "inline");
assert.equal(C.stripUrl("<script>"), "");
const old = C.summarizeReport(JSON.stringify({ "csp-report": { "document-uri": "https://www.beatthepile.com/u/?x=private", "effective-directive": "script-src-elem", "blocked-uri": "https://evil.example/x.js?k=1" } }));
assert.deepEqual(old, [{ dir: "script-src-elem", blocked: "https://evil.example/x.js", page: "/u/", src: "" }]);
const neu = C.summarizeReport([{ type: "csp-violation", body: { documentURL: "https://www.beatthepile.com/jobs/?q=me", effectiveDirective: "connect-src", blockedURL: "https://x.io/s?t=2" } }]);
assert.equal(neu[0].page, "/jobs/"); assert.equal(neu[0].blocked, "https://x.io/s");
assert.equal(C.summarizeReport("not json"), null);

// the endpoint: 204, logs only the summary, GET unchanged
const cfg = (await import("../api/config.js")).default;
const logs = []; const real = console.log; console.log = (...a) => logs.push(a.join(" "));
const res = () => { const r = { h: {}, setHeader(k, val) { r.h[k] = val; } }; r.status = (s) => (r.code = s, r); r.end = () => r; r.json = (b) => (r.body = b, r); return r; };
let r = cfg({ method: "POST", query: { csp: "" }, body: JSON.stringify({ "csp-report": { "document-uri": "https://www.beatthepile.com/a?b=c", "effective-directive": "img-src", "blocked-uri": "https://t.co/p?u=1" } }) }, res());
console.log = real;
assert.equal(r.code, 204); assert.equal(logs.length, 1); assert.ok(!logs[0].includes("?"), "no query strings in the log");
r = cfg({ method: "GET", query: {} }, res()); assert.equal(r.code, 200);
r = cfg({ method: "POST", query: {} }, res()); assert.equal(r.code, 405, "plain POST still refused");
console.log("✓ CSP report-only: vercel.json == lib/csp.js, no unsafe-eval, named script/connect hosts; reports keep origins + paths only");
