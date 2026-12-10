// lib/fairmet.js — "You talked to <Company>" on the STUDENT side (Dec 10 2026, owner: "if an employer scans their QR code,
// it goes to the student side, their career fair page and season board… once we have an app, notify them: congratulations
// on talking to <Company>, reflect on the conversation").
//
// When a recruiter scans a student's QR (lead_scan, first scan of that student by that company at that fair) we add a
// conversation to the student's Career Fair notes (user_jobs.fair_notes, the same list "I talked to them" writes), id
// "met-<lead id>", src "scan", nothing typed yet. So it shows on:
//   · /fair  : the booth is marked talked-to on the route, and the Follow-ups tab has it with "Reflect now"
//   · /season: the "Career fair conversations" card
//   · the bell on every page (orbit_count → `met`) + a one-time banner: "Congrats on talking to X! Reflect while it's fresh"
// A conversation stops nudging once the student writes anything in it, or taps "Not now" (seen: true), or after 14 days.
//
// Channels (notifyMet): in-app is the note itself; email goes out once per 3 h per student, only with follow-up reminders
// on (the sign-up box, unsubscribe = the same link). PUSH: no app yet. `PUSH_SENDERS` is where the app's sender goes
// (APNs/FCM with tokens saved per device); everything above already builds the title/body/url a push needs.
import fs from "node:fs";
import { fileURLToPath } from "node:url";

export const MET_DAYS = 14;
const SITE = "https://www.beatthepile.com";
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const norm = (s) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/\b(inc|llc|corp|corporation|co|company|ltd|the)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();

let FAIRS = null;
export function fairById(id) {
  try { FAIRS ||= new Map(JSON.parse(fs.readFileSync(fileURLToPath(new URL("../fair/fairs.json", import.meta.url)), "utf8")).fairs.map((f) => [f.id, f])); } catch { FAIRS = new Map(); }
  return id ? FAIRS.get(id) || null : null;
}

/** The note a scan adds. fair = the fairs.json row (or null). Same shape as cleanNote in api/me.js. */
export function metNote({ leadId, company, companyId, fair, at }) {
  const t = new Date(at || Date.now());
  // the company's id from this fair's own employer list, so the booth shows as talked-to on the route
  const hit = fair && Array.isArray(fair.companies) ? fair.companies.find((c) => norm(c.name) === norm(company)) : null;
  return {
    id: "met-" + String(leadId).replace(/[^a-z0-9-]/gi, "").slice(0, 30),
    company: clean(hit?.name || company || "A company", 100), companyId: hit?.id || clean(companyId, 80) || null,
    fair: fair ? clean(fair.name, 80) : null, contact: "", contactEmail: "", said: "", feel: "good", roles: "",
    talkedAt: t.toISOString(), followUpAt: new Date(t.getTime() + 24 * 36e5).toISOString(), done: false,
    src: "scan", seen: false,
  };
}

/** Add a scan to the student's notes. Returns the new list, or null when nothing changes (already there, or the student
 *  already wrote notes for this company at this fair: that one gets `scanned: true` instead of a second card). */
export function addMet(notes, note, max = 400) {
  const list = Array.isArray(notes) ? notes.slice() : [];
  if (list.some((n) => n.id === note.id)) return null;
  const same = list.findIndex((n) => norm(n.company) === norm(note.company) && (n.fair || null) === (note.fair || null));
  if (same >= 0) { if (list[same].scanned) return null; list[same] = { ...list[same], scanned: true }; return list; }
  if (list.length >= max) return null;
  list.unshift(note);
  return list;
}

/** Conversations still asking for a reflection: from a scan, nothing written, not dismissed, under 14 days old. */
export function pendingMet(notes, now = Date.now()) {
  return (Array.isArray(notes) ? notes : []).filter((n) => n && n.src === "scan" && !n.seen && !n.done && !String(n.said || "").trim()
    && !n.contact && now - Date.parse(n.talkedAt) < MET_DAYS * 864e5);
}

/** What every channel says (bell, banner, email, and a push once there's an app). */
export function nudge(note) {
  return { kind: "fair_met", id: note.id, title: `Congrats on talking to ${note.company}!`,
    body: "Reflect on the conversation while it's fresh: who you met, what they said, and what to follow up on.",
    url: `/fair/?tab=follow&note=${encodeURIComponent(note.id)}` };
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export function metEmail(note, unsubToken) {
  const n = nudge(note), unsub = `${SITE}/api/me?unsub=${encodeURIComponent(unsubToken)}`, url = SITE + n.url;
  const html = `<!doctype html><body style="margin:0;background:#F6F7F9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#060A2C">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border:1px solid #E3E7ED;border-radius:12px" cellpadding="0" cellspacing="0"><tr><td style="padding:22px 24px">
<div style="font-weight:700;color:#4A7000;font-size:14px">Beat the Pile</div>
<h1 style="font-size:20px;margin:10px 0 6px">${esc(n.title)}</h1>
<p style="margin:0 0 12px;color:#1A2230;font-size:15px;line-height:1.5">${esc(note.company)} scanned your QR${note.fair ? ` at ${esc(note.fair)}` : ""}. Take two minutes now: write down who you talked to, what they said about roles, and anything you promised to send. It's saved in your Career Fair follow-ups and My Season.</p>
<p style="margin:18px 0 6px"><a href="${url}" style="background:#4A7000;color:#fff;text-decoration:none;font-weight:600;padding:10px 16px;border-radius:8px;display:inline-block">Write my notes</a></p>
<p style="color:#5B6675;font-size:13px;margin:12px 0 0">We'll draft a thank-you email from your notes when it's time to follow up.</p>
</td></tr></table>
<p style="color:#5E6A80;font-size:12px;margin:14px 0 0">You get this because follow-up reminders are on. <a href="${unsub}" style="color:#3D4A60">Unsubscribe</a> · <a href="${SITE}/u/#settings" style="color:#3D4A60">Email settings</a><br>Beat the Pile, a service of CuzzoCore LLC${process.env.MAIL_ADDRESS ? " · " + process.env.MAIL_ADDRESS : ""}</p>
</td></tr></table></body>`;
  const text = `${n.title}\n\n${note.company} scanned your QR${note.fair ? ` at ${note.fair}` : ""}. Write down who you talked to and what they said while it's fresh:\n${url}\n\nUnsubscribe: ${unsub}\n`;
  return { subject: n.title, html, text, unsub };
}

/** Push senders for the future app: each is async (uid, msg) => void. Empty until the app ships. */
export const PUSH_SENDERS = [];

/**
 * A recruiter just scanned uid. deps: { mutate, sendEmail, emailFor, rateOk, now }
 * Never throws: the recruiter's scan must not fail because of the student's side.
 */
export async function notifyMet(uid, info, deps) {
  const out = { note: false, email: false, push: 0 };
  try {
    const note = metNote({ ...info, at: deps.now || Date.now() });
    let row = null, added = false;
    const r = await deps.mutate(uid, (cur) => { row = cur; const next = addMet(cur.fair_notes, note); if (!next) return { error: "same" }; added = next[0]?.id === note.id; return { fair_notes: next }; });
    out.note = !r?.error;
    if (!added) return out;                          // already there, or folded into the student's own notes: no nudge
    const msg = nudge(note);
    if (row?.remind_email === true && row.remind_unsub && process.env.RESEND_API_KEY && deps.sendEmail && deps.emailFor
        && (!deps.rateOk || await deps.rateOk(`metmail:${uid}`, 3 * 3600, 1))) {
      const to = await deps.emailFor(uid).catch(() => null);
      if (to) { await deps.sendEmail(to, metEmail(note, row.remind_unsub)); out.email = true; }
    }
    for (const send of PUSH_SENDERS) { try { await send(uid, msg); out.push++; } catch {} }
  } catch {}
  return out;
}
