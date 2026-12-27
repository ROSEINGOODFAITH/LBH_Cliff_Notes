/**
 * Pure money math for The Key. No DB, no I/O — every function here is unit
 * tested in tests/key-money.test.ts. All money is integer cents.
 */
import { KEY_CONFIG } from "./config";

export type SaleSource = "shopify" | "ulta_receipt" | "adjustment" | "instore_video" | "ad_rights";

/** Round half away from zero to whole cents. */
export function roundCents(n: number): number {
  return n < 0 ? -Math.round(-n) : Math.round(n);
}

/** Commission on a sale's net value. The default rate is the link/code rate; pass commissionRateFor(source) for anything else. */
export function commissionCents(netCents: number, rate: number = KEY_CONFIG.commissionRate): number {
  if (!Number.isFinite(netCents) || netCents <= 0) return 0;
  return roundCents(netCents * rate);
}

/**
 * The creator's rate by where the sale came from: an approved Ulta receipt
 * pays the Ulta receipt rate (David's decision), everything else the link rate.
 */
export function commissionRateFor(source: SaleSource | string): number {
  return source === "ulta_receipt" ? KEY_CONFIG.ultaReceiptCommissionRate : KEY_CONFIG.commissionRate;
}

/** What an approved Ulta receipt earns the creator, on the receipt amount. */
export function receiptCommissionCents(receiptNetCents: number): number {
  return commissionCents(receiptNetCents, commissionRateFor("ulta_receipt"));
}

/**
 * Bottles Sold credited for a sale. Every bottle counts once — an online order
 * bottle and an approved Ulta receipt bottle are worth exactly the same.
 */
export function bottlesSold(bottles: number): number {
  return Number.isFinite(bottles) ? Math.max(0, Math.floor(bottles)) : 0;
}

/** Store-credit value of a cash amount (+25% bonus, config). */
export function storeCreditValue(cashCents: number, bonus: number = KEY_CONFIG.payouts.storeCreditBonus): number {
  return roundCents(Math.max(0, cashCents) * (1 + bonus));
}

export interface SaleSnapshot {
  netCents: number;
  commissionCents: number;
  bottles: number;
}

export interface RefundInput {
  /** Net value refunded (line subtotal after discounts, before tax/shipping). */
  refundedNetCents: number;
  /** Bottles physically refunded. */
  refundedBottles: number;
  /** What has already been reversed for this sale by earlier refunds (negative numbers). */
  alreadyReversed?: Partial<SaleSnapshot>;
}

const ZERO: SaleSnapshot = { netCents: 0, commissionCents: 0, bottles: 0 };

/**
 * Reversal for a (partial or full) refund, returned as NEGATIVE deltas to be
 * written as a ledger adjustment row. Commission reverses in proportion to
 * refunded net; bottles reverse by refunded quantity. Never reverses more than
 * the sale earned, however many refunds arrive.
 *
 * The same delta applies whatever state the sale is in:
 *  - not paid yet → it nets out of the next payout;
 *  - already paid → the negative row carries forward and is taken out of the
 *    member's future earnings (see payableCents);
 *  - held for review → the adjustment is held with it (see adjustmentStatus).
 */
export function refundReversal(sale: SaleSnapshot, refund: RefundInput): SaleSnapshot {
  const prev = refund.alreadyReversed ?? {};
  const remaining = {
    net: sale.netCents + (prev.netCents ?? 0),
    commission: sale.commissionCents + (prev.commissionCents ?? 0),
    bottles: sale.bottles + (prev.bottles ?? 0),
  };
  if (sale.netCents <= 0 || remaining.net <= 0) return { ...ZERO };
  const net = Math.min(Math.max(0, refund.refundedNetCents), remaining.net);
  if (net <= 0 && refund.refundedBottles <= 0) return { ...ZERO };
  const fullyRefunded = net >= remaining.net;
  const ratio = net / sale.netCents;
  const commission = fullyRefunded ? remaining.commission : Math.min(remaining.commission, roundCents(sale.commissionCents * ratio));
  const bottles = fullyRefunded ? remaining.bottles : Math.min(remaining.bottles, Math.max(0, Math.floor(refund.refundedBottles)));
  // `|| 0` keeps -0 out of the ledger.
  return { netCents: -net || 0, commissionCents: -commission || 0, bottles: -bottles || 0 };
}

export type SaleStatus = "credited" | "held" | "rejected";

/**
 * A refund adjustment follows the sale it reverses: a held sale's refund stays
 * held (and is released or thrown away with it), a rejected sale's refund is
 * rejected (nothing was credited, so nothing is taken back).
 */
export function adjustmentStatus(parent: SaleStatus | string): SaleStatus {
  return parent === "held" ? "held" : parent === "rejected" ? "rejected" : "credited";
}

/** Is a sale still in its "pending / being checked" hold window? */
export function isPending(orderedAt: Date, now: Date = new Date(), holdDays: number = KEY_CONFIG.pendingHoldDays): boolean {
  return now.getTime() - orderedAt.getTime() < holdDays * 86_400_000;
}

export interface LedgerRow {
  commissionCents: number;
  orderedAt: Date;
  status: SaleStatus | string;
  /** Set once the row has been swept into a payout. */
  paid: boolean;
}

export interface EarningsSummary {
  /** Lifetime credited commission net of refunds (paid + payable + pending). */
  totalCents: number;
  /** Credited rows still inside the hold window (sales net of their refunds). */
  pendingCents: number;
  /** Ready for the next payout: unpaid credited rows past the hold, reversals netted in. Negative = owed back out of future earnings. */
  payableCents: number;
  paidCents: number;
}

/**
 * Member earnings from ledger rows. Held and rejected rows count for nothing.
 * A refund reversal carries the date of the sale it reverses, so the two
 * mature together: a refund on a sale still in its hold window just shrinks
 * what is pending; a refund on a sale that was already paid is past the hold
 * at once, makes the payable balance negative, and is taken out of future
 * earnings.
 */
export function summarizeEarnings(rows: LedgerRow[], now: Date = new Date(), holdDays: number = KEY_CONFIG.pendingHoldDays): EarningsSummary {
  let total = 0;
  let pending = 0;
  let payable = 0;
  let paid = 0;
  for (const r of rows) {
    if (r.status !== "credited") continue;
    total += r.commissionCents;
    if (r.paid) paid += r.commissionCents;
    else if (isPending(r.orderedAt, now, holdDays)) pending += r.commissionCents;
    else payable += r.commissionCents;
  }
  return { totalCents: total, pendingCents: pending, payableCents: payable, paidCents: paid };
}

/** Cash that can go out in a batch: nothing when a clawback outweighs new earnings, or below the minimum. */
export function payableNow(payableCents: number, minCents: number = KEY_CONFIG.payouts.minPayoutCents): number {
  return payableCents >= minCents && payableCents > 0 ? payableCents : 0;
}

/**
 * Settle one member inside a payout batch: sales earnings pay as earned; a
 * negative sales balance (refunds on sales that were already paid) is taken
 * out of their quarterly bonus items, first to last, before anything goes out.
 */
export function settleMemberPayout(salesCents: number, bonusItems: Array<{ id: string; cents: number }>): { earningsCash: number; bonus: Array<{ id: string; cents: number }> } {
  const bonusTotal = bonusItems.reduce((s, b) => s + Math.max(0, b.cents), 0);
  let clawback = Math.min(bonusTotal, Math.max(0, -salesCents));
  const bonus = bonusItems.map((b) => {
    const take = Math.min(Math.max(0, b.cents), clawback);
    clawback -= take;
    return { id: b.id, cents: Math.max(0, b.cents) - take };
  });
  return { earningsCash: Math.max(0, salesCents), bonus };
}

/** Format cents as "$1,234" (whole dollars) or "$12.34". */
export function formatMoney(cents: number, opts: { whole?: boolean } = {}): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: opts.whole ? 0 : 2,
    minimumFractionDigits: opts.whole ? 0 : 2,
  }).format(cents / 100);
}

/** "12.34" for payment APIs. */
export function centsToDecimal(cents: number): string {
  return (Math.round(cents) / 100).toFixed(2);
}
