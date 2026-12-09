// /pick.js (Nov 9) — "pick from the list" boxes for school, major and location. Type a few letters, choose from real
// options (every US college + universities worldwide, the programs a school awards, every US city/town). Picking from the
// list is what makes "Virginia Tech" and "Virginia Polytechnic Institute…" the same school for Orbit.
//   btpPick.attach(input, { load: () => Promise<[{label, sub?, alias?, id?}]>, other?: true, noBlurPick?: true, anchor?: element, onPick(item) })
//   btpPick.schools() / .majors(schoolId?) / .places()   ready-made sources
//   btpPick.multi(el, { values, load, max, what, placeholder, other?, empty?, onChange(list) })   Dec 2: pick SEVERAL (majors,
//     companies, skills…) as chips; tapping the box opens the list, typing narrows it, picked ones leave the list.
//     Never use a native <datalist>: its popup looks different on every browser (tests/picker-test.mjs fails on one).
(() => {
  if (window.btpPick) return;
  const css = `.bpk{position:absolute;z-index:80;background:#fff;border:1px solid #DCE2EC;border-radius:10px;box-shadow:none;max-height:300px;overflow:auto;padding:4px;font-family:inherit}
.bpk button{display:block;width:100%;text-align:left;font:inherit;font-size:14px;color:#060A2C;background:none;border:0;border-radius:8px;padding:8px 10px;cursor:pointer}
.bpk button small{display:block;color:#55627A;font-size:12px}
.bpk button[aria-selected=true],.bpk button:hover{background:#F2FADF}
.bpk .bpk-o{color:#4A7000;font-weight:600;border-top:1px solid #EEF1F6;border-radius:0 0 8px 8px}
.bpk p{margin:0;padding:8px 10px;color:#55627A;font-size:13px}
.bpk p.bpk-g{padding:10px 10px 4px;font-size:12px;font-weight:600;color:#55627A}
.bpm{display:flex;flex-wrap:wrap;gap:6px;align-items:center;border:1px solid #DCE2EC;border-radius:10px;background:#fff;padding:6px 8px;min-height:46px;cursor:text;box-sizing:border-box;width:100%;min-width:0}
.bpm:focus-within{outline:2px solid #4A7000;outline-offset:1px}
.bpm .bpm-c{display:inline-flex;align-items:center;gap:2px;max-width:100%;background:#F2FADF;border:1px solid #DDF3A8;color:#2F4A00;font-size:13.5px;font-weight:600;border-radius:999px;padding:3px 4px 3px 11px;line-height:1.3;overflow-wrap:anywhere}
.bpm .bpm-c button{all:unset;cursor:pointer;flex:none;width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font-size:16px;line-height:1;color:#4A7000}
.bpm .bpm-c button:hover,.bpm .bpm-c button:focus-visible{background:#DDF3A8}
.bpm input{flex:1 1 160px;min-width:0;border:0!important;outline:0!important;box-shadow:none!important;padding:6px 4px!important;margin:0!important;font:inherit;font-size:16px;background:transparent;color:#060A2C;width:auto!important}
.bpm .bpm-n{font-size:12.5px;color:#55627A;padding:0 4px}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  const J = {}; const getJ = (u) => (J[u] ||= fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null));

  function rank(items, q, max) {
    const nq = norm(q), words = nq.split(" ").filter(Boolean);
    if (!words.length) return items.slice(0, max);
    const out = [];
    for (const it of items) {
      const hay = it._n || (it._n = norm(it.label + " " + (it.alias || "")));
      if (!words.every((w) => hay.includes(w))) continue;
      const lab = it._l || (it._l = norm(it.label)), al = norm(it.alias || "");
      // Dec 2: an exact ticker/nickname ("hit") ties with a name that starts with it ("HITT Contracting"), so companies hiring here win the tie
      const score = lab === nq ? 0 : (it.aliases || []).some((x) => norm(x) === nq) || lab.startsWith(nq) ? 1 : (" " + al + " ").includes(" " + nq + " ") ? 1 : (" " + hay).includes(" " + words[0]) ? 2 : 3;
      out.push([score === 2 ? 1 : score, -(it.size || 0), lab.length, it]);   // Nov 16: within a tier, the biggest school first (degrees awarded), so "texas" finds UT and A&M before tiny colleges
      if (out.length > 4000) break;
    }
    return out.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).slice(0, max).map((x) => x[3]);
  }

  function attach(input, o) {
    const box = document.createElement("div"); box.className = "bpk"; box.hidden = true; box.setAttribute("role", "listbox"); box._owner = input;
    // Nov 30: inside a modal <dialog> (the top layer) a list on <body> would sit behind it, so it goes in the dialog instead
    const host = o.host || input.closest("dialog") || document.body;
    host.appendChild(box);
    input.setAttribute("autocomplete", "off"); input.setAttribute("role", "combobox"); input.setAttribute("aria-autocomplete", "list");
    let items = null, shown = [], sel = 0, picked = input.value, fresh = false, muted = false;
    const place = () => { const r = (o.anchor || input).getBoundingClientRect();
      box.style.width = Math.min(Math.max(r.width, 260), innerWidth - 16) + "px";
      // Dec 2: open upward when the list wouldn't fit below (bottom of the screen or of a dialog)
      const body = host === document.body, h = body ? null : host.getBoundingClientRect();
      const lo = body ? 0 : Math.max(0, h.top), hi = body ? innerHeight : Math.min(innerHeight, h.bottom);
      const bh = Math.min(box.scrollHeight || 0, 300), up = hi - r.bottom < bh + 12 && r.top - lo > hi - r.bottom;
      const top = up ? r.top - bh - 4 : r.bottom + 4;
      let left = r.left; const w = box.offsetWidth || 260; if (left + w > innerWidth - 8) left = Math.max(8, innerWidth - 8 - w);
      if (body) { box.style.left = left + scrollX + "px"; box.style.top = top + scrollY + "px"; }
      else { box.style.left = left - h.left + host.scrollLeft + "px"; box.style.top = top - h.top + host.scrollTop + "px"; } };
    const paint = async () => {
      if (!items) { if (input.value.trim()) { box.innerHTML = "<p>Loading…</p>"; box.hidden = false; place(); } items = (await o.load()) || []; }
      if (document.activeElement !== input) return;
      // Dec 2: tapping a box that already holds a pick shows the whole list (the current one first), not just that one
      const q = fresh && o.empty && !o.multi && input.value === picked ? "" : input.value.trim(), pool = o.exclude ? items.filter((it) => !o.exclude(it.label)) : items;
      // Dec 2 (owner): a LONG list (companies, every major, cities) shows nothing until you type; short lists open on tap.
      // Dropdowns made searchable (searchSelect) always open on tap, like the dropdown they replace.
      const tapList = o.empty && (o.emptyAll || pool.length <= (o.emptyLimit || 40));
      shown = q.length ? rank(pool, q, o.max || 40) : (tapList ? pool.slice(0, o.emptyMax || o.max || 40) : []);
      if (!q && picked) { const i = shown.findIndex((x) => x.label === picked); if (i > 0) shown.unshift(shown.splice(i, 1)[0]); }
      sel = 0;
      const other = o.other && q && !shown.some((x) => norm(x.label) === norm(q));
      let g = null;   // Dec 2: dropdown groups (<optgroup>) show once as a heading
      box.innerHTML = shown.map((it, i) => `${it.group && it.group !== g ? `<p class="bpk-g">${esc(g = it.group)}</p>` : ""}<button type="button" role="option" data-i="${i}" aria-selected="${i === sel}">${esc(it.label)}${it.sub ? `<small>${esc(it.sub)}</small>` : ""}</button>`).join("")
        + (other ? `<button type="button" class="bpk-o" data-other="1">${esc(o.otherLabel || "Not listed, use")} “${esc(q)}”</button>` : "")
        + (!shown.length && !other ? `<p>${q ? (o.other ? "Type the full name, then press Enter." : "Nothing matches. Try fewer letters.") : esc(o.hint || "Start typing to see the list.")}</p>` : "");
      box.hidden = !q && !shown.length;
      if (!box.hidden) { box.scrollTop = 0; place(); }
    };
    const choose = (it) => {
      if (o.multi) { input.value = ""; picked = ""; o.onPick && o.onPick(it); if (document.activeElement === input) paint(); else box.hidden = true; return; }
      input.value = it.label; picked = it.label; box.hidden = true; o.onPick && o.onPick(it);
      if (o.fireInput) { muted = true; input.dispatchEvent(new Event("input", { bubbles: true })); muted = false; }   // pages that save on "input"
      input.dispatchEvent(new Event("change", { bubbles: true })); };
    input.addEventListener("input", () => { if (muted) return; fresh = false; paint(); });
    input.addEventListener("focus", () => { fresh = true; if (input.value.trim() || o.empty || o.hint) paint(); });
    input._bpkReload = () => { items = null; if (document.activeElement === input) paint(); };   // Dec 9: lists that change (interview roles follow the company)
    input.addEventListener("keydown", (e) => {
      if (o.multi && (e.key === "Enter" || e.key === ",") && input.value.trim()) {   // Enter or a comma adds the highlighted one, else what's typed
        e.preventDefault(); const btn = !box.hidden && box.querySelectorAll("button")[sel];
        if (btn) return btn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        const q = input.value.trim().replace(/,$/, ""), nq = norm(q), hit = (items || []).find((x) => norm(x.label) === nq);
        if (hit && !(o.exclude && o.exclude(hit.label))) return choose(hit);
        if (o.other) choose({ label: q, custom: true });
        return;
      }
      if (box.hidden) { if (e.key === "ArrowDown" && (o.empty || input.value.trim())) { e.preventDefault(); paint(); } return; }
      const btns = [...box.querySelectorAll("button")];
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, Math.min(btns.length - 1, sel + (e.key === "ArrowDown" ? 1 : -1))); btns.forEach((b, i) => b.setAttribute("aria-selected", i === sel)); btns[sel]?.scrollIntoView({ block: "nearest" }); }
      else if (e.key === "Enter") { e.preventDefault(); btns[sel]?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); }
      else if (e.key === "Escape") box.hidden = true;
    });
    box.addEventListener("mousedown", (e) => {
      const b = e.target.closest("button"); if (!b) return; e.preventDefault();
      if (b.dataset.other) return choose({ label: input.value.trim(), custom: true });
      choose(shown[+b.dataset.i]);
    });
    input.addEventListener("blur", () => setTimeout(() => {
      box.hidden = true;
      if (o.multi) {                                            // leaving the box with a name typed still adds it
        const q = input.value.trim(); if (!q) return; const nq = norm(q);
        const exact = items && items.find((x) => norm(x.label) === nq || (x.aliases || []).some((a) => norm(a) === nq));
        if (exact && !(o.exclude && o.exclude(exact.label))) return choose(exact);
        if (o.other) return choose({ label: q, custom: true });
        input.value = ""; return;
      }
      if (o.noBlurPick) return;                                 // Nov 20: the Near box only adds on a real pick / Enter
      const q = input.value.trim(); if (q === picked) return;
      const nq = norm(q), exact = items && items.find((x) => norm(x.label) === nq || (x.aliases || []).some((a) => norm(a) === nq));
      if (exact) return choose(exact);
      if (!q) { picked = ""; o.onPick && o.onPick(null); return; }
      if (o.other) return choose({ label: q, custom: true });
      input.value = picked;                                     // must come from the list
    }, 120));
    addEventListener("resize", () => !box.hidden && place());
    addEventListener("scroll", () => !box.hidden && place(), true);
    return { set(v) { input.value = v; picked = v; }, close() { box.hidden = true; }, open() { paint(); }, reset() { items = null; } };
  }

  // ── pick several (Dec 2): chips + the same list. el = an empty element to fill. ──
  function multi(el, o) {
    let vals = [...new Set((o.values || []).map((x) => String(x).trim()).filter(Boolean))];
    const max = o.max || 12, what = o.what || "item", same = (a, b) => norm(a) === norm(b);
    el.classList.add("bpm"); el.innerHTML = "";
    const typed = document.createElement("input"); typed.type = "text"; typed.setAttribute("aria-label", o.label || `Add a ${what}`);
    if (o.id) typed.id = o.id;
    el.append(typed);
    const emit = () => o.onChange && o.onChange(vals.slice());
    const paintChips = () => {
      el.querySelectorAll(".bpm-c,.bpm-n").forEach((x) => x.remove());
      vals.forEach((v) => { const c = document.createElement("span"); c.className = "bpm-c"; c.append(v);
        const x = document.createElement("button"); x.type = "button"; x.textContent = "×"; x.setAttribute("aria-label", "Remove " + v);
        x.onmousedown = (e) => e.preventDefault();
        x.onclick = () => { vals = vals.filter((y) => y !== v); paintChips(); emit(); typed.focus(); };
        c.append(x); el.insertBefore(c, typed); });
      typed.hidden = vals.length >= max;
      if (typed.hidden) { const n = document.createElement("span"); n.className = "bpm-n"; n.textContent = `Up to ${max}`; el.append(n); }
      typed.placeholder = vals.length ? `Add another ${what}` : (o.placeholder || `Type or pick a ${what}`);
    };
    const add = (label) => { label = String(label || "").trim().slice(0, o.maxLen || 80); if (!label || vals.length >= max || vals.some((x) => same(x, label))) return; vals.push(label); paintChips(); emit(); };
    el.addEventListener("mousedown", (e) => { if (e.target === el) { e.preventDefault(); typed.focus(); } });
    typed.addEventListener("keydown", (e) => { if (e.key === "Backspace" && !typed.value && vals.length) { vals.pop(); paintChips(); emit(); } });
    paintChips();
    attach(typed, { load: o.load || (async () => []), other: o.other !== false, otherLabel: o.otherLabel || "Not listed, add", anchor: el, host: o.host,
      multi: true, empty: o.empty !== false, emptyMax: o.emptyMax || 400, max: 60, hint: o.hint, exclude: (l) => vals.some((x) => same(x, l)),
      onPick: (it) => { if (it && it.label) add(it.label); } });
    return { get: () => vals.slice(), set(a) { vals = [...new Set((a || []).filter(Boolean))]; paintChips(); }, input: typed };
  }

  // ── sources ──
  const schools = async () => {
    const [us, world] = await Promise.all([getJ("/schools/index.json"), getJ("/schools/world.json")]);
    const a = (us || []).map(([id, name, alias, city, st, size]) => { const aliases = String(alias || "").split("|").filter(Boolean);
      return { label: name, alias: aliases.join(" "), aliases, sub: `${city}, ${st}${aliases[0] ? " · " + aliases[0] : ""}`, id, size: size || 0 }; });
    const b = (world || []).map(([name, country]) => ({ label: name, sub: country }));
    return a.concat(b);
  };
  const majors = async (schoolId) => {
    const names = (await getJ("/schools/cip.json")) || {};
    if (schoolId) {
      // Nov 14: a school's own official major names win over the federal program codes (Virginia Tech first)
      const official = ((await getJ("/schools/official.json")) || {})[schoolId];
      if (official?.length) return official.map((m) => ({ label: m }));
      const shard = (await getJ(`/schools/p/${schoolId % 64}.json`)) || {};
      const own = [...new Set((shard[schoolId] || []).map((c) => names[c]).filter(Boolean))].sort((x, y) => x.localeCompare(y));
      if (own.length) return own.map((m) => ({ label: m }));
    }
    return [...new Set(Object.values(names))].sort((x, y) => x.localeCompare(y)).map((m) => ({ label: m }));
  };
  const places = async () => ((await getJ("/schools/places.json")) || []).map((p) => ({ label: p }));
    // An existing text box that holds "A, B, C" becomes the pick-several box; the box stays (hidden) and keeps the joined
  // text, firing input + change, so the page's own save code doesn't change. sep: ", " (default) or " · " for places.
  function multiInput(input, o = {}) {
    if (!input || input.dataset.multi === "on") return null; input.dataset.multi = "on";
    const sep = o.sep || ", ", split = sep.trim() === "," ? /\s*[,;]\s*/ : new RegExp("\\s*[" + sep.trim() + ";]\\s*");
    const box = document.createElement("div"); input.type = "hidden"; input.after(box);
    if (input.id && !o.id) { o.id = input.id + "_add"; document.querySelectorAll(`label[for="${input.id}"]`).forEach((l) => l.htmlFor = o.id); }
    return multi(box, { ...o, values: String(input.value || "").split(split).map((x) => x.trim()).filter(Boolean),
      onChange: (a) => { input.value = a.join(sep); input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new Event("change", { bubbles: true })); o.onChange && o.onChange(a); } });
  }

  // ── site-wide (Dec 2, owner: "every box that is similar… be ambitious") ──
  // 1) <input data-pick="company|school|major|place|state"> = a type-ahead from that list (your own text still allowed,
  //    unless data-pick-strict). <input data-pick-multi="major" data-max="8"> = the pick-several chips (joined ", ").
  // 2) Every native <select> with more than 15 options becomes searchable: the <select> stays (hidden) and keeps the value,
  //    so page code reading .value / listening for "change" keeps working. Opt out with <select data-native>.
  const STATES = ["Alabama|AL","Alaska|AK","Arizona|AZ","Arkansas|AR","California|CA","Colorado|CO","Connecticut|CT","Delaware|DE","District of Columbia|DC","Florida|FL","Georgia|GA","Hawaii|HI","Idaho|ID","Illinois|IL","Indiana|IN","Iowa|IA","Kansas|KS","Kentucky|KY","Louisiana|LA","Maine|ME","Maryland|MD","Massachusetts|MA","Michigan|MI","Minnesota|MN","Mississippi|MS","Missouri|MO","Montana|MT","Nebraska|NE","Nevada|NV","New Hampshire|NH","New Jersey|NJ","New Mexico|NM","New York|NY","North Carolina|NC","North Dakota|ND","Ohio|OH","Oklahoma|OK","Oregon|OR","Pennsylvania|PA","Rhode Island|RI","South Carolina|SC","South Dakota|SD","Tennessee|TN","Texas|TX","Utah|UT","Vermont|VT","Virginia|VA","Washington|WA","West Virginia|WV","Wisconsin|WI","Wyoming|WY"]
    .map((x) => { const [n, c] = x.split("|"); return { label: n, alias: c, aliases: [c] }; });
  const companies = async () => {
    const [hiring, known] = await Promise.all([getJ("/api/listings?names=1"), getJ("/companies/names.json")]);
    const seen = new Set(), out = [];
    for (const c of (hiring && hiring.companies) || []) { const k = norm(c.company); if (c.company && !seen.has(k)) { seen.add(k); out.push({ label: c.company, sub: "Hiring on Beat the Pile", size: 1 }); } }
    for (const [n, ...t] of known || []) { const k = norm(n); if (n && !seen.has(k)) { seen.add(k); out.push({ label: n, alias: t.join(" "), aliases: t }); } }
    return out;
  };
  const majorNames = async () => ((await getJ("/jobs/majors.json")) || []).map((x) => ({ label: Array.isArray(x) ? x[0] : x }));
  const SRC = { company: companies, school: () => schools(), major: majorNames, place: () => places(), state: async () => STATES };

  function searchSelect(sel) {
    sel.dataset.picked = "1";
    const cs = getComputedStyle(sel), shown = cs.display !== "none" && sel.offsetParent !== null;
    const inp = document.createElement("input"); inp.type = "text"; inp.className = sel.className + " bpk-sel"; inp.setAttribute("aria-haspopup", "listbox");
    for (const k of ["font", "fontSize", "fontWeight", "color", "backgroundColor", "borderTop", "borderRight", "borderBottom", "borderLeft", "borderRadius",
      "paddingTop", "paddingBottom", "paddingLeft", "minHeight", "height", "marginTop", "marginBottom", "marginLeft", "marginRight", "flex", "maxWidth", "minWidth", "alignSelf"]) inp.style[k] = cs[k];
    inp.style.paddingRight = "34px"; inp.style.boxSizing = "border-box"; inp.style.cursor = "pointer";
    inp.style.width = sel.style.width || (shown && sel.getBoundingClientRect().width < (sel.parentElement?.clientWidth || 0) - 4 ? cs.width : "100%");
    if (!shown || cs.backgroundColor === "rgba(0, 0, 0, 0)") inp.style.backgroundColor = inp.style.backgroundColor || "";
    if (sel.getAttribute("aria-label")) inp.setAttribute("aria-label", sel.getAttribute("aria-label"));
    if (sel.id) { inp.id = sel.id + "_pick"; document.querySelectorAll(`label[for="${sel.id}"]`).forEach((l) => l.htmlFor = inp.id); }
    if (sel.disabled) inp.disabled = true;
    sel.after(inp); sel.style.display = "none";
    const text = () => { const o = sel.options[sel.selectedIndex]; return o ? o.text.trim() : ""; };
    const items = () => [...sel.options].filter((o) => !o.disabled || o.selected).map((o) => ({ label: o.text.trim(), value: o.value, group: o.parentElement.tagName === "OPTGROUP" ? o.parentElement.label : "" }));
    const h = attach(inp, { load: async () => items(), empty: true, emptyAll: true, emptyMax: 5000, max: 80, onPick: (it) => {
      if (!it) { sync(); return; }
      if (sel.value !== it.value) { proto.set.call(sel, it.value); sel.dispatchEvent(new Event("input", { bubbles: true })); sel.dispatchEvent(new Event("change", { bubbles: true })); }
      inp.value = text(); } });
    const sync = () => { const t = text(); if (document.activeElement !== inp) inp.value = t; h.set(t); };
    // keep the box in step when page code sets the <select>'s value or rebuilds its options
    const proto = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value"), pi = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "selectedIndex");
    Object.defineProperty(sel, "value", { configurable: true, get() { return proto.get.call(sel); }, set(v) { proto.set.call(sel, v); sync(); } });
    Object.defineProperty(sel, "selectedIndex", { configurable: true, get() { return pi.get.call(sel); }, set(v) { pi.set.call(sel, v); sync(); } });
    sel.addEventListener("change", sync);
    new MutationObserver((m) => { if (m.some((x) => x.type === "childList" || x.attributeName === "selected")) { h.reset(); sync(); }
      if (m.some((x) => x.attributeName === "class")) inp.className = sel.className + " bpk-sel";
      if (m.some((x) => x.attributeName === "disabled")) inp.disabled = sel.disabled;
      if (m.some((x) => x.attributeName === "hidden")) inp.hidden = sel.hidden; })
      .observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "disabled", "hidden", "selected"] });
    // like a dropdown: tapping selects the current text, so typing replaces it (and the whole list shows)
    inp.addEventListener("focus", () => setTimeout(() => { if (document.activeElement === inp) inp.select(); }, 0));
    inp.addEventListener("mouseup", (e) => { if (inp.selectionStart === 0 && inp.selectionEnd === inp.value.length) e.preventDefault(); });
    inp.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== inp) inp.value = text(); }, 150));
    inp.hidden = sel.hidden; sync();
  }

  function upgrade() {
    document.querySelectorAll(".bpk").forEach((b) => { if (b._owner && !b._owner.isConnected) b.remove(); });   // lists of boxes a page re-drew
    document.querySelectorAll("input[data-pick]:not([data-picked])").forEach((el) => { const src = SRC[el.dataset.pick]; if (!src) return; el.dataset.picked = "1";
      attach(el, { load: src, other: !el.hasAttribute("data-pick-strict"), otherLabel: "Not listed, use", empty: el.dataset.pick === "state", fireInput: true, max: 40,
        onPick: (it) => { if (!it) return;                    // search boxes: picking runs the search
          if (el.hasAttribute("data-pick-submit") && el.form) setTimeout(() => el.form.requestSubmit(), 0);
          if (el.dataset.pickClick) setTimeout(() => document.querySelector(el.dataset.pickClick)?.click(), 0); } }); });
    document.querySelectorAll("input[data-pick-multi]:not([data-picked])").forEach((el) => { const src = SRC[el.dataset.pickMulti]; if (!src) return; el.dataset.picked = "1";
      multiInput(el, { load: src, max: +el.dataset.max || 12, what: el.dataset.what || el.dataset.pickMulti, placeholder: el.placeholder, empty: el.dataset.pickMulti !== "place" && el.dataset.pickMulti !== "company" }); });
    document.querySelectorAll("select:not([data-native]):not([data-picked]):not([multiple])").forEach((el) => { if (el.options.length > 15 && !el.closest(".bpk")) searchSelect(el); });
  }
  const css2 = document.createElement("style");
  css2.textContent = `.bpk-sel{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2355627A' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")!important;background-repeat:no-repeat!important;background-position:right 12px center!important;text-overflow:ellipsis}
.bpk-sel:focus{cursor:text}.bpk-sel::placeholder{color:inherit}`;
  document.head.appendChild(css2);
  let t = 0; const later = () => { clearTimeout(t); t = setTimeout(upgrade, 30); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", upgrade); else upgrade();
  new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true });
  // plain lists → items: btpPick.list(["A", "B"])
  const list = (arr) => async () => (await (typeof arr === "function" ? arr() : arr) || []).map((x) => (typeof x === "string" ? { label: x } : x));
  window.btpPick = { attach, multi, multiInput, list, schools, majors, places, companies, states: SRC.state, searchSelect, upgrade, rank, norm };
})();
