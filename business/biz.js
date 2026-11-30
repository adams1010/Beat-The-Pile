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
    }
    return j;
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
      if (u) { const md = { ...(u.unsafeMetadata || {}) }; delete md.biz; md.role = "student"; await u.update({ unsafeMetadata: md }).catch(() => {}); }
      try { localStorage.setItem("btp_role", "student"); } catch {}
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
  function head(o = {}) {
    let h = document.getElementById("bhead");
    if (!h) { h = document.createElement("header"); h.id = "bhead"; h.className = "bhead"; const m = document.querySelector("main"); m.parentNode.insertBefore(h, m); }
    h.classList.toggle("narrow", o.narrow === true); h.classList.toggle("mid", o.narrow === "mid");
    const m = document.querySelector("main"); if (m) { m.classList.toggle("narrow", o.narrow === true); m.classList.toggle("mid", o.narrow === "mid"); }
    h.innerHTML = `<div class="in">${o.lead || ""}<div class="t">${o.hi ? `<div class="hi">${esc(o.hi)}</div>` : ""}<h1>${o.title || ""}</h1>${o.sub ? `<p>${esc(o.sub)}</p>` : ""}</div>${o.acts ? `<div class="acts">${o.acts}</div>` : ""}${o.extra ? `<div class="extra">${o.extra}</div>` : ""}</div>`;
    return h;
  }
  window.biz = { start, api, esc, initials, logo, when, signInCard, statusBanner, head, $: (s) => document.querySelector(s), clerk: () => S.clerk };
})();
