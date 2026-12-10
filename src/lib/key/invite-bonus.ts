/**
 * Pure rules for the invite bonus (David's decisions, Dec 2026, reworked Dec 8
 * 2026): when a creator you invited with one of your Keys is accepted and
 * sells 1 bottle to a NEW Laurel Bath House customer, you get a flat CASH
 * bonus with your normal payout, once David approves it. No end date.
 * No DB, no I/O. Unit tested in tests/key-invite-bonus.test.ts.
 */
import { KEY_CONFIG, type PayoutMethod } from "./config";
import { endOfKeyDay, pacificTime } from "./time";
import { formatMoney, isPending, storeCreditValue } from "./money";
import { addressKey, personKey } from "./receipts";

export type InviteBonusStatus = "pending" | "approved" | "declined" | "void";

/** `kind` of the payout row an approved invite bonus becomes. */
export const INVITE_BONUS_KIND = "invite_bonus" as const;

/** The offer's settings. Days are calendar days in the business time zone (KEY_CONFIG.timeZone, Pacific) unless `timeZone` says otherwise. `endsOn: null` = no end date. */
type OfferConfig = { enabled: boolean; bonusCents: number; startsOn: string; endsOn: string | null; timeZone?: string };
const CFG: OfferConfig = KEY_CONFIG.inviteBonus;
const zoneOf = (c: OfferConfig): string => c.timeZone ?? KEY_CONFIG.timeZone;

/* ------------------------------------------------------------- the window */

/** The offer's window as instants: from the start of `startsOn` (Pacific) on. `end` is exclusive (the first instant after `endsOn`), or null when there is no end date. */
export function inviteBonusWindow(c: OfferConfig = CFG): { start: Date; end: Date | null } {
  const zone = zoneOf(c);
  const start = pacificTime(`${c.startsOn}T00:00:00`, zone) ?? new Date(0);
  if (!c.endsOn) return { start, end: null };
  // The last second of the end day, plus one: the first instant that is no longer inside the offer.
  const last = endOfKeyDay(c.endsOn, zone);
  return { start, end: last ? new Date(last.getTime() + 1_000) : new Date(0) };
}

const inWindow = (t: number, w: { start: Date; end: Date | null }) => t >= w.start.getTime() && (w.end === null || t < w.end.getTime());

/** Is the offer on right now? When it is not, the banner, the badge and every line of copy about it disappear. */
export function inviteOfferLive(now: Date = new Date(), c: OfferConfig = CFG): boolean {
  if (!c.enabled || c.bonusCents <= 0) return false;
  return inWindow(now.getTime(), inviteBonusWindow(c));
}

/** "$50" */
export function inviteBonusLabel(cents: number = CFG.bonusCents): string {
  return formatMoney(cents, { whole: true });
}

/* ---------------------------------------------------------------- the words */

type CopyConfig = { headline: string; sub: string; steps: readonly string[]; payoff: string; terms: string; button: string; payoffStoreCredit?: string; termsStoreCredit?: string };

export interface InviteBonusCopy {
  /** "$50" */
  amount: string;
  /** "Invite a creator. Get $50." */
  headline: string;
  /** "When they're accepted and sell 1 bottle to a new customer." */
  sub: string;
  /** Share Key: the three steps. */
  steps: string[];
  /** "You get $50 cash" */
  payoff: string;
  /** "Paid in cash with your payout after we approve it. New customers only. Terms apply." */
  terms: string;
  /** The Home banner's button: "Invite". */
  button: string;
}

/**
 * Every line about the offer, from KEY_CONFIG.inviteBonus.copy, with "{amount}" filled in. One source, so every screen says the same thing.
 * Pass the member's payout method: a member paid in store credit gets the bonus as store credit with the usual
 * "+25%" ($62.50 for $50), so their payoff and terms say store credit, not cash.
 */
export function inviteBonusCopy(cents: number = CFG.bonusCents, copy: CopyConfig = KEY_CONFIG.inviteBonus.copy, method?: string | null): InviteBonusCopy {
  const amount = inviteBonusLabel(cents);
  const credit = formatMoney(storeCreditValue(cents), { whole: storeCreditValue(cents) % 100 === 0 });
  const fill = (v: string) => v.replace(/\{amount\}/g, amount).replace(/\{credit\}/g, credit);
  const asCredit = method === "store_credit" && copy.payoffStoreCredit && copy.termsStoreCredit;
  return {
    amount,
    headline: fill(copy.headline),
    sub: fill(copy.sub),
    steps: copy.steps.map(fill),
    payoff: fill(asCredit ? copy.payoffStoreCredit! : copy.payoff),
    terms: fill(asCredit ? copy.termsStoreCredit! : copy.terms),
    button: fill(copy.button),
  };
}

/** "Invite a creator. Get $50." → ["Invite a creator.", "Get $50."]: screens set the second sentence in gold. One sentence → [it, ""]. */
export function headlineParts(headline: string): [string, string] {
  const m = /^(.*?[.!?])\s+(\S.*)$/.exec(headline.trim());
  return m ? [m[1], m[2]] : [headline.trim(), ""];
}

/** The one full sentence (headline + sub), used wherever there is room and for screen readers. */
export function inviteBonusLine(cents: number = CFG.bonusCents): string {
  const c = inviteBonusCopy(cents);
  return `${c.headline} ${c.sub}`;
}

/* ------------------------------------------------- new customer or not */

/**
 * Was this Shopify order the buyer's first ever Laurel Bath House order?
 * Read from the order webhook itself when it carries the customer's order
 * count (`customer.orders_count`, or `number_of_orders` in newer payloads),
 * counting this order: 1 = new, more = repeat. null = the payload does not
 * say (newer API versions dropped the count), so the caller asks Shopify.
 */
export function newCustomerFromPayload(order: { customer?: { orders_count?: number | string | null; number_of_orders?: number | string | null } | null } | null | undefined): boolean | null {
  const raw = order?.customer?.orders_count ?? order?.customer?.number_of_orders;
  if (raw == null || raw === "") return null;
  const count = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(count) || count < 0) return null;
  return count <= 1;
}

/**
 * The Shopify lookup's answer (adapters/shopify.ts, read only): the customer's
 * lifetime order count and their earliest VISIBLE order. The app only has
 * read_orders, which shows the last 60 days, so "this is their earliest order"
 * can be wrong for a repeat buyer whose older orders are past 60 days. So the
 * lifetime count decides first: 1 or less (this order included) = new, more =
 * repeat. Only when Shopify gives no count does the earliest-order comparison
 * break the tie. null = Shopify could not say (no customer on the order, mock
 * mode, an error, a count it can't read): unknown never counts as new.
 */
export function newCustomerFromLookup(args: { orderId: string; firstOrderId?: string | null; numberOfOrders?: number | string | null; hasCustomer?: boolean }): boolean | null {
  if (args.hasCustomer === false) return null;
  if (args.numberOfOrders != null && args.numberOfOrders !== "") {
    const count = Number(args.numberOfOrders);
    return Number.isFinite(count) && count >= 0 ? count <= 1 : null;
  }
  const tail = (id: string | null | undefined) => (id ? String(id).split("/").pop() ?? null : null);
  if (args.firstOrderId) return tail(args.firstOrderId) === tail(args.orderId);
  return null;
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
  /** Shopify orders: was the buyer a brand-new Laurel Bath House customer? null = not known (receipts, older rows, Shopify not asked yet). */
  newCustomer?: boolean | null;
}

/** Bottles a sale still counts for after its refunds (0 when fully refunded). Only credited rows count. */
export function bottlesStillCounting(sale: InviteSaleRow, rows: InviteSaleRow[]): number {
  if (sale.status !== "credited" || (sale.source !== "shopify" && sale.source !== "ulta_receipt")) return 0;
  const refunded = sale.shopifyOrderId ? rows.filter((r) => r.source === "adjustment" && r.status === "credited" && r.shopifyOrderId === sale.shopifyOrderId).reduce((s, r) => s + r.bottles, 0) : 0;
  return Math.max(0, sale.bottles + refunded);
}

/**
 * Is this a sale to a new customer? Only a laurelbathhouse.com (Shopify) order
 * the lookup marked as the buyer's first. An Ulta receipt never is: it says
 * nothing about the buyer's history (David's rule: new customers only, so
 * when we cannot tell, it does not count). Unknown (null) does not count either.
 */
export function isNewCustomerSale(sale: InviteSaleRow): boolean {
  return sale.source === "shopify" && sale.newCustomer === true;
}

/**
 * The invited creator's FIRST QUALIFYING sale, if it earns the inviter a bonus.
 *  - Qualifying = a sale that counts (credited, not held, not rejected, not
 *    fully refunded) AND went to a brand-new Laurel Bath House customer (see
 *    isNewCustomerSale). Sales to repeat customers, Ulta receipts and refunded
 *    sales are skipped, so a later sale to a new customer can still be the
 *    first qualifying one.
 *  - It has to be past the normal check window (the same 3 days as earnings).
 *    Until then: not yet (a later sale does not jump the queue).
 *  - It has to have happened on or after the start day (Pacific): the offer is
 *    not retroactive, so a qualifying sale before the start means no bonus
 *    for this invited creator. With an end date set, a first qualifying sale
 *    after it earns nothing either; with none (the default) there is no end.
 * Bonus rows (in-store video) are not sales and are ignored.
 */
export function firstQualifyingSale(rows: InviteSaleRow[], now: Date = new Date(), c: OfferConfig = CFG, holdDays: number = KEY_CONFIG.pendingHoldDays): InviteSaleRow | null {
  const first = rows
    .filter((r) => isNewCustomerSale(r) && bottlesStillCounting(r, rows) > 0)
    .sort((a, b) => a.orderedAt.getTime() - b.orderedAt.getTime() || a.id.localeCompare(b.id))[0];
  if (!first) return null;
  if (!inWindow(first.orderedAt.getTime(), inviteBonusWindow(c))) return null;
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
 * What an approved invite bonus becomes: one CASH payout row for the INVITER
 * (David's decision, Dec 8 2026), worth exactly the bonus, paid the way they
 * get the rest of their money and in the same batch, just like the Quarterly
 * Bonus: PayPal/Venmo in cash, or, for a member who chose store credit, store
 * credit with the usual "+25%". The batch sets the method again when it is
 * paid, so a member who changes their payout method in between is paid the
 * new way. `period` is the invited creator's id, so the payouts table's unique
 * (member, kind, period) allows one per pair.
 * Older bonuses approved as store credit (cashCents 0) are left as they are.
 */
export function inviteBonusPayout(args: { inviterId: string; invitedId: string; bonusCents: number; now: Date; method?: PayoutMethod | string | null; handle?: string | null }) {
  const cents = Math.max(0, Math.round(args.bonusCents));
  // No method on file reads like the members table default (store credit), as the Quarterly Bonus does.
  const method = (args.method ?? "store_credit") as PayoutMethod;
  return {
    memberId: args.inviterId,
    kind: INVITE_BONUS_KIND,
    period: args.invitedId,
    method,
    handle: args.handle ?? null,
    cashCents: cents,
    creditCents: method === "store_credit" ? storeCreditValue(cents) : 0,
    status: "pending" as const,
    payableOn: args.now,
  };
}

/** An invite-bonus payout row from before Dec 8 2026: flat store credit, no cash. It stays store credit. */
export function isLegacyCreditBonus(p: { kind: string; cashCents: number; creditCents: number }): boolean {
  return p.kind === INVITE_BONUS_KIND && p.cashCents <= 0 && p.creditCents > 0;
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

/* ------------------------------------------------- the email to David */

const escHtml = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * To David (the apply alert's address), once per new pending bonus: "Invite bonus to approve:
 * @inviter → @invited, $50", with a button to the Back Room queue (Posts → Invite bonuses).
 */
export function buildInviteBonusAdminEmail(args: { inviter: string; invited: string; amount: string; reviewUrl: string | null }): { subject: string; text: string; html: string } {
  const e = KEY_CONFIG.inviteBonus.email;
  const subject = e.adminSubject.replace(/\{inviter\}/g, args.inviter).replace(/\{invited\}/g, args.invited).replace(/\{amount\}/g, args.amount);
  const what = `${args.invited} (invited by ${args.inviter}) made their first sale to a new customer. Approve it and ${args.amount} cash goes to ${args.inviter} with their next payout.`;
  const where = args.reviewUrl ? `${e.adminButton}: ${args.reviewUrl}` : `${e.adminButton}: open the app and go to /key-admin/posts`;
  const text = [subject, "", what, "", where, "", "Sent by The Key once per bonus.", ""].join("\n");
  const sans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${escHtml(subject)}</title></head>
<body style="margin:0;padding:20px;background:#ffffff;">
<p style="margin:0 0 12px;font-family:${sans};font-size:16px;font-weight:600;color:#1a1714;">${escHtml(subject)}</p>
<p style="margin:0 0 16px;font-family:${sans};font-size:14px;line-height:20px;color:#1a1714;">${escHtml(what)}</p>
<p style="margin:0 0 16px;font-family:${sans};font-size:14px;color:#1a1714;">${args.reviewUrl ? `<a href="${escHtml(args.reviewUrl)}" style="color:#1a1714;font-weight:600;">${escHtml(e.adminButton)}</a>` : escHtml(where)}</p>
<p style="margin:0;font-family:${sans};font-size:12px;color:#8f8576;">Sent by The Key once per bonus.</p>
</body>
</html>
`;
  return { subject, text, html };
}
