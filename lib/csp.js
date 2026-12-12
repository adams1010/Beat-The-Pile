// lib/csp.js (Dec 12 2026, security directive §7): the script lockdown we're working toward, in REPORT-ONLY mode first.
// vercel.json sends it as Content-Security-Policy-Report-Only, so browsers only REPORT what it would block (nothing breaks).
// Reports go to POST /api/config?csp=1, which writes one short "[csp]" line to the Vercel log (no database, no page query
// strings, no full URLs: only origins and paths). After a clean week the same policy moves to the enforced header.
// Phase 2: drop 'unsafe-inline' from script-src by hashing the ~65 inline <script> blocks (tests/inline-scripts-test.mjs lists them).
// tests/csp-test.mjs keeps vercel.json and this list in step.
const CLERK = ["https://clerk.beatthepile.com", "https://*.clerk.accounts.dev"];
const POSTHOG = ["https://us.i.posthog.com", "https://us-assets.i.posthog.com"];
const CAREERJET = ["https://widget.careerjet.net", "https://static.careerjet.org", "https://*.careerjet.net"];
const TURNSTILE = ["https://challenges.cloudflare.com"];   // Clerk bot protection (an owner setting) shows a Cloudflare check
export const CSP_DIRECTIVES = {
  "default-src": ["'self'"],
  "script-src": ["'self'", "'unsafe-inline'", ...CLERK, ...POSTHOG, ...CAREERJET, ...TURNSTILE],
  "style-src": ["'self'", "'unsafe-inline'"],
  "img-src": ["'self'", "data:", "blob:", "https:"],          // company logos come from many sites
  "font-src": ["'self'", "data:"],
  "connect-src": ["'self'", ...CLERK, "https://clerk-telemetry.com", ...POSTHOG, ...CAREERJET, "https://ancyjceciqendgahfqsd.supabase.co"],
  "frame-src": ["'self'", ...CLERK, ...CAREERJET, ...TURNSTILE],
  "worker-src": ["'self'", "blob:"],
  "media-src": ["'self'", "blob:", "data:"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'self'"],
  "base-uri": ["'self'"],
  "object-src": ["'none'"],
  "report-uri": ["/api/config?csp=1"],
};
export const cspPolicy = (d = CSP_DIRECTIVES) => Object.entries(d).map(([k, v]) => `${k} ${v.join(" ")}`).join("; ");

/** "https://x.com/a/b?token=1" → "https://x.com/a/b"; keywords like "inline" pass through. Never keeps a query or fragment. */
export function stripUrl(u) {
  const s = String(u || "").slice(0, 500);
  try { const x = new URL(s); return (x.origin + x.pathname).slice(0, 200); } catch { return /^[a-z-]{1,30}$/i.test(s) ? s : ""; }
}
/** One browser report (old "csp-report" or new Reporting API shape) → a short, private-safe summary, or null. */
export function summarizeReport(body) {
  let b = body; if (typeof b === "string") { try { b = JSON.parse(b.slice(0, 20000)); } catch { return null; } }
  if (Buffer.isBuffer?.(b)) { try { b = JSON.parse(b.toString("utf8", 0, 20000)); } catch { return null; } }
  const list = Array.isArray(b) ? b.map((x) => x?.body || x) : [b?.["csp-report"] || b];
  return list.filter((r) => r && typeof r === "object").slice(0, 10).map((r) => ({
    dir: String(r["effective-directive"] || r.effectiveDirective || r["violated-directive"] || "").split(" ")[0].slice(0, 40),
    blocked: stripUrl(r["blocked-uri"] || r.blockedURL),
    page: (() => { try { return new URL(String(r["document-uri"] || r.documentURL || "")).pathname.slice(0, 120); } catch { return ""; } })(),
    src: stripUrl(r["source-file"] || r.sourceFile),
  })).filter((x) => x.dir);
}
