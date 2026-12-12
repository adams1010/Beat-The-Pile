// Dec 12 nightly hunt: live Greenhouse/Lever/Ashby titles our rules dropped (sampled 7,748 titles on 83 boards).
import assert from "node:assert/strict";
import { kindOf } from "../lib/fields.js";
const want = {
  "2027 Summer Intern, BS/MS/PhD, Software Engineer, Eval Data Infra": "intern", "Software Engineer Intern (BS/MS/PhD)": "intern",
  "Research Intern - Bachelor's, Master's or PhD": "intern", "Internships (Summer 2027) - General Interest": "intern",
  "Junior Identity & Access Engineer (Early Talent)": "fulltime", "Site Reliability Engineer (SRE) - Early Talent": "fulltime",
  // still out: PhD/MS-only, senior, staff who run programs, old class years
  "2027 Summer Intern, MS/PhD, Semantics": null, "PhD Intern, Data Science (2027)": null, "ML PhD Intern - LLMs & Generative AI": null,
  "Senior Engineer, Early Talent Programs": null, "Early Talent Program Manager": null, "Internships Coordinator": null,
  "Internships (Summer 2026) - General Interest": null, "Quantitative Researcher (Ph.D.) - 2027 Graduate Program - (August Start)": null,
};
for (const [t, k] of Object.entries(want)) assert.equal(kindOf(t), k, t);
console.log("fields-dec12 ok");
// recruiters / staff who run early-talent programs stay out; real early-career roles stay in
for (const t of ["Early Talent Recruiter", "Early Career Recruiter", "Early Careers Recruiter", "Early Careers Recruiting Associate", "Early Talent Program Coordinator", "Talent Acquisition Partner - Early Talent", "Coordinator, Early Talent"]) assert.equal(kindOf(t), null, t);
for (const t of ["Early Career Program - Analyst", "Software Engineer, Early Career", "Recruiting Coordinator"]) assert.equal(kindOf(t), "fulltime", t);
console.log("fields-dec12 staff ok");
