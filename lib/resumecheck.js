// lib/resumecheck.js: exact resume checks done by code, not guessed by AI (Dec 2 2026, from Alyssa Rametta, VT ME career
// advising: "compare the resume to specific jobs; relevant coursework only if it relates to the job; projects before
// leadership; relevant and additional experience; accomplishments"). The homepage "Check against a job", the Jobs page
// "Tailor my resume" dialog and /api/generate (score, tailor) all use the same checks, so a student sees the same answer
// everywhere and the AI is told these facts instead of guessing them.
// Plain script like lib/place.js: <script src="/lib/resumecheck.js"> sets window.btpResume; Node: import it, then
// globalThis.btpResume. No import/export on purpose. Nothing here leaves the browser by itself.
(function (g) {
  // ── sections ──────────────────────────────────────────────────────────────
  // A heading = a short line (≤ 6 words) that names a section. Order matters for "projects before leadership".
  const HEADS = [
    ["coursework", /^(relevant\s+)?(course\s*work|courses|coursework)\b/i],
    ["education", /^(education|academic background|academics)\b/i],
    ["skills", /^(technical\s+|core\s+|key\s+)?(skills|skills\s*(&|and)\s*\w+|technical proficienc\w*|proficiencies|software)\b/i],
    ["relevant", /^(relevant|engineering|technical|professional|related|industry)\s+(work\s+)?experience\b/i],
    ["additional", /^(additional|other|work|employment)\s+(work\s+)?(experience|history)\b/i],
    ["experience", /^(experience|work experience|employment|internships?|internship experience)\b/i],
    ["projects", /^((relevant|academic|engineering|technical|personal|selected|key|design)\s+)?projects?\b|^project experience\b/i],
    ["leadership", /^(leadership|activities|involvement|campus involvement|extracurricular\w*|organizations?|clubs?|leadership\s*(&|and)\s*\w+|activities\s*(&|and)\s*\w+|volunteer\w*|service)\b/i],
    ["honors", /^(honors?|awards?|accomplishments?|achievements?|honors?\s*(&|and)\s*awards?|awards?\s*(&|and)\s*\w+|certifications?)\b/i],
    ["summary", /^(summary|objective|profile|about me)\b/i],
  ];
  const clean = (s) => String(s || "").replace(/\r/g, "").replace(/[•▪●‣⁃◦–—]/g, (m) => (m === "–" || m === "—" ? "-" : "•"));
  const isHeading = (line) => {
    const t = line.trim().replace(/[:|]+$/, "").trim();
    if (!t || t.length > 48 || t.split(/\s+/).length > 6 || /^[•\-*]/.test(t)) return null;
    for (const [k, re] of HEADS) if (re.test(t)) return k;
    return null;
  };
  function sections(text){
    const lines = clean(text).split("\n"), out = []; let cur = { key: "top", title: "", lines: [] };
    for (const raw of lines) {
      const k = isHeading(raw);
      // "Relevant Coursework: Statics, Dynamics, …" on one line inside Education counts as coursework, not a heading
      const inline = raw.match(/^\s*(relevant\s+)?(course\s*work|courses)\s*[:\-]\s*(.+)$/i);
      if (inline) { out.push(cur); cur = { key: "coursework", title: "Relevant Coursework", lines: [inline[3]], inline: true }; out.push(cur); cur = { key: "education", title: "", lines: [], cont: true }; continue; }
      if (k) { out.push(cur); cur = { key: k, title: raw.trim().replace(/[:|]+$/, ""), lines: [] }; continue; }
      cur.lines.push(raw);
    }
    out.push(cur);
    return out.filter((s) => s.key !== "top" || s.lines.some((l) => l.trim()));
  }
  // ── words ─────────────────────────────────────────────────────────────────
  const STOP = new Set("a an and the of to in for on with at by from as is are be or our your you we will this that it its into across within about including include includes such other must able ability work working team teams strong excellent good great new using use used year years experience student students intern interns internship internships role position candidate candidates company job opportunity opportunities skills skill knowledge preferred required requirements qualifications responsibilities duties support help provide ensure related relevant etc may can also all any each per who what when where how which while".split(" "));
  // Tools, methods and certifications that recruiters and screeners look for, across majors (lowercase).
  const TERMS = ("python;java;javascript;typescript;c++;c#;c;matlab;r;sql;excel;vba;power bi;tableau;git;linux;aws;azure;react;node;html;css;" +
    "solidworks;autocad;catia;creo;nx;inventor;fusion 360;ansys;abaqus;comsol;labview;simulink;gd&t;fea;cfd;cad;cam;cnc;3d printing;additive manufacturing;" +
    "machining;welding;sheet metal;injection molding;dfm;dfmea;fmea;pfmea;root cause;8d;six sigma;lean;kaizen;5s;spc;statistical process control;iso 9001;" +
    "plc;arduino;raspberry pi;embedded;circuit;pcb;altium;oscilloscope;multimeter;soldering;hvac;thermodynamics;heat transfer;fluid mechanics;statics;dynamics;" +
    "mechanics of materials;strength of materials;finite element;tolerance;tolerancing;prototyping;testing;data analysis;project management;scheduling;estimating;" +
    "revit;bluebeam;procore;primavera;p6;ms project;civil 3d;arcgis;gis;surveying;structural;geotechnical;concrete;steel;osha;osha 10;osha 30;leed;bim;" +
    "quickbooks;sap;salesforce;crm;financial modeling;accounting;gaap;marketing;seo;adobe;photoshop;illustrator;figma;canva;public speaking;spanish;" +
    "machine learning;ai;statistics;spss;stata;sas;r studio;lab;laboratory;pcr;microscopy;cell culture;hplc;epic;cpr;bls;first aid;customer service;sales").split(";");
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const termRe = (t) => new RegExp(`(^|[^a-z0-9+#])${esc(t)}(?![a-z0-9+#])`, "i");
  const TERM_RE = TERMS.map((t) => [t, termRe(t)]);
  const words = (s) => String(s || "").toLowerCase().match(/[a-z][a-z0-9+#&.-]{1,}/g) || [];
  function postingTerms(posting){
    const p = String(posting || ""); if (p.trim().length < 40) return [];
    return TERM_RE.filter(([t, re]) => re.test(p) && !(t.length <= 2 && !new RegExp(`\\b${esc(t)}\\b`).test(p))).map(([t]) => t);   // "r"/"c"/"ai" only as their own capitalised word
  }
  const showTerm = (t) => ({ "c++": "C++", "c#": "C#", "gd&t": "GD&T", sql: "SQL", vba: "VBA", aws: "AWS", cad: "CAD", cam: "CAM", cnc: "CNC", fea: "FEA", cfd: "CFD", plc: "PLC", pcb: "PCB",
    dfm: "DFM", dfmea: "DFMEA", fmea: "FMEA", pfmea: "PFMEA", spc: "SPC", hvac: "HVAC", osha: "OSHA", "osha 10": "OSHA 10", "osha 30": "OSHA 30", leed: "LEED", bim: "BIM", gis: "GIS",
    sap: "SAP", crm: "CRM", seo: "SEO", gaap: "GAAP", ai: "AI", pcr: "PCR", hplc: "HPLC", cpr: "CPR", bls: "BLS", spss: "SPSS", sas: "SAS", p6: "P6", "ms project": "MS Project",
    "iso 9001": "ISO 9001", "8d": "8D", "5s": "5S", "3d printing": "3D printing", r: "R", c: "C", nx: "NX", html: "HTML", css: "CSS", git: "Git", "power bi": "Power BI", "civil 3d": "Civil 3D", "fusion 360": "Fusion 360", "r studio": "RStudio" }[t]
    || t.replace(/\b\w/g, (m) => m.toUpperCase()).replace(/\bAnd\b/, "and"));
  // ── accomplishments ───────────────────────────────────────────────────────
  const RESULT = /(\d|%|\$|\bpercent\b|\bincreas\w*|\breduc\w*|\bsav(ed|ing)\b|\bimprov\w*|\bcut\b|\bwon\b|\bawarded\b|\bfirst place\b|\branked\b|\bdelivered\b|\bcompleted\b|\blaunched\b|\bgrew\b|\bdecreas\w*|\bexceed\w*|\bachiev\w*)/i;
  const bulletsOf = (secs) => secs.filter((s) => ["experience", "relevant", "additional", "projects", "leadership"].includes(s.key))
    .flatMap((s) => s.lines.map((l) => l.trim()).filter((l) => /^[•\-*–▪o]\s+\S/.test(l) || (l.length > 40 && /^[A-Z][a-z]+(ed|d)\b/.test(l))))
    .map((l) => l.replace(/^[•\-*–▪o]\s+/, ""));
  // ── the checks ────────────────────────────────────────────────────────────
  /** check(resume, posting?) → { sections:[keys in order], checks:[{key,label,good,note}], keywords:{matched,missing}|null, bullets:{total,withResults} } */
  function check(resume, posting){
    const secs = sections(resume), order = []; for (const s of secs) if (s.key !== "top" && !s.cont && !order.includes(s.key)) order.push(s.key);
    const has = (k) => order.includes(k), pos = (k) => order.indexOf(k);
    const hasPosting = String(posting || "").trim().length >= 40, pw = new Set(words(posting).filter((w) => !STOP.has(w) && w.length > 2));
    const checks = [];
    // 1. Projects before leadership
    if (has("projects") && has("leadership")) {
      const ok = pos("projects") < pos("leadership");
      checks.push({ key: "order", label: "Projects before leadership", good: ok, note: ok ? "Projects come before Leadership & Activities, which is the order advisors recommend." : "Move Projects above Leadership & Activities. Recruiters read projects as proof of skills, so they should come first." });
    } else if (has("leadership") && !has("projects")) {
      checks.push({ key: "order", label: "Projects section", good: false, note: "No Projects section found. Add 1 or 2 class, team or personal projects above Leadership & Activities. Design teams count." });
    } else if (has("projects")) {
      checks.push({ key: "order", label: "Projects before leadership", good: true, note: "You have a Projects section. Keep it above any Leadership or Activities section." });
    }
    // 2. Relevant coursework only if it relates to the job
    const cw = secs.filter((s) => s.key === "coursework").flatMap((s) => s.lines).join(", ");
    const courses = cw.split(/[,;•\n]|\s{2,}/).map((c) => c.replace(/^[\s\-–*]+|[\s.]+$/g, "")).filter((c) => c.length > 2 && c.length < 70).slice(0, 14);
    if (courses.length) {
      if (hasPosting) {
        const related = courses.filter((c) => words(c).some((w) => !STOP.has(w) && w.length > 3 && pw.has(w)) || TERM_RE.some(([t, re]) => re.test(c) && termRe(t).test(posting)));
        const off = courses.filter((c) => !related.includes(c));
        checks.push({ key: "coursework", label: "Relevant coursework", good: off.length === 0 || related.length >= Math.ceil(courses.length / 2),
          note: related.length ? `${related.length} of ${courses.length} courses connect to this posting (${related.slice(0, 4).join(", ")}).${off.length ? ` Consider dropping the ones that don't: ${off.slice(0, 4).join(", ")}.` : ""}`
            : `None of your listed courses connect to this posting. Coursework is optional: keep it only when it relates to the job, so drop it here or swap in courses that match.` });
      } else checks.push({ key: "coursework", label: "Relevant coursework", good: true, note: `You list ${courses.length} course${courses.length === 1 ? "" : "s"}. Coursework is optional: keep only the ones that relate to the job you're applying to.` });
    }
    // 3. Relevant vs additional experience
    const expSecs = ["relevant", "additional", "experience"].filter(has);
    if (has("relevant") || has("additional")) checks.push({ key: "experience", label: "Relevant and additional experience", good: true, note: "Experience is split into relevant and additional, so the jobs that matter most for this role come first." });
    else if (has("experience")) {
      const entries = secs.filter((s) => s.key === "experience").flatMap((s) => s.lines).filter((l) => l.trim() && !/^[•\-*–▪o]\s/.test(l.trim()) && /\b(19|20)\d{2}\b|present/i.test(l)).length;
      checks.push({ key: "experience", label: "Relevant and additional experience", good: entries < 3,
        note: entries >= 3 ? "Split Experience into Relevant Experience (jobs that match this field) and Additional Experience (other jobs). Recruiters see the strongest ones first and still see your work ethic." : "If you add jobs outside your field, list them under Additional Experience below your Relevant Experience." });
    } else if (!expSecs.length) checks.push({ key: "experience", label: "Experience section", good: false, note: "No Experience section found. Part-time jobs, research and internships all count: add them as Relevant or Additional Experience." });
    // 4. Accomplishments
    const bl = bulletsOf(secs), withRes = bl.filter((b) => RESULT.test(b)).length;
    if (bl.length) {
      const share = withRes / bl.length;
      checks.push({ key: "results", label: "Accomplishments, not just duties", good: share >= 0.4,
        note: share >= 0.4 ? `${withRes} of ${bl.length} bullets show a result or number. Good: recruiters want what you achieved, not only what you were assigned.` : `Only ${withRes} of ${bl.length} bullets show a result. Add what changed because of your work: numbers, time saved, what you built or won. Use real numbers only.` });
    }
    if (has("honors")) checks.push({ key: "honors", label: "Honors and accomplishments", good: true, note: "You have an Honors/Awards section. Keep it short and recent." });
    // Keywords from the posting
    let keywords = null;
    if (hasPosting) {
      const terms = postingTerms(posting), r = String(resume || "");
      // shown the way the posting writes it ("SolidWorks", "GD&T"); all-lowercase words get a tidy label instead
      const asWritten = (t) => { const m = String(posting).match(termRe(t)); const w = m ? m[0].replace(/^[^a-z0-9+#]/i, "") : ""; return w && w !== w.toLowerCase() ? w : showTerm(t); };
      keywords = { matched: terms.filter((t) => termRe(t).test(r)).map(asWritten), missing: terms.filter((t) => !termRe(t).test(r)).map(asWritten) };
    }
    return { sections: order, checks, keywords, bullets: { total: bl.length, withResults: withRes } };
  }
  /** Facts for the AI prompt (plain text, short). */
  function factsText(res){
    if (!res) return "";
    const lines = [`Section order found: ${res.sections.join(" > ") || "none detected"}.`];
    for (const c of res.checks) lines.push(`- ${c.label}: ${c.good ? "OK" : "NEEDS WORK"}. ${c.note}`);
    if (res.keywords) lines.push(`Posting terms found in resume: ${res.keywords.matched.join(", ") || "none"}. Posting terms missing: ${res.keywords.missing.join(", ") || "none"}.`);
    return lines.join("\n");
  }
  g.btpResume = { check, factsText, sections, postingTerms };
})(typeof window !== "undefined" ? window : globalThis);
