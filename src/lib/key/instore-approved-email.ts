/**
 * "Your Ulta video is approved" (David, Dec 29 2026): the one email a creator gets when the owner
 * approves their in-store video in the Back Room. It says the video is approved, how much, when it
 * is paid, and how to choose the payout: three buttons into their account (/key/payout, with the
 * option already picked), or just reply to the email (Reply-To is the owner's address).
 *
 * Pure: the words and the send flow with everything outside injected. Every number comes from the
 * video row and KEY_CONFIG (the bonus, the +25% store credit, the pay timing, the 5-video limit).
 * The wiring is instore-approved-email-service.ts. Unit tested in tests/key-payout-choice.test.ts.
 */
import { KEY_CONFIG, type PayoutMethod } from "./config";
import { emailDate, type KeyEmailMessage, type KeyEmailResult } from "./adapters/email";
import { formatMoney, storeCreditValue } from "./money";
import { payoutChoiceLabel, payoutState } from "./payout-choice";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const typo = (v: string) => esc(v).replace(/'/g, "&rsquo;");
/** One line, no line breaks: a store name goes into a subject-adjacent line. */
const line = (s: string | null | undefined, max = 160) => (s ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
/** "$250" for whole dollars, "$312.50" otherwise. */
const money = (cents: number) => formatMoney(cents, { whole: cents % 100 === 0 });
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

/** The payout page with one option already picked. */
export function payoutPageUrl(origin: string, method?: PayoutMethod): string {
  return `${origin}/key/payout${method ? `?m=${method}` : ""}`;
}

export interface InStoreApprovedEmailInput {
  /** "Ulta #33 · Scottsdale, AZ" as saved with the video. */
  store: string;
  bonusCents: number;
  /** Endcap week videos: paid this many days after approval. Null = the normal timing (counted from when it was sent). */
  payDaysAfterApproval: number | null;
  /** The day the bonus clears for a payout (the ledger row's date + the hold). Null or in the past = with the next payout. */
  payableOn: Date | null;
  now: Date;
  /** The creator's payout choice as it stands. */
  member: { payoutMethod: string; payoutHandle: string | null; verified?: unknown };
  /** Paid-video spots used (approved + waiting) out of `max`. */
  used: number;
  max: number;
  /** https://key.laurelbathhouse.com (no trailing slash). */
  origin: string;
}

/** When the money comes, in one sentence, from the video's own terms. */
export function approvedPayLine(a: Pick<InStoreApprovedEmailInput, "payDaysAfterApproval" | "payableOn" | "now">): string {
  const from = a.payableOn && a.payableOn.getTime() > a.now.getTime() ? ` That's ${emailDate(a.payableOn)}.` : "";
  if (a.payDaysAfterApproval != null) return `You're paid ${days(a.payDaysAfterApproval)} after approval.${from}`;
  return from ? `You're paid within ${days(KEY_CONFIG.inStoreVideo.payDaysAfterRequest)} of sending it in.${from}` : "It goes out with our next payout.";
}

export type PayoutOption = { method: PayoutMethod; name: string; worth: string; note: string; url: string };

/** The three ways to be paid, with what this video (or any cash amount) is worth each way. */
export function approvedPayoutOptions(bonusCents: number, origin: string): PayoutOption[] {
  const cash = money(bonusCents);
  const pct = Math.round(KEY_CONFIG.payouts.storeCreditBonus * 100);
  return [
    { method: "paypal", name: "PayPal", worth: cash, note: "cash, to your PayPal email", url: payoutPageUrl(origin, "paypal") },
    { method: "venmo", name: "Venmo", worth: cash, note: "cash, to your phone or @handle", url: payoutPageUrl(origin, "venmo") },
    { method: "store_credit", name: "Laurel Bath House store credit", worth: money(storeCreditValue(bonusCents)), note: `+${pct}% more than cash`, url: payoutPageUrl(origin, "store_credit") },
  ];
}

/**
 * One payout option as an email button (a link into /key/payout with the option picked). Shared by
 * the "your video is approved" email and the "one thing before we can pay you" reminder
 * (payout-reminder-email.ts), so both show the same three buttons.
 */
export function payoutOptionButtonHtml(o: PayoutOption, mine = false): string {
  const gold = o.method === "store_credit";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 10px;"><tr><td bgcolor="${gold ? "#e6c780" : "#0b0a09"}" style="border-radius:16px;background:${gold ? "#e6c780" : "#0b0a09"};">
<a href="${esc(o.url)}" style="display:block;padding:14px 18px;font-family:${SANS};text-decoration:none;border-radius:16px;color:${gold ? "#2a1e08" : "#e6c780"};"><span style="font-size:17px;line-height:22px;font-weight:700;">${typo(gold ? "Store credit" : o.name)} &nbsp;&middot;&nbsp; ${typo(o.worth)}</span><br><span style="font-size:13px;line-height:18px;color:${gold ? "#4a3a16" : "#cfc5b4"};">${typo(gold ? `${o.note.split(" ")[0]} in Laurel Bath House credit` : o.note)}${mine ? " &nbsp;&middot;&nbsp; your pick now" : ""}</span></a>
</td></tr></table>`;
}

/** The reply-instead line (David, Dec 29 2026). */
export const APPROVED_REPLY_LINE = "Or just reply to this email with your PayPal email or Venmo @handle and we'll set it for you.";

export function inStoreApprovedSubject(bonusCents: number): string {
  return `Your Ulta video is approved. ${money(bonusCents)} is yours.`;
}

export function buildInStoreApprovedEmail(a: InStoreApprovedEmailInput): { subject: string; text: string; html: string } {
  const amount = money(a.bonusCents);
  const subject = inStoreApprovedSubject(a.bonusCents);
  const store = line(a.store);
  const approved = store ? `Your video from ${store} is approved.` : "Your in-store video is approved.";
  const yours = `${amount} is yours.`;
  const pay = approvedPayLine(a);
  const options = approvedPayoutOptions(a.bonusCents, a.origin);
  const set = payoutChoiceLabel(a.member);
  const state = payoutState(a.member);
  const current = set ? `You're set to ${set}. Nothing to do.` : null;
  const ask = set ? "Want to change it? Tap one:" : state.why === "no_handle" ? "We still need where to send it. Pick how you want to be paid:" : "Pick how you want to be paid:";
  const used = Math.min(Math.max(a.used, 0), a.max);
  const left = a.max - used;
  const endcapsUrl = `${a.origin}/key/endcaps`;
  const more = left > 0 ? `You can send up to ${a.max} videos. You've used ${used} of ${a.max}.` : `That's all ${a.max} of your paid videos. Thank you.`;
  const termsUrl = `${a.origin}${KEY_CONFIG.termsPath}`;

  const text = [
    "LAUREL BATH HOUSE · THE KEY",
    "",
    approved,
    yours,
    pay,
    "",
    ...(current ? [current, ""] : []),
    ask,
    ...options.map((o) => `- ${o.name}: ${o.worth} (${o.note})\n  ${o.url}`),
    "",
    APPROVED_REPLY_LINE,
    "",
    more,
    ...(left > 0 ? [`Send another: ${endcapsUrl}`] : []),
    "",
    "Grow it together. Split it together.",
    "",
    "Laurel Bath House",
    "",
    `Terms apply. ${termsUrl}`,
    "",
  ].join("\n");

  const p = (t: string, style: string) => `<p style="margin:0;font-family:${SANS};${style}">${typo(t)}</p>`;
  const button = (o: PayoutOption) => payoutOptionButtonHtml(o, Boolean(set) && state.method === o.method);
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${esc(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#0b0a09;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#0b0a09;">${typo(`${yours} ${set ? pay : "Pick how you want to be paid."}`)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0b0a09;">
<tr><td align="center" style="padding:24px 14px 34px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
<tr><td align="center" style="padding:0 0 14px;font-family:${SANS};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#b3a998;">Laurel Bath House &nbsp;&middot;&nbsp; The Key</td></tr>
<tr><td align="center" style="padding:6px 0 18px;font-family:${SERIF};font-size:34px;line-height:40px;color:#f2e8d5;">Approved. <i style="color:#e6c780;">${typo(yours)}</i></td></tr>
<tr><td style="background:#f5f1ea;border-radius:20px;padding:20px 18px 12px;">
${p(approved, "font-size:16px;line-height:23px;font-weight:600;color:#1a1714;")}
${p(pay, "font-size:15px;line-height:22px;color:#4f4840;margin-top:6px;")}
${current ? p(current, "font-size:15px;line-height:22px;font-weight:600;color:#1a1714;margin-top:14px;") : ""}
<p style="margin:16px 0 10px;font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#8a6420;">${typo(ask)}</p>
${options.map(button).join("\n")}
${p(APPROVED_REPLY_LINE, "font-size:14px;line-height:21px;color:#4f4840;margin:6px 0 10px;")}
</td></tr>
<tr><td style="height:12px;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="background:#0b0a09;border:1.5px solid #5a4a2c;border-radius:20px;padding:16px 18px;font-family:${SANS};font-size:15px;line-height:22px;color:#f2e8d5;">${typo(more)}${left > 0 ? `<br><a href="${esc(endcapsUrl)}" style="color:#e6c780;font-weight:600;text-decoration:underline;">Send another video</a>` : ""}</td></tr>
<tr><td align="center" style="padding:24px 10px 6px;font-family:${SERIF};font-style:italic;font-size:22px;line-height:28px;color:#e6c780;">Grow it together.<br>Split it together.</td></tr>
<tr><td align="center" style="padding:14px 10px 0;font-family:${SANS};font-size:12px;line-height:18px;color:#8f8576;">Laurel Bath House<br><a href="${esc(termsUrl)}" style="color:#8f8576;text-decoration:underline;">Terms apply.</a></td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
  return { subject, text, html };
}

/* ------------------------------------------------------------- the send */

export type ApprovedEmailOutcome = { sent: true } | { sent: false; reason: string };

/**
 * Send it once. Never throws: no address, an earlier send, a mailer that is off or a mailer that
 * blows up all end in `{ sent: false }`, so approving a video is never held up or undone by email.
 * `alreadySent` and `record` are the send-once guard (the app's activity log, keyed by the video).
 */
export async function runInStoreApprovedEmail(
  deps: {
    to: string | null;
    replyTo?: string | null;
    alreadySent: () => Promise<boolean>;
    send: (msg: KeyEmailMessage) => Promise<KeyEmailResult>;
    record: (outcome: ApprovedEmailOutcome) => Promise<void>;
    log?: (line: string) => void;
  },
  mail: { subject: string; text: string; html: string },
): Promise<ApprovedEmailOutcome> {
  const log = (l: string) => {
    try {
      deps.log?.(l);
    } catch {
      /* a logger must not break anything */
    }
  };
  const finish = async (outcome: ApprovedEmailOutcome, record = true): Promise<ApprovedEmailOutcome> => {
    if (record) {
      try {
        await deps.record(outcome);
      } catch {
        log("[key] in-store approved email: the outcome could not be saved");
      }
    }
    // The log never carries an address or the message.
    log(outcome.sent ? "[key] in-store approved email sent" : `[key] in-store approved email not sent: ${outcome.reason}`);
    return outcome;
  };
  try {
    const to = (deps.to ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return await finish({ sent: false, reason: "No email on file for this creator." });
    if (await deps.alreadySent()) return await finish({ sent: false, reason: "Already sent for this video." }, false);
    const res = await deps.send({ to, ...mail, ...(deps.replyTo ? { replyTo: deps.replyTo } : {}) });
    return await finish(res.sent ? { sent: true } : { sent: false, reason: res.reason });
  } catch {
    // The mailer's own error text is not kept: it could carry an address.
    return await finish({ sent: false, reason: "The email could not be sent." });
  }
}
