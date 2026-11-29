// lib/jobabout.js (Nov 26 2026) — the back of a swipe card: a job's own description, read on demand from the employer's
// board (we don't store descriptions), plus quick facts pulled out of it. Only what the employer wrote; nothing invented.
//   Greenhouse / Lever / Ashby / SmartRecruiters → their public job APIs
//   anything else → the job page's schema.org JobPosting (JSON-LD), which most career sites publish for Google
// Used by GET /api/listings?about=<listing id> (cached a day at the CDN).
import { plain, parsePay } from "./pay.js";

const UA = { "User-Agent": "BeatThePile/1.0 (+https://www.beatthepile.com/bots/)", Accept: "application/json, text/html;q=0.9" };
const decode = (s) => String(s || "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

async function get(url, fetchImpl, as = "json") {
  const r = await fetchImpl(url, { headers: UA, redirect: "follow", signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`answered ${r.status}`);
  if (as === "json") return r.json();
  const t = await r.text(); return t.length > 2_000_000 ? t.slice(0, 2_000_000) : t;
}

/** The job's description HTML from its own board. */
export async function descriptionHtml({ ats, token, sourceId, url }, fetchImpl = fetch) {
  const t = encodeURIComponent(token || ""), id = encodeURIComponent(sourceId || "");
  if (ats === "greenhouse" && token) { const d = await get(`https://boards-api.greenhouse.io/v1/boards/${t}/jobs/${id}`, fetchImpl); return decode(d.content); }
  if (ats === "lever" && token) {
    const d = await get(`https://api.lever.co/v0/postings/${t}/${id}`, fetchImpl);
    return [d.description, ...(d.lists || []).map((l) => `<h3>${l.text || ""}</h3><ul>${l.content || ""}</ul>`), d.additional].filter(Boolean).join("\n");
  }
  if (ats === "ashby" && token) {
    const d = await get(`https://api.ashbyhq.com/posting-api/job-board/${t}?includeCompensation=true`, fetchImpl);
    const j = (d.jobs || []).find((x) => String(x.id) === String(sourceId)); if (!j) throw new Error("not on the board any more");
    return j.descriptionHtml || j.descriptionPlain || "";
  }
  if (ats === "smartrecruiters" && token) {
    const d = await get(`https://api.smartrecruiters.com/v1/companies/${t}/postings/${id}`, fetchImpl);
    const s = d.jobAd?.sections || {};
    return ["jobDescription", "qualifications", "additionalInformation"].map((k) => s[k]?.text ? `<h3>${s[k].title || ""}</h3>${s[k].text}` : "").join("\n");
  }
  if (ats === "amazon") {   // amazon.jobs pages carry no JobPosting data; its public search feed has the full text (lib/fetchers/amazon.js)
    const d = await get(`https://www.amazon.jobs/en/search.json?base_query=${id}&result_limit=5`, fetchImpl);
    const j = (d.jobs || []).find((x) => String(x.id_icims) === String(sourceId)); if (!j) throw new Error("not on the board any more");
    const list = (t, s) => s ? `<h3>${t}</h3><ul>${String(s).split(/<br\s*\/?>/i).map((x) => x.replace(/^\s*[-•]\s*/, "").trim()).filter(Boolean).map((x) => `<li>${x}</li>`).join("")}</ul>` : "";
    return `<p>${j.description || ""}</p>${list("Basic qualifications", j.basic_qualifications)}${list("Preferred qualifications", j.preferred_qualifications)}`;
  }
  if (!/^https:\/\//.test(String(url || ""))) throw new Error("no page to read");
  const html = await get(url, fetchImpl, "text");
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const all = [JSON.parse(m[1].trim())].flat().flatMap((x) => x && x["@graph"] ? x["@graph"] : [x]);
      const jp = all.find((x) => x && /JobPosting/i.test([].concat(x["@type"] || []).join(" ")));
      if (jp?.description) return decode(jp.description);
    } catch {}
  }
  const meta = html.match(/<meta[^>]+(?:name|property)=["'](?:og:)?description["'][^>]+content=["']([^"']{40,})/i);
  if (meta) return decode(meta[1]);
  throw new Error("no description on the page");
}

const SAME = { pto: "paid time off", "401k": "401(k)", "401(k": "401(k)", "401 k": "401(k)" };
const tidy = (x) => SAME[x.toLowerCase()] || x;
const uniq = (arr, n) => [...new Map(arr.map(tidy).map((x) => [x.toLowerCase().replace(/s$/, ""), x])).values()].slice(0, n);
const words = (text, re, n) => uniq([...text.matchAll(re)].map((m) => m[0].replace(/\s+/g, " ").trim()), n);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const SCHEDULE = /\b(full[- ]time|part[- ]time|per diem|prn|seasonal|temporary|weekends?|overnights?|night shift|day shift|evening shift|(1st|2nd|3rd|first|second|third) shift|flexible (schedule|hours)|\d{1,2}\s?(?:-|–|to)\s?\d{1,2} hours (?:per|a|each) week|\d{1,2}[- ]week (internship|program|assignment))\b/gi;   // no "Summer 2028": in a description that's usually a graduation date
const ASKS = /\b(high school diploma( or (GED|equivalent))?|GED|no (prior )?experience (is )?(needed|required|necessary)|(currently )?(enrolled in|pursuing) (a |an )?(bachelor'?s|master'?s|associate'?s|undergraduate|graduate|ph\.?d\.?)( or (a |an )?(bachelor'?s|master'?s|associate'?s|graduate|ph\.?d\.?))?( degree| program)*|associate'?s degree|bachelor'?s degree|master'?s degree|\d{1,2}\+? years? of (relevant |related |professional )?experience|valid driver'?s license|cdl( class [ab])?|ability to lift \d{2,3} (lbs|pounds)|18 years of age|at least 1[68]( years old)?|background check|drug (screen|test))\b/gi;
const PERKS = /\b(health(, dental,? and vision)? insurance|medical,? dental,? (and )?vision|dental|vision|401\(?k\)?( match(ing)?)?|tuition (assistance|reimbursement)|paid time off|pto|paid holidays|paid sick (leave|time)|employee discounts?|relocation( assistance)?|housing( stipend)?|free (meals|lunch)|gym|parental leave|stock|equity|sign[- ]on bonus|referral bonus|mentor(ship)?|remote work|hybrid)\b/gi;

/** The first few requirement bullets: <li> items after a "Requirements / Qualifications / What you'll need" heading. */
const Q = (html) => String(html || "").replace(/&rsquo;|&#8217;|&#39;|&apos;/g, "’");
export function requirementBullets(html, n = 5) {
  const h = Q(html);
  const strict = h.search(/(basic|minimum|required|preferred)?\s*(qualifications|requirements|what you('|’)ll (need|bring)|what we('|’)re looking for|who you are|about you|you (should|must) have|love to hear from you|it would be great if|not required)/i);
  const at = strict >= 0 ? strict : h.search(/(you (have|bring|might be a fit)|skills)/i);
  const from = at >= 0 ? h.slice(at) : h;
  return [...from.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => plain(m[1]).trim()).filter((x) => x.length > 8 && x.length < 260 && !BOILER.test(x)).slice(0, n);
}

function perksOf(text) {
  let p = words(text, PERKS, 10).map((x) => /^401/.test(x) ? "401(k)" + (/match/i.test(x) ? " match" : "") : x === x.toUpperCase() ? x : cap(x));
  if (/401\s?\(?k\)?/i.test(text) && !p.some((x) => /^401/.test(x))) p.push("401(k)");
  if (p.some((x) => /dental|vision/i.test(x) && /,/.test(x))) p = p.filter((x) => !/^(dental|vision)$/i.test(x));   // "Medical, dental and vision" covers both
  return uniq(p, 6);
}
// Nov 28 (owner: "no one reads 15 sentences"): the card shows a 2–3 sentence gist about the ROLE + up to 3 "what you'd do"
// bullets, picked from the employer's own words (never rewritten, never AI). The long text stays available, collapsed.
const BOILER = /equal (employment )?opportunit|regardless of|race, (color|religion)|sexual orientation|gender identity|on the basis of|protected (class|veteran)|veteran status|individuals with disabilities|disability status|reasonable accommodation|accommodations? (during|in) the|e-?verify|background (check|screen)|drug[- ](free|screen|test)|pay transparency|salary range|base pay|pay (range|rate|for this)|starting (pay|salary|rate)|compensation (and|&) benefits|total compensation|compensation (range|package)|benefits (include|package|eligibility)|our benefits|health insurance|medical, dental|401\(?k|paid time off|click (here|apply)|apply (now|today|online|anyway)|encourage you to apply|privacy (policy|notice)|cookie|recruiting scam|never ask|at[- ]will|this job description|not (intended|designed) to be|all[- ]inclusive|other duties as assigned|minimum requirements|preferred requirements|to be considered|candidates may|submit up to|rolling \d+-day|(hold|holding) interviews|interview process|accessible (location|format)|closed caption|screen reader|applicants? (must|will)|visa sponsorship|we are unable/i;
const ROLE = /\b(you('|’)ll|you will|this (role|position|internship|program|job)|the (intern|internship|role|position|candidate|associate)|as an? [\w-]+( [\w-]+){0,3} (intern|co-?op|associate|technician|assistant|analyst|engineer)|responsible for|will (work|support|assist|help|learn|gain|join|be|partner|collaborate|contribute|spend|get)|hands-on|day[- ]to[- ]day|join (the|our) [\w&-]+( [\w&-]+)? team)\b/i;
const PITCH = /\b(we are (a|an|the)|founded in|leading (provider|global)|our mission|on a mission|growing our team|a career at|join us|our (platform|products|customers)|('|’)s platform|we('|’)re (hiring|looking for)|our (global )?community|our vision|is an? [\w -]{0,30}(platform|company|leader|provider|organization) (for|that|of|in)\b|every day, (tens|millions|thousands)|at [A-Z][\w&]+, we('|’)re building|our team (prioritizes|values|is)|is (a|an|the) (global|leading|premier|world)|fortune \d+|headquartered|for over \d+ years|award[- ]winning)\b/i;
const blocks = (html) => String(html || "").replace(/<li[\s>][\s\S]*?<\/li>/gi, "\n").replace(/<\/(p|h[1-6]|div|tr|section|ul|ol)>|<br\s*\/?>/gi, "\n").split("\n").map((x) => plain(x).trim()).filter(Boolean);   // list items are bullets, not the gist
const clip = (x, n) => x.length <= n ? x : x.slice(0, x.lastIndexOf(" ", n - 1)).replace(/[,;:]$/, "") + "…";
export function gist(html, max = 3) {
  const sents = [];
  blocks(html).forEach((b, bi) => {
    if (b.length < 35 || !/[a-z]/.test(b)) return;   // headings, labels
    b.replace(/^(about (the|this) (role|job|position|opportunity)|job (description|summary|overview)|position (summary|overview)|overview|summary|the role|description)\s*[:\-–]?\s*/i, "")
      .split(/(?<=[.!?])\s+(?=[A-Z“"(])/).forEach((x) => { x = x.trim().replace(/^(what you('|’)?(ll| will) (do|need|bring|learn)|(key |primary |essential )?(responsibilities|duties|requirements|qualifications)|who you are|what we offer)\s*[:\-–]?\s*/i, ""); if (x.length >= 30) sents.push({ x, bi, i: sents.length }); });
  });
  if (!sents.length) return [];
  const n = sents.length;
  const scored = sents.filter((s) => !BOILER.test(s.x) && s.x.length <= 360).map((s) => ({ ...s, sc: (ROLE.test(s.x) ? 3 : 0) + (s.i < n * 0.4 ? 1 : 0) - (PITCH.test(s.x) ? 4 : 0) - (s.x.length > 260 ? 1 : 0) }));
  const pick = scored.sort((a, b) => b.sc - a.sc || a.i - b.i).slice(0, max).sort((a, b) => a.i - b.i);
  const out = []; let len = 0;
  for (const s of pick) { if (len > 0 && len + s.x.length > 460) break; out.push(clip(s.x, 300)); len += s.x.length; }
  return out;
}
/** Up to 3 "what you'd do" bullets: <li> items after a Responsibilities / What you'll do / Duties heading. */
export function dutyBullets(html, n = 3) {
  const h = Q(html);
  const at = h.search(/(responsibilities|what you('|’)ll (do|work on|be doing)|duties|your role|day[- ]to[- ]day|in this role|the work)/i);
  if (at < 0) return [];
  const stop = h.slice(at).search(/(qualifications|requirements|what you('|’)ll (need|bring)|what we('|’)re looking for|who you are|about you|you (should|must) have|love to hear from you|it would be great if|benefits)/i);
  const part = h.slice(at, stop > 0 ? at + stop : undefined);
  return [...part.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => plain(m[1]).trim()).filter((x) => x.length > 12 && !BOILER.test(x)).slice(0, n).map((x) => clip(x, 170));
}
/** Text + quick facts for the back of the card. */
export function summarize(html) {
  const text = plain(html).trim();
  let excerpt = text.slice(0, 2400);
  if (text.length > 2400) { const cut = excerpt.lastIndexOf(". "); excerpt = (cut > 1200 ? excerpt.slice(0, cut + 1) : excerpt) + " …"; }
  return {
    text: excerpt, full: text.length,
    does: dutyBullets(html), gist: gist(html, dutyBullets(html).length ? 2 : 3),
    bullets: requirementBullets(html, 8).filter((x) => !dutyBullets(html, 20).some((d) => d.replace(/…$/, "") === x.slice(0, d.replace(/…$/, "").length))).slice(0, 4).map((x) => clip(x, 170)),
    facts: { pay: parsePay(html), schedule: words(text, SCHEDULE, 4).map(cap), asks: words(text, ASKS, 4).map(cap), perks: perksOf(text) },
  };
}

/** Everything for one listing: { ok, source, text, bullets, facts } or { ok:false, reason }. */
export async function aboutJob({ listing, cfg }, fetchImpl = fetch) {
  const sourceId = String(listing.id).slice(String(listing.id).indexOf(":") + 1);
  try {
    const html = await descriptionHtml({ ats: cfg?.ats, token: cfg?.token, sourceId, url: listing.url }, fetchImpl);
    if (plain(html).trim().length < 40) return { ok: false, reason: "The employer's page has no description we can show." };
    return { ok: true, source: ["greenhouse", "lever", "ashby", "smartrecruiters", "amazon"].includes(cfg?.ats) ? cfg.ats : "page", ...summarize(html) };
  } catch (e) {
    return { ok: false, reason: "We couldn't read the description from the employer's site right now." };
  }
}

// Nov 28 (owner: "say what the company actually does and what the project might be"): a 2-sentence AI summary,
// (1) what the company does, (2) what this person would work on. Built ONLY from the posting + widely known facts about the
// company; labeled "AI summary" on the card; cached per job in job_gists so each job costs one call (~$0.001, Haiku).
// Any failure (no key, budget paused, AI busy) → null, and the card shows the employer's own sentences (gist()).
export function gistPrompt({ company, title, text }) {
  return `A college student is looking at this job posting and wants to know, fast, what the company does and what they would actually work on.

Company: ${company}
Job title: ${title}
Posting (may be cut off):
"""
${String(text || "").slice(0, 2200)}
"""

Write exactly 2 short sentences, 45 words total at most, plain words, no hype:
1. What ${company} does (its main products or services). Use the posting, or what is widely and reliably known about ${company}. If you are not sure, describe the team or business this job is in instead. Never guess.
2. What this person would actually work on day to day or the kind of project, taken from the posting.
No pay, no benefits, no requirements, no "this role is a great opportunity". Reply with the 2 sentences only.
If the posting is too short or vague to say what the work is, reply with exactly: SKIP`;
}
// Nov 28: the AI once answered "I don't have enough information…" and that showed on a card. Short postings skip the AI,
// "SKIP" / refusals are cached as "-" (never shown, never asked again), and anything that talks about itself is thrown out.
export const BAD_GIST = /\b(I (don't|do not|cannot|can't|am unable)|not enough (information|detail)|too (short|vague)|cut off|without more (details|information)|the posting (doesn't|does not)|as an AI|^SKIP)/i;
export async function aiGist({ id, company, title, text }, { db, callClaude }) {
  if (String(text || "").length < 300) return null;   // nothing for the AI to work from: the card uses the employer's own sentences
  try {
    const hit = await db.selectAsAdmin(`job_gists?select=gist&id=eq.${encodeURIComponent(id)}&limit=1`);
    if (hit?.[0]?.gist) return hit[0].gist === "-" || BAD_GIST.test(hit[0].gist) ? null : hit[0].gist;
  } catch { return null; }   // can't read the cache → don't spend money blind
  try {
    let g = String(await callClaude({ feature: "job_gist", prompt: gistPrompt({ company, title, text }), maxTokens: 140, temperature: 0.2 }) || "").replace(/\s+/g, " ").trim();
    if (BAD_GIST.test(g)) { await db.upsert("job_gists", [{ id, gist: "-", at: new Date().toISOString() }], "id").catch(() => {}); return null; }
    if (g.length < 30 || g.length > 420) return null;
    await db.upsert("job_gists", [{ id, gist: g, at: new Date().toISOString() }], "id").catch(() => {});
    return g;
  } catch { return null; }
}
