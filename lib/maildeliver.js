// Dec 10 2026 (owner: "the access code goes to spam… fix it all"): sign-in codes leave Clerk's shared senders.
//
// Clerk lets us switch off "Delivered by Clerk" per email template and instead sends us an `email.created` webhook with the
// exact email it would have sent (subject, HTML, plain text, the code). We hand that to our own transactional sender:
//   Postmark when POSTMARK_TOKEN is set (transactional-only service, the usual pick for login codes), else Resend.
// Nothing changes until BOTH are true: CLERK_EMAIL_WEBHOOK_SECRET is set in Vercel AND the template's "Delivered by Clerk" is
// off in the Clerk dashboard. Emails Clerk still delivers itself (delivered_by_clerk true) are never sent twice.
import crypto from "node:crypto";

const MAX_SKEW_S = 5 * 60;

/** Svix signature check (Clerk webhooks): HMAC-SHA256 of `${id}.${timestamp}.${body}` with the base64 secret after "whsec_". */
export function verifySvix(raw, headers, secret, nowS = Math.floor(Date.now() / 1000)) {
  const h = (k) => headers[k] || headers[k.toLowerCase()] || "";
  const id = h("svix-id"), ts = h("svix-timestamp"), sigs = h("svix-signature");
  if (!secret || !id || !ts || !sigs || typeof raw !== "string") return false;
  if (!/^\d+$/.test(ts) || Math.abs(nowS - Number(ts)) > MAX_SKEW_S) return false;
  let key; try { key = Buffer.from(String(secret).replace(/^whsec_/, ""), "base64"); } catch { return false; }
  const want = crypto.createHmac("sha256", key).update(`${id}.${ts}.${raw}`).digest();
  return String(sigs).split(" ").some((p) => {
    const [v, s] = p.split(","); if (v !== "v1" || !s) return false;
    let got; try { got = Buffer.from(s, "base64"); } catch { return false; }
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  });
}

/** The email Clerk asked us to deliver, or null when Clerk delivers it itself / it isn't an email. */
export function clerkEmail(evt) {
  if (!evt || evt.type !== "email.created" || !evt.data) return null;
  const d = evt.data;
  if (d.delivered_by_clerk !== false) return null;
  const to = String(d.to_email_address || "").trim();
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(to)) return null;
  const subject = String(d.subject || "").slice(0, 200);
  const html = d.body ? String(d.body) : "";
  const code = d.data && d.data.otp_code ? String(d.data.otp_code) : "";
  const text = d.body_plain ? String(d.body_plain)
    : code ? `Your Beat the Pile code is ${code}. It expires soon.\n\nDidn't ask for this? Ignore this email.`
    : html.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  if (!subject || (!html && !text)) return null;
  return { to, subject, html, text, slug: String(d.slug || ""), transactional: true };
}

export const CODE_FROM = () => process.env.CODE_FROM || "Beat the Pile <noreply@beatthepile.com>";
export const REPLY = () => process.env.REMIND_REPLY_TO || "support@beatthepile.com";

/** Send one transactional email (a code, a sign-in notice). Postmark if configured, else Resend. Throws on failure. */
export async function sendTransactional(mail, f = fetch) {
  if (process.env.POSTMARK_TOKEN) {
    const r = await f("https://api.postmarkapp.com/email", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", "X-Postmark-Server-Token": process.env.POSTMARK_TOKEN },
      body: JSON.stringify({ From: mail.from || CODE_FROM(), To: mail.to, ReplyTo: REPLY(), Subject: mail.subject,
        HtmlBody: mail.html || undefined, TextBody: mail.text || undefined, MessageStream: process.env.POSTMARK_STREAM || "outbound",
        TrackOpens: false, TrackLinks: "None" }),
    });
    if (!r.ok) throw new Error(`Postmark ${r.status}`);
    return "postmark";
  }
  if (!process.env.RESEND_API_KEY) throw new Error("no email sender configured");
  const r = await f("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: mail.from || CODE_FROM(), to: [mail.to], reply_to: REPLY(), subject: mail.subject, html: mail.html || undefined, text: mail.text }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}`);
  return "resend";
}

/** Read the raw request body (needed for the signature). Falls back to what the platform already parsed. */
export async function rawBody(req) {
  if (typeof req.rawBody === "string") return req.rawBody;
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody.toString("utf8");
  if (req.readable && !req.readableEnded && typeof req.on === "function") {
    const s = await new Promise((ok) => { const parts = []; const t = setTimeout(() => ok(null), 3000);
      req.on("data", (c) => parts.push(Buffer.from(c))); req.on("end", () => { clearTimeout(t); ok(Buffer.concat(parts).toString("utf8")); });
      req.on("error", () => { clearTimeout(t); ok(null); }); });
    if (s) return s;
  }
  const b = req.body;
  if (typeof b === "string") return b;
  if (Buffer.isBuffer(b)) return b.toString("utf8");
  return b ? JSON.stringify(b) : "";
}

/** POST /api/me?clerkmail=1 : Clerk's email.created webhook. Always answers fast; Svix retries on non-2xx. */
export async function clerkMailHook(req, res, f = fetch) {
  const secret = process.env.CLERK_EMAIL_WEBHOOK_SECRET;
  if (!secret) return res.status(503).json({ error: "Not switched on" });
  const raw = await rawBody(req);
  if (!verifySvix(raw, req.headers || {}, secret)) return res.status(401).json({ error: "Bad signature" });
  let evt; try { evt = JSON.parse(raw); } catch { return res.status(400).json({ error: "Bad JSON" }); }
  const mail = clerkEmail(evt);
  if (!mail) return res.status(200).json({ skipped: true });
  try { const via = await sendTransactional(mail, f); console.log("[clerkmail] sent", mail.slug, via); return res.status(200).json({ sent: true, via }); }
  catch (e) { console.warn("[clerkmail] failed", mail.slug, e.message); return res.status(502).json({ error: "Send failed" }); }
}
