// /business/biz.js — shared bits for the employer pages (home, setup, company, fairs, admin).
//   biz.start(onUser)       loads Clerk once, calls onUser(user|null) now and on sign-in/out
//   biz.api(body)           POST /api/me with the sign-in token → JSON (throws Error(message) with .status, .data)
//   biz.esc(s) · biz.initials(name) · biz.logo(profile, size) · biz.when(iso) · biz.$(sel)
(function () {
  const S = { clerk: null };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const initials = (n) => String(n || "?").replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  const logo = (p, size = 64) => p && typeof p.logo === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(p.logo)
    ? `<span class="clogo" style="width:${size}px;height:${size}px"><img alt="" src="${esc(p.logo)}"></span>`
    : `<span class="clogo" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.34)}px" aria-hidden="true">${esc(initials(p && p.company))}</span>`;
  async function token() { try { return await S.clerk?.session?.getToken(); } catch { return null; } }
  async function api(body) {
    const r = await fetch("/api/me", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (await token()) }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || "Something went wrong. Try again in a minute."); e.status = r.status; e.data = j; throw e; }
    // Nov 30 (owner): rejected or removed on /business/admin/ → no business pages at all, just a way back to the personal side.
    // The page's own code never gets the answer (the promise stays open), so nothing else renders over this screen.
    if (j && j.blocked && j.profile) { showBlocked(j); return new Promise(() => {}); }
    if (j && typeof j.status === "string" && j.profile) {   // remember verification so the top bar can show "Hiring" under your picture
      try { const was = localStorage.getItem("btp_hiring") === "1", now = j.status === "verified"; localStorage.setItem("btp_hiring", now ? "1" : "0"); if (was !== now) window.btpNavMe && window.btpNavMe(); } catch {}
      try { localStorage.setItem("btp_bizkind", j.profile.kind === "recruiter" ? "recruiter" : "company"); } catch {}   // menu: "View your profile" vs "View company page"
      // Nov 18 pm: remember the business account so the account menu lists it (Instagram-style switch, one email)
      const bn = String(j.profile.company || "").slice(0, 80);
      if (bn && j.profile.kind !== "recruiter") {
        try { const was = localStorage.getItem("btp_bizname") + "|" + localStorage.getItem("btp_bizlogo"), lg = /^data:image\/(jpeg|png|webp);base64,/.test(j.profile.logo || "") ? j.profile.logo : "";
          localStorage.setItem("btp_bizname", bn); if (lg) localStorage.setItem("btp_bizlogo", lg); else localStorage.removeItem("btp_bizlogo");
          if (was !== bn + "|" + localStorage.getItem("btp_bizlogo")) window.btpNavMe && window.btpNavMe(); } catch {}
        const u = S.clerk && S.clerk.user, md = (u && u.unsafeMetadata) || {};
        if (u && (!md.biz || md.biz.n !== bn)) u.update({ unsafeMetadata: { ...md, biz: { n: bn } } }).catch(() => {});
      }
      brand(j.profile);
    }
    return j;
  }
  // ── Dec 9 (Maddox: "companies should have their colors… subtle, just as subtle as the student side"): the company's two
  // brand colors → localStorage btp_bizcol {n, c:[main, second], k} → nav.js paints a thin stripe under the top bar, the
  // sidebar's current-page marker and a small chip (window.btpBizColors). Source: the colors they picked on their page
  // editor (profile.colors), else read off their logo here in the browser. Beat the Pile's own page keeps our colors.
  const hex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  /** the 2 strongest colors in a logo (data URL) → ["#rrggbb", "#rrggbb"] or null. White, near-black and greys don't count
   *  as the main color; a dark color can be the second one (orange + charcoal). */
  function logoColors(src){
    return new Promise((ok) => {
      if (!src) return ok(null);
      const im = new Image(); im.onerror = () => ok(null);
      im.onload = () => { try {
        const N = 48, cv = document.createElement("canvas"); cv.width = cv.height = N; const x = cv.getContext("2d", { willReadFrequently: true });
        x.drawImage(im, 0, 0, N, N); const d = x.getImageData(0, 0, N, N).data, B = new Map();
        for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 160) continue; const r = d[i], g = d[i + 1], b = d[i + 2];
          if (r > 232 && g > 232 && b > 232) continue;
          const k = (r >> 4) + "," + (g >> 4) + "," + (b >> 4), e = B.get(k) || { n: 0, r: 0, g: 0, b: 0 }; e.n++; e.r += r; e.g += g; e.b += b; B.set(k, e); }
        const L = [...B.values()].map((e) => { const c = [e.r / e.n, e.g / e.n, e.b / e.n].map(Math.round), mx = Math.max(...c), mn = Math.min(...c);
          return { c, n: e.n, sat: mx ? (mx - mn) / mx : 0, mx }; }).filter((e) => e.n >= 6).sort((a, b) => b.n - a.n);
        const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 90;
        const main = L.find((e) => e.sat > 0.35 && e.mx > 60); if (!main) return ok(null);
        const second = L.find((e) => e !== main && far(e.c, main.c) && (e.sat > 0.35 || e.mx < 90));
        ok([hex(main.c), hex(second ? second.c : main.c)]);
      } catch { ok(null); } };
      im.src = src;
    });
  }
  async function brand(p){
    try {
      const n = String(p.company || "").slice(0, 80), own = /^beat the pile$/i.test(n.trim());
      const picked = Array.isArray(p.colors) && p.colors.length ? p.colors : null, lk = picked ? "pick:" + picked.join(",") : p.logo ? "logo:" + p.logo.length + p.logo.slice(-40) : "";
      let was = null; try { was = JSON.parse(localStorage.getItem("btp_bizcol") || "null"); } catch {}
      if (own || !lk || p.kind === "recruiter" && !picked) { if (was) { localStorage.removeItem("btp_bizcol"); window.btpBizColors && window.btpBizColors.paint(); } return; }
      if (was && was.k === lk && was.n === n) return;
      const c = picked ? [picked[0], picked[1] || picked[0]] : await logoColors(p.logo);
      if (c) localStorage.setItem("btp_bizcol", JSON.stringify({ n, c, k: lk })); else localStorage.removeItem("btp_bizcol");
      window.btpBizColors && window.btpBizColors.paint();
    } catch {}
  }
  function showBlocked(j) {
    try { ["btp_hiring", "btp_bizname", "btp_bizlogo", "btp_bizkind"].forEach((k) => localStorage.removeItem(k)); localStorage.setItem("btp_hiring", "0"); } catch {}
    head({ title: "This business account isn't active", sub: j.removed ? "Beat the Pile removed this business account." : "We couldn't verify this business account." });
    const m = document.querySelector("main"); if (!m) return;
    m.innerHTML = `<div class="card center"><h2>${j.removed ? "Business account removed" : "Not verified"}</h2>
      <p class="sub">${esc(j.reviewNote || (j.removed ? "Removed by Beat the Pile." : "We couldn't confirm you work at this company."))} Business pages, messages to students and Find talent are off for this account. Your personal account still works.</p>
      <button class="btn pri" type="button" id="bizLeave">Go to my personal account</button>
      <p class="small muted" style="margin-top:14px">Think this is a mistake? Email <a href="mailto:support@beatthepile.com">support@beatthepile.com</a>.</p></div>`;
    const b = document.getElementById("bizLeave");
    if (b) b.onclick = async () => {
      b.disabled = true;
      const u = S.clerk && S.clerk.user;   // stop listing the business account in the account menu
      const at = Date.now(); try { localStorage.setItem("btp_role", "student"); localStorage.setItem("btp_role_at", String(at)); } catch {}
      if (u) { const md = { ...(u.unsafeMetadata || {}) }; delete md.biz; md.role = "student"; md.roleAt = at; await u.update({ unsafeMetadata: md }).catch(() => {}); }
      location.href = "/";
    };
  }
  async function start(onUser) {
    try {
      const pk = (await fetch("/api/config").then((r) => r.json())).clerkPublishableKey; if (!pk) throw 0;
      if (!window.Clerk) {
        const host = atob(pk.replace(/^pk_(test|live)_/, "")).replace(/\$$/, "").trim(); if (!/clerk/.test(host)) throw 0;
        await new Promise((ok, bad) => { const s = document.createElement("script"); s.src = `https://${host}/npm/@clerk/clerk-js@5/dist/clerk.browser.js`;
          s.setAttribute("data-clerk-publishable-key", pk); s.async = true; s.crossOrigin = "anonymous"; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
      }
      if (typeof window.Clerk.load === "function" && !window.Clerk.loaded) await window.Clerk.load({});
      S.clerk = window.Clerk;
      let last = S.clerk.user?.id || null;
      S.clerk.addListener?.(({ user }) => { const id = user?.id || null; if (id !== last) { last = id; onUser(user || null); } });
      await onUser(S.clerk.user || null);
    } catch { onUser(undefined); }
  }
  const when = (iso) => { const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5); return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 30 ? `${d} days ago` : new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" }); };
  const signInCard = (title, text) => `<div class="card center"><h1>${esc(title)}</h1><p class="sub">${esc(text)}</p><a class="btn pri" href="/start/?role=employer&next=${encodeURIComponent(location.pathname)}">Sign in</a></div>`;
  const statusBanner = (b) => b.status === "verified" ? "" :
    b.status === "rejected" ? `<div class="banner bad"><b>We couldn't verify your company.</b> ${esc(b.reviewNote || "Use Report a problem if you think this is a mistake.")}</div>` :
    b.domainProblem ? `<div class="banner bad"><b>Your email and website don't match.</b> ${esc(b.domainProblem)} <a href="/business/setup/">Fix it</a></div>` :
    !b.profile?.company || !b.emailVerified ? `<div class="banner"><b>Finish setting up your company.</b> Add your company and confirm your work email so we can verify you. <a href="/business/setup/">Continue setup →</a></div>` :
    `<div class="banner"><b>Your company is being verified.</b> We check every company before it can contact students, usually within a day. Meanwhile, build your company page.</div>`;
  // Nov 29: the navy page band (same as the student pages). head({title, sub, hi, lead, acts, extra, narrow: true|"mid"}) — title/acts/lead/extra
  // are HTML (escape your own text), sub/hi are plain text. Pages put a static <header class="bhead" id="bhead"> above <main>
  // so the title shows before sign-in loads; head() creates one if a page has none.
  // Dec 7 (redesign): a small breadcrumb above every page title (Business / Career fairs / Leads). Pages may pass
  // crumb: ["Leads"] or [["Leads", "/business/leads/"], "Ada Lovelace"], or crumb: false. Home and signed-out pages get none.
  const CRUMB = { talent: ["Recruit", "Talent"], messages: ["Recruit", "Messages"], schools: ["Recruit", "Compare schools"], galaxy: ["Recruit", "Galaxy"],
    fairs: ["Career fairs"], scan: ["Career fairs", "Scan students"], station: ["Career fairs", "Booth station"], leads: ["Career fairs", "Leads"], scorecard: ["Career fairs", "Scorecard"],
    results: ["Career fairs", "Results"], company: ["Company page"], packages: ["Company", "Packages"], setup: ["Company setup"], admin: ["Owner admin"] };
  function crumbOf(p){
    const k = (/^\/business\/([a-z]+)\//.exec(p) || [])[1]; if (!k || !CRUMB[k]) return null;
    try { if (localStorage.getItem("btp_role") !== "employer") return null; } catch { return null; }
    return CRUMB[k];
  }
  function head(o = {}) {
    let h = document.getElementById("bhead");
    if (!h) { h = document.createElement("header"); h.id = "bhead"; h.className = "bhead"; const m = document.querySelector("main"); m.parentNode.insertBefore(h, m); }
    h.classList.toggle("narrow", o.narrow === true); h.classList.toggle("mid", o.narrow === "mid");
    const m = document.querySelector("main"); if (m) { m.classList.toggle("narrow", o.narrow === true); m.classList.toggle("mid", o.narrow === "mid"); }
    const cr = o.crumb === false ? null : (o.crumb || crumbOf(location.pathname));
    const crumb = cr ? `<nav class="crumb" aria-label="Breadcrumb"><a href="/business/home/">Business</a>${cr.map((c) => `<i aria-hidden="true">/</i>${Array.isArray(c) ? `<a href="${esc(c[1])}">${esc(c[0])}</a>` : `<span>${esc(c)}</span>`}`).join("")}</nav>` : "";
    h.innerHTML = `<div class="in">${o.lead || ""}<div class="t">${crumb}${o.hi ? `<div class="hi">${esc(o.hi)}</div>` : ""}<h1>${o.title || ""}</h1>${o.sub ? `<p>${esc(o.sub)}</p>` : ""}</div>${o.acts ? `<div class="acts">${o.acts}</div>` : ""}${o.extra ? `<div class="extra">${o.extra}</div>` : ""}</div>`;
    return h;
  }
  // ── Nov 30 (owner: "these lists have to be perfect and organized very cleanly"): one way to show career fairs in every
  // employer picker. Upcoming only, "Your fairs" first (the ones the company picked), then one group per school A–Z,
  // each fair by date as "Fair name · Feb 4". Used by Scan, Fair leads, the job-post dialog and anything else that lists fairs.
  const fairDay = (f) => String(f.when || "").replace(/\s*\(.*?\)/g, "").replace(/,?\s*20\d\d/g, "").trim() || (f.date ? new Date(f.date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
  const today = () => new Date().toISOString().slice(0, 10);
  /** { mine: [fair], schools: [[school, [fair]]] } — upcoming fairs, grouped. keep = ids to keep even if past (e.g. the saved choice). */
  function fairGroups(fairs, mine = [], keep = []){
    const t = today(), list = (fairs || []).filter((f) => (f.date && f.date >= t) || keep.includes(f.id)).sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.name.localeCompare(b.name));
    const own = list.filter((f) => mine.includes(f.id)), by = new Map();
    for (const f of list) { if (own.includes(f)) continue; const k = f.school || "Other"; if (!by.has(k)) by.set(k, []); by.get(k).push(f); }
    return { mine: own, schools: [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])) };
  }
  /** <option>s for a fair <select>, grouped by school. none = label of the empty choice (or "" for none). */
  function fairOptions(fairs, { mine = [], selected = "", none = "", keep = [] } = {}){
    const g = fairGroups(fairs, mine, [...keep, selected].filter(Boolean)), sel = (f) => f.id === selected ? " selected" : "";
    return (none ? `<option value="">${esc(none)}</option>` : "")
      + (g.mine.length ? `<optgroup label="Your fairs">${g.mine.map((f) => `<option value="${esc(f.id)}"${sel(f)}>${esc(f.name)} · ${esc(fairDay(f))} · ${esc(f.school)}</option>`).join("")}</optgroup>` : "")
      + g.schools.map(([s, L]) => `<optgroup label="${esc(s)}">${L.map((f) => `<option value="${esc(f.id)}"${sel(f)}>${esc(f.name)} · ${esc(fairDay(f))}</option>`).join("")}</optgroup>`).join("");
  }
  /** Dec 2 (owner: "pick a fair is going to be a nightmare. Do school then fair, for everything"): two dropdowns.
   *  School = the schools of your fairs first, then every school A to Z. Fair = that school's fairs by date.
   *  The fair <select> keeps the id you pass, so pages read its value as before. Values: a fair id, "" (none / everything),
   *  "school:<name>" (every fair at that school, filters only), or any extra value you pass ([[value, label]]).
   *  opts: { id, fairs, mine, selected, keep, none, every, extra, past, newest }. Wire with biz.fairPickWire(id, onChange). */
  const FP = {};
  function fpData(o){
    // Dec 9 (owner: "anyone can go back and check" + "I don't want the list to be long"): past fairs stay hidden until
    // "Show past fairs" is ticked (remembered per device, btp_fair_past); then they sit in a "Past fairs" group under the
    // upcoming ones, newest first, so a fair with a posted list (e.g. last spring's) can be opened. The saved choice always shows.
    const t = today(), isPast = (f) => !!(f.date && f.date < t), keep = [...(o.keep || []), o.selected].filter(Boolean);
    const list = (o.fairs || []).filter((f) => o.past || o.showPast || !isPast(f) || keep.includes(f.id))
      .sort((a, b) => (o.newest ? String(b.date || "").localeCompare(String(a.date || ""))
        : (isPast(a) - isPast(b)) || (isPast(a) ? String(b.date || "").localeCompare(String(a.date || "")) : String(a.date || "").localeCompare(String(b.date || "")))) || String(a.name).localeCompare(String(b.name)));
    const by = new Map(); for (const f of list) { const k = f.school || "Other"; if (!by.has(k)) by.set(k, []); by.get(k).push(f); }
    const mineS = [...new Set(list.filter((f) => (o.mine || []).includes(f.id)).map((f) => f.school || "Other"))].sort();
    const rest = [...by.keys()].filter((k) => !mineS.includes(k)).sort((a, b) => a.localeCompare(b));
    return { by, mineS, rest };
  }
  // Dec 9 (owner: "it keeps going to Kennesaw State when I've clearly clicked VT… don't resort to the nearest one"): ONE remembered
  // school for the whole business side (btp_biz_school), saved whenever a school or fair is picked on any page. Defaults are always:
  // the saved fair → your ticked fairs → your remembered school's next fair → nothing (ask). Never "the soonest fair anywhere".
  const lsGet = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
  function keepSchool(name){ try { name ? localStorage.setItem("btp_biz_school", name) : 0; } catch {} }
  function prefSchool(fairs){
    const s = lsGet("btp_biz_school"); if (s) return s;
    for (const k of ["btp_pkg_fair", "btp_scan_fair", "btp_leads_fair"]) { const f = (fairs || []).find((x) => x.id === lsGet(k)); if (f && f.school) return f.school; }
    return lsGet("btp_bizfairs_school");
  }
  function pickFair(fairs, mine, saved){
    const t = today(), up = (fairs || []).filter((f) => !f.date || f.date >= t).sort((a, b) => String(a.date || "9").localeCompare(String(b.date || "9")));
    const by = (id) => up.find((f) => f.id === id);
    const sch = prefSchool(fairs);
    return (saved && by(saved)) || up.find((f) => (mine || []).includes(f.id)) || (sch && up.find((f) => f.school === sch)) || null;
  }
  function fpSchoolOf(o, D, v){
    if (!v) return ""; if (v.startsWith("school:")) return v.slice(7);
    for (const [k, L] of D.by) if (L.some((f) => f.id === v)) return k; return "";
  }
  function fpFairOpts(o, D, school, v){
    const L = D.by.get(school) || [], sel = (x) => x === v ? " selected" : "";
    return (o.every ? `<option value="school:${esc(school)}"${sel("school:" + school)}>Every fair at ${esc(school)}</option>` : "")
      + (o.past ? L.map((f) => one(f, sel)).join("") : L.filter((f) => !fpPast(f)).map((f) => one(f, sel)).join("")
        + (L.some(fpPast) ? `<optgroup label="Past fairs">${L.filter(fpPast).map((f) => one(f, sel, true)).join("")}</optgroup>` : ""));
  }
  const fpPast = (f) => !!(f.date && f.date < today());
  function one(f, sel, past){
    const when = past ? (f.term || String(f.date || "").slice(0, 4)) : fairDay(f);
    return `<option value="${esc(f.id)}"${sel(f.id)}>${esc(f.name)}${when ? " · " + esc(when) : ""}</option>`;
  }
  const fpShowPast = () => { try { return localStorage.getItem("btp_fair_past") === "1"; } catch { return false; } };
  function fairPick(o){
    if (o.showPast === undefined && !o.past) o.showPast = fpShowPast();
    const D = fpData(o); FP[o.id] = { o, D };
    const anyPast = !o.past && (o.fairs || []).some(fpPast);
    let v = o.selected || "", school = fpSchoolOf(o, D, v);
    const special = (o.extra || []).some(([x]) => x === v) ? v : "";
    if (!school && !special && !o.none && !o.every) { const ps = prefSchool(o.fairs); school = D.mineS[0] || (ps && D.by.has(ps) ? ps : "") || D.rest[0] || ""; v = ((D.by.get(school) || [])[0] || {}).id || ""; }
    const sv = special ? "v:" + special : school ? "s:" + school : "v:";
    const sel = (x) => x === sv ? " selected" : "", opt = (k) => `<option value="s:${esc(k)}"${sel("s:" + k)}>${esc(k)}</option>`;
    const top = o.none || o.every ? `<option value="v:"${sel("v:")}>${esc(o.none || o.every)}</option>` : "";
    const schools = (D.mineS.length ? `<optgroup label="Your schools">${D.mineS.map(opt).join("")}</optgroup><optgroup label="Every school, A to Z">${D.rest.map(opt).join("")}</optgroup>` : D.rest.map(opt).join(""))
      + (o.extra || []).map(([x, l]) => `<option value="v:${esc(x)}"${sel("v:" + x)}>${esc(l)}</option>`).join("");
    const fairSel = school ? `<select id="${esc(o.id)}" aria-label="Fair">${fpFairOpts(o, D, school, v)}</select>`
      : `<select id="${esc(o.id)}" aria-label="Fair" hidden><option value="${esc(special)}" selected></option></select>`;
    const toggle = anyPast ? `<label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:500;white-space:nowrap;cursor:pointer"><input type="checkbox" id="${esc(o.id)}Past"${o.showPast ? " checked" : ""} style="width:auto;margin:0;accent-color:#4A7000">Show past fairs</label>` : "";
    return `<span class="fpick"><select id="${esc(o.id)}School" aria-label="School">${top}${schools}</select>${fairSel}${toggle}</span>`;
  }
  function fairPickWire(id, onChange){
    const R = FP[id], s = document.getElementById(id + "School"), f = document.getElementById(id); if (!R || !s || !f) return;
    s.onchange = () => {
      const v = s.value;
      if (v.startsWith("v:")) { f.innerHTML = `<option value="${esc(v.slice(2))}" selected></option>`; f.hidden = true; }
      else { const k = v.slice(2); keepSchool(k); f.innerHTML = fpFairOpts(R.o, R.D, k, ""); f.hidden = false; }
      onChange && onChange(f.value);
    };
    f.onchange = () => onChange && onChange(f.value);
    const pt = document.getElementById(id + "Past");
    if (pt) pt.onchange = () => {                         // rebuild both menus in place (pick.js keeps searchable boxes in step)
      try { localStorage.setItem("btp_fair_past", pt.checked ? "1" : ""); } catch {}
      const before = f.hidden ? "" : f.value, o = { ...R.o, showPast: pt.checked, selected: before, keep: [] };
      const tmp = document.createElement("div"); tmp.innerHTML = fairPick(o);
      const ns = tmp.querySelector("#" + CSS.escape(id + "School")), nf = tmp.querySelector("#" + CSS.escape(id));
      s.innerHTML = ns.innerHTML; f.innerHTML = nf.innerHTML; f.hidden = nf.hidden;
      R.o = FP[id].o; R.D = FP[id].D; FP[id] = R;
      if (f.value !== before) onChange && onChange(f.value);
    };
  }
  /** "Fair name · Feb 4 · School" for one fair id (labels in lists and tables). */
  const fairLabel = (fairs, id, withSchool = true) => { const f = (fairs || []).find((x) => x.id === id); return f ? [f.name, fairDay(f), withSchool ? f.school : ""].filter(Boolean).join(" · ") : ""; };
  // ── Majors as picked chips, not comma text (Nov 30): the same major names students pick (jobs/majors.json: school
  // official names + every federal program name), so "who you hire" matches students' majors. The original <input> stays
  // (hidden) and holds "A, B, C", so the page's save code doesn't change. "Not listed, use …" keeps anything else.
  const loadPick = () => window.btpPick ? Promise.resolve() : (loadPick.p ||= new Promise((ok) => { const sc = document.createElement("script"); sc.src = "/pick.js"; sc.onload = ok; sc.onerror = ok; document.head.appendChild(sc); }));
  let MAJORS = null;
  const majorList = () => MAJORS ||= fetch("/jobs/majors.json").then((r) => r.ok ? r.json() : []).then((a) => a.map((x) => ({ label: Array.isArray(x) ? x[0] : x })) ).catch(() => []);
  async function majorChips(input, max = 8, src = majorList, what = "major", sep){
    if (!input || input.dataset.chips) return; input.dataset.chips = "1";
    await loadPick(); if (!window.btpPick) return;
    // Dec 2: the shared pick-several box (pick.js): tap to open the list, type to narrow it, "Not listed, add" for anything else
    window.btpPick.multiInput(input, { load: src, max, what, sep, empty: what !== "location", placeholder: input.placeholder ? `Type or pick a ${what}, like ${input.placeholder.split(sep ? sep.trim() : ",")[0].trim()}` : "" });
  }
  // any <input data-majors="N"> on an employer page becomes the chip picker, whenever the page draws it
  const PERKS = ["Paid internship", "Housing stipend", "Relocation help", "Mentorship program", "Return offers", "Intern events", "Hybrid or remote options",
    "Flexible hours", "Tuition help", "401(k) match", "Health insurance", "Paid time off", "Rotational program", "Training program", "Company equipment"].map((label) => ({ label }));
  const chipUp = () => { document.querySelectorAll("input[data-majors]:not([data-chips])").forEach((el) => majorChips(el, +el.dataset.majors || 8));
    document.querySelectorAll("input[data-perks]:not([data-chips])").forEach((el) => majorChips(el, +el.dataset.perks || 10, async () => PERKS, "perk"));
    document.querySelectorAll("input[data-places]:not([data-chips])").forEach((el) => majorChips(el, +el.dataset.places || 8, () => loadPick().then(() => window.btpPick.places()), "location", " · ")); };
  new MutationObserver(chipUp).observe(document.documentElement, { childList: true, subtree: true });
  // one industry list for setup and the company editor (was a dropdown in setup and free text in the editor)
  const INDUSTRIES = ["Aerospace & Defense", "Automotive", "Banking & Financial Services", "Biotech & Pharma", "Construction & Real Estate", "Consulting",
    "Consumer Goods & Retail", "Education", "Energy & Utilities", "Engineering Services", "Government & Public Sector", "Healthcare", "Insurance",
    "Manufacturing", "Media & Entertainment", "Nonprofit", "Software & Internet", "Telecommunications", "Transportation & Logistics", "Other"];
  const industryOptions = (cur) => `<option value="">Choose</option>${INDUSTRIES.map((x) => `<option${cur === x ? " selected" : ""}>${esc(x)}</option>`).join("")}${cur && !INDUSTRIES.includes(cur) ? `<option selected>${esc(cur)}</option>` : ""}`;
  // Dec 9 (Maddox: "once they hit we'll be there, they should automatically be prompted to go to the packages page… they're
  // already in the buying mood"): right after a company says it's going to a fair, offer the packages for THAT fair.
  // featurePrompt(fair, {slug, going, plan}) — verified companies only (callers check); never when they're already featured
  // there (fair/featured.json). Every option links to /business/packages/?fair=<id>&tier=<tier>. Counts shown are live only.
  async function featurePrompt(f, o = {}){
    if (!f || !f.id) return;
    const [P, FJ] = await Promise.all([fetch("/business/packages.json").then((r) => r.json()).catch(() => null), fetch("/api/me?placements=1").then((r) => r.ok ? r.json() : Promise.reject()).catch(() => fetch("/fair/featured.json").then((r) => r.json())).catch(() => ({}))]);   // Dec 11: + paid orders
    if (!P || !(P.tiers || []).length) return;
    const t0 = today(), mine = ((FJ && FJ.featured) || []).filter((x) => o.slug && x.slug === o.slug && (!x.until || x.until >= t0));
    if (mine.some((x) => (x.fairs || []).includes(f.id) || (x.tier === "season" && String(x.school) === String(f.unitid || "")))) return;
    const money = (n) => P.priceLabel || "$" + Number(n).toLocaleString();   // Dec 10: "TBD" while packages.json has priceLabel
    const href = (t) => `/business/packages/?fair=${encodeURIComponent(f.id)}&tier=${encodeURIComponent(t.id)}`;
    const live = [o.going ? `<b>${Number(o.going).toLocaleString()}</b> student${o.going === 1 ? " has" : "s have"} said they're going` : "",
      o.plan ? `<b>${Number(o.plan).toLocaleString()}</b> already ha${o.plan === 1 ? "s" : "ve"} you on their plan` : ""].filter(Boolean).join(" · ");
    let d = document.getElementById("featDlg"); if (!d) { d = document.createElement("dialog"); d.id = "featDlg"; d.className = "featdlg"; document.body.appendChild(d); }
    d.innerHTML = `<div class="fdtop"><span class="ok" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
        <div><p class="k">You're going</p><h2>${esc(f.name)}</h2><p class="w">${esc([f.school, fairDay(f)].filter(Boolean).join(" · "))}. It's on your company page now.</p></div></div>
      <div class="fdbody"><h3>Want students to plan their route around your booth?</h3>
        <p class="sub">Students pick which booths to visit in Career Fair Mode before the fair. A package puts you on ${esc(f.name)}'s page there.${live ? `<br>${live} (live).` : ""}</p>
        <div class="fdopts">${P.tiers.map((t) => `<a class="fdo${t.pick ? " rec" : ""}" href="${esc(href(t))}"><span class="nm">${esc(t.name)}${t.pick ? ` <i>Recommended</i>` : ""}</span>
          <span class="pr">${money(t.price)} <small>${esc(t.per || "")}</small></span><span class="pt">${esc(t.scope === "school" ? `Featured at every ${f.school || "school"} fair this term` : t.pitch || "")}</span>${t.share ? `<span class="lim">Limited: top 10% of the fair</span>` : ""}</a>`).join("")}</div></div>
      <div class="fdbtns"><button type="button" class="btn" data-close autofocus>Not now</button><a class="btn pri" href="/business/packages/?fair=${encodeURIComponent(f.id)}">Compare packages</a></div>`;
    d.querySelector("[data-close]").onclick = () => d.close();
    d.onclick = (e) => { if (e.target === d) d.close(); };
    if (!d.open) d.showModal();
  }
  window.biz = { start, api, esc, initials, logo, when, signInCard, statusBanner, head, fairGroups, fairOptions, fairPick, fairPickWire, fairLabel, fairDay, majorChips, INDUSTRIES, industryOptions, featurePrompt, keepSchool, prefSchool, pickFair, $: (s) => document.querySelector(s), clerk: () => S.clerk };
})();
