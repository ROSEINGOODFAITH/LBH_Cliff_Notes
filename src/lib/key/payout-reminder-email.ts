/**
 * "One thing before we can pay you" (David, Dec 29 2026): the short reminder a creator gets when
 * "Approve & pay all" had to skip them because nothing usable is on file for how to pay them
 * (they never chose, or they picked PayPal/Venmo with no working email / phone / @handle).
 * Their money is NOT paid and NOT moved: it waits, and goes out with the next payout once they choose.
 *
 * Pure: the words and the who-gets-one decision. The three buttons are the approval email's own
 * (instore-approved-email.ts), into /key/payout with the option picked; or they just reply
 * (Reply-To is the owner's address). The wiring is payout-reminder-service.ts.
 * Unit tested in tests/key-payout-hold-db.test.ts.
 */
import { KEY_CONFIG } from "./config";
import { formatMoney } from "./money";
import { APPROVED_REPLY_LINE, approvedPayoutOptions, payoutOptionButtonHtml } from "./instore-approved-email";
import { payoutMethodName } from "./payout-choice";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const typo = (v: string) => esc(v).replace(/'/g, "&rsquo;");
const money = (cents: number) => formatMoney(cents, { whole: cents % 100 === 0 });

const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

export const PAYOUT_REMINDER_SUBJECT = "One thing before we can pay you";

/** A creator is reminded at most once in this long, however many times "Approve & pay all" is pressed. */
export const PAYOUT_REMINDER_EVERY_MS = 24 * 3_600_000;

/** Why a member was skipped: the same two reasons as payout-choice.ts. */
export type PayoutHoldWhy = "never_chose" | "no_handle";

export interface PayoutReminderInput {
  /** Cash waiting for them right now (what the batch would have paid). */
  waitingCents: number;
  why: PayoutHoldWhy;
  /** Their method as saved (only read for "no_handle": which cash method has nothing usable behind it). */
  method: string;
  /** https://key.laurelbathhouse.com (no trailing slash). */
  origin: string;
}

export function buildPayoutReminderEmail(a: PayoutReminderInput): { subject: string; text: string; html: string } {
  const amount = money(a.waitingCents);
  const waiting = `You have ${amount} waiting.`;
  const why = a.why === "no_handle" ? `We couldn't send it: the ${payoutMethodName(a.method)} details we have for you won't work.` : "We couldn't send it yet: you haven't told us how you want to be paid.";
  const ask = "Pick how you want to be paid:";
  const next = "Once you pick, it goes out with our next payout.";
  const options = approvedPayoutOptions(a.waitingCents, a.origin);
  const termsUrl = `${a.origin}${KEY_CONFIG.termsPath}`;

  const text = [
    "LAUREL BATH HOUSE · THE KEY",
    "",
    waiting,
    why,
    "",
    ask,
    ...options.map((o) => `- ${o.name}: ${o.worth} (${o.note})\n  ${o.url}`),
    "",
    APPROVED_REPLY_LINE,
    "",
    next,
    "",
    "Laurel Bath House",
    "",
    `Terms apply. ${termsUrl}`,
    "",
  ].join("\n");

  const p = (t: string, style: string) => `<p style="margin:0;font-family:${SANS};${style}">${typo(t)}</p>`;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${esc(PAYOUT_REMINDER_SUBJECT)}</title>
</head>
<body style="margin:0;padding:0;background:#0b0a09;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#0b0a09;">${typo(`${waiting} Pick how you want to be paid.`)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0b0a09;">
<tr><td align="center" style="padding:24px 14px 34px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
<tr><td align="center" style="padding:0 0 14px;font-family:${SANS};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#b3a998;">Laurel Bath House &nbsp;&middot;&nbsp; The Key</td></tr>
<tr><td align="center" style="padding:6px 0 18px;font-family:${SERIF};font-size:32px;line-height:38px;color:#f2e8d5;">One thing. <i style="color:#e6c780;">${typo(`${amount} is waiting.`)}</i></td></tr>
<tr><td style="background:#f5f1ea;border-radius:20px;padding:20px 18px 12px;">
${p(waiting, "font-size:16px;line-height:23px;font-weight:600;color:#1a1714;")}
${p(why, "font-size:15px;line-height:22px;color:#4f4840;margin-top:6px;")}
<p style="margin:16px 0 10px;font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#8a6420;">${typo(ask)}</p>
${options.map((o) => payoutOptionButtonHtml(o)).join("\n")}
${p(APPROVED_REPLY_LINE, "font-size:14px;line-height:21px;color:#4f4840;margin:6px 0 10px;")}
${p(next, "font-size:14px;line-height:21px;color:#4f4840;margin:0 0 10px;")}
</td></tr>
<tr><td align="center" style="padding:20px 10px 0;font-family:${SANS};font-size:12px;line-height:18px;color:#8f8576;">Laurel Bath House<br><a href="${esc(termsUrl)}" style="color:#8f8576;text-decoration:underline;">Terms apply.</a></td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
  return { subject: PAYOUT_REMINDER_SUBJECT, text, html };
}
