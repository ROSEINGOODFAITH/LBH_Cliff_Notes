/**
 * The two emails an Ulta receipt can send the shopper (pure; unit tested in
 * tests/key-receipt-flow.test.ts). Sent through the Key email adapter, so
 * KEY_EMAIL=off and MOCK=1 hold them back like every other Key email.
 *
 *  - approved, with a mini → "Your free mini — claim it": one button, the $0
 *    Shopify checkout link (the shopper adds where to send it there).
 *  - rejected → a short, kind note. No link, nothing to do.
 */
import type { KeyEmailMessage } from "./adapters/email";

export const MINI_CLAIM_SUBJECT = "Your free mini — claim it";
export const RECEIPT_REJECTED_SUBJECT = "About your Ulta receipt";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const typeset = (v: string) => esc(v).replace(/'/g, "&rsquo;");
const serif = "Georgia, 'Times New Roman', serif";
const sans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

/** The shared frame: black page, cream card, the House's name on top. */
function frame(args: { title: string; preheader: string; headline: string; body: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${esc(args.title)}</title>
</head>
<body style="margin:0;padding:0;background:#0b0a09;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#0b0a09;">${typeset(args.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0b0a09;">
<tr><td align="center" style="padding:24px 14px 34px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
<tr><td align="center" style="padding:0 0 14px;font-family:${sans};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#b3a998;">Laurel Bath House</td></tr>
<tr><td align="center" style="padding:6px 0 18px;font-family:${serif};font-size:36px;line-height:40px;color:#f2e8d5;">${args.headline}</td></tr>
<tr><td style="background:#f5f1ea;border-radius:20px;padding:24px 22px 26px;">
${args.body}
</td></tr>
<tr><td align="center" style="padding:16px 10px 0;font-family:${sans};font-size:12px;line-height:18px;color:#8f8576;">Laurel Bath House<br>One per receipt, one per person. Terms apply.</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

const p = (text: string, last = false) => `<p style="margin:0 0 ${last ? 0 : 16}px;font-family:${sans};font-size:16px;line-height:24px;color:#1a1714;">${typeset(text)}</p>`;

/** "Your free mini — claim it": the mini's name, one button to the $0 checkout, nothing else to do. */
export function buildMiniClaimEmail(args: { to: string; mini: string; claimUrl: string }): KeyEmailMessage {
  const mini = args.mini.replace(/[\r\n]+/g, " ").slice(0, 60);
  const lead = `Thanks for picking up Laurel Bath House at Ulta. Your free ${mini} mini is ready.`;
  const how = "Tap below and add where to send it. It's on us: no charge, free shipping.";
  const text = [
    "LAUREL BATH HOUSE",
    "",
    "Your free mini is waiting.",
    "",
    lead,
    "",
    how,
    "",
    "Claim your mini:",
    args.claimUrl,
    "",
    "One per receipt, one per person. Terms apply.",
    "",
  ].join("\n");
  const button = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:6px;"><tr><td align="center" bgcolor="#0b0a09" style="border-radius:999px;background:#0b0a09;">
<a href="${esc(args.claimUrl)}" style="display:block;padding:17px 20px;font-family:${sans};font-size:16px;font-weight:600;line-height:20px;color:#e6c780;text-decoration:none;border-radius:999px;">Claim my free mini</a>
</td></tr></table>`;
  const html = frame({
    title: MINI_CLAIM_SUBJECT,
    preheader: `Your free ${mini} mini is on us. Tap to claim it.`,
    headline: `Your free mini <i style="color:#e6c780;">is waiting.</i>`,
    body: `${p(lead)}\n${p(how)}\n${button}`,
  });
  return { to: args.to, subject: MINI_CLAIM_SUBJECT, text, html };
}

/** The receipt didn't clear: short and kind. No link. */
export function buildReceiptRejectedEmail(args: { to: string }): KeyEmailMessage {
  const lines = [
    "Thanks for sending your Ulta receipt.",
    "We couldn't match it to a Laurel Bath House purchase, so we can't send a free mini for this one.",
    "If you think we got it wrong, just reply to this email and we'll take another look.",
  ];
  const text = ["LAUREL BATH HOUSE", "", ...lines.flatMap((l) => [l, ""]), "Laurel Bath House", ""].join("\n");
  const html = frame({
    title: RECEIPT_REJECTED_SUBJECT,
    preheader: "About the receipt you sent us.",
    headline: `About your <i style="color:#e6c780;">receipt.</i>`,
    body: lines.map((l, i) => p(l, i === lines.length - 1)).join("\n"),
  });
  return { to: args.to, subject: RECEIPT_REJECTED_SUBJECT, text, html };
}
