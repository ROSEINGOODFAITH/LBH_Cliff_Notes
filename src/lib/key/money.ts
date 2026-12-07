/**
 * Pure money math for The Key. No DB, no I/O — every function here is unit
 * tested in tests/key-money.test.ts. All money is integer cents.
 */
import { KEY_CONFIG } from "./config";

export type SaleSource = "shopify" | "ulta_receipt" | "adjustment";

/** Round half away from zero to whole cents. */
export function roundCents(n: number): number {
  return n < 0 ? -Math.round(-n) : Math.round(n);
}

/** Commission on a sale's net value (cash, 1× for every source). */
export function commissionCents(netCents: number, rate: number = KEY_CONFIG.commissionRate): number {
  if (!Number.isFinite(netCents) || netCents <= 0) return 0;
  return roundCents(netCents * rate);
}

/**
 * Bottles Sold credited for a sale. Ulta receipt bottles count 2× (config) for
 * the leaderboard and both pools; online orders count 1×.
 */
export function countedBottles(
  bottles: number,
  source: SaleSource,
  multiplier: number = KEY_CONFIG.ultaBottleMultiplier,
): number {
  const b = Math.max(0, Math.floor(bottles));
  return source === "ulta_receipt" ? b * multiplier : b;
}

/** Store-credit value of a cash amount (+25% bonus, config). */
export function storeCreditValue(cashCents: number, bonus: number = KEY_CONFIG.payouts.storeCreditBonus): number {
  return roundCents(Math.max(0, cashCents) * (1 + bonus));
}

export interface SaleSnapshot {
  netCents: number;
  commissionCents: number;
  bottles: number;
  countedBottles: number;
  kickerCents: number;
}

export interface RefundInput {
  /** Net value refunded (line subtotal after discounts, before tax/shipping). */
  refundedNetCents: number;
  /** Bottles physically refunded (raw, not multiplied). */
  refundedBottles: number;
  /** What has already been reversed for this sale by earlier refunds. */
  alreadyReversed?: Partial<SaleSnapshot>;
}

/**
 * Reversal for a (partial or full) refund, returned as NEGATIVE deltas to be
 * written as a ledger adjustment row. Commission and kicker reverse in
 * proportion to refunded net; bottles reverse by refunded quantity (scaled by
 * the same multiplier the sale used). Never reverses more than the sale earned.
 */
export function refundReversal(sale: SaleSnapshot, refund: RefundInput): SaleSnapshot {
  const prev = refund.alreadyReversed ?? {};
  const remaining = {
    net: sale.netCents + (prev.netCents ?? 0),
    commission: sale.commissionCents + (prev.commissionCents ?? 0),
    bottles: sale.bottles + (prev.bottles ?? 0),
    counted: sale.countedBottles + (prev.countedBottles ?? 0),
    kicker: sale.kickerCents + (prev.kickerCents ?? 0),
  };
  if (sale.netCents <= 0 || remaining.net <= 0) {
    return { netCents: 0, commissionCents: 0, bottles: 0, countedBottles: 0, kickerCents: 0 };
  }
  const net = Math.min(Math.max(0, refund.refundedNetCents), remaining.net);
  const fullyRefunded = net >= remaining.net;
  const ratio = net / sale.netCents;
  const commission = fullyRefunded ? remaining.commission : Math.min(remaining.commission, roundCents(sale.commissionCents * ratio));
  const kicker = fullyRefunded ? remaining.kicker : Math.min(remaining.kicker, roundCents(sale.kickerCents * ratio));
  const bottles = Math.min(remaining.bottles, Math.max(0, Math.floor(refund.refundedBottles)));
  const mult = sale.bottles > 0 ? sale.countedBottles / sale.bottles : 1;
  const counted = Math.min(remaining.counted, Math.round(bottles * mult));
  return {
    netCents: -net,
    commissionCents: -commission,
    bottles: -bottles,
    countedBottles: -counted,
    kickerCents: -kicker,
  };
}

/** Is a sale still in its "pending / being checked" hold window? */
export function isPending(orderedAt: Date, now: Date = new Date(), holdDays: number = KEY_CONFIG.pendingHoldDays): boolean {
  return now.getTime() - orderedAt.getTime() < holdDays * 86_400_000;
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
