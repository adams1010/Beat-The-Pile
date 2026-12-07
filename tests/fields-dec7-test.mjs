// Dec 7 overnight: title rules widened for no-experience jobs seen on live boards (lib/fields.js ENTRY + HOURLY).
import assert from "node:assert/strict";
import { kindOf } from "../lib/fields.js";
const want = {
  "Medical Assistants-Queens (Spanish or Punjabi Speaking)": "fulltime", "Full Time Assistant Teacher": "fulltime", "Part Time Assistant Teacher": "hourly",
  "Nurse Assistant - Acute Care": "fulltime", "Surgery Scheduler": "fulltime", "Admissions Assistant": "fulltime", "Legal Assistant": "fulltime",
  "Litigation Paralegal": "fulltime", "Leasing Consultant": "fulltime", "Patient Navigator": "fulltime", "Police Officer Trainee": "fulltime",
  "PT Custodial Attendant": "hourly", "Turndown Attendant": "hourly", "Banquet Set-Up": "hourly", "Package Sorter": "hourly",
  "Building Concierge - Evanston, IL": "hourly", "Kitchen Steward": "hourly", "Residential Advocate (PT) – Overnight": "hourly",
  // still out: senior, II+, managers, doctors, executive assistants, data stewards
  "Senior Paralegal": null, "Paralegal II": null, "Lead Teacher": null, "Executive Assistant": null, "Marketing Assistant Manager": null,
  "Concierge Physician": null, "Data Steward": null, "Vascular Surgeon": null, "Assistant Teacher III": null,
};
for (const [t, k] of Object.entries(want)) assert.equal(kindOf(t), k, t);
console.log("fields-dec7 ok");
