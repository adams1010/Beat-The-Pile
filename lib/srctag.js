// lib/srctag.js: Apply-link source tag (Nov 30 2026, owners: "make the business side something employers have to be on").
// Every Apply link that leaves Beat the Pile for a company's job board gets ?utm_source=beatthepile&utm_medium=job_board, so
// the employer's OWN careers-site analytics can count the students we send, with no need to trust our numbers. Lever also
// reads its own lever-source parameter (shown as the candidate's source). Workday and Greenhouse only record a source the
// company has set up, so there it's analytics unless their admin maps it (ask the company which code they use).
// Plain script on purpose (no import/export), like lib/place.js: nav.js loads it on every page (window.btpSrc), and Node
// code (job-alert emails) imports it and uses globalThis.btpSrc. Only job-board hosts are tagged, plus any link the page
// marks with data-apply (jobs a company posted itself); our own pages, email links and ad widgets are left alone.
(function (g) {
  const ATS = /(^|\.)(myworkdayjobs\.com|myworkdaysite\.com|workday\.com|greenhouse\.io|lever\.co|ashbyhq\.com|icims\.com|smartrecruiters\.com|taleo\.net|successfactors\.(com|eu)|sapsf\.(com|eu)|ultipro\.com|ukg\.net|bamboohr\.com|workable\.com|jobvite\.com|avature\.net|eightfold\.ai|paylocity\.com|adp\.com|oraclecloud\.com|amazon\.jobs|usajobs\.gov|jibeapply\.com|applytojob\.com|rippling\.com|recruitee\.com|breezy\.hr|dayforcehcm\.com|phenompeople\.com|brassring\.com)$/i;
  const SOURCE = "beatthepile";
  /** Is this a job-board link we tag? (force = the page says it's an Apply link) */
  function isJobLink(u, force) {
    try {
      const x = new URL(u, "https://www.beatthepile.com/");
      if (!/^https?:$/.test(x.protocol) || /(^|\.)beatthepile\.com$|^localhost$|vercel\.app$/i.test(x.hostname)) return false;
      return !!force || ATS.test(x.hostname);
    } catch { return false; }
  }
  /** The same link with our source tag (unchanged if it isn't a job-board link or is already tagged). */
  function btpSrc(u, force) {
    if (!isJobLink(u, force)) return u;
    try {
      const x = new URL(u);
      if (x.searchParams.has("utm_source")) return u;   // the employer's own tag wins
      x.searchParams.set("utm_source", SOURCE);
      x.searchParams.set("utm_medium", "job_board");
      if (/(^|\.)lever\.co$/i.test(x.hostname) && !x.searchParams.has("lever-source")) x.searchParams.set("lever-source", "Beat the Pile");
      return x.toString();
    } catch { return u; }
  }
  g.btpSrc = btpSrc;
  g.btpSrcInfo = { isJobLink, SOURCE };
  // In a browser: tag Apply links as they're used. A plain click opens the tagged link (the page's own click handlers, like
  // the "Did you apply?" prompt, still see the original href); a middle/modified click or right-click gets the href swapped.
  if (typeof document !== "undefined" && !g.__btpSrcOn) {
    g.__btpSrcOn = true;
    const linkOf = (e) => { const a = e.target && e.target.closest && e.target.closest("a[href]"); return a && isJobLink(a.href, a.hasAttribute("data-apply")) ? a : null; };
    document.addEventListener("click", (e) => {
      const a = linkOf(e); if (!a || e.defaultPrevented) return;
      const to = btpSrc(a.href, a.hasAttribute("data-apply")); if (to === a.href) return;
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) { a.href = to; return; }
      e.preventDefault();
      if (a.target === "_blank") g.open(to, "_blank", "noopener"); else g.location.href = to;
    }, true);
    const swap = (e) => { const a = linkOf(e); if (a && (e.type !== "mousedown" || e.button !== 0)) a.href = btpSrc(a.href, a.hasAttribute("data-apply")); };
    document.addEventListener("auxclick", swap, true);
    document.addEventListener("contextmenu", swap, true);
    document.addEventListener("mousedown", swap, true);
    // pages that open jobs with window.open (Swipe up = apply)
    const open = g.open && g.open.bind(g);
    if (open) g.open = (u, ...rest) => open(typeof u === "string" ? btpSrc(u) : u, ...rest);
  }
})(typeof window !== "undefined" ? window : globalThis);
