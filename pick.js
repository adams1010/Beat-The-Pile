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
      const score = lab === nq || (it.aliases || []).some((x) => norm(x) === nq) ? 0 : lab.startsWith(nq) ? 1 : (" " + al + " ").includes(" " + nq + " ") ? 1 : (" " + hay).includes(" " + words[0]) ? 2 : 3;
      out.push([score === 2 ? 1 : score, -(it.size || 0), lab.length, it]);   // Nov 16: within a tier, the biggest school first (degrees awarded), so "texas" finds UT and A&M before tiny colleges
      if (out.length > 4000) break;
    }
    return out.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).slice(0, max).map((x) => x[3]);
  }

  function attach(input, o) {
    const box = document.createElement("div"); box.className = "bpk"; box.hidden = true; box.setAttribute("role", "listbox");
    // Nov 30: inside a modal <dialog> (the top layer) a list on <body> would sit behind it, so it goes in the dialog instead
    const host = o.host || input.closest("dialog") || document.body;
    host.appendChild(box);
    input.setAttribute("autocomplete", "off"); input.setAttribute("role", "combobox"); input.setAttribute("aria-autocomplete", "list");
    let items = null, shown = [], sel = 0, picked = input.value, fresh = false;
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
      if (!items) { box.innerHTML = "<p>Loading…</p>"; box.hidden = false; place(); items = (await o.load()) || []; }
      if (document.activeElement !== input) return;
      // Dec 2: tapping a box that already holds a pick shows the whole list (the current one first), not just that one
      const q = fresh && o.empty && !o.multi && input.value === picked ? "" : input.value.trim(), pool = o.exclude ? items.filter((it) => !o.exclude(it.label)) : items;
      shown = q.length ? rank(pool, q, o.max || 40) : (o.empty ? pool.slice(0, o.emptyMax || o.max || 40) : []);
      if (!q && picked) { const i = shown.findIndex((x) => x.label === picked); if (i > 0) shown.unshift(shown.splice(i, 1)[0]); }
      sel = 0;
      const other = o.other && q && !shown.some((x) => norm(x.label) === norm(q));
      box.innerHTML = shown.map((it, i) => `<button type="button" role="option" data-i="${i}" aria-selected="${i === sel}">${esc(it.label)}${it.sub ? `<small>${esc(it.sub)}</small>` : ""}</button>`).join("")
        + (other ? `<button type="button" class="bpk-o" data-other="1">${esc(o.otherLabel || "Not listed, use")} “${esc(q)}”</button>` : "")
        + (!shown.length && !other ? `<p>${q ? (o.other ? "Type the full name, then press Enter." : "Nothing matches. Try fewer letters.") : esc(o.hint || "Start typing to see the list.")}</p>` : "");
      box.hidden = (!q && !o.empty && !o.hint) || (!q && !shown.length && !o.hint);
      if (!box.hidden) { box.scrollTop = 0; place(); }
    };
    const choose = (it) => {
      if (o.multi) { input.value = ""; picked = ""; o.onPick && o.onPick(it); if (document.activeElement === input) paint(); else box.hidden = true; return; }
      input.value = it.label; picked = it.label; box.hidden = true; o.onPick && o.onPick(it); input.dispatchEvent(new Event("change", { bubbles: true })); };
    input.addEventListener("input", () => { fresh = false; paint(); });
    input.addEventListener("focus", () => { fresh = true; if (input.value.trim() || o.empty || o.hint) paint(); });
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
    return { set(v) { input.value = v; picked = v; }, close() { box.hidden = true; }, open() { paint(); } };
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
  // plain lists → items: btpPick.list(["A", "B"])
  const list = (arr) => async () => (await (typeof arr === "function" ? arr() : arr) || []).map((x) => (typeof x === "string" ? { label: x } : x));
  window.btpPick = { attach, multi, multiInput, list, schools, majors, places, rank, norm };
})();
