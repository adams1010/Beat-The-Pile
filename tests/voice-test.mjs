// Dec 9: Interview studio AI voices (OpenAI text-to-speech through /api/generate feature "voice").
// Only the question text goes out, it's capped, it counts against the same monthly AI cap, and no key = 503 (page falls back).
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFake, invoke, env } from "./fakedb.mjs";
env();
const f = installFake();
const ai = await import("../lib/aiusage.js");
const g = (await import("../api/generate.js")).default;
let n = 0;
const call = (input, extra = {}) => invoke(g, { method: "POST", headers: { host: "a.app", origin: "https://a.app", "x-forwarded-for": "8.8.8." + (++n), ...extra }, body: { feature: "voice", input } });

delete process.env.OPENAI_API_KEY;
let r = await call({ voice: "marin", text: "Tell me about yourself" });
assert.equal(r.code, 503, "no key → 503 so the page uses device voices"); assert.equal(f.calls.openai, undefined);
process.env.OPENAI_API_KEY = "test-key";

r = await call({ voice: "marin", text: "Tell me about a time you led a team." });
assert.equal(r.code, 200); assert.equal(r.headers["Content-Type"], "audio/mpeg"); assert.ok(Buffer.isBuffer(r.body) && r.body.length > 0);
const sent = f.calls.openai[0];
assert.equal(sent.body.model, ai.TTS_MODEL); assert.equal(sent.body.voice, "marin"); assert.equal(sent.body.input, "Tell me about a time you led a team.");
assert.deepEqual(Object.keys(sent.body).sort(), ["input", "instructions", "model", "response_format", "voice"], "only the question text and settings");
const row = f.T("ai_usage").at(-1); assert.equal(row.feature, "home_voice"); assert.equal(row.reserved, false); assert.ok(Number(row.cost_usd) > 0 && Number(row.cost_usd) < 0.01);
console.log("✓ voice: question text only, mp3 back, cost booked on the monthly AI cap ($" + row.cost_usd + ")");

r = await call({ voice: "marin", text: "x".repeat(5000) }); assert.equal(r.code, 200); assert.equal(f.calls.openai.at(-1).body.input.length, 600, "capped at 600 characters");
r = await call({ voice: "darth", text: "Hi there" }); assert.equal(r.code, 400, "unknown voice");
r = await call({ voice: "marin", text: "" }); assert.equal(r.code, 400, "nothing to read");
const nOpen = f.calls.openai.length;
r = await invoke(g, { method: "POST", headers: { host: "a.app", origin: "https://evil.example" }, body: { feature: "voice", input: { voice: "marin", text: "Hi there" } } });
assert.equal(r.code, 403, "same-site only"); assert.equal(f.calls.openai.length, nOpen);

// over the cap → paused, no OpenAI call; failed call costs $0
f.T("ai_usage").push({ id: 999, at: new Date().toISOString(), feature: "x", cost_usd: 9.9999 });
r = await call({ voice: "nova", text: "Why this company?" }); assert.equal(r.code, 503); assert.equal(f.calls.openai.length, nOpen, "no call over budget");
f.tables.set("ai_usage", []); f.calls.openaiFail = true;
r = await call({ voice: "nova", text: "Why this company?" }); assert.equal(r.code, 502); f.calls.openaiFail = false;
assert.equal(Number(f.T("ai_usage")[0].cost_usd), 0); assert.equal(f.T("ai_usage")[0].reserved, false);
// budget store down → fail closed
f.failNext = (url) => url.pathname.includes("ai_reserve"); r = await call({ voice: "nova", text: "Why this company?" }); assert.equal(r.code, 503); f.failNext = null;
console.log("✓ voice: cap pauses it, failed call = $0, budget store down = no call, other sites refused");

// rate limit: 40 clips per person per 10 minutes
let last; for (let i = 0; i < 41; i++) last = await call({ voice: "ash", text: "Question " + i }, { "x-forwarded-for": "7.7.7.7" });
assert.equal(last.code, 429, "own rate pool");
console.log("✓ voice: per-person rate limit");

// the page: AI voices are the default, device voices stay as the fallback, disclosure shown, privacy page says it
const page = fs.readFileSync(new URL("../interview/index.html", import.meta.url), "utf8");
assert.match(page, /feature: "voice"/); assert.match(page, /AI voices \(ChatGPT\)/); assert.match(page, /Your device's voices/);
assert.match(page, /if \(isAI\(\) && await sayAI\(text\)\) return; if \(!REC\.skipSay\) await sayDevice\(text\)/, "falls back to the device voice");
assert.match(page, /only the question's text is sent/);
for (const [k] of ai.TTS_VOICES.map((v) => [v])) assert.match(page, new RegExp(`\\["${k}", "`), "picker lists " + k);
const priv = fs.readFileSync(new URL("../privacy/index.html", import.meta.url), "utf8");
assert.match(priv, /OpenAI \(interviewer voices/); assert.match(priv, /only the question's text is sent to OpenAI/);
console.log("✓ page: AI voice default with device fallback, disclosed on the page and /privacy/");
