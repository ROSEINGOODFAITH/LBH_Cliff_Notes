/**
 * Pure rules for the limited-time invite bonus (David's decision, Dec 2026):
 * when a creator you invited with one of your Keys sells their first bottle,
 * you get a flat store-credit bonus, once David approves it.
 * No DB, no I/O. Unit tested in tests/key-invite-bonus.test.ts.
 */
import { KEY_CONFIG } from "./config";
import { endOfKeyDay, keyDay, pacificTime } from "./time";
import { formatMoney, isPending } from "./money";
import { addressKey, personKey } from "./receipts";

export type InviteBonusStatus = "pending" | "approved" | "declined" | "void";

/** `kind` of the payout row an approved invite bonus becomes. */
export const INVITE_BONUS_KIND = "invite_bonus" as const;

/** The offer's settings. Days are calendar days in the business time zone (KEY_CONFIG.timeZone, Pacific) unless `timeZone` says otherwise. */
type OfferConfig = { enabled: boolean; bonusCents: number; startsOn: string; endsOn: string; timeZone?: string };
const CFG: OfferConfig = KEY_CONFIG.inviteBonus;
const zoneOf = (c: OfferConfig): string => c.timeZone ?? KEY_CONFIG.timeZone;

/* ------------------------------------------------------------- the window */

/** The offer's window as instants: from the start of `startsOn` to the end of `endsOn`, both Pacific days. `end` is exclusive. */
export function inviteBonusWindow(c: OfferConfig = CFG): { start: Date; end: Date } {
  const zone = zoneOf(c);
  const start = pacificTime(`${c.startsOn}T00:00:00`, zone) ?? new Date(0);
  // The last second of the end day, plus one: the first instant that is no longer inside the offer.
  const last = endOfKeyDay(c.endsOn, zone);
  return { start, end: last ? new Date(last.getTime() + 1_000) : new Date(0) };
}

/** Is the offer on right now? When it is not, the badge and every line of copy about it disappear. */
export function inviteOfferLive(now: Date = new Date(), c: OfferConfig = CFG): boolean {
  if (!c.enabled || c.bonusCents <= 0) return false;
  const w = inviteBonusWindow(c);
  return now.getTime() >= w.start.getTime() && now.getTime() < w.end.getTime();
}

/** "Dec 31" */
export function inviteBonusEndsLabel(c: OfferConfig = CFG): string {
  const zone = zoneOf(c);
  const last = endOfKeyDay(c.endsOn, zone);
  return last ? keyDay(last, zone) : c.endsOn;
}

/** "$100" */
export function inviteBonusLabel(cents: number = CFG.bonusCents): string {
  return formatMoney(cents, { whole: true });
}

/** The one full sentence, used wherever there is room. */
export function inviteBonusLine(c: OfferConfig = CFG): string {
  return `Limited time: when your invite sells their first bottle, you get ${inviteBonusLabel(c.bonusCents)} in store credit.`;
}

/* --------------------------------------------------- the qualifying sale */

export interface InviteSaleRow {
  id: string;
  /** shopify | ulta_receipt | adjustment | instore_video */
  source: string;
  /** credited | held | rejected */
  status: string;
  bottles: number;
  orderedAt: Date;
  /** Refund adjustments carry the order id of the sale they reverse. */
  shopifyOrderId: string | null;
}

/** Bottles a sale still counts for after its refunds (0 when fully refunded). Only credited rows count. */
export function bottlesStillCounting(sale: InviteSaleRow, rows: InviteSaleRow[]): number {
  if (sale.status !== "credited" || (sale.source !== "shopify" && sale.source !== "ulta_receipt")) return 0;
  const refunded = sale.shopifyOrderId ? rows.filter((r) => r.source === "adjustment" && r.status === "credited" && r.shopifyOrderId === sale.shopifyOrderId).reduce((s, r) => s + r.bottles, 0) : 0;
  return Math.max(0, sale.bottles + refunded);
}

/**
 * The invited creator's FIRST Bottle Sold, if it earns the inviter a bonus.
 *  - "Sold" means a sale that counts: credited (not held, not rejected) and
 *    not fully refunded. A refunded first sale is skipped, so the next sale
 *    that counts becomes the first.
 *  - It has to be past the normal check window (the same 3 days as earnings).
 *  - It has to have happened inside the offer window: from the start day to
 *    the end of the end day, Pacific time. A first sale outside the window
 *    earns nothing, and later sales do not count (they are not the first).
 * Bonus rows (in-store video) are not sales and are ignored.
 */
export function firstQualifyingSale(rows: InviteSaleRow[], now: Date = new Date(), c: OfferConfig = CFG, holdDays: number = KEY_CONFIG.pendingHoldDays): InviteSaleRow | null {
  const sales = rows
    .filter((r) => bottlesStillCounting(r, rows) > 0)
    .sort((a, b) => a.orderedAt.getTime() - b.orderedAt.getTime() || a.id.localeCompare(b.id));
  const first = sales[0];
  if (!first) return null;
  const w = inviteBonusWindow(c);
  const t = first.orderedAt.getTime();
  if (t < w.start.getTime() || t >= w.end.getTime()) return null;
  if (isPending(first.orderedAt, now, holdDays)) return null; // still being checked
  return first;
}

/** Does this exact sale still count? Checked again at the moment of approval: a sale refunded in the meantime earns nothing. */
export function saleStillCounts(saleId: string | null, rows: InviteSaleRow[]): boolean {
  const sale = rows.find((r) => r.id === saleId);
  return Boolean(sale && bottlesStillCounting(sale, rows) > 0);
}

/* -------------------------------------------------------- the payout row */

/**
 * What an approved invite bonus becomes: one payout row for the INVITER, as
 * store credit whatever their payout method, worth exactly the bonus (the
 * store-credit "+25%" is not added). `period` is the invited creator's id, so
 * the payouts table's unique (member, kind, period) allows one per pair.
 */
export function inviteBonusPayout(args: { inviterId: string; invitedId: string; bonusCents: number; now: Date }) {
  const cents = Math.max(0, Math.round(args.bonusCents));
  return {
    memberId: args.inviterId,
    kind: INVITE_BONUS_KIND,
    period: args.invitedId,
    method: "store_credit" as const,
    handle: null,
    cashCents: 0,
    creditCents: cents,
    status: "pending" as const,
    payableOn: args.now,
  };
}

/* ----------------------------------------------- signs of self-dealing */

export type BuyerFlag = "buyer_is_creator" | "buyer_is_inviter";

export interface Person {
  email?: string | null;
  name?: string | null;
  shipTo?: { name?: string | null; address1?: string | null; address2?: string | null; zip?: string | null } | null;
  payoutHandle?: string | null;
}

export interface Buyer {
  email?: string | null;
  name?: string | null;
  address?: { address1?: string | null; address2?: string | null; zip?: string | null } | null;
}

const nameKey = (v: string | null | undefined): string | null => {
  const k = (v ?? "").toLowerCase().replace(/[^a-z]/g, "");
  return k.length >= 5 ? k : null; // too short to mean anything
};

function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = personKey(a);
  return Boolean(x && x === personKey(b));
}

/** Does the buyer of an order look like this creator: same email, same name, or the same shipping address? */
export function buyerMatches(buyer: Buyer, who: Person | null | undefined): boolean {
  if (!who) return false;
  if (sameEmail(buyer.email, who.email)) return true;
  const bn = nameKey(buyer.name);
  if (bn && (bn === nameKey(who.name) || bn === nameKey(who.shipTo?.name))) return true;
  const ba = addressKey(buyer.address);
  return Boolean(ba && ba === addressKey(who.shipTo));
}

/**
 * Worked out when an order is credited and stored with it as flags only (the
 * shopper's own details are not kept): did the buyer look like the creator
 * who got the credit, or like the creator who invited them?
 */
export function buyerFlags(buyer: Buyer, creator: Person, inviter: Person | null | undefined): BuyerFlag[] {
  const out: BuyerFlag[] = [];
  if (buyerMatches(buyer, creator)) out.push("buyer_is_creator");
  if (buyerMatches(buyer, inviter)) out.push("buyer_is_inviter");
  return out;
}

/**
 * What David sees on the queue row so he can judge. Nothing here declines
 * anything; it only points.
 *  - `flags`: stored with the qualifying sale (null = the sale came in before
 *    this check existed, so the buyer was never compared).
 *  - `invitedSaleCount`: how many separate sales the invited creator has.
 */
export function selfDealingSignals(args: { flags: readonly string[] | null | undefined; invitedSaleCount: number; inviter: Person; invited: Person }): string[] {
  const out: string[] = [];
  if (args.flags?.includes("buyer_is_creator")) out.push("The buyer looks like the invited creator (same email, name or shipping address).");
  if (args.flags?.includes("buyer_is_inviter")) out.push("The buyer looks like the inviter (same email, name or shipping address).");
  if (args.invitedSaleCount <= 1) out.push("This is the invited creator's only sale so far.");
  const samePayout = Boolean(args.inviter.payoutHandle && args.invited.payoutHandle && args.inviter.payoutHandle.trim().toLowerCase() === args.invited.payoutHandle.trim().toLowerCase());
  const sameAddress = Boolean(addressKey(args.inviter.shipTo) && addressKey(args.inviter.shipTo) === addressKey(args.invited.shipTo));
  if (sameEmail(args.inviter.email, args.invited.email) || samePayout || sameAddress) out.push("The inviter and the invited creator share an email, payout account or shipping address.");
  if (args.flags == null) out.push("The buyer was not compared for this sale (it came in before this check existed).");
  return out;
}
