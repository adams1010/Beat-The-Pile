// lib/push.js — Dec 11: phone push notifications for the Beat the Pile app (mobile/, Expo).
// The app asks permission, gets an Expo push token and saves it here (POST /api/me {action:"push_register"}).
// Server code calls sendPush(uids, {title, body, url}) to reach every phone those people signed in on.
// Expo's push service (exp.host) forwards to Apple/Google. Tokens Expo says are dead are removed.
// Nothing calls sendPush yet: each email that should become a push gets wired in its own small change.
import { db } from "./db.js";

const TOKEN_RE = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,100}\]$/;
export const cleanPushToken = (t) => (typeof t === "string" && TOKEN_RE.test(t.trim()) ? t.trim() : null);
const PLATFORMS = new Set(["ios", "android"]);
const MAX_PER_USER = 10;   // phones/tablets per account; the oldest falls off

/** Save (or move) a token to this user. A token belongs to one account: signing in as someone else on the same phone moves it. */
export async function registerPush(uid, body = {}) {
  const token = cleanPushToken(body.token);
  if (!token) return { error: "That isn't a push token", status: 400 };
  const platform = PLATFORMS.has(body.platform) ? body.platform : null;
  const now = new Date().toISOString();
  await db.upsert("push_tokens", [{ token, clerk_user_id: uid, platform, last_seen_at: now }], "token");
  const mine = await db.selectAsAdmin(`push_tokens?clerk_user_id=eq.${encodeURIComponent(uid)}&select=token,last_seen_at&order=last_seen_at.desc&limit=50`);
  for (const old of (mine || []).slice(MAX_PER_USER)) await db.deleteRows(`push_tokens?token=eq.${encodeURIComponent(old.token)}`);
  return { ok: true };
}

/** Sign-out on the phone: forget this token (only if it is this user's). */
export async function unregisterPush(uid, body = {}) {
  const token = cleanPushToken(body.token);
  if (!token) return { error: "That isn't a push token", status: 400 };
  await db.deleteRows(`push_tokens?token=eq.${encodeURIComponent(token)}&clerk_user_id=eq.${encodeURIComponent(uid)}`);
  return { ok: true };
}

const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);
/** Only links into our own site/app; anything else opens the app home. */
export const safeUrl = (u) => (typeof u === "string" && /^\/(?!\/)[A-Za-z0-9/_\-?=&.#%]*$/.test(u) ? u : "/");

/**
 * Send one notification to every phone of these users. Returns { sent, removed }.
 * Never throws on a push-service hiccup (email stays the fallback); logs instead.
 */
export async function sendPush(uids, { title, body, url } = {}) {
  const ids = [...new Set([].concat(uids || []).filter((x) => typeof x === "string" && x))];
  if (!ids.length || !title) return { sent: 0, removed: 0 };
  const rows = [];
  for (let i = 0; i < ids.length; i += 100) {
    const list = ids.slice(i, i + 100).map(encodeURIComponent).join(",");
    rows.push(...((await db.selectAsAdmin(`push_tokens?clerk_user_id=in.(${list})&select=token`)) || []));
  }
  const tokens = [...new Set(rows.map((r) => r.token))];
  const msg = { title: clip(title, 80), body: clip(body, 180), data: { url: safeUrl(url) }, sound: "default" };
  let sent = 0; const dead = [];
  for (let i = 0; i < tokens.length; i += 100) {          // Expo takes up to 100 messages per request
    const batch = tokens.slice(i, i + 100);
    try {
      const r = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json",
                   ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}) },
        body: JSON.stringify(batch.map((to) => ({ to, ...msg }))),
      });
      if (!r.ok) { console.warn("[push] expo", r.status); continue; }
      const out = (await r.json())?.data || [];
      out.forEach((t, k) => {
        if (t?.status === "ok") sent++;
        else if (t?.details?.error === "DeviceNotRegistered") dead.push(batch[k]);
      });
    } catch (e) { console.warn("[push] send failed:", e.message); }
  }
  for (const t of dead) await db.deleteRows(`push_tokens?token=eq.${encodeURIComponent(t)}`);
  return { sent, removed: dead.length };
}
