// Dec 11 nightly hunt: live Greenhouse/Lever/Ashby titles our rules dropped (sampled 5,141 titles on 92 boards).
import assert from "node:assert/strict";
import { kindOf } from "../lib/fields.js";
const want = {
  "Project Manager, Entry Level": "fulltime", "Construction Project Manager (New Grad 2027)": "fulltime", "Associate Product Manager": "fulltime",
  "[2027 Bachelor's graduates] Analyst (European Competition practice)": "fulltime",
  "(2027 Bachelor's/Master's graduates) Economics Consulting Analyst/Associate": "fulltime",
  "Clinical Fellow Speech Language Pathologist (CFY)": "fulltime", "Woven Care Student Placement/Observation Application": "intern",
  // still out: senior, II+, plain managers, staff who run programs, physician fellows, old class years
  "(2027 Graduates) Senior Associate - Management Advisory": null, "Senior Associate Product Manager": null, "Product Manager": null,
  "Senior Project Manager, Entry Level Programs": null, "Manager, Entry Level Programs": null, "Project Manager II, New Grad Program": null,
  "Associate Product Manager II": null, "Clinical Fellow - Cardiology": null, "Student Placement Coordinator": null,
  "(2025 Bachelor's graduates) Analyst": null, "Regional Vice President II": null,
};
for (const [t, k] of Object.entries(want)) assert.equal(kindOf(t), k, t);
console.log("fields-dec11 ok");
