// /nav.js — the one top bar for every page. Include with <script src="/nav.js"></script> right after <body>.
//   Jobs · Career Fair · Orbit · My Season · Profile · Tools ▾ · [account]   (follow-ups live in My Season; Radar is under Tools)
//   Each top-bar item has a line icon above its label (LinkedIn-style). Icons are inline SVG, 24px grid, 1.75 stroke — no emoji.
// "Saved" lives inside My Season (and the ♡ Saved filter on Jobs). Owner tools (/bots, /discovery) are not listed.
// If the page has an #acct element (its sign-in / sign-out widget), it is moved into the bar's right side.
(function () {
  if (window.__btpNav) return; window.__btpNav = true;
  // Nov 25 (owner): Appearance in the account menu = Default (the regular navy look, nothing changed) · Light (the light-blue
  // "sky" look, top bar stays navy) · Dark (only the light parts go dark). Saved on this device as btp_look; a dark pick
  // from the Nov 24 version (btp_theme dark/navy/gray) carries over as Dark. ?btp_theme=light sets it from a link (previews).
  const THEMES = [["default", "Default"], ["light", "Light"], ["dark", "Dark"]];
  const themeGet = () => { try {
    const q = new URLSearchParams(location.search).get("btp_theme"); if (q && THEMES.some(([k]) => k === q)) { localStorage.setItem("btp_look", q); localStorage.setItem("btp_look_pick", "1"); }
    let v = localStorage.getItem("btp_look");
    if (!v) { v = ["dark", "navy", "gray"].includes(localStorage.getItem("btp_theme")) ? "dark" : "default"; localStorage.setItem("btp_look", v); localStorage.removeItem("btp_theme"); }
    return THEMES.some(([k]) => k === v) ? v : "default"; } catch { return "default"; } };
  // Color engine (Nov 24–25 2026, owner), part of nav.js so it runs before the page first paints.
  //
  // Two jobs, same machinery (read each element's computed colors, override inline with !important, remember the page's
  // own values and put them back when the mode changes):
  //  • "sky" = the default Light look (owner Nov 25: "way lighter blue, easy on the eyes, keep the top bar navy").
  //    Navy panels (homepage header, Jobs search deck, page headers, banners, CTAs) become a soft light blue and the text on
  //    them turns dark (lime text → dark green so it stays readable); the grey page background becomes a very light blue.
  //    White cards stay white. The top bar (.btpnav), the phone tab bar (.btptab) and [data-btp-keep] (the live map,
  //    Orbit's sky, the career trajectory: lime dots vanish on light blue) keep their navy.
  //  • "dark" / "navy" / "gray" = Appearance modes (owner Nov 24: "only change the light parts, like every other app").
  //    Only LIGHT backgrounds turn dark, only dark text/icons on them turn light, light borders turn dark. Navy, lime,
  //    green buttons, photos and the map stay as they are.
  (function () {
    if (window.btpThemeEngine) return;
    const PAL = {
      dark: { page: [15, 17, 21], surf: [24, 27, 34], bord: [44, 49, 60], text: [231, 234, 240], mute: [168, 176, 190] },
    };
    const SKY = { panel: [220, 231, 248], panel2: [201, 218, 244], page: [233, 241, 252], page2: [243, 247, 253], bord: [182, 200, 232],
      ink: [20, 34, 74], mute: [69, 84, 122], green: [58, 90, 0], green2: [74, 112, 0] };
    let MODE = null, P = null;
    const touched = new Set(), SET = new WeakMap(), STATE = new WeakMap(), sheetBackups = [];
    const SKIP = new Set(["IMG", "VIDEO", "CANVAS", "IFRAME", "PICTURE", "SCRIPT", "STYLE", "LINK", "META", "NOSCRIPT", "BR", "SOURCE", "TEMPLATE"]);
    // Dec 7 (business redesign): employers get a light top bar + sidebar, so dark mode treats them like any light surface
    let KEEP = ".btpnav,.btptab,[data-btp-keep]";

    const parse = (s) => { const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(s || ""); return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null; };
    const hsl = ([r, g, b]) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
      if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; } return [h, s, l]; };
    const fromHsl = (h, s, l) => { const f = (n) => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return [f(0), f(8), f(4)]; };
    const css = (c, a = 1) => a < 1 ? `rgba(${c[0]},${c[1]},${c[2]},${a})` : `rgb(${c[0]},${c[1]},${c[2]})`;

    // ── dark modes: a light background → its dark counterpart; dark text on light → light ──
    const darkBg = (c) => { if (!c || c[3] < 0.05) return null; const [h, s, l] = hsl(c);
      if (l >= 0.97) return css(P.surf, c[3]);
      if (l >= 0.86 && s < 0.4) return css(P.page, c[3]);
      if (l >= 0.8) return css(fromHsl(h, Math.min(s, 0.55) * 0.7, 0.19), c[3]);   // a light tint keeps its hue, goes dark
      return null; };
    const lightFg = (c) => { if (!c || c[3] < 0.05) return null; const [h, s, l] = hsl(c); if (l > 0.5) return null;
      if (l < 0.2) return css(P.text, c[3]);                                       // ink (our navy #060A2C too) → plain light text
      if (s < 0.25) return css(l < 0.3 ? P.text : P.mute, c[3]);
      return css(fromHsl(h, Math.min(s, 0.75), 0.74), c[3]); };
    const lightBorder = (c) => { if (!c || c[3] < 0.05) return null; return hsl(c)[2] >= 0.78 ? css(P.bord, c[3]) : null; };

    // ── sky: navy → light blue, grey page → very light blue, light text on (former) navy → dark ──
    const isNavy = ([h, s, l]) => l < 0.34 && h >= 0.55 && h <= 0.75 && s >= 0.2;
    const skyBg = (c) => { if (!c || c[3] < 0.05) return null; const x = hsl(c);
      if (c[3] >= 0.85 && isNavy(x)) return { v: css(x[2] < 0.13 ? SKY.panel : SKY.panel2), conv: true };
      if (x[2] >= 0.9 && x[2] < 0.985 && x[1] < 0.45 && !(x[0] > 0.15 && x[0] < 0.35 && x[1] > 0.3)) return { v: css(x[2] >= 0.955 ? SKY.page2 : SKY.page, c[3]), conv: false };
      return null; };
    const skyFg = (c) => { if (!c || c[3] < 0.05) return null; const [h, s, l] = hsl(c);
      if (h > 0.15 && h < 0.35 && s > 0.45 && l > 0.38) return css(SKY.green, c[3]);   // lime / light green text → dark green
      if (l <= 0.55) return null;
      return css(l > 0.82 ? SKY.ink : SKY.mute, c[3] < 0.6 ? 1 : c[3]); };
    const skyBorder = (c) => { if (!c || c[3] < 0.05) return null; const [h, s, l] = hsl(c);
      if (h > 0.15 && h < 0.35 && s > 0.45 && l > 0.3) return css(SKY.green2);       // lime outline → dark green outline
      if (isNavy([h, s, l]) || l > 0.6 || c[3] < 0.5) return css(SKY.bord);
      return null; };

    // the page's own inline value for each property we override is kept and put back (React writes inline styles too)
    function clear(el){ const props = SET.get(el); if (!props) return;
      for (const [p, [v, pri]] of props) { if (el.style.getPropertyValue(p) !== props.mine.get(p)) continue;   // the page changed it since: keep theirs
        if (v) el.style.setProperty(p, v, pri); else el.style.removeProperty(p); }
      SET.delete(el); touched.delete(el); }
    function put(el, prop, val){ let s = SET.get(el); if (!s) { s = new Map(); s.mine = new Map(); SET.set(el, s); touched.add(el); }
      if (!s.has(prop)) s.set(prop, [el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)]);
      el.style.setProperty(prop, val, "important"); s.mine.set(prop, el.style.getPropertyValue(prop)); }
    const SIDES = ["top", "right", "bottom", "left"];
    // st = inherited state: dark modes → "the nearest background is light"; sky → "the nearest background was navy (now light blue)"
    function paint(el, st){
      if (SKIP.has(el.tagName)) return;
      clear(el);
      if (MODE === "sky" && el.matches && el.matches(KEEP)) { STATE.set(el, false); return; }
      const cs = getComputedStyle(el), bg = parse(cs.backgroundColor), svg = el instanceof SVGElement;
      if (MODE === "sky") {
        if (bg && bg[3] >= 0.05) { let r = skyBg(bg);
          if (!r && (el === document.body || el === document.documentElement) && hsl(bg)[2] >= 0.9) r = { v: css(SKY.page2), conv: false };   // the page itself, even near-white
          if (r) put(el, "background-color", r.v); st = r ? r.conv : false; }
        if (st) { const fg = skyFg(parse(cs.color)); if (fg) put(el, "color", fg);
          if (svg) { if (cs.fill && cs.fill !== "none") { const f = skyFg(parse(cs.fill)); if (f) put(el, "fill", f); }
            if (cs.stroke && cs.stroke !== "none") { const f = skyFg(parse(cs.stroke)); if (f) put(el, "stroke", f); } }
          for (const sd of SIDES) if (parseFloat(cs[`border-${sd}-width`]) > 0) { const b = skyBorder(parse(cs[`border-${sd}-color`])); if (b) put(el, `border-${sd}-color`, b); } }
      } else {
        if (bg && bg[3] >= 0.05) { const d = darkBg(bg); st = !!d; if (d) put(el, "background-color", d); }
        if (st) { const fg = lightFg(parse(cs.color)); if (fg) put(el, "color", fg);
          if (svg) { if (cs.fill && cs.fill !== "none") { const f = lightFg(parse(cs.fill)); if (f) put(el, "fill", f); }
            if (cs.stroke && cs.stroke !== "none") { const f = lightFg(parse(cs.stroke)); if (f) put(el, "stroke", f); } } }
        for (const sd of SIDES) if (parseFloat(cs[`border-${sd}-width`]) > 0) { const b = lightBorder(parse(cs[`border-${sd}-color`])); if (b) put(el, `border-${sd}-color`, b); }
      }
      STATE.set(el, st);
      if (el.tagName === "svg" && el.querySelectorAll("*").length > 150) return;   // maps and charts: leave their insides alone
      for (const k of el.children) paint(k, st);
    }
    const stateOf = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { if (MODE === "sky" && p.matches(KEEP)) return null; if (STATE.has(p)) return STATE.get(p); }
      return MODE !== "sky"; };

    // our own stylesheets: :hover / :focus / :active rules get the same swap (inline paint can't see hover states). Dark modes only.
    function sheets(){
      for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules; } catch { continue; } walk(rules); }
      function walk(rules){ for (const r of rules) { if (r.cssRules && !r.selectorText) { walk(r.cssRules); continue; }
        if (!r.selectorText || !/:(hover|focus|active)/.test(r.selectorText) || r.__btpDone) continue; r.__btpDone = true;
        const st = r.style, bg = parse(st.backgroundColor), d = darkBg(bg);
        const fg = !bg || d ? lightFg(parse(st.color)) : null;
        if (d || fg) { sheetBackups.push([st, st.backgroundColor, st.getPropertyPriority("background-color"), st.color, st.getPropertyPriority("color")]);
          if (d) st.setProperty("background-color", d, "important"); if (fg) st.setProperty("color", fg, "important"); } } }
    }
    function unsheets(){ for (const [st, bg, bp, c, cp] of sheetBackups.splice(0)) { st.setProperty("background-color", bg, bp); st.setProperty("color", c, cp); }
      for (const sh of document.styleSheets) { try { for (const r of sh.cssRules) delete r.__btpDone; } catch {} } }

    let obs = null, queue = new Set(), raf = 0;
    function flush(){ raf = 0; if (!MODE) { queue.clear(); return; }
      const roots = [...queue].filter((el) => el.isConnected && ![...queue].some((o) => o !== el && o.contains(el))); queue.clear();
      for (const el of roots) { const st = stateOf(el); if (st !== null) paint(el, st); }
      obs && obs.takeRecords();                    // our own inline writes are not changes to react to
    }
    function watch(){
      obs = new MutationObserver((ms) => { if (!MODE) return;
        for (const m of ms) { if (m.type === "childList") { for (const n of m.addedNodes) if (n.nodeType === 1) queue.add(n); }
          else if (m.target.nodeType === 1) queue.add(m.target); }
        if (queue.size && !raf) raf = requestAnimationFrame(flush); });
      obs.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "aria-pressed", "aria-selected", "aria-expanded", "open", "hidden", "disabled"] });
    }
    // pseudo-elements can't be read or painted inline: the few we draw get their colors here
    const pseudo = document.createElement("style"); pseudo.id = "btpThemePseudo";
    const PSEUDO_SURF = [".tk-main::before", ".tk-main::after"];
    function apply(name){
      const next = name === "sky" ? "sky" : PAL[name] ? name : null;
      if (MODE) { for (const el of [...touched]) clear(el); unsheets(); }
      MODE = next; P = PAL[next] || null;
      document.documentElement.style.colorScheme = P ? "dark" : "";
      pseudo.textContent = P ? `${PSEUDO_SURF.join(",")}{background:${css(P.surf)}!important}input::placeholder,textarea::placeholder{color:${css(P.mute)}!important;opacity:1}` : "";
      if (!pseudo.isConnected) (document.head || document.documentElement).appendChild(pseudo);
      if (!MODE) return;
      paint(document.documentElement, MODE !== "sky"); if (P) sheets(); obs && obs.takeRecords();
      if (!obs) { watch();   // stylesheets that finish loading later change colors without a DOM change: look again then
        const again = () => { if (MODE) { paint(document.documentElement, MODE !== "sky"); obs.takeRecords(); } };
        document.addEventListener("DOMContentLoaded", again); addEventListener("load", again); }
    }
    window.btpThemeEngine = { apply, _t: { darkBg, lightFg, skyBg, skyFg, skyBorder, setP: (n) => { MODE = n; P = PAL[n] || null; } } };
  })();

  // Default = no engine at all (the page's own colors); Light = the "sky" look; Dark = only the light parts go dark.
  const themeApply = (t) => {
    if (t === "default") delete document.documentElement.dataset.btpTheme; else document.documentElement.dataset.btpTheme = t;
    window.btpThemeEngine.apply(t === "light" ? "sky" : t === "dark" ? "dark" : null); };
  themeApply(themeGet());
  window.btpTheme = { list: THEMES, get: themeGet, set: (t) => { try { localStorage.setItem("btp_look", t); } catch {} themeApply(t); } };

  // School touches (Dec 6 2026, owner: "very subtle… an 'oh look it's Tech oriented' for little things"; replaced the same
  // day's whole-site recolor, which turned every navy panel maroon). Students and school staff whose school has colors in
  // /schools/colors.json (scripts/build-school-colors.mjs: the school's own brand page where we checked it, else its
  // Wikipedia infobox) get three small things on every Appearance: a thin stripe in the school's two colors under the top
  // bar, the current tab's underline in the school's color, and a small school chip in the top bar on wide screens.
  // Everything else keeps the Beat the Pile look. Never on business accounts or /business/ pages.
  // Off: account menu → "<School> touches" (localStorage btp_school_touch = "off"). Key = btp_school_id (US, IPEDS) or,
  // for schools outside the US, "w:" + the normalized name (btp_school_name, from orbit_count).
  const SCH = (() => {
    const NAVY = [6, 10, 44], W = [255, 255, 255];
    const rgb = (h) => { const n = parseInt(String(h).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const con = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const mix = (c, t) => c.map((v) => Math.round(v + (W[0] - v) * t));
    const up = (c, min) => { for (let t = 0; t <= 1; t += 0.04) { const x = mix(c, t); if (con(x, NAVY) >= min) return x; } return W; };   // lighten toward white until it shows on navy
    const colorful = (c) => { const mx = Math.max(...c), mn = Math.min(...c); return mx > 50 && (mx - mn) / mx > 0.25; };
    const out = (c) => c && `rgb(${c.join(",")})`;
    // a = the stripe's main part, b = its short end (both must show on the navy bar), u = underline (3:1 on navy, colorful
    // only, else our lime stays), t = phone tab text (4.5:1, else lime stays)
    function touch(main, second){
      const m = rgb(main), s2 = rgb(second || main), seen = (c) => con(c, NAVY) >= 1.6;
      const a = seen(m) ? m : seen(s2) ? s2 : up(m, 1.6);
      const other = a === m ? s2 : m, b = seen(other) && con(a, other) > 1.25 ? other : a;
      const pool = [s2, m].filter(colorful);
      const u = pool.find((c) => con(c, NAVY) >= 3) || (pool[0] ? up(pool[0], 3) : null);
      const t = u && con(u, NAVY) >= 4.5 ? u : null;
      return { a: out(a), b: out(b), u: out(u), t: out(t) };
    }
    const norm = (n) => String(n || "").toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
    const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
    const key = () => { if (get("btp_role") === "employer" || location.pathname.startsWith("/business/")) return null;
      const id = get("btp_school_id"); if (/^[0-9]{5,7}$/.test(id || "")) return id;
      const n = get("btp_school_name"); return n ? "w:" + norm(n) : null; };
    let now = null, busy = null;
    function load(k){ if (busy === k) return; busy = k;
      fetch("/schools/colors.json").then((r) => r.ok ? r.json() : null).then((j) => { if (!j) return;
        try { localStorage.setItem("btp_school_c", JSON.stringify({ k, c: j[k] || null, at: Date.now() })); } catch {} paint(); }).catch(() => {}); }
    function paint(){
      const root = document.documentElement, k = key(); let c = null;
      let x = null; try { x = JSON.parse(get("btp_school_c") || "null"); } catch {}
      if (x && x.k === k) { c = x.c; if (Date.now() - (x.at || 0) > 7 * 864e5) load(k); } else if (k) load(k);   // re-read weekly
      now = c ? { name: c[0], ...touch(c[1], c[2]) } : null;
      const on = !!now && get("btp_school_touch") !== "off";
      root.classList.toggle("btp-sch", on);
      if (now) { root.style.setProperty("--sch-a", now.a); root.style.setProperty("--sch-b", now.b);
        if (now.u) root.style.setProperty("--sch-u", now.u); else root.style.removeProperty("--sch-u");
        if (now.t) root.style.setProperty("--sch-t", now.t); else root.style.removeProperty("--sch-t"); }
      const chip = document.getElementById("btpSchip");
      if (chip) { chip.hidden = !on; if (now) { chip.title = `Your school: ${now.name}`; chip.querySelector("span").textContent = now.name; } }
      const row = document.getElementById("btpSchRow");
      if (row) { row.hidden = !now; if (now) { row.querySelector("b").textContent = `${now.name} touches`; row.querySelector("input").checked = on; } }
    }
    return { touch, norm, paint, now: () => now, set: (on) => { try { localStorage.setItem("btp_school_touch", on ? "on" : "off"); } catch {} paint(); } };
  })();
  window.btpSchool = SCH;
  SCH.paint();
  // Company colors (Dec 9 2026, Maddox: "similarly to how students can have their school colors, I want companies to have
  // their colors… subtle, just as subtle as the student side"). Business accounts only: the same thin two-color stripe under
  // the top bar, the sidebar's current-page marker in the company's color (3:1 on navy, else our lime), a small company chip
  // in the bar on wide screens. Colors come from business/biz.js (the colors they picked on their page, else read off their
  // logo) as localStorage btp_bizcol; Beat the Pile's own page keeps our colors. Off: account menu → "<Company> colors".
  const CO = (() => {
    const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
    let now = null;
    function paint(){
      const root = document.documentElement; let x = null;
      try { x = JSON.parse(get("btp_bizcol") || "null"); } catch {}
      const okc = (v) => /^#[0-9a-f]{6}$/i.test(String(v || ""));
      now = get("btp_role") === "employer" && x && Array.isArray(x.c) && okc(x.c[0]) ? { name: String(x.n || "Company"), ...SCH.touch(x.c[0], okc(x.c[1]) ? x.c[1] : x.c[0]) } : null;
      const on = !!now && get("btp_co_touch") !== "off";
      root.classList.toggle("btp-co", on);
      if (now) { root.style.setProperty("--co-a", now.a); root.style.setProperty("--co-b", now.b);
        if (now.u) root.style.setProperty("--co-u", now.u); else root.style.removeProperty("--co-u"); }
      const chip = document.getElementById("btpCochip");
      if (chip) { chip.hidden = !on; if (now) { chip.title = now.name; chip.querySelector("span").textContent = now.name; } }
      const row = document.getElementById("btpCoRow");
      if (row) { row.hidden = !now; if (now) { row.querySelector("b").textContent = `${now.name} colors`; row.querySelector("input").checked = on; } }
    }
    return { paint, now: () => now, set: (on) => { try { localStorage.setItem("btp_co_touch", on ? "on" : "off"); } catch {} paint(); } };
  })();
  window.btpBizColors = CO;
  CO.paint();
  // Nov 17: AI calls carry the sign-in when there is one, so signed-in students get their own AI pool (api/generate.js)
  if (!window.__btpGenFetch) { window.__btpGenFetch = true; const F = window.fetch.bind(window);
    window.fetch = async (u, o = {}) => {
      if (typeof u === "string" && u.split("?")[0] === "/api/generate" && window.Clerk?.session) {
        try { const t = await window.Clerk.session.getToken(); if (t) { const h = new Headers(o.headers || {}); if (!h.has("Authorization")) h.set("Authorization", "Bearer " + t); o = { ...o, headers: h }; } } catch {}
      }
      return F(u, o);
    }; }
  // Nov 17: every page gets the app tags (Add to Home Screen / installed app), not just the few that had them
  { const H = document.head, has = (sel) => H.querySelector(sel), add = (tag, attrs) => { const e = document.createElement(tag); Object.assign(e, attrs); H.appendChild(e); };
    if (!has('link[rel="manifest"]')) add("link", { rel: "manifest", href: "/manifest.webmanifest" });
    if (!has('link[rel="apple-touch-icon"]')) add("link", { rel: "apple-touch-icon", href: "/icons/icon-180.png?v=4" });
    if (!has('meta[name="theme-color"]')) { const m = document.createElement("meta"); m.name = "theme-color"; m.content = "#060A2C"; H.appendChild(m); }
    if (!has('meta[name="apple-mobile-web-app-capable"]')) { const m = document.createElement("meta"); m.name = "apple-mobile-web-app-capable"; m.content = "yes"; H.appendChild(m); }
    if (!has('meta[name="apple-mobile-web-app-title"]')) { const m = document.createElement("meta"); m.name = "apple-mobile-web-app-title"; m.content = "Beat the Pile"; H.appendChild(m); } }
  // Line icons (24×24, stroke = currentColor) so they follow the link color and never look like emoji.
  const ICON = {
    more: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',   // Dec 3: the bottom-right More tab
    home: '<path d="M3.5 10.5 12 4l8.5 6.5"/><path d="M5.5 9v11h13V9"/><path d="M10 20v-5.5h4V20"/>',
    jobs: '<path d="M4 15.5 12 19.5l8-4"/><path d="M4 12 12 16l8-4"/><path d="M12 3.5v8"/><path d="m8.5 7 3.5-3.5L15.5 7"/>',   // Nov 10: our own mark — a pile with one rising off the top (not LinkedIn's briefcase)
    fair: '<path d="M4 9.5 5.5 4h13L20 9.5"/><path d="M4 9.5c0 1.4 1.1 2.5 2.5 2.5S9 10.9 9 9.5c0 1.4 1.1 2.5 2.5 2.5h1c1.4 0 2.5-1.1 2.5-2.5 0 1.4 1.1 2.5 2.5 2.5S20 10.9 20 9.5"/><path d="M5.5 12v8h13v-8"/><path d="M10 20v-4.5h4V20"/>',
    galaxy: '<circle cx="12" cy="12" r="2.2"/><ellipse cx="12" cy="12" rx="9.5" ry="4.2" transform="rotate(-28 12 12)"/><circle cx="19" cy="6.5" r="1.2"/><circle cx="5" cy="17.5" r="1"/>',   // Dec 9: Your recruiting galaxy (business)
    orbit: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.3 2.4 3.5 5.2 3.5 8.5s-1.2 6.1-3.5 8.5c-2.3-2.4-3.5-5.2-3.5-8.5S9.7 5.9 12 3.5z"/>',
    season: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M21 20H3"/>',
    tracker: '<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 9.5h17"/><path d="M9.5 9.5V20"/><path d="m5.6 6.9.9.9 1.6-1.6"/><path d="M12 14.5h6"/><path d="M12 17.5h4"/>',   // Nov 12: Tracker — a sheet with a ticked box
    profile: '<circle cx="12" cy="8.5" r="3.75"/><path d="M4.5 20c.9-3.6 3.9-5.75 7.5-5.75s6.6 2.15 7.5 5.75"/>',
    bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2H4.5z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    msg: '<path d="M20.5 12a8.5 8.5 0 0 1-12.6 7.4L3.5 20.5l1.1-4.3A8.5 8.5 0 1 1 20.5 12z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01"/>',
    scan: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8"/><path d="M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8"/><path d="M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16"/><path d="M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M4 12h16"/>',   // Nov 30: scan a student QR
    pkg: '<path d="M20.5 13.5 13.5 20.5a1.5 1.5 0 0 1-2.1 0L3.5 12.6V3.5h9.1l7.9 7.9a1.5 1.5 0 0 1 0 2.1z"/><circle cx="8" cy="8" r="1.4"/>',
    leads: '<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><path d="M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM14 19h2M19 14v2"/>',
    card: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9 4.5v-1h6v1"/><path d="m8.5 10 1.2 1.2 2.3-2.3"/><path d="M13.5 10.5h2.5"/><path d="m8.5 15.5 1.2 1.2 2.3-2.3"/><path d="M13.5 16h2.5"/>',   // Dec 6: the booth scorecard editor
    talent: '<circle cx="9" cy="8.5" r="3.25"/><path d="M3 19.5c.6-3.1 3-5 6-5s5.4 1.9 6 5"/><circle cx="17" cy="9.5" r="2.5"/><path d="M16 14.6c2.6-.3 4.6 1.3 5 4.9"/>',
    business: '<path d="M4 20.5V6.5L12 3.5v17"/><path d="M12 9.5h8v11"/><path d="M3 20.5h18"/><path d="M7.5 8.5h1M7.5 12h1M7.5 15.5h1M15.5 13h1M15.5 16.5h1"/>',
    home: '<path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>',
    // Nov 21 (owner): every page gets its own icon, no repeats
    intern: '<rect x="3.5" y="7.5" width="17" height="12" rx="2"/><path d="M9 7.5V5.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5.5v2"/><path d="M3.5 12.5h17"/>',
    radar: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12 18 6"/><circle cx="12" cy="12" r=".8"/>',
    grad: '<path d="M2.5 9 12 4.5 21.5 9 12 13.5z"/><path d="M6.5 11v4.5c1.5 1.5 3.4 2.2 5.5 2.2s4-.7 5.5-2.2V11"/><path d="M21.5 9v5"/>',
    clubs: '<path d="M5 21V3.5"/><path d="M5 4h11l-2 3.5 2 3.5H5"/>',
    picks: '<path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"/>',
    owners: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 14v7M14 17.5h7"/>',
    quiz: '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><path d="M12 17h.01"/>',
    mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0"/><path d="M12 18v3"/>',
    doc: '<path d="M14 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3.5V8h4.5"/><path d="M8.5 12.5h7M8.5 16h5"/>',
    check: '<path d="M14 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3.5V8h4.5"/><path d="m9 14 2 2 4-4"/>',
    community: '<path d="M14.5 13.5h-6l-4 3v-11A1.5 1.5 0 0 1 6 4h8.5A1.5 1.5 0 0 1 16 5.5v6.5a1.5 1.5 0 0 1-1.5 1.5z"/><path d="M16 8h2A1.5 1.5 0 0 1 19.5 9.5v10l-3-2.5H11a1.5 1.5 0 0 1-1.5-1.5"/>',
    play: '<circle cx="12" cy="12" r="8.5"/><path d="M10 8.5v7l5.5-3.5z"/>',
    about: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><path d="M12 7.6v.1"/>',
    pay: '<circle cx="12" cy="12" r="8.5"/><path d="M14.8 9.2c-.5-.9-1.5-1.4-2.8-1.4-1.6 0-2.7.8-2.7 2s1 1.7 2.7 2.1c1.8.4 2.9 1 2.9 2.3s-1.2 2.1-2.9 2.1c-1.4 0-2.5-.6-3-1.6"/><path d="M12 6v1.8M12 16.3V18"/>',
    pulse: '<path d="M3.5 12h4l2-5 4 10 2-5h5"/>',
    help: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="m6 6 3.5 3.5M14.5 14.5 18 18M18 6l-3.5 3.5M9.5 14.5 6 18"/>',
    swipe: '<rect x="7" y="4" width="10" height="15" rx="2"/><path d="M4 7v11a2 2 0 0 0 2 2h8"/><path d="M10.5 11.5l1.5 1.5 3-3"/>',
    game: '<rect x="3.5" y="7" width="17" height="10" rx="3"/><path d="M8 10.5v3M6.5 12h3"/><path d="M15.5 11h.01M17.5 13h.01"/>',
    vibe: '<path d="M12 3.5l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L4.8 8.8l5-.7z"/>',
    wrapped: '<rect x="6.5" y="3.5" width="11" height="17" rx="2"/><path d="M9.5 6.5h5"/><path d="M9 15l2-3 2 2 2-4"/>',
    tools: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  };
  const TOOL_ICON = { "/internship/": "intern", "/grad/": "grad", "/companies/": "business", "/radar/": "radar", "/clubs/": "clubs", "/picks/": "picks", "/owners/": "owners", "/#quiz": "quiz", "/#interview": "mic", "/interview/": "mic", "/#resumebuilder": "doc", "/#score": "check", "/#wall": "community", "/demo/": "play", "/about/": "about", "/pay/": "pay", "/pulse/": "pulse", "/help/": "help", "/jobs/?mode=swipe": "swipe", "/play/": "game", "/vibe/": "vibe", "/wrapped/": "wrapped" };
  const svg = (k) => `<svg class="btpic" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;
  // Account type (chosen once after sign-in on /start/ or in the welcome sheet below): "student" | "employer" | null
  let ROLE = null; try { ROLE = localStorage.getItem("btp_role"); } catch {}
  // Nov 16: invite links (?ref=<handle>) — remember who sent this visitor so sign-up can credit them
  try { const r = new URLSearchParams(location.search).get("ref"); if (r && /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(r)) localStorage.setItem("btp_ref", r); } catch {}
  // Nov 8: employers get their own site — no student pages in their bar, and student-only pages (and the /business/ sales page)
  // send them to their home, /business/home/.
  const BIZ = ROLE === "employer";
  if (BIZ) {
    const p0 = location.pathname.replace(/index\.html$/, "");
    if (["/", "/jobs/", "/jobs", "/season/", "/season", "/fair/", "/fair", "/radar/", "/radar", "/demo/", "/demo", "/u/", "/u", "/business/", "/business", "/internship/", "/internship", "/tracker/", "/tracker"].includes(p0)) { location.replace("/business/home/"); return; }
  }
  const MAIN = BIZ
    ? [["/business/home/", "Home", "home"], ["/business/talent/", "Talent", "talent"], ["/business/messages/", "Messages", "msg"], ["/orbit/", "Orbit", "orbit"], ["/business/fairs/", "Career Fairs", "fair"], ["/business/leads/", "Leads", "leads"], ["/business/scorecard/", "Scorecard", "card"], ["/business/packages/", "Packages", "pkg"]]
    : [["/", "Home", "home"], ["/jobs/", "Jobs", "jobs"], ["/fair/", "Career Fair", "fair"], ["/orbit/", "Orbit", "orbit"], ["/season/", "My Season", "season"], ["/tracker/", "Tracker", "tracker"]];
  // Dec 7 (Maddox: "its own thing, like an official employer page"): the employer pages get a sidebar in groups (left on
  // computers, right on iPads, see sideCss below). MAIN = the phone tab-bar picks; the extra rows (x) show only in the sidebar.
  const SIDE = BIZ ? [["/business/home/", "Home", "home"],
    ["Recruit"], ["/business/talent/", "Talent", "talent"], ["/business/messages/", "Messages", "msg"], ["/orbit/", "Orbit", "orbit"], ["/business/galaxy/", "Galaxy", "galaxy", 1], ["/business/schools/", "Compare schools", "clubs", 1],
    ["Career fairs"], ["/business/fairs/", "Career Fairs", "fair"], ["/business/scan/", "Scan students", "scan", 1], ["/business/leads/", "Leads", "leads"], ["/business/scorecard/", "Scorecard", "card"], ["/business/results/", "Results", "pulse", 1],
    ["Company"], ["/business/company/", "Company page", "business", 1], ["/business/packages/", "Packages", "pkg"]] : null;
  // Your profile (or company page), switching between student and business, language and sign-out all live in the
  // menu behind your picture on the right — like Instagram's "switch to professional account".
  // Nov 29 (owner): 19 tools → 8. Merged: Resume = builder + check (tabs), Pay & trends = pay + pulse (tabs), Companies has an
  // Opening Radar tab, Match quiz links Work Vibe. Moved: Swipe → Jobs, My Internship + Season Wrapped → My Season, Community →
  // Orbit, Help + Try it → footer and this account menu. Pay Guess is off the menus (owner: later).
  const TOOLS = BIZ ? [] : [
    ["/#resumebuilder", "Resume", "Build one, check it against a job, tailor it"],
    ["/interview/", "Interview practice", "Record an answer, watch it back, get graded"],
    ["/#quiz", "Match quiz", "Real openings matched to your major"],
    ["/companies/", "Companies", "Look up companies and when they open internships"],
    ["/pay/", "Pay & trends", "What jobs really pay and what opened this week"],
    ["/grad/", "Grad school paths", "Pre-med, PA, law, PhD: jobs, hours and timeline"],
    ["/clubs/", "Clubs & teams", "Which clubs fit your major and lead to internships"],
    ["/picks/", "Outreach opportunities", "Events and opportunities sent to your major"],
    ["/about/", "About us", "Who we are and why we built this"],
  ];
  const path = location.pathname.replace(/index\.html$/, "");
  const cur = (h) => h === path || h.slice(0, -1) === path;
  // Dec 7 (business redesign): the employer chrome. Navy top bar + a navy sidebar of grouped pages.
  // Dec 9 pm (Maddox): where the sidebar sits depends on the device: computer (mouse/trackpad) = LEFT, iPad / any touch
  // screen wider than a phone = RIGHT (right thumb), phone (≤640px) = the bottom tab bar. Wide = full sidebar with group
  // headings; narrower (iPad portrait, small laptop window) = a slim rail, icon over a short label, so pages keep their width.
  const sideCss = (mq, side, w) => {
    const o = side === "left" ? "right" : "left";
    const bar = side === "left" ? "3px" : "-3px";
    return `@media ${mq}{
  html.btp-biz body.btp-has-nav{padding-${side}:${w}px}
  html.btp-biz .btpnav{margin-${side}:-${w}px}
  html.btp-biz .btpnav .in{padding-left:24px}
  html.btp-biz .btpnav .logo{margin-right:20px}
  html.btp-biz .btpnav .links{position:fixed;top:61px;${side}:0;bottom:0;width:${w}px;margin:0;flex-direction:column;align-items:stretch;gap:1px;
    overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;z-index:49;scrollbar-width:thin;scrollbar-color:#2A3756 transparent;border-${o}:1px solid #16223A;background:#060A2C}
  html.btp-biz .btpnav .links .x{display:flex}
  html.btp-biz .btpnav .links>a{color:#C9D2E3;border:0;border-radius:6px;white-space:normal;min-width:0}
  html.btp-biz .btpnav .links>a .btpic{color:#8D9AB3}
  html.btp-biz .btpnav .links>a:hover{background:#16223A;color:#fff}
  html.btp-biz .btpnav .links>a:hover .btpic{color:#C9D2E3}
  html.btp-biz .btpnav .links>a[aria-current=page]{background:#16223A;color:#fff;font-weight:600;box-shadow:inset ${bar} 0 0 var(--co-mark,#B0F701)}
  html.btp-biz .btpnav .links>a[aria-current=page] .btpic{color:#B0F701}
  html.btp-biz .btpnav .links :focus-visible{outline:2px solid #B0F701;outline-offset:-2px}
  html.btp-biz .btpnav .btpbw .btpbadge{background:#B0F701;color:#060A2C;box-shadow:0 0 0 2px #060A2C}
  html.btp-biz .btpnav .right{margin-left:auto}
  html.btp-biz .btpfoot{border-top-color:#E3E7EE}
  ${side === "right" ? `html.btp-biz .iqfb-btn{right:${w + 14}px}` : ""}}`;
  };
  // full sidebar: group headings, icon beside the name, the orbit drawing at the bottom
  const fullCss = (mq) => `@media ${mq}{
  html.btp-biz .btpnav .links{padding:14px 12px 150px;
    background:#060A2C url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='232' height='170' viewBox='0 0 232 170'%3E%3Cg fill='none' stroke='%23B0F701'%3E%3Cellipse cx='150' cy='120' rx='46' ry='18' transform='rotate(-20 150 120)' stroke-opacity='.35'/%3E%3Cellipse cx='150' cy='120' rx='86' ry='34' transform='rotate(-20 150 120)' stroke-opacity='.2'/%3E%3Cellipse cx='150' cy='120' rx='128' ry='52' transform='rotate(-20 150 120)' stroke-opacity='.1'/%3E%3C/g%3E%3Ccircle cx='150' cy='120' r='7' fill='%23B0F701'/%3E%3Ccircle cx='108' cy='126' r='3' fill='%23FFFFFF' fill-opacity='.8'/%3E%3Ccircle cx='222' cy='86' r='2.5' fill='%23B0F701' fill-opacity='.8'/%3E%3Ccircle cx='70' cy='160' r='2' fill='%23FFFFFF' fill-opacity='.4'/%3E%3C/svg%3E") no-repeat right bottom}
  html.btp-biz .btpnav .grp{display:block;font:600 12px/1 "Geist",sans-serif;color:#8D9AB3;padding:20px 12px 8px}
  html.btp-biz .btpnav .links>a{flex-direction:row;justify-content:flex-start;gap:11px;padding:9px 12px;font-size:14px;font-weight:500;line-height:1.25}
  html.btp-biz .btpnav .links>a .btpic{width:19px;height:19px}
  html.btp-biz .btpnav .btpbw .btpbadge{left:11px}}`;
  // slim rail: no headings, icon over a short label (two lines at most)
  const railCss = (mq) => `@media ${mq}{
  html.btp-biz .btpnav .links{padding:10px 6px 24px}
  html.btp-biz .btpnav .grp{display:none}
  html.btp-biz .btpnav .links>a{flex-direction:column;justify-content:center;align-items:center;gap:4px;padding:9px 4px;font-size:11.5px;font-weight:500;line-height:1.2;text-align:center}
  html.btp-biz .btpnav .links>a .btpic{width:21px;height:21px}}`;
  const PC = "(pointer:fine)", TOUCH = "(pointer:coarse)";
  const BIZCSS = `
html.btp-biz .btpnav .in{max-width:none;min-height:60px}
html.btp-biz .btpnav .logo img{height:34px}
html.btp-biz .btpnav .btpbiz{background:transparent;color:#B0F701;border:1px solid #B0F701;border-radius:6px;padding:3px 8px;font-size:11.5px}
html.btp-biz .btpnav .q{max-width:440px}
html.btp-biz .btpnav .grp{display:none}
html.btp-biz .btpnav .links .x{display:none}
html.btp-biz .btpnav .btpbadge{background:#B0F701;color:#060A2C}
html.btp-biz .btpnav details.acct.btphiring::after{background:#B0F701;color:#060A2C;border-color:#060A2C}
html.btp-biz .btpfoot .cols > div:first-child{display:none}
${sideCss(`(min-width:641px) and ${PC}`, "left", 92)}
${railCss(`(min-width:641px) and (max-width:1100px) and ${PC}`)}
${sideCss(`(min-width:1101px) and ${PC}`, "left", 232)}
${fullCss(`(min-width:1101px) and ${PC}`)}
@media (min-width:1101px) and (pointer:fine){
  html.btp-biz .btpnav .in{padding-left:20px}
  html.btp-biz .btpnav .logo{width:196px;margin-right:16px}}
${sideCss(`(min-width:641px) and ${TOUCH}`, "right", 92)}
${railCss(`(min-width:641px) and (max-width:999px) and ${TOUCH}`)}
${sideCss(`(min-width:1000px) and ${TOUCH}`, "right", 220)}
${fullCss(`(min-width:1000px) and ${TOUCH}`)}
@media (max-width:640px){
  html.btp-biz .btpnav .logo img{height:32px}
  html.btp-biz .btptab{background:#fff;border-top:1px solid #E3E7EE}
  html.btp-biz .btptab>a,html.btp-biz .btptab>details>summary{color:#46526A}
  html.btp-biz .btptab>a[aria-current="page"],html.btp-biz .btptab>details[open]>summary{color:#4A7000;font-weight:600}
  html.btp-biz .btptab .btpbadge{background:#4A7000;color:#fff}}`;
  const css = `
.btpsub{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 14px}
.btpsub a{font:600 14px/1 "Geist",sans-serif;padding:9px 16px;border-radius:999px;text-decoration:none;color:#060A2C;background:#fff;border:1.5px solid #DCE2EC}
.btpsub a[aria-current=page]{background:#060A2C;color:#fff;border-color:#060A2C}
header .btpsub a{background:transparent;color:#E8EDF5;border-color:#33415E}
header .btpsub a[aria-current=page]{background:#B0F701;color:#060A2C;border-color:#B0F701}
.btpnav{--n-bg:#060A2C;--n-fg:#E8EDF5;--n-dim:#AEB9CC;--n-line:#1A2640;--n-acc:#B0F701;
  background:var(--n-bg);color:var(--n-fg);font:500 14px/1.2 "Geist",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;position:sticky;top:0;z-index:50;border-bottom:1px solid var(--n-line)}
.btpnav .in{max-width:1440px;margin:0 auto;display:flex;align-items:center;gap:6px;min-height:60px;
  padding:0 max(16px,env(safe-area-inset-right,0px)) 0 max(16px,env(safe-area-inset-left,0px))}
.btpnav .logo{display:flex;align-items:center;gap:8px;color:#fff;font-weight:650;text-decoration:none;margin-right:14px;white-space:nowrap;letter-spacing:-.01em}
.btpnav .logo img{display:block;height:38px;width:auto}
.btpnav .btpbiz{font:600 12px/1 "Geist",sans-serif;color:#060A2C;background:#B0F701;border-radius:999px;padding:4px 9px;margin-left:2px}
.btpnav .mark{width:26px;height:26px;border-radius:7px;background:var(--n-acc);display:grid;place-items:center;color:#060A2C;font:700 11px "Geist",sans-serif;letter-spacing:-.02em}
.btpnav .q{flex:1 1 220px;max-width:380px;display:flex;align-items:center;gap:8px;height:38px;padding:0 12px;border-radius:8px;background:#16223A;border:1px solid #263452;margin-right:10px}
.btpnav .q input{flex:1;min-width:0;background:transparent;border:0;color:var(--n-fg);font:inherit;font-size:14px;outline:0}
.btpnav .q input::placeholder{color:#8D9AB3}
.btpnav .q:focus-within{border-color:var(--n-acc)}
.btpnav .q{position:relative}
.btpnav .qs{position:absolute;left:0;right:0;top:calc(100% + 6px);background:#fff;color:#060A2C;border:1px solid #DCE2EC;border-radius:10px;box-shadow:none;padding:6px;z-index:60}
.btpnav .qs a{display:flex;gap:10px;align-items:center;padding:9px 10px;border-radius:8px;color:#060A2C;text-decoration:none;font-size:14px}
.btpnav .qs a:hover,.btpnav .qs a[aria-selected=true]{background:#F2FADF}
.btpnav .qs small{color:#55627A;font-size:12px;margin-left:auto}
.btpnav .q kbd{font:500 11px "Geist",sans-serif;color:#8D9AB3;border:1px solid #263452;border-radius:4px;padding:1px 6px}
.btpnav .links{display:flex;align-items:center;gap:2px;flex:0 1 auto;margin-left:auto;min-width:0;overflow-x:auto;scrollbar-width:none}
.btpnav .links::-webkit-scrollbar{display:none}
.btpnav .links a,.btpnav summary{color:var(--n-dim);text-decoration:none;font-size:13px;padding:8px 12px;border-radius:6px;white-space:nowrap;cursor:pointer}
.btpnav .links>a,.btpnav .links>details>summary{display:flex;flex-direction:column;align-items:center;gap:3px;padding:6px 12px 5px;font-size:12px;line-height:1;min-width:64px;border-bottom:2px solid transparent;border-radius:6px 6px 0 0}
.btpnav .links .btpic{display:block;flex-shrink:0}
.btpnav .btpbw{position:relative;display:block}
.btpnav .btpbadge{font:700 10.5px/16px "Geist",sans-serif;font-style:normal;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:#B0F701;color:#060A2C;
  text-align:center;font-variant-numeric:tabular-nums;box-shadow:0 0 0 2px #060A2C;box-sizing:border-box}
.btpnav .btpbw .btpbadge{position:absolute;top:-5px;left:13px}
.btpnav .mob summary .btpbadge,.btpnav .menu .btpbadge{display:inline-block;margin-left:6px;vertical-align:1px}
.btpnav .btpbadge[hidden]{display:none!important}
.btpnav .links>a[aria-current=page]{background:transparent;border-bottom-color:var(--n-acc)}
.btpnav .links a:hover,.btpnav summary:hover{color:#fff}
.btpnav .links a[aria-current=page]{color:#fff;background:#16223A}
.btpnav details{position:relative}
.btpnav summary{list-style:none;display:flex;align-items:center;gap:4px}
.btpnav .links>details>summary .lbl{display:flex;align-items:center;padding-right:3px}
.btpnav summary::-webkit-details-marker{display:none}
.btpnav .mob summary::after,.btpnav .links summary .lbl::after{content:"";width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg) translateY(-2px);margin-left:4px}
.btpnav .menu{position:fixed;margin-top:8px;min-width:280px;background:#fff;color:#060A2C;border:1px solid #DCE2EC;border-radius:10px;box-shadow:none;padding:6px;z-index:60}
.btpnav .menu a{display:block;padding:10px 12px;border-radius:8px;color:#060A2C;text-decoration:none;transition:background .12s}
.btpnav .menu a:hover,.btpnav .menu a:focus-visible{background:#F1F4F9;color:#060A2C;box-shadow:inset 3px 0 0 #4A7000}
.btpnav .menu a:hover small{color:#55627A}
.btpnav .menu b{display:block;font-weight:600;font-size:14px}
.btpnav .menu small{display:block;color:#5B6675;font-size:12.5px;margin-top:2px;font-weight:400}
.btpnav .right{display:flex;align-items:center;gap:8px;flex-shrink:0;margin-left:6px}
.btpnav .me{width:32px;height:32px;border-radius:50%;background:#4A7000;color:#fff;display:grid;place-items:center;font:600 12px "Geist",sans-serif;text-decoration:none;overflow:hidden;flex-shrink:0;border:2px solid #1A2640}
.btpnav .me[hidden]{display:none}.btpnav .me img{width:100%;height:100%;object-fit:cover}
.btpnav .me:hover,.btpnav .me[aria-current=page]{border-color:var(--n-acc)}
.btpnav #acct{display:none!important}
.btpnav details.acct summary.me{list-style:none;cursor:pointer;padding:0;border-radius:50%;min-width:0}
.btpnav details.acct summary.me::-webkit-details-marker{display:none}
.btpnav .me.cur,.btpnav details.acct[open] summary.me{border-color:var(--n-acc)}
.btpnav details.acct{position:relative}
.btpnav details.acct.btphiring summary.me{border-color:#B0F701}
.btpnav details.acct.btphiring::after{content:"Hiring";position:absolute;left:50%;bottom:-9px;transform:translateX(-50%);font:700 9px/1.3 "Geist",sans-serif;color:#060A2C;background:#B0F701;border:2px solid #060A2C;border-radius:999px;padding:0 5px;pointer-events:none;white-space:nowrap}
.btpnav .btpsignin{font:600 13px "Geist",sans-serif;background:var(--n-acc);color:#060A2C;border-radius:999px;padding:8px 16px;text-decoration:none;white-space:nowrap}
.btpnav .btpsignin[hidden],.btpnav details.acct[hidden],.btpnav details.bell[hidden]{display:none}
/* Dec 4 (owner: "messages and notifications get lost on Orbit"): one bell next to your picture on every page = orbit requests + messages */
.btpnav details.bell summary{width:36px;height:36px;border-radius:50%;justify-content:center;cursor:pointer;color:var(--n-dim)}
.btpnav details.bell summary:hover,.btpnav details.bell[open] summary{color:#fff;background:#16223A}
.btpnav details.bell .btpic{width:22px;height:22px}
.btpnav .bellmenu{width:360px;max-width:calc(100vw - 16px);max-height:calc(100vh - 90px);overflow-y:auto;overscroll-behavior:contain;padding:0}
.btpnav .bellhd{display:flex;align-items:center;justify-content:space-between;padding:12px 14px 8px;border-bottom:1px solid #EEF1F6}
.btpnav .bellhd b{font-size:15px}.btpnav .bellhd a{padding:0;font-size:13.5px;font-weight:600;color:#4A7000}.btpnav .bellhd a:hover{background:none;box-shadow:none;text-decoration:underline}
.btpnav .bellsec{padding:10px 14px 2px;font-size:12px;font-weight:600;color:#5E6A80}
.btpnav .bellmenu a.bi{display:flex;gap:10px;align-items:center;padding:10px 14px;border-radius:0}
.btpnav .bi .me{width:38px;height:38px;font-size:13px;border:0;flex:none}
.btpnav .bi .t{flex:1;min-width:0}.btpnav .bi .t b{font-size:14px;overflow-wrap:anywhere}.btpnav .bi .t small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.btpnav .bi.unread .t b::after{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:#4A7000;margin-left:6px;vertical-align:1px}
.btpnav .bi .go{flex:none;font:600 12.5px "Geist",sans-serif;color:#4A7000;border:1px solid #4A7000;border-radius:999px;padding:4px 10px}
.btpnav .bellnone{margin:0;padding:16px 14px;color:#55627A;font-size:14px}
.btpnav .bellfoot{display:block;text-align:center;border-top:1px solid #EEF1F6;padding:11px;font-weight:600;color:#4A7000!important}
.btpnav .acctmenu{min-width:280px;max-width:calc(100vw - 16px);max-height:calc(100vh - 80px);overflow-y:auto;overscroll-behavior:contain}
.btpnav .mobmore{display:none}
.btpnav .acchead{display:flex;gap:10px;align-items:center;padding:10px 10px 12px}
.btpnav .acchead b{display:block;font-size:15px;overflow-wrap:break-word}.btpnav .acchead small{display:block;color:#5B6675;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.btpnav .me.big{width:44px;height:44px;font-size:15px;border:0}
.btpnav .acctmenu a.pri{display:block;text-align:center;border:1px solid #4A7000;color:#4A7000;border-radius:999px;font-weight:600;margin:0 8px 6px;padding:7px 12px}
.btpnav .acctmenu a.pri:hover{background:#F2FADF}
.btpnav .langs{padding:8px 10px}.btpnav .langs b{font-size:13px}
/* School touches (SCH above): a thin two-color stripe under the bar, the current tab's underline, a chip on wide screens */
/* Company colors (CO above, business accounts): the same stripe, the sidebar / tab marker, a chip */
html.btp-co .btpnav::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:3px;pointer-events:none;background:linear-gradient(90deg,var(--co-a) 0 72%,var(--co-b) 72% 100%)}
html.btp-co .btpnav .links>a[aria-current=page]{border-bottom-color:var(--co-u,var(--n-acc))}
html.btp-co.btp-biz{--co-mark:var(--co-u,#B0F701)}   /* the sidebar marker keeps its side (left on computers, right on iPads), only its color changes */
html.btp-co.btp-biz .btpnav .links>a[aria-current=page] .btpic{color:var(--co-u,#B0F701)}
.btpnav .btpcochip{display:none}
@media (min-width:1280px){html.btp-co .btpnav .btpcochip:not([hidden]){display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:210px;margin-right:6px;font:500 12px/1.2 "Geist",sans-serif;color:var(--n-dim)}
  .btpnav .btpcochip>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .btpnav .btpcochip>i{flex:none;width:10px;height:10px;border-radius:50%;background:linear-gradient(90deg,var(--co-a) 50%,var(--co-b) 50%)}}
html.btp-sch .btpnav::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:3px;pointer-events:none;background:linear-gradient(90deg,var(--sch-a) 0 72%,var(--sch-b) 72% 100%)}
html.btp-sch .btpnav .links>a[aria-current=page]{border-bottom-color:var(--sch-u,var(--n-acc))}
html.btp-sch .btptab>a[aria-current="page"]{color:var(--sch-t,#B0F701)}
.btpnav .btpschip{display:none}
@media (min-width:1280px){html.btp-sch .btpnav .btpschip:not([hidden]){display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:190px;margin-right:6px;font:500 12px/1.2 "Geist",sans-serif;color:var(--n-dim)}
  .btpnav .btpschip>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .btpnav .btpschip>i{flex:none;width:10px;height:10px;border-radius:50%;background:linear-gradient(90deg,var(--sch-a) 50%,var(--sch-b) 50%)}}
.btpnav .schrow{cursor:pointer}.btpnav .schrow input{width:18px;height:18px;accent-color:#4A7000;cursor:pointer}
.btpnav .langs{display:flex;align-items:center;justify-content:space-between;gap:10px}.btpnav .langsel{font:500 13px "Geist",sans-serif;border:1px solid #DCE2EC;background:#fff;color:#060A2C;border-radius:8px;padding:5px 8px;cursor:pointer}
.btpnav .acctmenu a.acctrow{display:flex;align-items:center;gap:10px;padding:8px 10px}
.btpnav .acctrow .me.sm{width:34px;height:34px;font-size:12px;border:0}
.btpnav .acctrow.on .me.sm{outline:2px solid #4A7000;outline-offset:2px}
.btpnav .acctrow .me.plus{background:#EEF1F6;color:#060A2C;font-size:18px;font-weight:500}
.btpnav .acctrow .t{flex:1;min-width:0}.btpnav .acctrow .t b{display:block;overflow-wrap:break-word}
.btpnav .acctrow .ck{flex-shrink:0}
.btpnav .accthd{display:block;padding:6px 10px 2px;font-size:12px;color:#5E6A80}
.btpnav .langrow{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.btpnav .langrow button{font:500 12.5px "Geist",sans-serif;border:1px solid #DCE2EC;background:#fff;color:#060A2C;border-radius:999px;padding:4px 10px;cursor:pointer}
.btpnav .langrow button[aria-pressed=true]{background:#060A2C;color:#fff;border-color:#060A2C}
.btpnav #acct span,.btpnav #acct .who{max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--n-dim)}
.btpnav #acct button{font:inherit;font-size:13px;font-weight:600;border-radius:7px;padding:6px 12px;cursor:pointer;background:transparent;color:#fff;border:1px solid rgba(255,255,255,.18)}
.btpnav #acct .signin,.btpnav #acct #si{background:var(--n-acc);color:#060A2C;border-color:var(--n-acc);border-radius:999px;padding:7px 16px}
.btpnav a:focus-visible,.btpnav summary:focus-visible,.btpnav button:focus-visible{outline:2px solid var(--n-acc);outline-offset:2px}
.btpskip{position:absolute;left:-999px;top:0;background:#fff;color:#060A2C;padding:8px 12px;z-index:100;font-weight:600}
.btpskip:focus{left:0}
body.btp-has-nav header .top,body.btp-has-nav header .topbar{display:none}
.btpnav .mob{display:none}
@media (max-width:900px){.btpnav .q{display:none}}
/* Dec 6 (owner: "everything must fit perfectly on iPads"): between phone and desktop every tab fits without scrolling */
@media (min-width:641px) and (max-width:1100px){.btpnav .links>a,.btpnav .links>details>summary{padding:6px 7px 5px;min-width:0;font-size:11.5px}.btpnav .in{gap:4px}}
@media (min-width:641px) and (max-width:860px){.btpnav .btpbiz{font-size:11px;padding:2px 7px}}
@media (max-width:640px){.btpnav .logo img{height:34px;width:auto}.btpnav .logo{margin-right:6px}
  .btpnav #acct span,.btpnav #acct .who{display:none}
  .btpnav .links{display:none}.btpnav .mob{display:block;margin-left:auto}.btpnav .mob summary{color:#fff;border:1px solid rgba(255,255,255,.18);padding:7px 10px}
  .btpnav .mob .menu{left:8px!important;right:8px;min-width:0}}
/* Nov 16: phones get a LinkedIn-style bottom tab bar; the top bar keeps only the logo and your picture */
.btptab{display:none}
@media (max-width:640px){
  .btpnav .mob{display:none}.btpnav .right{margin-left:auto}
  /* Dec 3 (owner): on phones the top-right corner is your photo (account menu); "More" (every other page + Edit bar) is the bottom-right tab */
  .btpnav #btpMe{width:34px;height:34px}
  .btpnav details.acct.btphiring::after{display:none}
  .btpnav .acctmenu{position:fixed!important;left:8px!important;right:8px!important;top:58px!important;width:auto!important;max-width:none!important;max-height:calc(100vh - 150px);max-height:calc(100dvh - 58px - 92px);overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
  /* Nov 21 (owner): the menu scrolls on its own; the page behind it stays put while it's open */
  html.btp-menu-open,html.btp-menu-open body{overflow:hidden!important;overscroll-behavior:none}
  html.btp-menu-open .iqfb-btn{display:none!important}
  /* Nov 21 (owner): condensed pages = a 2-column grid of icon + name */
  .btpnav .mobmore .more .grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:2px}
  .btpnav .mobmore .more .grid a{display:flex!important;align-items:center;gap:8px;padding:9px 10px;font-size:14px;line-height:1.2}
  .btpnav .mobmore .more .grid a:last-child:nth-child(odd){grid-column:1/-1;justify-content:center;text-align:center}
  .btpnav .mobmore .more .grid a .btpic{width:19px;height:19px;flex:none;color:#4A7000}
  .btpnav .mobmore .more .grid b{font-weight:500}
  .btpnav .mobmore .more{display:block}.btpnav .mobmore .more a{display:block;padding:11px 12px;border-radius:8px;color:#060A2C;text-decoration:none}
  .btpnav .mobmore .more b{font-weight:600}.btpnav .mobmore .sep{height:1px;background:#E3E7ED;margin:6px 4px}
  .btpnav .mobmore button{font:inherit;background:none;border:0;color:#060A2C;cursor:pointer;text-align:left}
  .btpnav .mobmore .edit{display:block;width:100%;padding:11px 12px;font-weight:600;color:#4A7000}
  .btpnav .mobmore .edhd{padding:10px 12px 6px}.btpnav .mobmore .edhd b{display:block}.btpnav .mobmore .edhd small{color:#55627A;font-size:12px}
  .btpnav .mobmore .pin{display:flex;align-items:center;gap:10px;width:100%;padding:10px 12px;border-radius:8px}
  .btpnav .mobmore .pin[aria-pressed="true"]{background:#F2FADF;font-weight:600}
  .btpnav .mobmore .edrow{display:flex;gap:8px;padding:6px 8px}
  .btpnav .mobmore .eddone{background:#4A7000!important;color:#fff!important;border-radius:999px!important;padding:8px 18px!important;font-weight:600}
  .btpnav .mobmore .edreset{border:1px solid #C9D2E3!important;border-radius:999px!important;padding:8px 14px!important}
  .btpnav .mobmore:not(:empty)::after{content:"";display:block;height:1px;background:#E3E7ED;margin:6px 4px}

  body.btp-has-nav{padding-bottom:calc(66px + max(8px, calc(env(safe-area-inset-bottom,0px) - 12px)))}
  .btptab{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:75;background:#060A2C;border-top:1px solid #1A2640;
    padding:0 env(safe-area-inset-right,0px) max(8px, calc(env(safe-area-inset-bottom,0px) - 12px)) env(safe-area-inset-left,0px);font:500 11px/1.1 "Geist",-apple-system,sans-serif}
  .btptab>a,.btptab>details>summary{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;height:58px;color:#AEB9CC;text-decoration:none;list-style:none;cursor:pointer;-webkit-tap-highlight-color:transparent}
  .btptab>details{flex:1;display:flex}.btptab>details>summary{font:inherit;font-weight:500;border:0;background:none;padding:0;margin:0}.btptab>details>summary::-webkit-details-marker{display:none}
  .btptab>a[aria-current="page"],.btptab>details[open]>summary{color:#B0F701}
  .btptab .btpic{width:23px;height:23px}
  .btptab .meic{display:flex;align-items:center;justify-content:center;width:25px;height:25px;border-radius:50%;overflow:hidden;background:#1A2640;color:#fff;font:600 10.5px "Geist",sans-serif;box-sizing:border-box;border:1.5px solid transparent}
  .btptab .meic img{width:100%;height:100%;object-fit:cover}
  .btptab .metab[aria-current="page"] .meic{border-color:#B0F701}
  .btptab .btpbw{position:relative;display:block;height:23px}.btptab .btpbw .btpbadge{position:absolute;top:-5px;left:13px}
  .btptab .btpbadge{font:700 10.5px/16px "Geist",sans-serif;font-style:normal;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:#B0F701;color:#060A2C;text-align:center}
  .btptab .btpbadge[hidden]{display:none!important}
  .btptab .more{position:fixed;left:8px;right:8px;bottom:calc(66px + max(8px, calc(env(safe-area-inset-bottom,0px) - 12px)));max-height:65vh;overflow:auto;background:#fff;color:#060A2C;border:1px solid #DCE2EC;border-radius:10px;padding:6px;font-size:14px}
  .btptab .more{display:block!important;flex-direction:column}.btptab .more a{display:block!important;width:auto!important;padding:11px 12px;border-radius:8px;color:#060A2C;text-decoration:none}.btptab .more a:active{background:#EEF1F6}
  .btptab .more b{display:block;font-weight:600}.btptab .more small{display:block;color:#55627A;font-size:12px;margin-top:2px}
  .btptab .more .sep{height:1px;background:#E3E7ED;margin:6px 4px}
  .btptab .more button{font:inherit;background:none;border:0;color:#060A2C;cursor:pointer;text-align:left}
  .btptab .more .edit{display:block;width:100%;padding:11px 12px;font-weight:600;color:#4A7000}
  .btptab .more .edhd{padding:10px 12px 6px}.btptab .more .edhd b{display:block}.btptab .more .edhd small{color:#55627A;font-size:12px}
  .btptab .more .pin{display:flex;align-items:center;gap:10px;width:100%;padding:10px 12px;border-radius:8px}
  .btptab .more .pin[aria-pressed="true"]{background:#F2FADF;font-weight:600}
  .btptab .more .grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:2px}
  .btptab .more .grid a{display:flex!important;align-items:center;gap:8px;padding:10px;font-size:14px;line-height:1.2}
  .btptab .more .grid a:last-child:nth-child(odd){grid-column:1/-1;justify-content:center;text-align:center}
  .btptab .more .grid a .btpic{width:19px;height:19px;flex:none;color:#4A7000}
  .btptab .more .grid b{font-weight:500}
  .btptab .more .edrow{display:flex;gap:8px;padding:6px 8px}
  .btptab .more .eddone{background:#4A7000!important;color:#fff!important;border-radius:999px!important;padding:8px 18px!important;font-weight:600}
  .btptab .more .edreset{border:1px solid #C9D2E3!important;border-radius:999px!important;padding:8px 14px!important}
  .btptab .more{max-height:calc(100dvh - 66px - 80px);overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
  .btptab .moretab .btpbw{position:relative;display:block;height:23px}
  .btptab .more .edrow{display:flex;gap:8px;padding:6px 8px}
  .btptab .more .eddone{background:#4A7000!important;color:#fff!important;border-radius:999px!important;padding:8px 18px!important;font-weight:600}
  .btptab .more .edreset{border:1px solid #C9D2E3!important;border-radius:999px!important;padding:8px 14px!important}
  .iqfb-btn{bottom:calc(72px + max(8px, calc(env(safe-area-inset-bottom,0px) - 12px)))!important}.iqp{bottom:calc(120px + max(8px, calc(env(safe-area-inset-bottom,0px) - 12px)))!important}
  .btpcookie{bottom:calc(72px + max(8px, calc(env(safe-area-inset-bottom,0px) - 12px)))!important}
  .toast,.totop{bottom:calc(74px + max(8px, calc(env(safe-area-inset-bottom,0px) - 12px)))!important}.sheet{z-index:80!important}}
.btpnav .menu .sep{height:1px;background:#E3E7ED;margin:6px 4px}
/* Nov 21 (owner): desktop Tools = a 2-column grid that fits the screen and scrolls on its own */
.btpnav .toolsmenu{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:2px;width:min(620px,calc(100vw - 16px));max-height:calc(100vh - 90px);overflow-y:auto;overscroll-behavior:contain}
.btpnav .toolsmenu a{display:flex!important;align-items:flex-start;gap:10px;padding:9px 10px}
.btpnav .toolsmenu a:last-child:nth-child(odd){grid-column:1/-1;justify-content:center;text-align:center}
.btpnav .toolsmenu a .btpic{width:19px;height:19px;flex:none;color:#4A7000;margin-top:1px}
.btpnav .toolsmenu a,.btpnav .toolsmenu a>span{min-width:0}
.btpnav .toolsmenu small{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
@media print{.btpnav{display:none}}
/* Nov 13 mobile pass: iPhone zooms the page into any field under 16px; Clerk's sign-in boxes were 30px tall and grey */
@media (max-width:768px){input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=color]),select,textarea{font-size:16px!important}
.btpfoot nav a,.btpfoot nav button{display:inline-flex;align-items:center;min-height:44px;padding:0 6px}}
.cl-formButtonPrimary{background:#4A7000!important;min-height:48px!important;font-size:16px!important;border-radius:999px!important;box-shadow:none!important}
.cl-formButtonPrimary:hover{background:#3B5A00!important}
.cl-socialButtonsBlockButton,.cl-formFieldInput{min-height:48px!important;font-size:16px!important}
.cl-footerActionLink,.cl-formFieldAction{color:#4A7000!important}
:focus-visible{outline:2px solid #4A7000;outline-offset:2px}.btpnav :focus-visible{outline-color:#B0F701}
/* Dec 1 (owner): a page must never slide sideways on a phone. clip (never hidden: hidden breaks the sticky top bar) */
html,body{overflow-x:clip}`;
  const st = document.createElement("style"); st.textContent = css + (BIZ ? BIZCSS : ""); document.head.appendChild(st);
  if (BIZ) document.documentElement.classList.add("btp-biz");
  // Site language (English / Español): /i18n.js translates the page when Spanish is picked.
  // Nov 12: cookie choice + legal footer (Privacy · Terms · Cookies · Refunds · Accessibility) on every page
  if (!document.querySelector('script[src="/consent.js"]')) { const c = document.createElement("script"); c.src = "/consent.js"; document.head.appendChild(c); }
  if (!document.querySelector('script[src="/i18n.js"]')) { const i = document.createElement("script"); i.src = "/i18n.js"; document.head.appendChild(i); }
  // Nov 30: Apply links to company job boards carry ?utm_source=beatthepile, so employers see us in their own source reports
  // Dec 9: any [data-invite-co] button opens the "Invite a company" dialog (/invite-co.js, loaded on first tap only)
  document.addEventListener("click", (e) => { const b = e.target.closest && e.target.closest("[data-invite-co]"); if (!b || window.btpInviteCo) return; e.preventDefault();
    const k = document.createElement("script"); k.src = "/invite-co.js"; k.onload = () => window.btpInviteCo && window.btpInviteCo.open({ company: b.dataset.inviteCo || "", id: b.dataset.inviteId || "" }); document.head.appendChild(k); });
  if (!document.querySelector('script[src="/lib/srctag.js"]')) { const g = document.createElement("script"); g.src = "/lib/srctag.js"; document.head.appendChild(g); }
  // Dec 2: every list box on every page (type-ahead lists, pick-several chips, searchable long dropdowns) = /pick.js
  if (!document.querySelector('script[src="/pick.js"]') && !window.btpPick) { const k = document.createElement("script"); k.src = "/pick.js"; document.head.appendChild(k); }
  const LANGS = [["en", "English"], ["es", "Español"], ["fr", "Français"], ["de", "Deutsch"], ["nl", "Nederlands"]];
  let LANG = "en"; try { const l = localStorage.getItem("btp_lang"); if (LANGS.some(([k]) => k === l)) LANG = l; } catch {}
  if (!document.querySelector('link[href*="geist.css"]')) {
    const f = document.createElement("link"); f.rel = "stylesheet";
    f.href = "/fonts/geist.css"; document.head.appendChild(f);
  }
  const nav = document.createElement("nav"); nav.className = "btpnav"; nav.setAttribute("aria-label", "Main");
  nav.innerHTML = `<a class="btpskip" href="#main">Skip to content</a><div class="in">
    <a class="logo" href="${BIZ ? "/business/home/" : "/"}" aria-label="Beat the Pile ${BIZ ? "Business home" : "home"}"><picture><source media="(max-width:640px)" srcset="/brand/mark-white.png"><img src="/brand/logo-white.png" alt="Beat the Pile" width="95" height="38"></picture>${BIZ ? '<span class="btpbiz">Business</span>' : ""}</a>
    ${BIZ ? `<form class="q" role="search" action="/business/talent/"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8D9AB3" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input name="q" aria-label="Search students" placeholder="Search students by skill, major or school"><kbd>/</kbd></form>`
      : `<form class="q" role="search" action="/jobs/"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8D9AB3" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input name="q" aria-label="Search jobs, companies or people" placeholder="Search jobs, companies or people" autocomplete="off"><input type="hidden" name="state" value="all"><kbd>/</kbd><div class="qs" role="listbox" hidden></div></form>`}
    <div class="links">${(SIDE || MAIN).map(([h, t, k, x]) => !t ? `<span class="grp">${h}</span>` : `<a href="${h}"${cur(h) ? ' aria-current="page"' : ""}${x ? ' class="x"' : ""}>${k === "orbit" ? `<span class="btpbw">${svg(k)}<i class="btpbadge" data-noi18n hidden></i></span>` : svg(k)}<span>${t}</span></a>`).join("")}
      ${TOOLS.length ? `<details><summary>${svg("tools")}<span class="lbl">Tools</span></summary><div class="menu toolsmenu" role="menu">${TOOLS.map(([h, t, d]) => `<a role="menuitem" href="${h}">${svg(TOOL_ICON[h] || "tools")}<span><b>${t}</b><small>${d}</small></span></a>`).join("")}</div></details>` : ""}</div>
    <details class="mob"><summary>Menu<i class="btpbadge" data-noi18n hidden></i></summary><div class="menu" role="menu">${MAIN.map(([h, t, k]) => `<a role="menuitem" href="${h}"><b>${t}</b>${k === "orbit" ? '<i class="btpbadge" data-noi18n hidden></i>' : ""}</a>`).join("")}${TOOLS.length ? `<div class="sep"></div>${TOOLS.map(([h, t]) => `<a role="menuitem" href="${h}"><b>${t}</b></a>`).join("")}` : ""}</div></details>
    <div class="right" id="btpRight">
      ${BIZ ? '<span class="btpcochip" id="btpCochip" hidden><i aria-hidden="true"></i><span data-noi18n></span></span>' : '<span class="btpschip" id="btpSchip" hidden><i aria-hidden="true"></i><span data-noi18n></span></span>'}
      <a class="btpsignin" id="btpSignIn" href="/start/?next=${encodeURIComponent(location.pathname + location.search)}" hidden>Sign in</a>
      <details class="bell" id="btpBell" hidden><summary id="btpBellBtn" aria-label="Notifications"><span class="btpbw">${svg("bell")}<i class="btpbadge" data-noi18n hidden></i></span></summary>
        <div class="menu bellmenu" role="menu"><div class="bellhd"><b>Notifications</b></div><div id="btpBellBody"><p class="bellnone">Loading…</p></div></div></details>
      <details class="acct" id="btpAcct" hidden><summary class="me" id="btpMe" aria-label="Your account menu"></summary>
        <div class="menu acctmenu" role="menu">
          <div class="mobmore" id="btpMoreTop"></div>
          <div class="acchead"><span class="me big" id="btpMe2" aria-hidden="true"></span><div style="min-width:0"><b id="btpAName" data-noi18n></b><small id="btpAEmail" data-noi18n></small></div></div>
          <a role="menuitem" class="pri" href="${BIZ ? "/business/company/" : "/u/"}">${BIZ ? (bizKind() === "recruiter" ? "View your profile" : "View company page") : "View profile"}</a>
          ${(() => { try { return localStorage.getItem("btp_owner") === "1"; } catch { return false; } })() ? `<a role="menuitem" class="pri" href="/owners/">Owner control center</a>` : ""}
          ${BIZ ? "" : `<a role="menuitem" href="/u/#settings">Settings and privacy</a>`}
          <a role="menuitem" href="/help/">Help center</a>${BIZ ? "" : `<a role="menuitem" href="/demo/">Try the demo</a>`}
          <div class="sep"></div>
          <div id="btpAccts"></div>
          <div class="sep"></div>
          <div class="langs"><label for="btpLangSel"><b>Language</b></label><select id="btpLangSel" class="langsel" data-noi18n>${LANGS.map(([k, n]) => `<option value="${k}"${k === LANG ? " selected" : ""}>${n}</option>`).join("")}</select></div>
          <div class="langs"><label for="btpThemeSel"><b>Appearance</b></label><select id="btpThemeSel" class="langsel">${THEMES.map(([k, n]) => `<option value="${k}"${k === themeGet() ? " selected" : ""}>${n}</option>`).join("")}</select></div>
          ${BIZ ? `<label class="langs schrow" id="btpCoRow" hidden><b>Company colors</b><input type="checkbox" id="btpCoTog"></label>` : `<label class="langs schrow" id="btpSchRow" hidden><b>School touches</b><input type="checkbox" id="btpSchTog"></label>`}
          <div class="sep"></div>
          <a role="menuitem" href="#" data-btp-signout>Sign out</a>
        </div></details></div></div>`;
  // Top-bar search (students): jobs by default; a small menu offers "People" too (→ Orbit's Find people). "@name" = people.
  (() => {
    const f = nav.querySelector("form.q[action='/jobs/']"); if (!f) return;
    const i = f.querySelector("input[name=q]"), box = f.querySelector(".qs"); let sel = 0;
    const esc2 = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const opts = (v) => [["/jobs/?state=all&q=" + encodeURIComponent(v), "Jobs and internships", v], ["/orbit/?q=" + encodeURIComponent(v.replace(/^@/, "")), "People", v], ["/companies/?q=" + encodeURIComponent(v), "Companies", v]];   // Nov 15: + Companies (follow any company)
    const paint = () => { const v = i.value.trim(); if (!v) { box.hidden = true; return; }
      if (v.startsWith("@")) sel = 1;
      box.innerHTML = opts(v).map(([h, t, q], k) => `<a role="option" href="${h}" aria-selected="${k === sel}"><span>${t}</span><small data-noi18n>“${esc2(q.slice(0, 40))}”</small></a>`).join(""); box.hidden = false; };
    i.addEventListener("input", () => { sel = 0; paint(); });
    i.addEventListener("focus", paint);
    i.addEventListener("keydown", (e) => { if (box.hidden) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sel = (sel + (e.key === "ArrowDown" ? 1 : 2)) % 3; paint(); }
      else if (e.key === "Escape") box.hidden = true; });
    f.addEventListener("submit", (e) => { const v = i.value.trim(); if (!v) return; e.preventDefault(); location.href = opts(v)[sel][0]; });
    document.addEventListener("click", (e) => { if (!f.contains(e.target)) box.hidden = true; });
  })();
  addEventListener("keydown", (e) => { const t = e.target.tagName; if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(t) && !e.target.isContentEditable) { const i = nav.querySelector(".q input"); if (i && i.offsetParent) { e.preventDefault(); i.focus(); } } });
  // your photo/initials (saved by the profile page or the homepage after sign-in) → links to your profile
  // signed in (or this browser was) → your picture; signed out → "Sign in" (goes to /start/: email first, then student or business)
  let ACCT = { user: undefined };
  window.btpNavMe = () => {
    const box = nav.querySelector("#btpAcct"), si = nav.querySelector("#btpSignIn"); if (!box) return;
    let me = null; try { me = JSON.parse(localStorage.getItem("btp_me") || "null"); } catch {}
    const u = ACCT.user, signedIn = u ? true : u === null ? false : !!me;
    nav.classList.toggle("signedin", signedIn); box.hidden = !signedIn; { const bl = nav.querySelector("#btpBell"); if (bl) bl.hidden = !signedIn; } si.hidden = signedIn || (u === undefined && seenSignIn()) || path.startsWith("/start");   // already on the sign-in page
    if (!signedIn) { window.__btpMeTab = { signedIn: false, pic: "" }; window.btpPaintMeTab && window.btpPaintMeTab(); return; }
    const email = u?.primaryEmailAddress?.emailAddress || "";
    const name = [u?.firstName, u?.lastName].filter(Boolean).join(" ") || (me && me.n) || email.split("@")[0] || "Your account";
    const ini = (me && me.i) || name.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "Me";
    const pic = me && me.photo && /^data:image\/(jpeg|png|webp);base64,/.test(me.photo) ? `<img alt="" src="${me.photo.replace(/"/g, "")}">` : String(ini).replace(/[^A-Z0-9]/gi, "").slice(0, 2) || "Me";
    nav.querySelector("#btpMe").innerHTML = pic; nav.querySelector("#btpMe2").innerHTML = pic;
    let hiring = false; try { hiring = BIZ && localStorage.getItem("btp_hiring") === "1"; } catch {}
    box.classList.toggle("btphiring", hiring); nav.querySelector("#btpMe").title = hiring ? "Your account · Hiring" : "Your account";
    nav.querySelector("#btpAName").textContent = name; nav.querySelector("#btpAEmail").textContent = email;
    // Nov 18 pm (owner): Instagram-style accounts under ONE email. Everyone has a personal account; a business account
    // is added from here (company setup) and then both show as rows: tap the other one to switch (= unsafeMetadata.role).
    // Known business: current role is employer, Clerk unsafeMetadata.biz {n}, or this device's btp_bizname.
    const C = window.Clerk, esc = (t) => String(t || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const md = (u && u.unsafeMetadata) || {};
    let bizName = (md.biz && md.biz.n) || ""; try { bizName = bizName || localStorage.getItem("btp_bizname") || ""; } catch {}
    const hasBiz = BIZ || !!bizName || (md.biz && md.biz.on);
    const ini2 = (t) => String(t || "?").replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
    const row = (kind, title, sub, on, av) => `<a role="menuitemradio" aria-checked="${on}" href="#" class="acctrow${on ? " on" : ""}" ${on ? "" : `data-btp-to="${kind}"`}><span class="me sm" aria-hidden="true">${av}</span><span class="t"><b data-noi18n>${esc(title)}</b><small>${sub}</small></span>${on ? '<svg class="ck" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#4A7000" stroke-width="2.4" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>' : ""}</a>`;
    // Nov 18 pm (owner): the business row (and your picture while on the business side) = the company's own logo.
    let bizLogo = ""; try { bizLogo = localStorage.getItem("btp_bizlogo") || ""; } catch {}
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(bizLogo)) bizLogo = "";
    const bizAv = bizLogo ? `<img alt="" src="${bizLogo}">` : esc(ini2(bizName || "Business"));
    if (BIZ && bizLogo) { nav.querySelector("#btpMe").innerHTML = bizAv; nav.querySelector("#btpMe2").innerHTML = bizAv; }
    if (hasBiz && u && !bizLogo && !ACCT.bizAsked) { ACCT.bizAsked = true;   // another device / never opened a business page here: ask once
      (async () => { try { const t = await C.session.getToken(); const r = await fetch("/api/me", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + t }, body: JSON.stringify({ action: "biz_get" }) });
        const j = r.ok ? await r.json() : null, p = (j && j.profile) || {};
        if (p.company && p.kind !== "recruiter") { localStorage.setItem("btp_bizname", String(p.company).slice(0, 80)); if (/^data:image\/(jpeg|png|webp);base64,/.test(p.logo || "")) localStorage.setItem("btp_bizlogo", p.logo); window.btpNavMe(); } } catch {} })(); }
    const sess = (C && C.client && (C.client.signedInSessions || C.client.activeSessions)) || [];
    const others = sess.filter((x) => x && x.user && x.id !== (C.session && C.session.id));
    nav.querySelector("#btpAccts").innerHTML = `<small class="accthd">Your accounts</small>` +
      row("student", name, "Personal", !BIZ, pic) +
      (hasBiz ? row("employer", bizName || "Business account", "Business", BIZ, bizAv) : "") +
      others.map((x) => { const e = x.user.primaryEmailAddress?.emailAddress || "", n = [x.user.firstName, x.user.lastName].filter(Boolean).join(" ") || e.split("@")[0];
        return `<a role="menuitem" href="#" class="acctrow" data-btp-sess="${esc(x.id)}" data-biz="${((x.user.unsafeMetadata || {}).role === "employer") ? 1 : 0}"><span class="me sm" aria-hidden="true">${esc(ini2(n))}</span><span class="t"><b data-noi18n>${esc(n)}</b><small data-noi18n>${esc(e)}</small></span></a>`; }).join("") +
      (hasBiz ? "" : `<a role="menuitem" href="#" class="acctrow add" data-btp-addbiz><span class="me sm plus" aria-hidden="true">+</span><span class="t"><b>Add account</b><small>A business account on this same email</small></span></a>`);
    if (path.startsWith("/u/") || path.startsWith("/business/company/")) nav.querySelector("#btpMe").classList.add("cur");
    window.__btpMeTab = { signedIn: true, pic: nav.querySelector("#btpMe").innerHTML }; window.btpPaintMeTab && window.btpPaintMeTab();
  };
  // Nov 19 (owner screenshot): iPhone Safari. After the keyboard closes (search submitted, box blurred) Safari can leave
  // the sticky top bar and the fixed bottom tab bar drawn where they were while the keyboard was up, so the bar floats in
  // the middle of the page with a blank strip above. A 1px scroll nudge once the keyboard is gone makes Safari redraw them.
  (() => {
    const nudge = () => requestAnimationFrame(() => { const y = scrollY; scrollTo(scrollX, y + 1); scrollTo(scrollX, y); });
    const typing = (el) => el && el.matches && el.matches("input,textarea,select,[contenteditable]");
    document.addEventListener("focusout", (e) => { if (!typing(e.target)) return;
      setTimeout(() => { if (!typing(document.activeElement)) nudge(); }, 120);
      setTimeout(() => { if (!typing(document.activeElement)) nudge(); }, 450); });
    const vv = window.visualViewport; if (!vv) return;
    let open = false;
    vv.addEventListener("resize", () => { const now = vv.height < innerHeight * 0.85; if (open && !now) setTimeout(nudge, 60); open = now; });
  })();
  const seenSignIn = () => { try { return !!(localStorage.getItem("btp_me") || localStorage.getItem("btp_role")); } catch { return false; } };
  window.btpNavMe();
  const later = () => {     // the rest of the page exists now
    const main = document.querySelector("main"); if (main && !main.id) main.id = "main";
    const acct = document.getElementById("acct"); if (acct && !nav.contains(acct)) nav.querySelector("#btpRight").appendChild(acct);
  };
  // Nov 16: phone bottom bar = 4 pinned pages + More (everything else). Students and employers pick their own 4
  // ("Edit bar" in More → tap to pin/unpin); saved on this device in localStorage btp_tabs[_biz]. Desktop is unchanged.
  const SHORT = { "Career Fairs": "Fairs", "Career Fair": "Fair", "My Season": "Season", "My Internship": "Internship", "Opening Radar": "Radar", "Match quiz": "Quiz", "Interview practice": "Interview", "Resume builder": "Resume", "Pay & trends": "Pay", "Resume check": "Resume check", "Community": "Community", "Try it": "Demo", "My profile": "Profile", "Company": "Company" };
  // Nov 21 (owner): your profile is the far-right tab (Instagram-style, your photo), so it's no longer a pick; 3 pins + More + you
  const PICKS = [...MAIN, ...(BIZ ? [["/business/scan/", "Scan", "scan"]] : []), ...TOOLS.map(([h, t]) => [h, t, TOOL_ICON[h] || "tools"])];   // Nov 30: recruiters can pin Scan
  const MAXP = 4;
  const TKEY = BIZ ? "btp_tabs_biz" : "btp_tabs";
  const DEF = BIZ ? ["/business/home/", "/business/scan/", "/business/leads/", "/business/fairs/"] : ["/", "/jobs/", "/orbit/", "/fair/"];   // Dec 6 (Maddox): students start with Home · Jobs · Orbit · Fair · More (Tracker moves to More); a saved choice (btp_tabs) still wins
  const readPins = () => { try { const v = JSON.parse(localStorage.getItem(TKEY) || "null"); const ok = Array.isArray(v) ? v.filter((h) => PICKS.some(([x]) => x === h)).slice(0, MAXP) : []; return ok.length ? ok : DEF; } catch { return DEF; } };
  let PINS = readPins(), editing = false;
  const tab = document.createElement("nav"); tab.className = "btptab"; tab.setAttribute("aria-label", "Main (phone)");
  const pinIcon = (on) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="${on ? "#4A7000" : "none"}" stroke="${on ? "#4A7000" : "#8090A8"}" stroke-width="1.8" aria-hidden="true"><path d="M12 17v5"/><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z"/></svg>`;
  const drawTab = () => {
    const pinned = PINS.map((h) => PICKS.find(([x]) => x === h)).filter(Boolean);
    const rest = PICKS.filter(([h]) => !PINS.includes(h));
    // Nov 21 (owner): bottom = the 4 pins + your profile; "More" (every other page, Edit bar, your accounts) is the top-right menu
    // Dec 3 (owner): bottom = the 4 pins + More (every other page + Edit bar, opens upward); your photo is the top-right corner
    const wasOpen = tab.querySelector(".moretab")?.open;
    const orbitHidden = !pinned.some(([, , k]) => k === "orbit" || k === "talent");   // the Orbit badge rides on More when Orbit isn't pinned
    const sheet = editing
        ? `<div class="edhd"><b>Pick up to 4 for your bar</b><small>${PINS.length} of 4 pinned · More stays on the right</small></div>${PICKS.map(([h, t]) => `<button type="button" class="pin" data-pin="${h}" aria-pressed="${PINS.includes(h)}">${pinIcon(PINS.includes(h))}<span>${t}</span></button>`).join("")}<div class="sep"></div><div class="edrow"><button type="button" class="eddone" data-tabedit="done">Done</button><button type="button" class="edreset" data-tabedit="reset">Reset</button></div>`
        : `<div class="grid">${rest.map(([h, t, k]) => `<a role="menuitem" href="${h}">${svg(k || "tools")}<b>${t}</b></a>`).join("")}</div><div class="sep"></div><button type="button" class="edit" data-tabedit="edit">Edit bar</button>`;
    tab.innerHTML = pinned.map(([h, t, k]) => `<a href="${h}"${cur(h) ? ' aria-current="page"' : ""}>${k === "orbit" || k === "talent" ? `<span class="btpbw">${svg(k)}<i class="btpbadge" data-noi18n hidden></i></span>` : svg(k)}<span>${SHORT[t] || t}</span></a>`).join("")
      + `<details class="moretab"${wasOpen ? " open" : ""}><summary aria-label="More pages">${orbitHidden ? `<span class="btpbw">${svg("more")}<i class="btpbadge" data-noi18n hidden></i></span>` : svg("more")}<span>More</span></summary><div class="more" role="menu">${sheet}</div></details>`;
    const mt = tab.querySelector(".moretab");
    mt.addEventListener("toggle", () => { document.documentElement.classList.toggle("btp-menu-open", mt.open); });
    mt.querySelectorAll(".more a").forEach((a) => a.addEventListener("click", () => { mt.open = false; }));
    try { window.btpBadgeRepaint && window.btpBadgeRepaint(); } catch {}
  };
  function meTab(){
    const m = window.__btpMeTab || { pic: "", signedIn: false };
    const href = !m.signedIn ? "/start/" : BIZ ? "/business/company/" : "/u/";
    const label = !m.signedIn ? "Sign in" : BIZ ? "Company" : "Profile";
    const on = m.signedIn && (path.startsWith("/u") || path.startsWith("/business/company"));
    return `<a class="metab" href="${href}"${on ? ' aria-current="page"' : ""}>${m.pic ? `<span class="meic">${m.pic}</span>` : svg(BIZ ? "business" : "profile")}<span>${label}</span></a>`;
  }
  window.btpPaintMeTab = () => {};   // Dec 3: the photo lives in the top bar now (btpNavMe paints it)
  const savePins = () => { try { localStorage.setItem(TKEY, JSON.stringify(PINS)); } catch {} };
  const onPins = (e) => {
    const p = e.target.closest("[data-pin]"), ed = e.target.closest("[data-tabedit]");
    if (p) { e.preventDefault(); e.stopPropagation(); const h = p.dataset.pin; PINS = PINS.includes(h) ? PINS.filter((x) => x !== h) : PINS.length < MAXP ? [...PINS, h] : [...PINS.slice(1), h]; if (!PINS.length) PINS = [h]; savePins(); drawTab(); return; }
    if (ed) { e.preventDefault(); e.stopPropagation(); const a = ed.dataset.tabedit; if (a === "edit") editing = true; else if (a === "done") editing = false; else { PINS = DEF.slice(); savePins(); } drawTab(); return; }
  };
  tab.addEventListener("click", onPins);
  document.addEventListener("click", (e) => { const mt = tab.querySelector(".moretab"); if (mt?.open && !mt.contains(e.target)) mt.open = false; });
  document.addEventListener("keydown", (e) => { const mt = tab.querySelector(".moretab"); if (e.key === "Escape" && mt?.open) mt.open = false; });
  drawTab();
  const mount = () => {
    document.body.insertBefore(nav, document.body.firstChild);
    document.body.appendChild(tab);
    document.body.classList.add("btp-has-nav");
    SCH.paint(); CO.paint();   // the school / company chip + menu row live in the bar
    nav.querySelector(".btpskip").addEventListener("click", (e) => {   // pages without a <main>: jump to whatever follows the bar
      let t = document.getElementById("main"); if (!t) { t = nav.nextElementSibling; while (t && /^(SCRIPT|STYLE)$/.test(t.tagName)) t = t.nextElementSibling; }
      if (!t) return; e.preventDefault(); if (!t.hasAttribute("tabindex")) t.setAttribute("tabindex", "-1"); t.focus(); t.scrollIntoView(); });
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", later); else later();
    for (const det of nav.querySelectorAll("details")) {
      const place = () => { const r = det.querySelector("summary").getBoundingClientRect(), m = det.querySelector(".menu");
        m.style.top = r.bottom + "px";
        if (det.classList.contains("acct") || det.classList.contains("bell")) m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + "px";
        else if (!det.classList.contains("mob")) m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + "px"; };
      det.addEventListener("toggle", () => { if (det.open) place(); if (det.open && det.classList.contains("bell")) bellLoad();
        // Nov 21 (owner): phones: lock the page while the top-right menu is open, so a swipe scrolls the menu, not the page
        if (det.classList.contains("acct") || det.classList.contains("bell")) document.documentElement.classList.toggle("btp-menu-open", det.open && matchMedia("(max-width:640px)").matches); });
      document.addEventListener("click", (e) => { if (det.open && !det.contains(e.target)) det.open = false; });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") det.open = false; });
      addEventListener("resize", () => det.open && place());
      det.querySelectorAll(".menu a").forEach((a) => a.addEventListener("click", () => { det.open = false; }));
      det.querySelector("#btpThemeSel")?.addEventListener("change", (e) => window.btpTheme.set(e.target.value));
      det.querySelector("#btpSchTog")?.addEventListener("change", (e) => SCH.set(e.target.checked));
      det.querySelector("#btpCoTog")?.addEventListener("change", (e) => CO.set(e.target.checked));
      det.querySelector("#btpLangSel")?.addEventListener("change", (e) => {   // Nov 18 (owner): a dropdown, not a row of buttons
        const l = e.target.value; if (window.btpI18n) window.btpI18n.set(l); else { try { localStorage.setItem("btp_lang", l); } catch {} location.reload(); } });
      det.addEventListener("click", async (e) => {
        const to = e.target.closest("[data-btp-to]"), addb = e.target.closest("[data-btp-addbiz]"), sw = e.target.closest("[data-btp-sess]"); if (!to && !addb && !sw) return;
        e.preventDefault(); det.open = false;
        try { sessionStorage.removeItem("btp_orbit_n"); } catch {}
        if (to) return saveRole(to.dataset.btpTo, to.dataset.btpTo === "employer" ? "/business/home/" : "/");
        if (addb) return saveRole("employer", "/business/setup/?kind=company");
        const C = window.Clerk; if (!C) return;
        try { ["btp_me", "btp_hiring", "btp_role", "btp_role_at", "btp_bizname", "btp_bizlogo"].forEach((k) => localStorage.removeItem(k)); } catch {}
        try { await C.setActive({ session: sw.dataset.btpSess }); } catch {} location.href = sw.dataset.biz === "1" ? "/business/home/" : "/";
      });
      det.querySelectorAll("[data-btp-signout]").forEach((a) => a.addEventListener("click", async (e) => { e.preventDefault();
        try { localStorage.removeItem("btp_me"); sessionStorage.removeItem("btp_orbit_n"); } catch {}
        const C = window.Clerk, n = ((C && C.client && (C.client.signedInSessions || C.client.activeSessions)) || []).length;
        try { if (C) await (n > 1 ? C.signOut({ sessionId: C.session.id }) : C.signOut()); } catch {}
        try { ["btp_role", "btp_role_at", "btp_hiring", "btp_bizname", "btp_bizlogo"].forEach((k) => localStorage.removeItem(k)); } catch {} location.href = "/"; }));
    }
  };
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);

  // ── Welcome sheet: right after someone signs in for the first time, ask "looking" or "hiring" (saved on their Clerk account) ──
  const DEST = { student: "/start/?school=1", employer: "/business/setup/", educator: "/start/?school=1" };   // students + staff: the quick school step next
  async function saveRole(role, go){
    const u = window.Clerk && window.Clerk.user;
    const md = (u && u.unsafeMetadata) || {}, leavingBiz = md.role === "employer" && role !== "employer";   // keep the business account listed after switching away
    // Dec 2 (owner: "I switch to the student account but the home page still takes me to business home"): every switch is
    // time-stamped on this device AND on the account (roleAt); on the next page the NEWER one wins and the other is brought in line,
    // so a slow or failed account save can't flip you back.
    const at = Date.now();
    try { localStorage.setItem("btp_role", role); localStorage.setItem("btp_role_at", String(at)); } catch {}
    try { if (u) { await u.update({ unsafeMetadata: { ...md, role, roleAt: at, ...(leavingBiz ? { biz: { ...(md.biz || {}), on: 1 } } : {}) } }); if (u.reload) await u.reload().catch(() => {}); } } catch {}
    location.href = go || DEST[role];
  }
  window.btpSaveRole = saveRole;
  function bizKind(){ try { return localStorage.getItem("btp_bizkind") || "company"; } catch { return "company"; } }
  // Nov 16 (owner): two ways in. Everyone is a person first (personal account); recruiters and school staff EARN badges from
  // their profile (/u/#badges): Recruiter · Company (work-email code + approval) and Professor · School (school email + directory + approval).
  // Dec 2 (owner: "I don't really know how advisors would sign up"): a third way in for school staff. Advisors, professors and
  // career centers make a personal account with the role "educator", tell us their school and role, then verify on /advisors/.
  window.btpRoleCards = (pre) => `<div class="btprole-cards three">
      <button class="btprole-card${pre !== "employer" && pre !== "educator" ? " on" : ""}" data-role="student"><span class="btprole-ic">${svg("jobs")}</span><b>I'm a student</b>
        <small>Find internships and jobs straight from company job boards, plan your career fairs and join your school's orbit.</small><span class="btprole-go">Create my account →</span></button>
      <button class="btprole-card${pre === "educator" ? " on" : ""}" data-role="educator"><span class="btprole-ic">${svg("grad")}</span><b>I work at a school</b>
        <small>Career specialists, professors and career centers. Send events and openings to only the majors you pick, get RSVPs and check-ins, run your office's events.</small><span class="btprole-go">Set up my Career specialist hub →</span></button>
      <button class="btprole-card${pre === "employer" ? " on" : ""}" data-role="employer" data-kind="company"><span class="btprole-ic">${svg("talent")}</span><b>I hire students</b>
        <small>Your company page, booth QR and fair leads straight into your ATS. We confirm your work email before it goes live.</small><span class="btprole-go">Set up the company page →</span></button></div>`;
  // Nov 9: three ways in — student, recruiter (a person, own orbit), company page. Both business kinds are role "employer";
  // the kind decides which setup they see.
  const roleDest = (c, next) => c.dataset.kind ? `/business/setup/?kind=${c.dataset.kind}` + (next ? `&next=${encodeURIComponent(next)}` : "")
    : c.dataset.role === "educator" ? `/start/?role=advisor&next=${encodeURIComponent(next || "/advisors/")}` : next;
  window.btpRoleDest = roleDest;
  const sheetCss = `.btprole{position:fixed;inset:0;z-index:200;background:rgba(6,10,44,.72);display:grid;place-items:center;padding:16px;font-family:"Geist",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
.btprole .box{background:#fff;border-radius:10px;max-width:900px;width:100%;padding:28px;box-shadow:none}
.btprole h2{margin:0 0 4px;font-size:24px;color:#060A2C;letter-spacing:-.01em}.btprole p{margin:0 0 18px;color:#55627A}
.btprole-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;max-width:820px;margin:0 auto}.btprole-cards.three{grid-template-columns:repeat(3,minmax(0,1fr));max-width:980px}
@media (max-width:860px){.btprole-cards.three{grid-template-columns:minmax(0,1fr)}}
.btprole-card{font:inherit;text-align:left;cursor:pointer;background:#fff;border:2px solid #DCE2EC;border-radius:10px;padding:20px;display:flex;flex-direction:column;gap:8px;color:#060A2C;transition:border-color .12s,box-shadow .12s}
.btprole-card:hover,.btprole-card:focus-visible,.btprole-card.on{border-color:#4A7000;box-shadow:0 0 0 4px #F2FADF;outline:0}
.btprole-card b{font-size:18px}.btprole-card small{color:#55627A;font-size:14px;line-height:1.45}
.btprole-ic{width:44px;height:44px;border-radius:10px;background:#060A2C;color:#B0F701;display:grid;place-items:center}
.btprole-go{margin-top:auto;color:#4A7000;font-weight:600;font-size:14px;padding-top:6px}
@media (max-width:620px){.btprole-cards{grid-template-columns:minmax(0,1fr)}.btprole .box{padding:20px}}
@media (max-width:860px){.btprole{place-items:start center;overflow-y:auto;overscroll-behavior:contain}}`;
  const sc = document.createElement("style"); sc.textContent = sheetCss; document.head.appendChild(sc);
  document.addEventListener("click", (e) => { const c = e.target.closest && e.target.closest(".btprole-card"); if (c) { c.disabled = true; saveRole(c.dataset.role, roleDest(c)); } });
  // Orbit tab badge (Talent tab for employers): unread messages + people asking to join your orbit ("10+" past 9).
  let lastBadge = 0; window.btpBadgeRepaint = () => paintBadge(lastBadge);
  const paintBadge = (n) => { n = Number(n) || 0; lastBadge = n;
    // Dec 4 (owner): the number lives on the bell next to your picture, on every page; the Orbit tab no longer repeats it
    document.querySelectorAll(".btpnav .btpbadge,.btptab .btpbadge").forEach((b) => { const on = !!b.closest("#btpBell"); b.hidden = !on || n <= 0; if (on) b.textContent = n >= 10 ? "10+" : String(n); });
    const s = nav.querySelector("#btpBellBtn"); if (s) s.setAttribute("aria-label", n > 0 ? `Notifications, ${n >= 10 ? "10 or more" : n} new` : "Notifications"); };
  window.btpOrbitBadge = (n) => { try { sessionStorage.setItem("btp_orbit_n", JSON.stringify({ n, at: Date.now() })); } catch {} paintBadge(n); };
  // Checked on every page load (cached 15 s so quick page hops don't re-ask), then every 30 s while the tab is open
  // and visible, and again whenever you come back to the tab — so it shows up without visiting Orbit or refreshing.
  let badgeBusy = false;
  async function orbitBadge(C, force){
    if (!C || !C.user || !C.session) return paintBadge(0);
    let c = null; try { c = JSON.parse(sessionStorage.getItem("btp_orbit_n") || "null"); } catch {}
    if (c) paintBadge(c.n);
    if (!force && c && Date.now() - c.at < 15000) return;
    if (badgeBusy) return; badgeBusy = true;
    try {
      const t = await C.session.getToken(); if (!t) return;
      const r = await fetch("/api/me", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + t }, body: JSON.stringify({ action: "orbit_count" }) });
      if (r.ok) { const j = await r.json(); window.btpOrbitBadge(j.n); if (!BIZ && Array.isArray(j.met)) metBanner(j.met, C); if (j.schoolId) { try { localStorage.setItem("btp_school_id", j.schoolId); } catch {} } else if (j.schoolName) { try { localStorage.setItem("btp_school_name", j.schoolName); } catch {} } SCH.paint(); if (j.needsSchool) askSchool(C); }
    } catch {} finally { badgeBusy = false; }
  }
  // Nov 10: a student (or school staff) with no school on file goes to the quick school step once per visit,
  // so they land in their school's orbit. "Skip for now" there stops it for this browser session.
  function askSchool(C){
    const role = (C.user && C.user.unsafeMetadata && C.user.unsafeMetadata.role) || "";
    if (!["student", "educator"].includes(role) || /^\/(start|u|privacy|business|co)\b/.test(path)) return;
    try { if (sessionStorage.getItem("btp_school_skip")) return; } catch {}
    location.href = "/start/?school=1&next=" + encodeURIComponent(location.pathname + location.search + location.hash);
  }
  // Dec 10: a recruiter scanned you at a fair (lib/fairmet.js). One banner per conversation, on whatever page you're on:
  // the web stand-in for the app's push notification (same words). "Not now" stops the nudge everywhere (met_seen).
  function metBanner(list, C){
    let shown = []; try { shown = JSON.parse(localStorage.getItem("btp_met_shown") || "[]"); } catch {}
    const m = list.find((x) => !shown.includes(x.id)); if (!m || document.getElementById("btpMet")) return;
    if (/[?&](note=|tab=follow)/.test(location.search)) return;   // already looking at it in Career Fair follow-ups
    try { localStorage.setItem("btp_met_shown", JSON.stringify(shown.concat(m.id).slice(-60))); } catch {}
    if (!document.getElementById("btpMetCss")) { const st = document.createElement("style"); st.id = "btpMetCss"; st.textContent = `
#btpMet{position:fixed;left:16px;bottom:16px;z-index:70;max-width:380px;width:calc(100% - 32px);background:#060A2C;color:#fff;border-radius:10px;padding:14px 16px;display:flex;gap:12px;align-items:flex-start;border:2px solid #B0F701}
#btpMet .mi{flex:none;width:36px;height:36px;border-radius:50%;background:#B0F701;color:#060A2C;display:grid;place-items:center}#btpMet .mi svg{width:20px;height:20px}
#btpMet .mt{min-width:0;flex:1}#btpMet b{display:block;font-size:15px;line-height:1.3}#btpMet p{margin:4px 0 10px;font-size:13.5px;color:#CBD5E1;line-height:1.45}
#btpMet .mb{display:flex;gap:8px;flex-wrap:wrap}#btpMet a{background:#B0F701;color:#060A2C;font-weight:600;font-size:14px;text-decoration:none;padding:8px 14px;border-radius:999px}
#btpMet button{font:inherit;font-size:14px;background:transparent;color:#fff;border:1px solid #3A4466;border-radius:999px;padding:8px 14px;cursor:pointer}
@media (max-width:640px){#btpMet{bottom:calc(74px + max(8px, calc(env(safe-area-inset-bottom,0px) - 12px)));left:12px;width:calc(100% - 24px)}}`; document.head.appendChild(st); }
    const el = document.createElement("div"); el.id = "btpMet"; el.setAttribute("role", "status");
    const more = list.length > 1 ? ` <span data-noi18n>(+${list.length - 1})</span>` : "";
    el.innerHTML = `<span class="mi">${svg("fair")}</span><div class="mt"><b>Congrats on talking to <span data-noi18n>${bellEsc(m.company)}</span>!${more}</b><p>Reflect on the conversation while it's fresh: who you met, what they said, what to follow up on.</p><div class="mb"><a href="${bellEsc(m.url)}">Write my notes</a><button type="button">Not now</button></div></div>`;
    el.querySelector("button").onclick = async () => { el.remove();
      try { const t = await C.session.getToken(); await fetch("/api/me", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + t }, body: JSON.stringify({ action: "met_seen", id: m.id }) }); sessionStorage.removeItem("btp_orbit_n"); orbitBadge(C, true); } catch {} };
    document.body.appendChild(el);
  }
  // The bell's list: people asking to join your orbit, then your newest conversations (orbit_inbox). Loaded when it opens.
  let BELL_C = null;
  const bellEsc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const bellAv = (p) => `<span class="me">${p.photo ? `<img alt="" src="${bellEsc(p.photo)}">` : bellEsc(String(p.name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase())}</span>`;
  const bellAgo = (iso) => { const m = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 60 ? m + "m" : m < 1440 ? Math.round(m / 60) + "h" : Math.round(m / 1440) + "d"; };
  async function bellLoad(){
    const body = nav.querySelector("#btpBellBody"); if (!body) return;
    const C = BELL_C || window.Clerk; if (!C || !C.session) { body.innerHTML = `<p class="bellnone">Sign in to see your messages.</p>`; return; }
    try {
      const t = await C.session.getToken();
      const post = (action) => fetch("/api/me", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + t }, body: JSON.stringify({ action }) }).then((r) => r.ok ? r.json() : Promise.reject(r.status));
      const [inb, cnt] = await Promise.all([post("orbit_inbox"), post("orbit_count").catch(() => ({}))]);
      const chat = (k) => (BIZ ? "/business/messages/?chat=" : "/orbit/?chat=") + encodeURIComponent(k);
      const asks = cnt.asks || 0, th = (inb.threads || []).slice(0, 8);
      let h = "";
      const met = BIZ ? [] : (cnt.met || []);
      if (met.length) h += `<div class="bellsec">Career fair</div>` + met.map((m) => `<a class="bi unread" role="menuitem" href="${bellEsc(m.url)}"><span class="me" style="background:#060A2C;color:#B0F701">${svg("fair")}</span><span class="t"><b>Congrats on talking to <span data-noi18n>${bellEsc(m.company)}</span>!</b><small>Reflect on the conversation while it's fresh${m.at ? " · " + bellAgo(m.at) : ""}</small></span><span class="go">Write notes</span></a>`).join("");
      if (asks) h += `<div class="bellsec">Orbit requests</div><a class="bi" role="menuitem" href="${BIZ ? "/business/orbit/" : "/orbit/#requests"}"><span class="me" style="background:#060A2C;color:#B0F701">${asks >= 10 ? "9+" : asks}</span><span class="t"><b>${asks === 1 ? "1 person wants" : asks + " people want"} to join your orbit</b><small>Accept to message each other</small></span><span class="go">Review</span></a>`;
      h += `<div class="bellsec">Messages</div>` + (th.length ? th.map((x) => `<a class="bi${x.unread ? " unread" : ""}" role="menuitem" href="${chat(x.key)}">${bellAv(x)}<span class="t"><b data-noi18n>${bellEsc(x.name)}</b><small data-noi18n>${x.last && x.last.mine ? "You: " : ""}${bellEsc(x.last ? x.last.body : "")}${x.last ? " · " + bellAgo(x.last.at) : ""}</small></span></a>`).join("")
        : `<p class="bellnone">No messages yet. ${BIZ ? "Find students on Talent and say hi." : "Bring someone into your orbit, then say hi."}</p>`);
      h += `<a class="bellfoot" role="menuitem" href="${BIZ ? "/business/messages/" : "/orbit/#messages"}">See all messages</a>`;
      body.innerHTML = h;
      body.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => { const d = nav.querySelector("#btpBell"); if (d) d.open = false; document.documentElement.classList.remove("btp-menu-open"); }));
    } catch { body.innerHTML = `<p class="bellnone">Couldn't load your messages. Try again in a minute.</p>`; }
  }
  function startBadge(C){
    BELL_C = C;
    orbitBadge(C);
    setInterval(() => { if (document.visibilityState === "visible") orbitBadge(C, true); }, 30000);   // Nov 18: 30 s on Vercel Pro (Nov 15: was 15 s, Nov 17: 120 s (Vercel CPU at 90% of the free 4 h/month); tab focus still re-checks at once
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") orbitBadge(C); });
    addEventListener("focus", () => orbitBadge(C));
  }
  // Pages that never load sign-in themselves (Radar, Privacy, Business…): if this browser has been signed in before,
  // load Clerk here so the badge still works everywhere.
  let clerkLoading = null;
  window.btpLoadClerk = () => loadClerkHere();
  function loadClerkHere(){ return (clerkLoading ||= loadClerkOnce()); }
  async function loadClerkOnce(){
    try {
      const pk = (await fetch("/api/config").then((r) => r.json())).clerkPublishableKey; if (!pk || window.Clerk) return;
      const host = atob(pk.replace(/^pk_(test|live)_/, "")).replace(/\$$/, "").trim(); if (!/clerk/.test(host)) return;
      await new Promise((ok, bad) => { const s = document.createElement("script"); s.src = `https://${host}/npm/@clerk/clerk-js@5/dist/clerk.browser.js`;
        s.setAttribute("data-clerk-publishable-key", pk); s.async = true; s.crossOrigin = "anonymous"; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
      if (window.Clerk && !window.Clerk.loaded) await window.Clerk.load({});
    } catch {}
  }
  function sheet(){
    if (document.querySelector(".btprole") || path.startsWith("/start")) return;
    const d = document.createElement("div"); d.className = "btprole"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", "Welcome");
    d.innerHTML = `<div class="box"><h2>Welcome to Beat the Pile</h2><p>What brings you here? You can switch later.</p>${window.btpRoleCards()}</div>`;
    document.body.appendChild(d); d.querySelector(".btprole-card").focus();
  }
  let tries = 0;
  const watch = setInterval(() => {      // pages load Clerk themselves; once it's ready, sync the role or ask for it
    const C = window.Clerk; if (++tries > 60) return clearInterval(watch);
    if (!C && tries === 8 && seenSignIn()) loadClerkHere();      // ~4 s and still no sign-in on this page
    if (!C || !C.loaded) return;
    clearInterval(watch);
    const role = C.user && C.user.unsafeMetadata && C.user.unsafeMetadata.role;
    const md0 = (C.user && C.user.unsafeMetadata) || {}, cloudAt = +md0.roleAt || 0; let localAt = 0; try { localAt = +localStorage.getItem("btp_role_at") || 0; } catch {}
    if (role && role !== ROLE && ROLE && localAt > cloudAt) {   // you switched on this device more recently: keep it, and fix the account
      C.user.update({ unsafeMetadata: { ...md0, role: ROLE, roleAt: localAt } }).catch(() => {});
    } else if (role && role !== ROLE) { try { localStorage.setItem("btp_role", role); localStorage.setItem("btp_role_at", String(cloudAt || Date.now())); } catch {} if (role === "employer" || ROLE === "employer") location.reload(); }
    else if (C.user && !role) sheet();
    ACCT.user = C.user || null; window.btpNavMe();
    startBadge(C);
    let lastU = C.user?.id || null;
    C.addListener && C.addListener(({ user }) => { ACCT.user = user || null; window.btpNavMe(); const id = user?.id || null; if (id === lastU) return; lastU = id;
      try { sessionStorage.removeItem("btp_orbit_n"); } catch {} if (!user) paintBadge(0); else setTimeout(() => orbitBadge(C, true), 300); });
  }, 500);
  // Nov 24 (owner): the tools always sit in a column on the right of Home, Jobs and Career Fair. A page marks the spot with
  // [data-btp-tools]; this fills it with the same list as the Tools menu (React pages render later, so watch for it).
  if (TOOLS.length) {
    const st = document.createElement("style");
    st.textContent = `.btptools{background:#fff;border:1px solid #DCE2EC;border-radius:10px;padding:14px 14px 8px}
.btptools h3{margin:0 0 8px;font:600 15px/1.3 Geist,system-ui,sans-serif;color:#060A2C}
.btptools a{display:flex;gap:10px;align-items:flex-start;padding:9px 6px;border-radius:8px;text-decoration:none;color:#060A2C;border-top:1px solid #EEF1F6}
.btptools a:first-of-type{border-top:0}.btptools a:hover{background:#F2F5FA}
.btptools .btpic{width:20px;height:20px;flex:none;color:#4A7000;margin-top:1px}
.btptools b{display:block;font:600 14.5px/1.3 Geist,system-ui,sans-serif}.btptools small{display:block;font-size:12.5px;line-height:1.35;color:#55627A;margin-top:1px}`;
    document.head.appendChild(st);
    const fill = (el) => { el.dataset.done = "1"; el.classList.add("btptools"); el.setAttribute("aria-label", "Tools");
      el.innerHTML = `<h3>Tools</h3>${TOOLS.map(([h, t, d]) => `<a href="${h}">${svg(TOOL_ICON[h] || "tools")}<span><b>${t}</b><small>${d}</small></span></a>`).join("")}`; };
    let q = 0; const mount = () => { q = 0; document.querySelectorAll("[data-btp-tools]:not([data-done])").forEach(fill); };
    mount(); new MutationObserver(() => { if (!q) q = requestAnimationFrame(mount); }).observe(document.documentElement, { childList: true, subtree: true });
  }
})();

// Dec 10 (owner: "the access code is going to spam"): whenever Clerk's code box is on screen (the /start/ page or any sign-in
// pop-up), say right under it where to look. Shown only at the code step, so it never clutters the email step.
(() => {
  const B = "Can't find the code? Check your Junk or Spam folder.";
  const S = "It comes from Beat the Pile (noreply@beatthepile.com). Tap “Not junk” on it so your next code lands in your inbox.";
  const st = document.createElement("style");
  st.textContent = `.btpspam{margin:12px 0 2px;padding:10px 12px;border-radius:8px;background:#F2FADF;border:1px solid #DDF3A8;color:#060A2C;font:13.5px/1.45 Geist,system-ui,sans-serif;text-align:left}
.btpspam b{display:block;font-weight:600}.btpspam span{display:block;color:#3D4A60;margin-top:2px}`;
  document.head.appendChild(st);
  const add = () => { q = 0;
    document.querySelectorAll('.cl-otpCodeField, [class*="cl-"] input[autocomplete="one-time-code"]').forEach((el) => {
      const box = el.closest(".cl-otpCodeField") || el.closest('[class*="cl-formField"]') || el.parentElement;
      if (!box || !box.parentElement || box.parentElement.querySelector(":scope > .btpspam")) return;
      const p = document.createElement("div"); p.className = "btpspam"; p.setAttribute("role", "note");
      const b = document.createElement("b"); b.textContent = B; const s = document.createElement("span"); s.textContent = S;
      p.append(b, s); box.after(p); }); };
  let q = 0; add();
  new MutationObserver(() => { if (!q) q = requestAnimationFrame(add); }).observe(document.documentElement, { childList: true, subtree: true });
})();
