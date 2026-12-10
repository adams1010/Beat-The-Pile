// Layout preview server (Dec 1, owner: "make sure all of those little things are fully fixed so they never come up").
// Serves the site from this folder with the REAL api/*.js handlers running on the in-memory fake database
// (tests/fakedb.mjs), seeded with a signed-in "stress test" student whose names, titles and lists are long on purpose.
// scripts/overflow-audit.mjs --signed-in then opens pages with a fake Clerk sign-in, so the screens only a signed-in
// student sees (own profile, Tracker, My Season, Orbit…) get checked for anything wider than the phone.
//   node scripts/layout-preview.mjs [port]      (default 8790; GET /__token = a sign-in token for the test student; ?as=employer|advisor for the others)
// Nothing here touches the real database or sends email: every outside call goes to the fake.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { installFake, makeKeys, env } from "../tests/fakedb.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = +process.argv[2] || 8790;
env();
// A made-up Clerk instance, so pages that read /api/config see "sign-in is set up"; tokens carry its issuer.
const FAKE_HOST = "layout-preview.clerk.accounts.dev";
process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = "pk_test_" + Buffer.from(FAKE_HOST + "$").toString("base64");
const { jwk, tok } = makeKeys();
const USER = "user_layout_test", FRIEND = "user_layout_friend", EMP = "user_layout_employer";
const f = installFake({ jwk, clerkUsers: { [USER]: { role: "student" }, [FRIEND]: { role: "student" }, [EMP]: { role: "employer" } } });

// ── seed: long on purpose ──
const now = Date.now(), iso = (d) => new Date(now - d * 864e5).toISOString();
const LONG_CO = ["Southern Poverty Law Center", "Whiting-Turner Contracting Company", "Johns Hopkins University Applied Physics Laboratory",
  "Brasfield & Gorrie", "Universal Technical Institute of Arizona Inc", "Allan Myers", "HITT Contracting", "Kjellstrom and Lee Construction"];
const TITLES = ["Project Engineer Intern - Summer 2027 (Heavy Civil Construction, Northern Virginia Region)", "Field Engineer Co-op",
  "Preconstruction & Estimating Intern, Mission Critical Data Centers", "Superintendent in Training (Entry Level)", "Mechanical Engineering Intern",
  "Assistant Project Manager - New Graduate Rotational Development Program", "Part-Time Warehouse Associate (Weekends, $19.50/hr)", "Virtual Design & Construction (VDC/BIM) Intern"];
const PT = [[37.2296, -80.4139], [37.2710, -79.9414], [38.8462, -77.3064], [37.5407, -77.4360]];
LONG_CO.forEach((co, i) => {
  const cid = "c-" + co.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30);
  f.T("company_candidates").push({ id: cid, company: co, status: "live", ats: "greenhouse", priority: 50, checked_at: iso(1), config: {} });
  for (let k = 0; k < 4; k++) {
    const t = TITLES[(i + k) % TITLES.length], pt = PT[(i + k) % PT.length];
    f.T("listings").push({ id: `${cid}:${k}`, company_id: cid, company: co, title: t, location: ["Blacksburg, VA", "Roanoke, VA", "Fairfax, Virginia, United States", "Richmond, VA +3 more locations"][k],
      state: "VA", url: `https://example.com/${cid}/${k}`, field: k % 2 ? "civil" : "mechanical", match: "me", kind: /warehouse/i.test(t) ? "hourly" : /intern|co-op/i.test(t) ? "intern" : "fulltime",
      first_seen: iso(k ? 0.5 : 0.2), last_seen: iso(0), posted_on: "Posted Today", geo_lat: pt[0], geo_lng: pt[1], geo_pts: [pt], geo_n: 1, geo_kind: "place", closed_at: null, link_ok: true });
  }
});
const exp = (org, title, when, type, desc) => ({ org, title, when, type, desc, location: "Blacksburg, VA", story: "Asked a senior member at the club fair, then followed up twice with a short project write-up." });
const profile = {
  name: "Alexandria Montgomery-Vanderbilt", headline: "Building Construction & Construction Engineering and Management student, aspiring superintendent",
  school: "Virginia Polytechnic Institute and State University", schoolId: 233921, major: "Construction Engineering and Management", minor: "Green Engineering",
  degree: "Bachelor's", gradTerm: "Spring", gradYear: 2028, gpa: "3.72", hometown: "Fredericksburg", location: "Fredericksburg, VA",
  lookingFor: "Summer 2027 project engineer or field engineer internship with a general contractor on the East Coast",
  about: "I like being on site. ".repeat(12).trim(), coffee: true, openTo: ["intern", "fulltime"], openToEmployers: true, showResume: true,
  askMe: ["Getting a construction internship as a sophomore", "Estimating", "Associated Schools of Construction competition"],
  canHelp: ["Resume reviews", "Mock interviews"], interests: ["Soccer", "Woodworking", "Habitat for Humanity", "Running", "Photography"],
  courses: ["BC 2014 Construction Management", "CEM 3064 Estimating and Bidding", "CEE 3014 Construction Engineering"],
  prompts: [{ q: "What I wish I knew as a freshman", a: "Career fairs start in September, not spring. Go early, go often, and bring a printed one-page resume." }],
  skills: ["Procore", "Bluebeam Revu", "AutoCAD", "Revit", "Primavera P6", "Microsoft Project", "OSHA 30", "Excel", "Estimating", "Scheduling", "BIM coordination", "Leadership"],
  links: { linkedin: "https://www.linkedin.com/in/example", github: "", portfolio: "https://example.com/a-very-long-portfolio-address/projects" },
  contact: { show: true, email: "alexandria.montgomery-vanderbilt@example.com", phone: "5405550100" },
  experience: [
    exp("Whiting-Turner Contracting Company", "Project Engineer Intern, Mission Critical Data Center Division", "May 2026 – Aug 2026", "internship", "Tracked submittals and RFIs. ".repeat(6)),
    exp("Virginia Tech Associated General Contractors Student Chapter", "Vice President of Industry Relations", "Aug 2025 – Present", "leadership", "Run industry nights. ".repeat(5)),
    exp("Habitat for Humanity of the New River Valley", "Volunteer Crew Lead", "Jan 2025 – Present", "volunteer", "Lead weekend builds. ".repeat(4)),
  ],
  projects: [{ name: "ASC Region 2 Commercial Construction Competition", desc: "Estimate, schedule and site logistics plan for a 4-story mixed-use building. ".repeat(3), link: "" }],
  education: [{ school: "Germanna Community College", degree: "Dual enrollment", major: "General Studies", when: "2022 – 2024" }],
};
const apps = TITLES.slice(0, 6).map((t, i) => ({ id: `${"c-" + LONG_CO[i].toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}:0`, title: t, company: LONG_CO[i],
  stage: ["applied", "interview", "applied", "offer", "applied", "rejected"][i], appliedAt: iso(10 + i * 3), updatedAt: iso(i), firstSeenAt: iso(20 + i), postedAt: iso(21 + i),
  pay: 24 + i, payUnit: "hr", location: "Fairfax, Virginia, United States", deadline: "2027-01-15", contact: "Jordan Recruiter-Smith, University Relations", notes: "Met them at the Construction Industry Career Fair. ".repeat(2),
  checks: { submitted: true, interviewed: i === 1 || i === 3, offered: i === 3, accepted: false, thankyou: i === 1 }, kind: i === 3 ? "fulltime" : "intern" }));
f.T("user_jobs").push({ clerk_user_id: USER, profile, handle: "alexandria-mv", profile_public: true, apps, saved: apps.slice(0, 3).map((a) => a.id), applied: [apps[0].id],
  starred: [], fair_notes: [], version: 1, weekly_goal: 5, alert_on: true, alert_major: "civil", remind_email: true,
  internship: null, grad: null, resume_share: false });
f.T("user_jobs").push({ clerk_user_id: FRIEND, profile: { ...profile, name: "Christopher Abernathy-Kowalczyk", headline: "Civil engineering student", experience: profile.experience.slice(0, 1) },
  handle: "chris-ak", profile_public: true, apps: [], saved: [], applied: [], starred: [], fair_notes: [], version: 1 });
// Dec 1: an advisor with long Advisor picks (/picks/, the /jobs strip): no fake people on the site, this is the test database only
f.T("user_jobs").push({ clerk_user_id: "user_layout_advisor", handle: "advisor-test", version: 1, profile: { name: "Professor Bartholomew Featherstonehaugh-Whitley", school: "Virginia Tech", schoolId: 233921, staff: "Academic advisor",
  staffVerified: { schoolId: 233921, role: "Academic advisor" }, picks: [
    { id: "a1b2c3d4e5", school: 233921, title: "Summer 2027 Mechanical Engineering Internship, Advanced Propulsion Systems and Thermal Management Group", org: "Northrop Grumman Space Systems and Mission Engineering", url: "https://example.com/a", kind: "internship", majors: ["Mechanical Engineering", "Aerospace Engineering", "Construction Engineering and Management"], deadline: "2099-01-15", note: "Strong fit for sophomores and juniors who have taken thermodynamics; the recruiter is a VT alum and reads every application herself.", at: "2026-11-30T12:00:00Z", by: { name: "Professor Bartholomew Featherstonehaugh-Whitley", label: "Academic advisor · Virginia Tech", handle: "advisor-test" } },
    { id: "f6e5d4c3b2", school: 233921, title: "Resume workshop", org: "", url: "https://example.com/b", kind: "event", majors: [], deadline: "", note: "", at: "2026-11-29T12:00:00Z", by: { name: "Professor Bartholomew Featherstonehaugh-Whitley", label: "Academic advisor · Virginia Tech", handle: "advisor-test" } }] } });
// Dec 2: a sample Advisor Office workspace for the advisor (test database only; long names on purpose)
{ const bk = "a1a1a1a1a1a1a1a1a1", t = "2026-12-01T12:00:00Z", ev = (i, d) => ({ id: "e0000000000000000" + i, book_id: bk, sheet: "events", data: d, created_at: t, updated_at: t, updated_by: "user_layout_advisor" });
  f.T("adv_books").push({ id: bk, school: 233921, name: "Mechanical Engineering Career Advising and Employer Relations Office", owner: "user_layout_advisor", members: [], visibility: "school", created_at: t, updated_at: t });
  f.T("adv_rows").push(
    ev(1, { company: "Northrop Grumman Space Systems", type: "Info session", date: "2026-09-02", time: "6:00 PM", status: "Completed", contact: "Jordan Recruiter-Smith", venue: "Goodwin Hall atrium reserved for tabling; Kelly 310 for the evening session", majors: ["Mechanical Engineering", "Aerospace Engineering"], coAttend: "3 engineers", alumni: "Yes", registered: 56, attended: 30, regLink: "", notes: "Great turnout, ask them back in spring", pickId: "" }),
    ev(2, { company: "Example Manufacturing Co", type: "Panel", date: "2026-09-09", time: "3:30 PM", status: "Completed", contact: "Pat Lee", venue: "Kelly 440", majors: ["Industrial and Systems Engineering", "Mechanical Engineering"], coAttend: "", alumni: "", registered: 110, attended: 74, regLink: "", notes: "", pickId: "" }),
    ev(3, { company: "Sample Construction Group", type: "Coffee chat", date: "2027-02-12", time: "10 AM to 12 PM", status: "Room booked", contact: "Sam Rivera", venue: "Newman Library 101S", majors: ["Civil Engineering", "Construction Engineering and Management"], coAttend: "", alumni: "", registered: "", attended: "", regLink: "", notes: "", pickId: "" }),
    ev(4, { company: "Demo Aerospace", type: "Tabling", date: "2027-03-03", time: "", status: "Planning", contact: "", venue: "", majors: ["Aerospace Engineering"], coAttend: "", alumni: "", registered: "", attended: "", regLink: "", notes: "", pickId: "" }),
    { id: "o00000000000000001", book_id: bk, sheet: "outreach", data: { company: "Test Robotics", contact: "Alex Kim", email: "alex@example.com", ask: "Info session", stage: "Emailed", reached: "2026-11-20", followUp: "2026-11-27", notes: "" }, created_at: t, updated_at: t, updated_by: "user_layout_advisor" },
    { id: "c00000000000000001", book_id: bk, sheet: "contacts", data: { name: "Jordan Recruiter-Smith", company: "Northrop Grumman Space Systems", title: "University Relations Manager", email: "jordan@example.com", phone: "", alum: "Yes", lastContact: "2026-09-02", next: "Book spring info session", notes: "" }, created_at: t, updated_at: t, updated_by: "user_layout_advisor" });
}
f.T("user_home").push({ clerk_user_id: USER, profile: { fullName: profile.name, email: profile.contact.email, school: profile.school, major: profile.major }, tracker: null, resumes: null, version: 1 });

// a verified company page for the employer side (?as=employer on /__token)
f.T("employers").push({ clerk_user_id: EMP, slug: "whiting-turner", status: "verified", domain: "whiting-turner.com", company_id: "c-whiting-turner-contracting-com",
  work_email: "recruiting@whiting-turner.com", email_verified_at: iso(5), fairs: ["vt-construction-s27", "vt-connection-s27"],
  profile: { kind: "company", company: "Whiting-Turner Contracting Company", name: "Jordan Recruiter-Smith", title: "University Relations Manager, Mid-Atlantic Region",
    website: "https://www.whiting-turner.com", industry: "Construction", size: "5,001-10,000", about: "General contractor and construction manager. ".repeat(8),
    hiring: { majors: ["Building Construction", "Construction Engineering and Management", "Civil Engineering", "Mechanical Engineering"], kinds: ["intern", "fulltime"] },
    perks: ["Paid housing stipend", "Company vehicle on site", "Mentorship from a project executive"],
    posts: [{ id: "p1", title: "Project Engineer Intern - Summer 2027, Mission Critical", type: "intern", location: "Ashburn, VA", workplace: "onsite", majors: ["Construction Engineering and Management"],
      pay: "$24–$28/hr", deadline: "2027-02-28", apply: "https://example.com/apply", about: "Work on a hyperscale data center campus. ".repeat(4), fairs: ["vt-construction-s27"], status: "open", posted: iso(3), updated: iso(1) }],
    events: [{ id: "ev1", title: "Info session and pizza with the Mid-Atlantic project teams", date: new Date(now + 9 * 864e5).toISOString().slice(0, 10), time: "6:00 PM", place: "Bishop-Favrao Hall, Room 100" }] } });
f.T("fair_leads").push({ id: 1, employer_key: EMP, student_id: USER, fair_id: "vt-construction-s27", via: "scan", scans: 1, rating: 4, stage: "contacted", note: "Great on estimating questions. ".repeat(3),
  shared: { name: profile.name, school: profile.school, major: profile.major, grad: "Spring 2028", email: profile.contact.email }, created_at: iso(2) });

// Dec 2: sample data for the new screens (test database only): an advisor event with RSVPs, an event today (door check-in),
// students who starred the company for its fairs (booth plans), Apply clicks and booth shares (employer Results)
{ const adv = f.T("user_jobs").find((r) => r.clerk_user_id === "user_layout_advisor");
  adv.profile.picks.push({ id: "c0ffee1234", school: 233921, title: "HITT and Clark info night for construction and civil majors", kind: "event", majors: ["Civil Engineering", "Construction Engineering and Management"],
    date: new Date(now + 6 * 864e5).toISOString().slice(0, 10), time: "6:00 PM", place: "Goodwin Hall 155", rsvp: true, only: true, at: iso(1), by: adv.profile.picks[0].by,
    going: [{ name: "Alexandria Montgomery-Vanderbilt", major: "Construction Engineering and Management", grad: 2028, handle: "alexandria", at: iso(1) },
      { name: "Christopher Abernathy-Kowalczyk", major: "Civil Engineering", grad: 2027, handle: "chris-ak", at: iso(0) }] });
  f.T("adv_rows").push({ id: "e00000000000000009", book_id: "a1a1a1a1a1a1a1a1a1", sheet: "events", data: { company: "Whiting-Turner Contracting Company", type: "Info session", date: new Date(now).toLocaleDateString("en-CA", { timeZone: "America/New_York" }),
    time: "6:00 PM", status: "Confirmed", venue: "Goodwin Hall 155", majors: ["Civil Engineering"], registered: 40, attended: "", checkins: [{ k: "x1", name: "Christopher Abernathy-Kowalczyk", major: "Civil Engineering", grad: 2027, handle: "chris-ak", at: iso(0) }] },
    created_at: iso(1), updated_at: iso(1), updated_by: "user_layout_advisor" });
  const co = "c-whiting-turner-contracting-com";
  for (let i = 0; i < 5; i++) f.T("user_jobs").push({ clerk_user_id: "user_plan_" + i, handle: null, version: 1, starred: [co], profile: { schoolId: 233921, major: i < 3 ? "Construction Engineering and Management" : "Civil Engineering", gradYear: 2028 } });
  for (let d = 0; d < 40; d += 3) f.T("apply_clicks").push({ day: iso(d).slice(0, 10), company_id: co, kind: d % 2 ? "fulltime" : "intern", n: 2 + (d % 7) });
  f.T("fair_leads").push({ id: 2, employer_key: EMP, student_id: FRIEND, fair_id: "vt-construction-s27", via: "booth", shared: { name: "Christopher Abernathy-Kowalczyk", school: "Virginia Tech", major: "Civil Engineering" }, created_at: iso(9) });
}

// Dec 10 (HITT round 2): a HITT-style scorecard (3 scales + office ranking + words) and a few more sample leads, so the
// sort chain, keyword tags, Excel export and the interview board have something real-looking to show. Test database only.
{ const emp = f.T("employers").find((r) => r.clerk_user_id === EMP);
  emp.profile.scorecard = { v: 1, name: "Booth card", layout: "side", relevant: ["construction", "contract", "estimat", "superintendent", "project engineer", "field engineer", "GC", "Procore"], fields: [
    { id: "ov", type: "rating", scale: "stars5", label: "Overall", overall: true },
    { id: "sk", type: "grid", scale: "num5", label: "How they did", rows: [{ id: "tech", label: "Technical" }, { id: "comm", label: "Communication" }, { id: "fit", label: "Fit with us" }] },
    { id: "off", type: "rank", label: "Office preference", options: [{ id: "fc", label: "Falls Church, VA" }, { id: "ch", label: "Charleston, SC" }, { id: "fl", label: "Fort Lauderdale, FL" }, { id: "la", label: "Los Angeles, CA" }] },
    { id: "nt", type: "note", label: "Notes" }] };
  const xp = (title, org, when, desc = "", type = "internship") => ({ title, org, type, when, desc });
  const S = [
    ["Maya Okafor", "Building Construction", 2027, 5, ["ch", "fc"], { tech: "5", comm: "4", fit: "5" }, [xp("Project Engineer Intern", "Clark Construction", "2025-05 – 2025-08", "Procore RFIs, estimating takeoffs for a 9-story GC project"), xp("Field Engineer Co-op", "Skanska", "2026-01 – 2026-05", "superintendent support on site, construction schedules")]],
    ["Jordan Patel", "Civil Engineering", 2028, 4, ["fc", "ch", "la"], { tech: "4", comm: "5", fit: "4" }, [xp("Estimating Intern", "Barton Malow", "2026-05 – 2026-08", "estimating and bid leveling")]],
    ["Sofia Hernandez-Whitfield", "Construction Engineering and Management", 2027, 5, ["ch"], { tech: "4", comm: "4", fit: "5" }, [xp("Assistant Superintendent Intern", "Whiting-Turner Contracting", "2025-06 – 2025-08", "daily construction reports"), xp("Lifeguard", "Blacksburg Aquatic Center", "2023-06 – 2024-08", "", "parttime")]],
    ["Ethan Brooks", "Mechanical Engineering", 2027, 3, ["la", "fl"], { tech: "3", comm: "3", fit: "4" }, [xp("Barista", "Starbucks", "2024-09 – Present", "", "parttime")]],
    ["Priya Raman", "Building Construction", 2029, 4, ["fl", "ch"], { tech: "3", comm: "5", fit: "4" }, []]];
  S.forEach(([name, major, gradYear, ov, off, sk, x], i) => f.T("fair_leads").push({ id: 10 + i, employer_key: EMP, student_id: "user_sample_" + i, fair_id: "vt-construction-s27", via: "scan", scans: 1,
    rating: ov, stage: i === 0 ? "interview" : "new", created_at: iso(1 + i / 10), shared: { name, school: "Virginia Tech", major, gradYear, grad: "Spring " + gradYear, email: name.split(" ")[0].toLowerCase() + "@vt.edu", xp: x, ...(i === 0 ? { resume: "https://www.beatthepile.com/r/samplesample0000resume" } : {}) },
    marks: { v: 1, pages: {}, card: { ov: String(ov), sk, off } } }));
}

// ── the real API handlers ──
const HANDLERS = {};
for (const name of fs.readdirSync(path.join(ROOT, "api"))) if (name.endsWith(".js")) HANDLERS[name.slice(0, -3)] = null;
async function handlerFor(name) { if (!(name in HANDLERS)) return null; return HANDLERS[name] ||= (await import(pathToFileURL(path.join(ROOT, "api", name + ".js")).href)).default; }   // a file:// URL, so it runs on Windows too

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png",
  ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ico": "image/x-icon", ".jpg": "image/jpeg", ".webp": "image/webp", ".txt": "text/plain" };
http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/__token") { res.writeHead(200, { "content-type": "text/plain" }); return res.end(tok(u.searchParams.get("as") === "employer" ? EMP : u.searchParams.get("as") === "advisor" ? "user_layout_advisor" : USER, { exp: Math.floor(Date.now() / 1000) + 3600, iss: "https://" + FAKE_HOST })); }
  if (u.pathname.startsWith("/api/")) {
    const h = await handlerFor(u.pathname.slice(5).replace(/\/$/, ""));
    if (!h) { res.writeHead(404, { "content-type": "application/json" }); return res.end('{"error":"not in preview"}'); }
    let raw = ""; for await (const c of req) raw += c;
    let body; try { body = raw ? JSON.parse(raw) : undefined; } catch { body = raw; }
    const out = { code: 200, headers: {}, body: undefined };
    const r = { setHeader: (k, v) => { out.headers[k] = v; }, status: (s) => (out.code = s, r), json: (b) => (out.body = JSON.stringify(b), out.headers["content-type"] = "application/json", r),
      send: (b) => (out.body = typeof b === "string" ? b : JSON.stringify(b), r), end: (b) => (b !== undefined && (out.body = b), r), redirect: (s, l) => { out.code = typeof s === "number" ? s : 302; out.headers.location = l || s; return r; } };
    try { await h({ method: req.method, query: Object.fromEntries(u.searchParams), headers: Object.fromEntries(Object.entries(req.headers)), body, url: req.url }, r); }
    catch (e) { out.code = 500; out.body = JSON.stringify({ error: String(e.message).slice(0, 200) }); }
    res.writeHead(out.code, out.headers); return res.end(out.body ?? "");
  }
  let p = path.join(ROOT, decodeURIComponent(u.pathname));
  if (!p.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  try { if (fs.statSync(p).isDirectory()) p = path.join(p, "index.html"); } catch {}
  if (!fs.existsSync(p)) {   // the site's own rewrites for profile and company pages
    const m = u.pathname.match(/^\/(u|co)\/[^/]+\/?$/);
    if (m) p = path.join(ROOT, m[1] === "u" ? "u" : "business/company", "index.html");
  }
  if (!fs.existsSync(p)) { res.writeHead(404); return res.end("not found"); }
  res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
}).listen(PORT, () => console.log(`layout preview on http://localhost:${PORT} (signed-in test student: ${USER})`));
