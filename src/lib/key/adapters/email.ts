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
import { pathFigures, type PathFigures } from "../path";
import { headlineParts, inviteBonusCopy, inviteOfferLive, type InviteBonusCopy } from "../invite-bonus";
import { envSet } from "./mode";
import { APP_ORIGIN } from "../canonical-host";

export interface KeyEmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Optional: replies go here instead of the sending mailbox (the "your video is approved" email: the owner's address). */
  replyTo?: string;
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

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Visible HTML text: escaped, with proper apostrophes. */
const typeset = (v: string) => esc(v).replace(/'/g, "&rsquo;");

/** "Sunday, December 13", in the House's time zone (KEY_CONFIG.timeZone, Pacific), the same clock every Key screen uses (src/lib/key/time.ts). */
export function emailDate(d: Date): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: KEY_CONFIG.timeZone }).format(d);
}

export const APPROVAL_EMAIL_SUBJECT = "You're approved. Here's what your Key opens.";
export const APPROVAL_EMAIL_FROM_NAME = "Laurel Bath House";

/**
 * The only numbers the email may show: the link rate, the Ulta receipt rate,
 * the in-store video bonus, the bottles that unlock the VIP Ulta box, how many
 * top sellers split the pot and the pot's rate. All of them come from
 * pathFigures() (path.ts), which reads KEY_CONFIG.
 */
export function approvalEmailFigures(own?: { linkRate?: number | null; ultaRate?: number | null } | null): PathFigures {
  const f = pathFigures();
  // A pre-built member's own rate, when one was set for them, replaces the standard one in their email.
  const pct = (rate: number) => `${Number((rate * 100).toFixed(2))}%`;
  return { ...f, linkRate: typeof own?.linkRate === "number" ? pct(own.linkRate) : f.linkRate, ultaRate: typeof own?.ultaRate === "number" ? pct(own.ultaRate) : f.ultaRate };
}

/**
 * What the Key opens: [lead, rest]. Short on purpose, and the same path every
 * screen shows (scent, sell to unlock the box, the approved-video bonus). No
 * other numbers, no promised outcomes.
 */
export function approvalEmailBenefits(own?: Parameters<typeof approvalEmailFigures>[0]): Array<[string, string]> {
  const f = approvalEmailFigures(own);
  const bottles = `${f.unlockBottles} ${f.unlockBottles === 1 ? "bottle" : "bottles"}`;
  return [
    ["Get paid on every bottle you sell:", `${f.linkRate} through your link, ${f.ultaRate} on Ulta receipts.`],
    ["Pick your scent, on the House:", "we send a 50ml bottle."],
    [`Sell ${bottles}:`, `your ${KEY_CONFIG.path.vipBoxName} unlocks.`],
    [`${f.videoBonus} per approved video`, `filmed inside ${KEY_CONFIG.inStoreVideo.selectStores}. Only approved videos are paid.`],
    ["The pot:", `Laurel Bath House adds ${f.potRate} of every sale, and every quarter the top ${f.topN} sellers split it.`],
    ["The Big Win:", "if Laurel Bath House is ever sold, in whole or in part, the army shares in that sale."],
  ];
}

/** The public terms page (KEY_CONFIG.termsPath) on the same origin as a link in the email. */
export function termsUrlFor(link: string): string {
  const origin = /^https?:\/\/[^/?#]+/i.exec(link.trim())?.[0] ?? APP_ORIGIN;
  return `${origin}${KEY_CONFIG.termsPath}`;
}

/**
 * The approval email: you're approved, what the Key opens (six short lines:
 * the money, the three stops of the path, the pot, The Big Win — stamped
 * "not available yet" while KEY_CONFIG.bigWin.stamp is set), one button,
 * it works once, when it expires. The only figures are the ones in
 * approvalEmailFigures, plus the invite bonus amount in its one highlighted
 * line while that offer is on (`inviteOffer`, default: KEY_CONFIG.inviteBonus
 * when inviteOfferLive(); pass null to leave it out); "if … is ever sold" stays conditional; "Terms apply."
 * is always there. The link appears once in each version.
 */
export function buildApprovalEmail(args: { link: string; expiresAt: Date; handle?: string | null; expiryDays?: number; prebuilt?: { code?: string | null; linkRate?: number | null; ultaRate?: number | null } | null; inviteOffer?: InviteBonusCopy | null; termsUrl?: string }): { subject: string; text: string; html: string } {
  const days = args.expiryDays ?? KEY_CONFIG.invites.expiryDays;
  const handle = (args.handle ?? "").replace(/^@/, "").replace(/[^A-Za-z0-9._]/g, "").slice(0, 40);
  // A pre-built account (added by the team, for someone already selling): a different opening, and their code stays theirs.
  const looked = args.prebuilt ? "You've been selling with us already. We built your account so you can keep going, and earn more." : handle ? `We looked at @${handle} by hand, and we'd like you in the Creator Army.` : "We looked at your audience by hand, and we'd like you in the Creator Army.";
  const keptCode = (args.prebuilt?.code ?? "").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 30);
  const kept = keptCode ? `Your code ${keptCode} still works. Nothing changes for your audience.` : null;
  const opensLabel = "What your Key opens";
  const benefits = approvalEmailBenefits(args.prebuilt);
  const once = `It works once, and it is yours alone. It expires in ${days} day${days === 1 ? "" : "s"}, on ${emailDate(args.expiresAt)}.`;
  // Onboarding is link-first; the scent is optional and comes last.
  const steps = "It takes about a minute: make your login, get your link and code, then pick your scent.";
  const terms = "Terms apply.";
  // "Terms apply." links to The details on the same address as their Key (a public page: it opens signed out).
  const termsUrl = args.termsUrl ?? termsUrlFor(args.link);
  const ignore = "If you didn't ask to join, you can ignore this email.";
  // The invite bonus, while it is on: one highlighted line (headline + its one condition), the same words as every screen.
  const offer = args.inviteOffer === undefined ? (inviteOfferLive() ? inviteBonusCopy() : null) : args.inviteOffer;
  const [offerLead, offerGold] = offer ? headlineParts(offer.headline) : ["", ""];

  // The Big Win is not live: its line carries the stamp (KEY_CONFIG.bigWin.stamp), in both versions.
  const stamp = KEY_CONFIG.bigWin.stamp;
  const isBigWin = (lead: string) => lead.startsWith(KEY_CONFIG.terms.bigWin);
  const textLine = (lead: string, rest: string) => (stamp && isBigWin(lead) ? `- ${lead.replace(/:$/, "")} [${stamp}]: ${rest}` : `- ${lead} ${rest}`);

  const text = [
    "LAUREL BATH HOUSE · THE KEY",
    "",
    "You're approved.",
    "",
    looked,
    "",
    ...(kept ? [kept, ""] : []),
    `${opensLabel.toUpperCase()}`,
    "",
    ...benefits.map(([lead, rest]) => textLine(lead, rest)),
    "",
    ...(offer ? [`${offer.headline.toUpperCase()} ${offer.sub}`, ""] : []),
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
    `${terms} ${termsUrl}`,
    ignore,
    "",
  ].join("\n");

  const serif = "Georgia, 'Times New Roman', serif";
  const sans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
  const stampHtml = stamp
    ? `<span style="display:inline-block;margin:4px 0 4px;padding:4px 8px;border:2px solid #a8321f;border-radius:4px;font-family:'Courier New',Courier,monospace;font-size:12px;font-weight:700;letter-spacing:1px;line-height:16px;color:#a8321f;">${esc(stamp)}</span>`
    : "";
  const rows = benefits
    .map(([lead, rest]) =>
      stamp && isBigWin(lead)
        ? `<tr><td width="20" valign="top" style="width:20px;padding:0 0 11px;font-family:${sans};font-size:11px;line-height:22px;color:#b48a3e;">&#9670;</td><td valign="top" style="padding:0 0 11px;font-family:${sans};font-size:15px;line-height:22px;color:#4f4840;"><b style="color:#1a1714;">${typeset(lead.replace(/:$/, ""))}</b><br>${stampHtml}<br>${typeset(rest)}</td></tr>`
        : `<tr><td width="20" valign="top" style="width:20px;padding:0 0 11px;font-family:${sans};font-size:11px;line-height:22px;color:#b48a3e;">&#9670;</td><td valign="top" style="padding:0 0 11px;font-family:${sans};font-size:15px;line-height:22px;color:#1a1714;"><b>${typeset(lead)}</b> ${typeset(rest)}</td></tr>`,
    )
    .join("\n");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${esc(APPROVAL_EMAIL_SUBJECT)}</title>
</head>
<body style="margin:0;padding:0;background:#0b0a09;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#0b0a09;">Get paid on every bottle, pick your scent on the House, and more. Your Key is inside.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0b0a09;">
<tr><td align="center" style="padding:24px 14px 34px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
<tr><td align="center" style="padding:0 0 16px;font-family:${sans};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#b3a998;">Laurel Bath House &nbsp;&middot;&nbsp; The Key</td></tr>
<tr><td align="center" style="padding:0 0 4px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="40" height="56" align="center" valign="middle" bgcolor="#e6c780" style="width:40px;height:56px;border-radius:20px 20px 6px 6px;background:#e6c780;background-image:linear-gradient(160deg,#f3dfa4,#c39a4c);">
<div style="width:12px;height:12px;border-radius:12px;background:#0b0a09;margin:0 auto;font-size:0;line-height:0;">&nbsp;</div>
<div style="width:6px;height:14px;background:#0b0a09;margin:0 auto;font-size:0;line-height:0;">&nbsp;</div>
</td></tr></table>
</td></tr>
<tr><td align="center" style="padding:10px 0 18px;font-family:${serif};font-size:38px;line-height:42px;color:#f2e8d5;">You&rsquo;re <i style="color:#e6c780;">approved.</i></td></tr>
<tr><td style="background:#f5f1ea;border-radius:20px;padding:24px 22px 26px;">
<p style="margin:0 0 18px;font-family:${sans};font-size:16px;line-height:24px;color:#1a1714;">${typeset(looked)}</p>${kept ? `\n<p style="margin:0 0 18px;font-family:${sans};font-size:16px;line-height:24px;color:#1a1714;">${typeset(kept)}</p>` : ""}
<p style="margin:0 0 10px;font-family:${sans};font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#8a6420;">${typeset(opensLabel)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${rows}
</table>${
    offer
      ? `\n<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 14px;"><tr><td bgcolor="#0b0a09" style="border-radius:14px;background:#0b0a09;border:1.5px solid #c39a4c;padding:13px 16px;font-family:${sans};font-size:14px;line-height:20px;color:#cfc5b4;"><span style="font-family:${serif};font-size:21px;line-height:26px;color:#f2e8d5;">${typeset(offerLead)}${offerGold ? ` <span style="color:#e6c780;">${typeset(offerGold)}</span>` : ""}</span><br>${typeset(offer.sub)}</td></tr></table>`
      : ""
  }
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:9px;"><tr><td align="center" bgcolor="#0b0a09" style="border-radius:999px;background:#0b0a09;">
<a href="${esc(args.link)}" style="display:block;padding:17px 20px;font-family:${sans};font-size:16px;font-weight:600;line-height:20px;color:#e6c780;text-decoration:none;border-radius:999px;">Open your Key</a>
</td></tr></table>
<p style="margin:20px 0 12px;font-family:${sans};font-size:14px;line-height:21px;color:#4f4840;">${typeset(once)}</p>
<p style="margin:0;font-family:${sans};font-size:14px;line-height:21px;color:#4f4840;">${typeset(steps)}</p>
</td></tr>
<tr><td align="center" style="padding:24px 10px 6px;font-family:${serif};font-style:italic;font-size:22px;line-height:28px;color:#e6c780;">Grow it together.<br>Split it together.</td></tr>
<tr><td align="center" style="padding:14px 10px 0;font-family:${sans};font-size:12px;line-height:18px;color:#8f8576;">Laurel Bath House<br><a href="${esc(termsUrl)}" style="color:#8f8576;text-decoration:underline;">${typeset(terms)}</a> ${typeset(ignore)}</td></tr>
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
      const sent = await Promise.race([sendEmail({ to: msg.to, subject: msg.subject, body: msg.text, html: msg.html, fromName: APPROVAL_EMAIL_FROM_NAME, ...(msg.replyTo ? { replyTo: msg.replyTo } : {}) }), timeout]);
      return { sent: true, ref: sent?.id ?? null };
    } catch (e) {
      return { sent: false, reason: emailFailureReason(e) };
    }
  },
};

export function keyEmail(): KeyEmailAdapter {
  return keyEmailLive() ? realKeyEmail : mockKeyEmail;
}
