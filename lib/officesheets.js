// Dec 2 2026: the Advisor Office's sheets (columns, choices, cleaning). A plain script like lib/place.js: the browser
// loads it as <script src="/lib/officesheets.js"> (window.btpOffice), the server imports it for the side effect.
// Columns follow the Google Sheet VT ME advising uses (Company name · Primary contact · Event date · Notes · Venue(s) ·
// Company attendees · Alumni attendees? · Majors invited · Registered · Attended · Status) plus its other tabs
// (Brainstorm, Outreach, Contacts, Student experiences, past years = semesters of the same events list).
(function () {
  const TYPES = ["Info session", "Tabling", "Coffee chat", "Panel", "Tour / site visit", "Networking", "Workshop", "Lunch and learn", "Career fair", "Other"];
  const SHEETS = {
    events: { name: "Events", one: "event", cols: [
      { k: "company", label: "Company", type: "company", req: true, w: 180 },
      { k: "type", label: "Event type", type: "choice", opts: TYPES, w: 130 },
      { k: "date", label: "Event date", type: "date", w: 120 },
      { k: "time", label: "Time", type: "text", w: 110 },
      { k: "status", label: "Status", type: "status", opts: ["Idea", "Planning", "Confirmed", "Room booked", "Completed", "Canceled"], w: 120 },
      { k: "contact", label: "Primary contact", type: "text", w: 160 },
      { k: "venue", label: "Venue(s)", type: "text", w: 180 },
      { k: "majors", label: "Majors invited", type: "tags", w: 200 },
      { k: "coAttend", label: "Company attendees", type: "text", w: 170 },
      { k: "alumni", label: "Alumni attendees", type: "text", w: 130 },
      { k: "registered", label: "Registered", type: "num", w: 100 },
      { k: "attended", label: "Attended", type: "num", w: 95 },
      { k: "regLink", label: "Registration link", type: "link", w: 150 },
      { k: "notes", label: "Notes", type: "long", w: 260 },
      { k: "pickId", label: "", type: "hidden" }] },
    outreach: { name: "Outreach", one: "company to reach", cols: [
      { k: "company", label: "Company", type: "company", req: true, w: 180 },
      { k: "contact", label: "Contact", type: "text", w: 160 },
      { k: "email", label: "Email", type: "text", w: 190 },
      { k: "ask", label: "Asking for", type: "choice", opts: [...TYPES.slice(0, -1), "Sponsorship", "Senior design project", "Guest lecture", "Hiring our students", "Other"], w: 150 },
      { k: "stage", label: "Stage", type: "status", opts: ["Not started", "Emailed", "Replied", "Scheduled", "No reply", "Declined"], w: 120 },
      { k: "reached", label: "Reached out", type: "date", w: 120 },
      { k: "followUp", label: "Follow up by", type: "date", w: 120 },
      { k: "notes", label: "Notes", type: "long", w: 260 }] },
    contacts: { name: "Contacts", one: "contact", cols: [
      { k: "name", label: "Name", type: "text", req: true, w: 170 },
      { k: "company", label: "Company", type: "company", w: 170 },
      { k: "title", label: "Title", type: "text", w: 170 },
      { k: "email", label: "Email", type: "text", w: 200 },
      { k: "phone", label: "Phone", type: "text", w: 130 },
      { k: "alum", label: "Alum", type: "choice", opts: ["", "Yes", "No"], w: 80 },
      { k: "lastContact", label: "Last contacted", type: "date", w: 120 },
      { k: "next", label: "Next step", type: "text", w: 180 },
      { k: "notes", label: "Notes", type: "long", w: 240 }] },
    ideas: { name: "Brainstorm", one: "idea", cols: [
      { k: "idea", label: "Idea", type: "text", req: true, w: 260 },
      { k: "company", label: "Company", type: "company", w: 170 },
      { k: "semester", label: "For", type: "text", w: 120 },
      { k: "who", label: "Who", type: "text", w: 120 },
      { k: "status", label: "Status", type: "status", opts: ["New", "Maybe", "Doing it", "Dropped"], w: 110 },
      { k: "notes", label: "Notes", type: "long", w: 260 }] },
    experiences: { name: "Student experiences", one: "experience", cols: [
      { k: "student", label: "Student", type: "text", req: true, w: 170 },
      { k: "major", label: "Major", type: "major", w: 160 },
      { k: "company", label: "Company", type: "company", w: 170 },
      { k: "role", label: "Role", type: "text", w: 170 },
      { k: "kind", label: "Type", type: "choice", opts: ["Internship", "Co-op", "Research", "Full-time job", "Other"], w: 120 },
      { k: "term", label: "Term", type: "text", w: 120 },
      { k: "notes", label: "Notes", type: "long", w: 240 }] }
  };
  // Status colors: done = green, going = blue, waiting = amber, stopped = grey/red
  const TONE = { Completed: "done", Scheduled: "done", "Doing it": "done", Confirmed: "go", "Room booked": "go", Replied: "go", Planning: "wait", Emailed: "wait", Maybe: "wait",
    Idea: "idle", New: "idle", "Not started": "idle", "No reply": "stop", Declined: "stop", Canceled: "stop", Dropped: "stop" };

  /** "Fall 2026" from a YYYY-MM-DD date (Jan–May Spring, Jun–Jul Summer, Aug–Dec Fall). */
  function semesterOf(d) {
    const m = /^(\d{4})-(\d{2})/.exec(String(d || "")); if (!m) return "";
    const mo = +m[2]; return (mo <= 5 ? "Spring " : mo <= 7 ? "Summer " : "Fall ") + m[1];
  }
  /** Academic year "2026-27" (Aug–Jul), like the sheet's "Events '25-26" tabs. */
  function yearOf(d) {
    const m = /^(\d{4})-(\d{2})/.exec(String(d || "")); if (!m) return "";
    const y = +m[1] - (+m[2] < 8 ? 1 : 0); return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
  }
  /** "9/2/2026", "2026-09-02", "Sep 2, 2026" → "2026-09-02"; anything else → "". */
  function parseDate(v) {
    const s = String(v || "").trim(); let m;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s))) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; return `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`; }
    const t = Date.parse(s); if (!isNaN(t) && /[a-z]/i.test(s) && /\d{4}/.test(s)) { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
    return "";
  }
  const txt = (v, n) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);
  /** Clean one row for a sheet: only known columns, each by its type. Returns {data} or {error}. */
  function cleanRow(sheet, data) {
    const S = SHEETS[sheet]; if (!S) return { error: "Unknown sheet." };
    const out = {}, d = data && typeof data === "object" ? data : {};
    for (const c of S.cols) {
      const v = d[c.k];
      if (c.type === "text" || c.type === "company" || c.type === "major") out[c.k] = txt(v, 200);
      else if (c.type === "long") out[c.k] = txt(v, 3000);
      else if (c.type === "date") out[c.k] = parseDate(v);
      else if (c.type === "num") { const n = parseInt(String(v ?? "").replace(/[^\d]/g, ""), 10); out[c.k] = Number.isFinite(n) && n >= 0 ? Math.min(n, 1e6) : ""; }
      else if (c.type === "status" || c.type === "choice") { const s = txt(v, 60), hit = c.opts.find((o) => o.toLowerCase() === s.toLowerCase()); out[c.k] = hit != null ? hit : c.type === "status" ? (s ? statusGuess(c, s) : c.opts[0]) : (s ? "Other" : ""); if (c.type === "choice" && !c.opts.includes(out[c.k])) out[c.k] = ""; }
      else if (c.type === "tags") out[c.k] = (Array.isArray(v) ? v : String(v ?? "").split(/[,;&\n]|\band\b/i)).map((x) => txt(x, 80)).filter(Boolean).slice(0, 30);
      else if (c.type === "link") { const s = txt(v, 600); out[c.k] = /^https:\/\/[^\s"'<>]+$/i.test(s) ? s : ""; }
      else if (c.type === "hidden") out[c.k] = /^[a-f0-9]{10}$/.test(String(v || "")) ? String(v) : "";
    }
    const req = S.cols.find((c) => c.req);
    if (req && !out[req.k]) return { error: `Add the ${req.label.toLowerCase()} first.` };
    return { data: out };
  }
  function statusGuess(c, s) {   // imported words → our status ("done" → Completed, "tbd" → Planning)
    const l = s.toLowerCase();
    if (/complete|done|held|finished/.test(l)) return c.opts.find((o) => /Completed|Scheduled|Doing/.test(o)) || c.opts[0];
    if (/cancel|declin|drop/.test(l)) return c.opts.find((o) => /Canceled|Declined|Dropped/.test(o)) || c.opts[0];
    if (/confirm|booked|reserved|scheduled/.test(l)) return c.opts.find((o) => /Confirmed|Scheduled|Doing/.test(o)) || c.opts[0];
    return c.opts.find((o) => /Planning|Emailed|Maybe/.test(o)) || c.opts[0];
  }
  /** Her sheet's headers → our columns ("Company Name" → company, "Alumni attendees?" → alumni, "Venue(s)" → venue). */
  function headerKey(sheet, h) {
    const S = SHEETS[sheet]; if (!S) return null; const l = String(h || "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
    if (!l) return null;
    const exact = S.cols.find((c) => c.label && c.label.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim() === l); if (exact) return exact.k;
    const rules = [[/company name|^company$|employer|organization/, "company"], [/primary contact|^contact|point of contact/, sheet === "contacts" ? "name" : "contact"],
      [/event date|^date/, "date"], [/^time/, "time"], [/venue|room|location/, "venue"], [/company attend|recruiters? attend/, "coAttend"], [/alumni/, sheet === "contacts" ? "alum" : "alumni"],
      [/major/, sheet === "experiences" ? "major" : "majors"], [/regist.*link|link/, "regLink"], [/registered|rsvp/, "registered"], [/attended|attendance/, "attended"],
      [/status|stage/, sheet === "outreach" ? "stage" : "status"], [/type|format/, sheet === "experiences" ? "kind" : "type"], [/note|comment/, "notes"], [/email/, "email"], [/phone/, "phone"],
      [/title|position/, sheet === "experiences" ? "role" : "title"], [/student/, "student"], [/idea/, "idea"], [/term|semester/, sheet === "ideas" ? "semester" : "term"], [/^name/, "name"],
      [/follow/, "followUp"], [/reached|sent|outreach date/, "reached"], [/last contact/, "lastContact"], [/next/, "next"], [/role/, "role"], [/ask|request/, "ask"]];
    for (const [re, k] of rules) if (re.test(l) && S.cols.some((c) => c.k === k)) return k;
    return null;
  }
  /** Split CSV text (quotes, commas and newlines inside quotes, BOM) into rows of cells. */
  function parseCSV(text) {
    const s = String(text || "").replace(/^﻿/, ""), rows = []; let row = [], cell = "", q = false;
    for (let i = 0; i < s.length; i++) { const ch = s[i];
      if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
      if (ch === '"') q = true; else if (ch === "," || ch === "\t") { row.push(cell); cell = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && s[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; } else cell += ch; }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => String(c).trim()));
  }
  const api = { SHEETS, TYPES, TONE, semesterOf, yearOf, parseDate, cleanRow, headerKey, parseCSV };
  if (typeof window !== "undefined") window.btpOffice = api; else globalThis.btpOffice = api;
})();
