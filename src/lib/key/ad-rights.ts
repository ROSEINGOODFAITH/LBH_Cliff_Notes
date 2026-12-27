/**
 * Pure rules for buying ad rights to a creator's video (David, Dec 27 2026).
 * No DB, no I/O. Unit tested in tests/key-ad-rights.test.ts.
 *
 *   offered  → David offered a price on a submitted post
 *   accepted → the creator said yes to the terms and sent the video file
 *   bought   → David checked the file: the price joins their earnings and the
 *              rights start. Paid with the normal payout batch he signs off.
 *   declined (creator) · withdrawn (David): nothing is added.
 *
 * The price is not a sale: its ledger row has no net value and no bottles, so
 * it never touches Bottles Sold, rank or the quarterly pot.
 */
import { KEY_CONFIG } from "./config";
import { formatMoney } from "./money";

/** `source` of the row in key_attributed_orders. */
export const AD_RIGHTS_SOURCE = "ad_rights" as const;
export type AdRightsStatus = "offered" | "accepted" | "bought" | "declined" | "withdrawn";

/** "$100", or "$87.50" when it is not a whole number of dollars. */
export function adRightsPrice(cents: number): string {
  return formatMoney(cents, { whole: cents % 100 === 0 });
}

/** "100", "$100" or "87.50" → cents, inside the allowed range; anything else → null. */
export function parseAdRightsPrice(raw: string | null | undefined, c = KEY_CONFIG.adRights): number | null {
  const m = /^\$?\s*(\d{1,5})(?:\.(\d{1,2}))?$/.exec((raw ?? "").trim());
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return cents >= c.minCents && cents <= c.maxCents ? cents : null;
}

/** A link to the video file: https only, no logins inside it. */
export function adRightsFileUrl(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v || v.length > 1000) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && u.hostname.includes(".") && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

/** The same day of the month, `months` later (Jan 31 + 1 month = the last day of February). */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d;
}

/**
 * What the creator agrees to. The exact text is saved on the offer when it is
 * made, so a later wording change never rewrites an old deal.
 */
export function adRightsTerms(priceCents: number, months: number): string[] {
  return [
    `Laurel Bath House pays you ${adRightsPrice(priceCents)} once, after we check the video file. It goes out with your next payout.`,
    `We can run this video as paid ads for ${months} months, starting the day we confirm the file.`,
    "We can trim it, resize it, and add captions, music or our logo. We won't change what you say or use AI to change your face or voice.",
    "You keep ownership. You can keep your post up and use the video yourself.",
    "You made this video, and everyone in it is OK with it being an ad.",
    "This covers this one video only. When the time is up, we stop running it or ask you again.",
  ];
}

/** The one ledger row a purchase writes: the price as earnings, with no sale behind it. Unique per offer. */
export function adRightsLedgerRow(a: { offerId: string; memberId: string; postId: string; priceCents: number; by: string; at: Date }) {
  return {
    source: AD_RIGHTS_SOURCE,
    externalId: a.offerId,
    memberId: a.memberId,
    postId: a.postId,
    matchedBy: "bonus",
    status: "credited",
    netCents: 0,
    bottles: 0,
    commissionCents: a.priceCents,
    // David has already checked the file, so there is nothing to hold: it is payable in the next batch.
    orderedAt: new Date(a.at.getTime() - KEY_CONFIG.pendingHoldDays * 86_400_000),
    reviewedBy: a.by,
    reviewedAt: a.at,
  };
}
