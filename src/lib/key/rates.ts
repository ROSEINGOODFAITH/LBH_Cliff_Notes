/**
 * A member's own commission rate — pure. Unit tested in tests/key-prebuilt.test.ts.
 *
 * Everyone earns KEY_CONFIG.commissionRate on link and code sales and
 * KEY_CONFIG.ultaReceiptCommissionRate on approved Ulta receipts, unless the
 * team has set that member's own rate (Back Room → Members & Keys, or "Add a
 * creator"). The member's rate is used at the moment a sale is credited:
 *
 *   - a sale keeps the rate it was credited at (the cents are stored on the
 *     ledger row), so changing a rate later never rewrites history;
 *   - a refund reverses in proportion to what the sale earned (money.ts →
 *     refundReversal), so it comes back at the rate it was credited at;
 *   - the pot, Bottles Sold and everything else are unaffected.
 *
 * Rates are stored as whole basis points (3500 = 35%) so no rounding creeps in.
 * A member's rate is shown to that member and the team only.
 */
import { KEY_CONFIG } from "./config";
import { commissionCents, commissionRateFor, type SaleSource } from "./money";

export interface MemberRateFields {
  commissionRateBps?: number | null;
  ultaReceiptRateBps?: number | null;
}

/** The highest rate a member can be given, in basis points. */
export const MAX_MEMBER_RATE_BPS = Math.round(KEY_CONFIG.memberRates.maxRate * 10_000);

/** A stored rate we can trust: a whole number of basis points from 0 up. Anything else is ignored. */
function usable(bps: number | null | undefined): bps is number {
  return typeof bps === "number" && Number.isInteger(bps) && bps >= 0;
}

/**
 * The rate this member earns on a sale from `source`: their own rate when one
 * is set (never above the cap, even if the cap was lowered after it was set),
 * otherwise the standard rate for that kind of sale.
 */
export function memberRate(member: MemberRateFields | null | undefined, source: SaleSource | string): number {
  const own = source === "ulta_receipt" ? member?.ultaReceiptRateBps : member?.commissionRateBps;
  return usable(own) ? Math.min(own, MAX_MEMBER_RATE_BPS) / 10_000 : commissionRateFor(source);
}

/** What this member earns on a sale's net value, at their rate for that kind of sale. */
export function memberCommissionCents(netCents: number, source: SaleSource | string, member: MemberRateFields | null | undefined): number {
  return commissionCents(netCents, memberRate(member, source));
}

/** Both rates for one member, and whether each is their own or the standard one. */
export function memberRates(member: MemberRateFields | null | undefined): { link: number; ulta: number; linkIsOwn: boolean; ultaIsOwn: boolean } {
  return {
    link: memberRate(member, "shopify"),
    ulta: memberRate(member, "ulta_receipt"),
    linkIsOwn: usable(member?.commissionRateBps),
    ultaIsOwn: usable(member?.ultaReceiptRateBps),
  };
}

/** "35%" / "12.5%": a rate as people read it (no trailing zeros). */
export function rateLabel(rate: number): string {
  return `${Number((rate * 100).toFixed(2))}%`;
}

/** The value for a percent box: "35" for 3500, "" for no own rate. */
export function rateInputValue(bps: number | null | undefined): string {
  return usable(bps) ? String(Number((bps / 100).toFixed(2))) : "";
}

export type RateParse = { ok: true; bps: number | null } | { ok: false; reason: string };

/**
 * Read a percent typed into the Back Room ("35", "35%", "12.5"). Empty means
 * "no own rate: use the standard one". It must be between 0 and the cap, with
 * at most two decimals.
 */
export function parseRatePercent(raw: string | null | undefined, what = "The rate"): RateParse {
  const text = (raw ?? "").trim().replace(/\s*%$/, "");
  if (!text) return { ok: true, bps: null };
  const cap = rateLabel(KEY_CONFIG.memberRates.maxRate);
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return { ok: false, reason: `${what} must be a percent between 0 and ${cap.replace("%", "")}, like 35.` };
  const bps = Math.round(Number.parseFloat(text) * 100);
  if (bps > MAX_MEMBER_RATE_BPS) return { ok: false, reason: `${what} can't be more than ${cap}.` };
  return { ok: true, bps };
}

/** One line for the team: "35% link and code · 25% Ulta receipts (standard)". */
export function ratesSummary(member: MemberRateFields | null | undefined): string {
  const r = memberRates(member);
  return `${rateLabel(r.link)} link and code${r.linkIsOwn ? "" : " (standard)"} · ${rateLabel(r.ulta)} Ulta receipts${r.ultaIsOwn ? "" : " (standard)"}`;
}
