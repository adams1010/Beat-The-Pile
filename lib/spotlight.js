// lib/spotlight.js (Dec 8 2026, owner: "we are changing this to a percentage instead of a fixed number"): how many Spotlight
// spots a fair has = share (10%) of the employers at that fair, rounded up, never fewer than `min` (3). A fair whose school
// hasn't posted this term's employer list yet uses the newest posted list of the same fair at the same school; no list at
// all = `min`. Settings live on the Spotlight tier in business/packages.json (`share`, `min`). Plain script like lib/place.js:
// <script src="/lib/spotlight.js"> sets window.btpSpot; Node tests import it and read globalThis.btpSpot.
(function (g) {
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  function employers(fair, fairs) {
    if (!fair) return { n: 0, from: null };
    const own = (fair.companies || []).length;
    if (own) return { n: own, from: fair };
    const same = (fairs || []).filter((x) => x !== fair && (x.companies || []).length && String(x.unitid || x.school) === String(fair.unitid || fair.school) && norm(x.name) === norm(fair.name))
      .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    return same[0] ? { n: same[0].companies.length, from: same[0] } : { n: 0, from: null };
  }
  function spotLimit(fair, fairs, tier) {
    const share = tier && tier.share > 0 ? tier.share : 0.1, min = tier && tier.min > 0 ? tier.min : 3;
    const e = employers(fair, fairs);
    return { spots: Math.max(min, Math.ceil(e.n * share)), employers: e.n, from: e.from, share, min };
  }
  g.btpSpot = { spotLimit, employers };
})(typeof window !== "undefined" ? window : globalThis);
