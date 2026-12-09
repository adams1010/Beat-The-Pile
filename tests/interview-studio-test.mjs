// Dec 6 (owner: "make interview practice like VMock"): /interview/ records on the device, measures delivery in code,
// sends only the transcript + measured numbers to interview_review, labels estimates, never grades eye contact.
import assert from "node:assert/strict";
import fs from "node:fs";
process.env.BTP_OFFLINE_TEST = "1";
const { FEATURES } = await import("../api/generate.js");
const page = fs.readFileSync(new URL("../interview/index.html", import.meta.url), "utf8");
const job = FEATURES.interview_review({ mode: "behavioral", question: "Tell me about a time you led a team", transcript: "Last spring I led a team of five on our capstone and we finished two weeks early", metrics: { secs: 62, wpm: 140, fillers: 3, pauses: 1 } });
assert.match(job.prompt, /Measured by our code, not by you/); assert.match(job.prompt, /never invent facts about the student/i);
assert.match(job.prompt, /"star":\{\.\.\.\}/); assert.match(job.prompt, /62s long, 140 words per minute, 3 filler words caught, 1 pauses/);
assert.throws(() => FEATURES.interview_review({ question: "Q", transcript: "too short" }), /didn't catch enough/);
assert.throws(() => FEATURES.interview_review({ transcript: "one two three four five six seven eight nine" }), /Which question/);
const pitch = FEATURES.interview_review({ mode: "pitch", question: "Tell me about yourself", transcript: "I'm a sophomore in mechanical engineering at Virginia Tech and I build race cars" });
assert.match(pitch.prompt, /"star":null/);
assert.doesNotMatch(page, /fetch\([^)]*(blob|REC\.url)/i, "the recording is never uploaded");
assert.match(page, /We don't grade eye contact/); assert.match(page, /practice estimates/);
assert.match(page, /feature: "interview_review"/); assert.match(page, /btp_iv_hist/);
assert.doesNotMatch(page, /prompt\(/, "no browser prompt dialogs");
// Dec 9 (owner: "pick who's speaking… I liked those options"): the old interview's setup lives in the studio too
for (const id of ['id="nQ"', 'id="tLim"', 'id="ansBy"', 'id="readQ"', 'id="voice"', 'id="rate"', 'data-mode="mixed"', 'id="rpt"']) assert.ok(page.includes(id), "studio setup: " + id);
assert.match(page, /btp_iv_voice/); assert.match(page, /btp_iv_setup/); assert.match(page, /See my interview report/);
assert.match(page, /mode: S\.qk/, "each answer is graded as the kind of question it was (Mixed sends pitch/behavioral/technical)");
// Dec 9 (owner: "chose a company… exactly the same way it was before"): company + role on every type, a brief, read aloud on by default
assert.match(page, /id="co" data-pick="company"/); assert.match(page, /feature: "intel"/); assert.match(page, /kind: S\.mode, total/);
assert.match(page, /read: true/, "read-aloud starts on");
assert.match(fs.readFileSync(new URL("../season/index.html", import.meta.url), "utf8"), /"\/interview\/\?" \+ new URLSearchParams/, "My Season practice goes to the studio");
assert.match(fs.readFileSync(new URL("../lib/companypage.js", import.meta.url), "utf8"), /\/interview\/\?company=/);
const nav = fs.readFileSync(new URL("../nav.js", import.meta.url), "utf8");
assert.match(nav, /\["\/interview\/", "Interview practice"/);
console.log("✓ interview studio: on-device recording, code-measured delivery, AI grades content only, labeled estimates, in Tools");
