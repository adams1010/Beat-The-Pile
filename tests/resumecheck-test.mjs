// Dec 2 2026 (Alyssa Rametta, VT ME career advising): exact resume checks (lib/resumecheck.js) used by the homepage
// "Check against a job", the /jobs "Tailor my resume" dialog and /api/generate (score, tailor, builder order).
import assert from "node:assert/strict";
import fs from "node:fs";
await import("../lib/resumecheck.js");
const R = globalThis.btpResume;
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

const bad = `Jordan Lee
jlee@vt.edu | 555-555-5555
EDUCATION
Virginia Tech, B.S. Mechanical Engineering, May 2028, GPA 3.5
Relevant Coursework: Statics, Art History, Intro to Psychology, Thermodynamics
LEADERSHIP & ACTIVITIES
Club Soccer, Treasurer, 2024 - Present
• Managed the club budget
• Organized practices
PROJECTS
Senior Design Robot Arm
• Designed a 3-axis arm in SolidWorks
EXPERIENCE
Lifeguard, City Pool, Summer 2024
• Watched swimmers
Cashier, Kroger, 2023 - 2024
• Ran the register
Engineering Intern, Acme Corp, Summer 2025
• Helped engineers with drawings
SKILLS
SolidWorks, Excel, MATLAB`;
const posting = `Mechanical Engineering Intern. You will support design of thermal systems using SolidWorks and ANSYS, run thermodynamics and heat transfer calculations in MATLAB or Python, and apply GD&T to drawings. Experience with FEA is a plus.`;

const r = R.check(bad, posting);
const by = Object.fromEntries(r.checks.map((c) => [c.key, c]));
assert.deepEqual(r.sections.slice(0, 2), ["education", "coursework"]);
assert.ok(r.sections.indexOf("leadership") < r.sections.indexOf("projects"));
assert.equal(by.order.good, false, "leadership above projects is flagged");
assert.match(by.order.note, /Move Projects above Leadership/);
assert.equal(by.coursework.good, false, "half the courses don't relate");
assert.match(by.coursework.note, /Statics|Thermodynamics/); assert.match(by.coursework.note, /Art History/);
assert.equal(by.experience.good, false, "3 jobs, not split → suggest relevant vs additional");
assert.equal(by.results.good, false, "no bullet shows a result");
assert.deepEqual(r.keywords.matched.sort(), ["MATLAB", "SolidWorks", "Thermodynamics"].sort(), "as the posting writes them; coursework counts");
for (const k of ["ANSYS", "Python", "GD&T", "FEA", "Heat Transfer"]) assert.ok(r.keywords.missing.includes(k), "missing " + k);

const good = `Jordan Lee
EDUCATION
Virginia Tech, B.S. Mechanical Engineering, May 2028
Relevant Coursework: Thermodynamics, Heat Transfer, Fluid Mechanics
RELEVANT EXPERIENCE
Engineering Intern, Acme Corp, Summer 2025
- Cut drawing review time 30% by building a GD&T checklist in Excel
- Designed 4 brackets in SolidWorks that passed FEA with a 2.0 safety factor
PROJECTS
Robot Arm, 2025
- Built a 3-axis arm that won 2nd place at the design showcase
LEADERSHIP & ACTIVITIES
Club Soccer, Treasurer
- Grew the club budget 25% through 3 new sponsors
ADDITIONAL EXPERIENCE
Cashier, Kroger, 2023 - 2024
HONORS & AWARDS
Dean's List`;
const g = R.check(good, posting), gb = Object.fromEntries(g.checks.map((c) => [c.key, c]));
assert.equal(gb.order.good, true); assert.equal(gb.coursework.good, true); assert.equal(gb.experience.good, true); assert.equal(gb.results.good, true); assert.ok(gb.honors);
assert.ok(R.factsText(g).includes("Section order found: education > coursework > relevant > projects > leadership > additional > honors"));
// no posting: coursework advice is general, no keywords
const np = R.check(good, ""); assert.equal(np.keywords, null); assert.match(np.checks.find((c) => c.key === "coursework").note, /optional/);
// short words only count as their own word ("R", "C", "AI" never from inside other words)
assert.deepEqual(R.postingTerms("We are looking for a creative Racer with care for detail and a great attitude about this work."), []);

// wiring
const gen = read("api/generate.js"), home = read("src/home.jsx"), jobs = read("jobs/index.html");
assert.ok(gen.includes('import "../lib/resumecheck.js"') && gen.includes("MEASURED BY CODE") && gen.includes("Projects go BEFORE Leadership"));
assert.ok(gen.indexOf("4. RELEVANT EXPERIENCE") < gen.indexOf("5. PROJECTS") && gen.indexOf("5. PROJECTS") < gen.indexOf("6. LEADERSHIP"), "builder order: relevant exp, projects, leadership, additional");
assert.ok(home.includes("window.btpResume.check(resume,jd)") && home.includes('q.get("job")') && home.includes("Resume structure"));
assert.ok(read("index.html").includes('<script src="/lib/resumecheck.js">') && jobs.includes('<script src="/lib/resumecheck.js">') && jobs.includes("btpResume.check(resume, posting)"));
console.log("resumecheck-test ok");
