// lib/place.js: one employer location → a clean "City, ST" label for students to read (Nov 29 2026, owner: "fix the
// messy locations"). Shared by the Jobs page and the homepage as a plain <script src="/lib/place.js"> (sets
// window.btpPlace) and by Node tests (import it, then globalThis.btpPlace). No import/export on purpose: it must run
// as a classic script too. Display only: the stored location text never changes, and nothing here invents a place.
(function (g) {
  const NAMES = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
    DE: "Delaware", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas",
    KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
    MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
    NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
    PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
    VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", DC: "District of Columbia",
    PR: "Puerto Rico" };
  const CODE = {};
  for (const [c, n] of Object.entries(NAMES)) CODE[n.toLowerCase()] = c;
  CODE["washington dc"] = CODE["washington d.c."] = "DC";
  const isCode = (x) => /^[A-Z]{2}$/.test(x) && x in NAMES;
  const COUNTRY = /^(u\.?s\.?a?\.?|united states( of america)?|america)$/i;
  const MODE_ONLY = /^(hybrid|in[- ]?office|on[- ]?site|onsite|in[- ]?person|remote|flexible|field|virtual)$/i;
  // "ST. LOUIS" → "St. Louis", "FORT WORTH" → "Fort Worth"; only plain words: short all-caps ("NYC", "DFW"), mixed case,
  // codes and anything with digits or brackets stay as written
  const unshout = (x) => (x.length > 3 && /^[A-Z .'-]+$/.test(x) && /[A-Z]{3}/.test(x)
    ? x.toLowerCase().replace(/(^|[\s.-])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : x);
  const codeFor = (x) => CODE[String(x).trim().toLowerCase()] || null;

  function cleanPlace(raw) {
    let s = String(raw || "").split("~")[0].replace(/\s+/g, " ").trim();
    if (!s) return "";
    // Walmart / Sam's Club store codes: "(USA) TX SAN ANTONIO 04939 SAM'S CLUB" → "San Antonio, TX"
    let m = s.match(/^\(USA?\)\s*([A-Z]{2})\s+([A-Z .'-]+?)\s+\d{3,6}\b/i);
    if (m && isCode(m[1].toUpperCase())) return unshout(m[2].trim().toUpperCase()) + ", " + m[1].toUpperCase();
    // "US-VA-STERLING-291" → "Sterling, VA"
    m = s.match(/^USA?\s*-\s*([A-Z]{2})\s*-\s*([A-Za-z .'-]+?)(?:-\d+)?\s*$/i);
    if (m && isCode(m[1].toUpperCase())) return unshout(m[2].trim()) + ", " + m[1].toUpperCase();
    // "USA - Pennsylvania - West Point", "US-Washington-Bellevue" → "West Point, PA", "Bellevue, WA"
    m = s.match(/^(?:USA?|United States)\s*-\s*([A-Za-z .]+?)\s*-\s*(.+)$/i);
    if (m && codeFor(m[1])) return unshout(m[2].trim()) + ", " + codeFor(m[1]);
    s = s.replace(/^USA?\s*-\s*/i, "");
    // "Kokomo Technical Center - Indiana" → "Kokomo Technical Center, IN"
    m = s.match(/^([^,]+?)\s+-\s+([A-Za-z .]+)$/);
    if (m && codeFor(m[2])) s = m[1] + ", " + codeFor(m[2]);
    // "Plano TX" → "Plano, TX"
    m = s.match(/^([A-Za-z .'-]+?)\s+([A-Z]{2})$/);
    if (m && isCode(m[2]) && !s.includes(",")) s = m[1] + ", " + m[2];
    const parts = [];
    s.split(",").forEach((p0, i) => {
      let p = p0.trim().replace(/\s+(USA?|United States( of America)?)$/i, "")   // "98168 USA" → "98168"
        .replace(/\s+\d{5}(-\d{4})?$/, "");                                    // "TX 78701" → "TX"
      if (!p || /^\d{5}(-\d{4})?$/.test(p) || COUNTRY.test(p)) return;          // ZIP codes and the country add nothing
      if (i > 0 && /^[A-Za-z]{2}$/.test(p) && isCode(p.toUpperCase())) p = p.toUpperCase();   // "Austin, Tx"; a first "Mt" stays "Mt"
      else if (i > 0 && codeFor(p)) p = codeFor(p);                     // the city keeps its name: "New York, New York" → "New York, NY"
      else p = unshout(p);
      if (!parts.some((x) => x.toLowerCase() === p.toLowerCase())) parts.push(p);
    });
    // "FSB Plaza, Rochester, NY" → "Rochester, NY": a building or street in front of "City, ST" isn't needed on a card
    let out = parts.length >= 3 && isCode(parts[parts.length - 1]) ? parts.slice(-2) : parts;
    // a whole state: "Connecticut, CT" → "Connecticut", "United States, New York" → "New York" ("New York, NY" is the city)
    if (out.length === 2 && codeFor(out[0]) === out[1] && out[0].toLowerCase() !== "new york") out = [out[0]];
    if (out.length === 1 && isCode(out[0])) out = [NAMES[out[0]]];
    if (!out.length) return COUNTRY.test(s.split(",")[0].trim()) ? "United States" : s;   // never a blank label
    return out.join(", ");
  }
  /** Every place a posting lists ("A | B | Hybrid"), cleaned, work-mode words left out, each once. */
  function placeList(location) {
    const out = [];
    for (const seg of String(location || "").split("|")) {
      const t = seg.trim(); if (!t || MODE_ONLY.test(t)) continue;
      const c = cleanPlace(t); if (c && !out.includes(c)) out.push(c);
    }
    return out;
  }
  g.btpPlace = { cleanPlace, placeList, MODE_ONLY };
})(typeof window !== "undefined" ? window : globalThis);
