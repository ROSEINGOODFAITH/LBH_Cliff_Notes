/**
 * Email adapter: the "you're approved, here is your Key" email that goes out
 * when the admin taps Approve on the Waitlist.
 *
 * REAL → the Gmail mailer CLIFF NOTES already uses (src/lib/gmail.ts, the
 *        GMAIL_* values). MOCK → nothing is sent; the admin is told to copy
 *        the link and send it by hand.
 *
 * Unlike the other Key adapters this one is NOT held back by KEY_MOCK: the
 * live site runs with KEY_MOCK=1 (Shopify, PayPal and the receipt reader on
 * hold) and approving must still email the Key. Its own switches:
 *   - KEY_EMAIL=off   → never send
 *   - MOCK=1          → the repo-wide demo flag, never send
 *   - GMAIL_CLIENT_ID + GMAIL_CLIENT_SECRET + GMAIL_REFRESH_TOKEN must be set
 *
 * The message builder and the failure wording are pure and unit tested
 * (tests/key-approval.test.ts). The network is never tested, and neither the
 * invite link nor the message body is ever logged.
 */
import { KEY_CONFIG } from "../config";
import { envSet } from "./mode";

export interface KeyEmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export type KeyEmailResult = { sent: true; ref: string | null } | { sent: false; reason: string };

export interface KeyEmailAdapter {
  readonly live: boolean;
  send(msg: KeyEmailMessage): Promise<KeyEmailResult>;
}

/* ------------------------------------------------------------- the gate */

const GMAIL_VARS = ["GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"] as const;

/** Why the approval email is not live right now, in plain words (null = it is live). */
export function keyEmailOffReason(): string | null {
  if (process.env.NODE_ENV === "test") return "Email is off while tests run.";
  if ((process.env.KEY_EMAIL ?? "").trim().toLowerCase() === "off") return "Email is switched off on this site (KEY_EMAIL=off).";
  if (process.env.MOCK === "1") return "This site is in demo mode (MOCK=1), so no email goes out.";
  if (!envSet(...GMAIL_VARS)) return "Gmail isn't connected on this site.";
  return null;
}

/** KEY_MOCK alone does NOT turn this off — see the note at the top. */
export function keyEmailLive(): boolean {
  return keyEmailOffReason() === null;
}

/* ------------------------------------------------ pure: the approval email */

/** Dates in the email read in Pacific time (the House's clock). */
const EMAIL_TIME_ZONE = "America/Los_Angeles";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Visible HTML text: escaped, with proper apostrophes. */
const typeset = (v: string) => esc(v).replace(/'/g, "&rsquo;");

/** "Sunday, December 13" */
export function emailDate(d: Date): string {
  return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: EMAIL_TIME_ZONE });
}

export const APPROVAL_EMAIL_SUBJECT = "You're approved. Your Key is inside.";
export const APPROVAL_EMAIL_FROM_NAME = "Laurel Bath House";

/**
 * The approval email. No percentages, no dollar figures, no promises about
 * earnings or about the company — only: you're approved, here is your Key,
 * it works once, and when it expires. The link appears once in each version.
 */
export function buildApprovalEmail(args: { link: string; expiresAt: Date; handle?: string | null; expiryDays?: number }): { subject: string; text: string; html: string } {
  const days = args.expiryDays ?? KEY_CONFIG.invites.expiryDays;
  const handle = (args.handle ?? "").replace(/^@/, "").replace(/[^A-Za-z0-9._]/g, "").slice(0, 40);
  const looked = handle ? `We looked at @${handle} by hand, and we'd like you in the Creator Army.` : "We looked at your audience by hand, and we'd like you in the Creator Army.";
  const opens = "Your Key is below. It opens your account.";
  const once = `It works once, and it is yours alone. It expires in ${days} day${days === 1 ? "" : "s"}, on ${emailDate(args.expiresAt)}.`;
  const steps = "Opening it takes a couple of minutes: make your login, confirm your handle, and your link and your code are waiting on the other side.";
  const ignore = "If you didn't ask to join, you can ignore this email.";

  const text = [
    "LAUREL BATH HOUSE · THE KEY",
    "",
    "You're approved.",
    "",
    looked,
    "",
    opens,
    "",
    "Open your Key:",
    args.link,
    "",
    once,
    "",
    steps,
    "",
    "Grow it together. Split it together.",
    "",
    "Laurel Bath House",
    "",
    ignore,
    "",
  ].join("\n");

  const serif = "Georgia, 'Times New Roman', serif";
  const sans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${esc(APPROVAL_EMAIL_SUBJECT)}</title>
</head>
<body style="margin:0;padding:0;background:#0b0a09;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#0b0a09;">We looked by hand, and we&rsquo;d like you in the Creator Army. Your Key is inside.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0b0a09;">
<tr><td align="center" style="padding:28px 14px 36px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
<tr><td align="center" style="padding:0 0 22px;font-family:${sans};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#b3a998;">Laurel Bath House &nbsp;&middot;&nbsp; The Key</td></tr>
<tr><td align="center" style="padding:0 0 10px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="56" height="78" align="center" valign="middle" bgcolor="#e6c780" style="width:56px;height:78px;border-radius:28px 28px 8px 8px;background:#e6c780;background-image:linear-gradient(160deg,#f3dfa4,#c39a4c);">
<div style="width:16px;height:16px;border-radius:16px;background:#0b0a09;margin:0 auto;font-size:0;line-height:0;">&nbsp;</div>
<div style="width:8px;height:20px;background:#0b0a09;margin:0 auto;font-size:0;line-height:0;">&nbsp;</div>
</td></tr></table>
</td></tr>
<tr><td align="center" style="padding:14px 0 6px;font-family:${serif};font-size:40px;line-height:44px;color:#f2e8d5;">You&rsquo;re <i style="color:#e6c780;">approved.</i></td></tr>
<tr><td align="center" style="padding:0 0 24px;font-family:${sans};font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#b3a998;">By invitation</td></tr>
<tr><td style="background:#f5f1ea;border-radius:20px;padding:26px 24px 28px;">
<p style="margin:0 0 14px;font-family:${sans};font-size:16px;line-height:24px;color:#1a1714;">${typeset(looked)}</p>
<p style="margin:0 0 22px;font-family:${sans};font-size:16px;line-height:24px;color:#1a1714;">${typeset(opens)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#0b0a09" style="border-radius:999px;background:#0b0a09;">
<a href="${esc(args.link)}" style="display:block;padding:17px 20px;font-family:${sans};font-size:16px;font-weight:600;line-height:20px;color:#e6c780;text-decoration:none;border-radius:999px;">Open your Key</a>
</td></tr></table>
<p style="margin:22px 0 14px;font-family:${sans};font-size:14px;line-height:21px;color:#4f4840;">${typeset(once)}</p>
<p style="margin:0;font-family:${sans};font-size:14px;line-height:21px;color:#4f4840;">${typeset(steps)}</p>
</td></tr>
<tr><td align="center" style="padding:26px 10px 6px;font-family:${serif};font-style:italic;font-size:22px;line-height:28px;color:#e6c780;">Grow it together.<br>Split it together.</td></tr>
<tr><td align="center" style="padding:14px 10px 0;font-family:${sans};font-size:12px;line-height:18px;color:#8f8576;">Laurel Bath House<br>${typeset(ignore)}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
  return { subject: APPROVAL_EMAIL_SUBJECT, text, html };
}

/* --------------------------------------------- pure: why a send failed */

/** Turn a mailer error into one plain sentence for the admin. Never includes the message or the link. */
export function emailFailureReason(err: unknown): string {
  const e = (err ?? {}) as { name?: string; status?: number; body?: string; message?: string };
  const detail = `${e.body ?? ""} ${e.message ?? ""}`;
  if (e.name === "GmailNotConfiguredError") return "Gmail isn't connected on this site.";
  if (e.name === "KeyEmailTimeout") return "Gmail didn't answer in time. Check the Sent folder before you send it yourself.";
  if (/invalid_grant|invalid_client|unauthorized_client/i.test(detail) || e.status === 401) return "The Gmail connection has expired. Reconnect Gmail, then tap Resend.";
  if (e.status === 403) return "Gmail refused to send from this account (permission).";
  if (e.status === 429) return "Gmail is busy right now. Wait a minute, then tap Resend.";
  if (e.status === 400) return "Gmail didn't accept that email address.";
  if (typeof e.status === "number" && e.status >= 500) return "Gmail had a problem on its side. Wait a minute, then tap Resend.";
  if (typeof e.status === "number") return `Gmail returned an error (code ${e.status}).`;
  return "We couldn't reach Gmail.";
}

/* -------------------------------------------------------------- adapters */

/** MOCK: sends nothing. Keeps a short in-memory record (who + subject only) for tests. */
export const mockKeyEmailOutbox: Array<{ to: string; subject: string }> = [];

export const mockKeyEmail: KeyEmailAdapter = {
  live: false,
  async send(msg) {
    mockKeyEmailOutbox.push({ to: msg.to, subject: msg.subject });
    if (mockKeyEmailOutbox.length > 50) mockKeyEmailOutbox.shift();
    return { sent: false, reason: keyEmailOffReason() ?? "Email is off." };
  },
};

const SEND_TIMEOUT_MS = 15_000;

export const realKeyEmail: KeyEmailAdapter = {
  live: true,
  async send(msg) {
    try {
      const { sendEmail } = await import("@/lib/gmail");
      const timeout = new Promise<never>((_, reject) => {
        const t = setTimeout(() => reject(Object.assign(new Error("timeout"), { name: "KeyEmailTimeout" })), SEND_TIMEOUT_MS);
        (t as { unref?: () => void }).unref?.();
      });
      const sent = await Promise.race([sendEmail({ to: msg.to, subject: msg.subject, body: msg.text, html: msg.html, fromName: APPROVAL_EMAIL_FROM_NAME }), timeout]);
      return { sent: true, ref: sent?.id ?? null };
    } catch (e) {
      return { sent: false, reason: emailFailureReason(e) };
    }
  },
};

export function keyEmail(): KeyEmailAdapter {
  return keyEmailLive() ? realKeyEmail : mockKeyEmail;
}
