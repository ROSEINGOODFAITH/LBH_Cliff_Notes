/**
 * The Key — the LBH Funded Quarterly Bonus, payout batches, the Big Win
 * ledger and admin read models (server only). Math lives in bonus.ts /
 * bigwin.ts / money.ts; sending lives behind the payouts adapter.
 *
 * The quarter's pot builds itself: a slice of the army's credited sales
 * (config: quarterlyBonus.potRateOfArmySales) plus an optional admin top-up.
 * It is computed live until the admin approves the quarter, which locks it.
 *
 * NOTHING PAYS without the admin: the bonus needs "Approve", and money only
 * moves from "Approve & pay all" — and even then only with KEY_PAYOUTS_LIVE=true.
 */
import { and, desc, eq, gte, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { events, keyAttributedOrders, keyBonusPools, keyMembers, keyPayoutBatches, keyPayouts } from "@/db/schema";
import { KEY_CONFIG, type PayoutMethod } from "./config";
import { formatMoney, isPending, payableNow, settleMemberPayout, storeCreditValue } from "./money";
import { bonusTiming, creditedSellers, eligibleSellers, parseQuarter, potBreakdown, potFillLevel, potStanding, previousQuarter, quarterOf, rankSellers, splitTopSellers, type BonusAllocation, type PotBreakdown, type PotStanding, type Quarter, type SellerBottles } from "./bonus";
import { bigWinLedger, bigWinStatus } from "./bigwin";
import { payouts as payoutAdapter, type PayoutAdapter, type PayoutItem } from "./adapters";
import { activeMemberCount, armyTotals, bottlesByMember, handleOf, handlesFor, n, waitlistCount } from "./service";
import { keyDay, keyIsoDay, pacificTime, startOfKeyMonth } from "./time";
import { heldSalesCount, pendingReceiptCount, unpaidCreditedRows } from "./sales-service";
import { scheduleBonusResults } from "./lounge-service";
import { INVITE_BONUS_KIND, isLegacyCreditBonus } from "./invite-bonus";
import { payoutState } from "./payout-choice";

/** The business time zone as a SQL literal (from config, checked, never user input): Command Center days are Pacific days. */
const KEY_ZONE = /^[A-Za-z_]+(?:\/[A-Za-z_+-]+)*$/.test(KEY_CONFIG.timeZone) ? KEY_CONFIG.timeZone : "America/Los_Angeles";

export type KeyBonusPool = typeof keyBonusPools.$inferSelect;

/* ======================================================= quarterly bonus */

export async function getBonusPool(period: string): Promise<KeyBonusPool | null> {
  const [p] = await db.select().from(keyBonusPools).where(eq(keyBonusPools.period, period)).limit(1);
  return p ?? null;
}

/**
 * The quarter's sales ledger summed per member and status. No status filter
 * here on purpose: creditedSellers() (pure, unit tested) decides what counts,
 * so the pot and commission stand on exactly the same rows — credited only,
 * refunds netted in, approved Ulta receipts included.
 */
async function quarterSellers(q: Quarter): Promise<{ sellers: Array<Required<SellerBottles>>; armyNetCents: number }> {
  const rows = await db
    .select({
      memberId: keyAttributedOrders.memberId,
      status: keyAttributedOrders.status,
      bottles: sql<number>`coalesce(sum(${keyAttributedOrders.bottles}), 0)`,
      net: sql<number>`coalesce(sum(${keyAttributedOrders.netCents}), 0)`,
    })
    .from(keyAttributedOrders)
    .where(and(gte(keyAttributedOrders.orderedAt, q.start), lt(keyAttributedOrders.orderedAt, q.end)))
    .groupBy(keyAttributedOrders.memberId, keyAttributedOrders.status);
  return creditedSellers(rows.map((r) => ({ memberId: r.memberId, status: r.status, bottles: n(r.bottles), netCents: n(r.net) })));
}

/** The admin top-up lives in the old "amount" column: null (never set) means $0. */
const topupOf = (pool: KeyBonusPool | null): number => Math.max(0, pool?.amountCents ?? 0);

export interface QuarterPot extends PotBreakdown {
  quarter: Quarter;
  pool: KeyBonusPool | null;
  /** True once the admin approved the quarter: the pot and the split are frozen. */
  locked: boolean;
  /** This quarter's sellers (credited Bottles Sold). Live for an open quarter; the frozen winners once locked. */
  sellers: SellerBottles[];
  /** The split: live estimate for an open quarter, the frozen allocations once locked. */
  allocations: BonusAllocation[];
}

/**
 * The quarter's pot. Open quarter: computed live from the ledger (slice of
 * credited army sales + top-up). Approved quarter: the numbers frozen at
 * approval — the allocations add up to the locked pot exactly.
 */
export async function quarterPot(q: Quarter): Promise<QuarterPot> {
  const pool = await getBonusPool(q.label);
  if (pool?.status === "approved") {
    const allocations = pool.allocations as BonusAllocation[];
    const topupCents = topupOf(pool);
    const live = potBreakdown(pool.armyNetCents, topupCents);
    const potCents = allocations.length ? allocations.reduce((s, a) => s + a.cents, 0) : live.potCents;
    return { quarter: q, pool, locked: true, armyNetCents: pool.armyNetCents, salesCents: Math.max(0, potCents - topupCents), topupCents: Math.min(topupCents, potCents), potCents, sellers: allocations.map((a) => ({ memberId: a.memberId, bottles: a.bottles })), allocations };
  }
  const { sellers, armyNetCents } = await quarterSellers(q);
  const pot = potBreakdown(armyNetCents, topupOf(pool));
  return { quarter: q, pool, locked: false, ...pot, sellers, allocations: splitTopSellers(pot.potCents, sellers) };
}

/**
 * The pot creators see for a quarter, in cents: live while the quarter is
 * open, the locked amount once approved. Same name and shape as before (it
 * used to be the admin-set amount, null until announced) — it now always
 * returns a number, $0 when nothing has sold.
 */
export async function bonusAmountCents(q: Quarter): Promise<number | null> {
  return (await quarterPot(q)).potCents;
}

export interface MemberPot {
  quarter: Quarter;
  potCents: number;
  /** 0 (empty) … 4 (overflowing): how full to draw the pot. */
  fillLevel: number;
  /** The member's own place: locked / chasing / in (with their estimated share). */
  standing: PotStanding;
  /** Last quarter's pot while it is still waiting to be paid (shown for the first days of a new quarter). */
  lastQuarter: { label: string; potCents: number; paysOn: Date; approved: boolean } | null;
}

/** Everything the Army screen needs about the pot for one member. */
export async function memberPot(memberId: string, now = new Date()): Promise<MemberPot> {
  const q = quarterOf(now);
  const prev = previousQuarter(now);
  const showPrev = now.getTime() < prev.paysOn.getTime() + 7 * 86_400_000;
  const [pot, last] = await Promise.all([quarterPot(q), showPrev ? quarterPot(prev) : null]);
  return {
    quarter: q,
    potCents: pot.potCents,
    fillLevel: potFillLevel(pot.potCents),
    standing: potStanding(pot.potCents, pot.sellers, memberId),
    lastQuarter: last && last.potCents > 0 && last.allocations.length ? { label: prev.label, potCents: last.potCents, paysOn: prev.paysOn, approved: last.locked } : null,
  };
}

/**
 * Admin adds (or changes) a TOP-UP for a quarter: extra dollars on top of the
 * slice of sales. $0 removes it. Locked once the quarter is approved.
 * (Same name as before, when this set the whole pool amount.)
 */
export async function setBonusAmount(period: string, amountCents: number, by: string): Promise<{ ok: boolean; message: string }> {
  const q = parseQuarter(period);
  if (!q) return { ok: false, message: "Bad quarter." };
  if (!Number.isFinite(amountCents) || amountCents < 0) return { ok: false, message: "Enter a dollar amount (0 for no top-up)." };
  const now = new Date();
  const cents = Math.round(amountCents);
  const rows = await db
    .insert(keyBonusPools)
    .values({ period: q.label, amountCents: cents, paysOn: q.paysOn, setBy: by, setAt: now })
    .onConflictDoUpdate({ target: keyBonusPools.period, set: { amountCents: cents, setBy: by, setAt: now, paysOn: q.paysOn }, setWhere: eq(keyBonusPools.status, "open") })
    .returning({ id: keyBonusPools.id });
  if (!rows.length) return { ok: false, message: `${q.label} is already approved — the pot is locked.` };
  return { ok: true, message: cents > 0 ? `Top-up for ${q.label} set to ${formatMoney(cents)}. It is added on top of the slice of sales.` : `No top-up for ${q.label}. The pot is the slice of sales only.` };
}

/**
 * "Clear top-up" on the Command Center pot card (David, Dec 8 2026): sets the quarter's top-up back
 * to none, so the pot is the slice of army sales only. An old typed pot amount now counts as a
 * top-up, and this is the one-tap way to drop it. Guarded: only an OPEN quarter, and only while the
 * top-up is still the amount the admin saw (a stale page or a second tap changes nothing). Logged to
 * the events table as key.pot.topup_cleared (who, when, how much).
 */
export async function clearBonusTopup(period: string, expectedCents: number, by: string, now = new Date()): Promise<{ ok: boolean; message: string }> {
  const q = parseQuarter(period);
  if (!q) return { ok: false, message: "Bad quarter." };
  if (!Number.isFinite(expectedCents) || expectedCents <= 0) return { ok: false, message: `No top-up to clear for ${q.label}.` };
  const rows = await db
    .update(keyBonusPools)
    .set({ amountCents: null, setBy: by, setAt: now })
    .where(and(eq(keyBonusPools.period, q.label), eq(keyBonusPools.status, "open"), eq(keyBonusPools.amountCents, Math.round(expectedCents))))
    .returning({ id: keyBonusPools.id });
  if (!rows.length) {
    const pool = await getBonusPool(q.label);
    if (pool?.status === "approved") return { ok: false, message: `${q.label} is already approved — the pot is locked.` };
    return { ok: false, message: `The top-up for ${q.label} changed or is already cleared. Nothing was changed.` };
  }
  await db.insert(events).values({ type: "key.pot.topup_cleared", payload: { period: q.label, clearedCents: Math.round(expectedCents), by, at: now.toISOString() }, ts: now });
  return { ok: true, message: `Top-up of ${formatMoney(Math.round(expectedCents))} cleared for ${q.label}. The pot is now ${Math.round(KEY_CONFIG.quarterlyBonus.potRateOfArmySales * 100)}% of army sales only.` };
}

export interface BonusPreview extends PotBreakdown {
  quarter: Quarter;
  pool: KeyBonusPool | null;
  /** The pot creators see (slice of sales + top-up): live for an open quarter, locked once approved. */
  amountCents: number;
  /** ADMIN-ONLY: the rate the slice of sales is taken at. */
  rate: number;
  locked: boolean;
  /** Members who sold at least one bottle in the quarter (only they can share). */
  eligibleCount: number;
  /** @deprecated Same as salesCents: the slice of army sales in the pot. */
  suggestedCents: number;
  allocations: Array<BonusAllocation & { handle: string; memberNo: number }>;
  timing: { quarterOver: boolean; payable: boolean };
}

/** Admin panel: the pot building live for an open quarter, the frozen numbers once approved. */
export async function bonusPreview(q: Quarter, now = new Date()): Promise<BonusPreview> {
  const pot = await quarterPot(q);
  const names = await handlesFor(pot.allocations.map((a) => a.memberId));
  return {
    quarter: q,
    pool: pot.pool,
    amountCents: pot.potCents,
    armyNetCents: pot.armyNetCents,
    salesCents: pot.salesCents,
    topupCents: pot.topupCents,
    potCents: pot.potCents,
    rate: KEY_CONFIG.quarterlyBonus.potRateOfArmySales,
    locked: pot.locked,
    eligibleCount: pot.locked ? pot.allocations.length : eligibleSellers(pot.sellers).length,
    suggestedCents: pot.salesCents,
    allocations: pot.allocations.map((a) => ({ ...a, handle: names.get(a.memberId)?.handle ?? "@member", memberNo: names.get(a.memberId)?.memberNo ?? 0 })),
    timing: bonusTiming(q, now),
  };
}

/**
 * Approve a quarter's bonus: only after the quarter is over. Locks the pot at
 * its final number (slice of the quarter's credited sales + top-up), freezes
 * the split among the top sellers (config: topN) who sold at least one bottle, and queues
 * one pending payout per winner, payable from quarter end + 3 days. Nothing is
 * sent here — the payouts wait for "Approve & pay all".
 *
 * If nobody sold a bottle, the quarter is closed with nothing paid: the pot
 * (and any top-up) does not carry over to the next quarter.
 */
export async function approveBonus(period: string, by: string, now = new Date()): Promise<{ ok: boolean; message: string }> {
  const q = parseQuarter(period);
  if (!q) return { ok: false, message: "Bad quarter." };
  if (!bonusTiming(q, now).quarterOver) return { ok: false, message: `${q.label} isn't over yet. Approve it once the quarter ends.` };
  const pot = await quarterPot(q);
  if (pot.locked) return { ok: false, message: `${q.label} is already approved.` };
  const allocations = pot.allocations;
  const frozen = { status: "approved", allocations, armyNetCents: pot.armyNetCents, approvedBy: by, approvedAt: now, paysOn: q.paysOn };
  // One guarded statement: creates the quarter's row if no top-up was ever set, and only
  // locks an OPEN quarter whose top-up is still the one this split was computed with.
  const [approved] = await db
    .insert(keyBonusPools)
    .values({ period: q.label, amountCents: pot.topupCents, ...frozen })
    .onConflictDoUpdate({ target: keyBonusPools.period, set: frozen, setWhere: and(eq(keyBonusPools.status, "open"), sql`coalesce(${keyBonusPools.amountCents}, 0) = ${pot.topupCents}`) })
    .returning({ id: keyBonusPools.id });
  if (!approved) return { ok: false, message: `${q.label} was just changed or approved. Check the numbers and try again.` };
  const winners = allocations.filter((a) => a.cents > 0);
  if (winners.length) {
    const members = await db.select().from(keyMembers).where(inArray(keyMembers.id, winners.map((w) => w.memberId)));
    const byId = new Map(members.map((m) => [m.id, m]));
    await db
      .insert(keyPayouts)
      .values(
        winners.map((w) => {
          const m = byId.get(w.memberId);
          const method = (m?.payoutMethod ?? "store_credit") as PayoutMethod;
          return { memberId: w.memberId, kind: "quarterly_bonus", period: q.label, method, handle: m?.payoutHandle ?? null, cashCents: w.cents, creditCents: method === "store_credit" ? storeCreditValue(w.cents) : 0, status: "pending", payableOn: q.paysOn };
        }),
      )
      .onConflictDoNothing();
    // The results post goes out in the morning (Pacific) of the pay day, not at the stroke of midnight.
    const resultsAt = pacificTime(`${q.payDay}T${String(KEY_CONFIG.quarterlyBonus.resultsPostHour).padStart(2, "0")}:00`) ?? q.paysOn;
    await scheduleBonusResults(q.label, winners.map((w) => (byId.get(w.memberId) ? handleOf(byId.get(w.memberId)!) : "@member")), resultsAt, by);
  }
  if (!allocations.length) return { ok: true, message: `Approved ${q.label}: nobody sold a bottle, so nothing is paid and the pot does not carry over.` };
  return { ok: true, message: `Approved ${q.label}: pot locked at ${formatMoney(pot.potCents)} · ${winners.length} bonus payouts queued, payable from ${keyDay(q.paysOn)}.` };
}

export async function listBonusPools(): Promise<KeyBonusPool[]> {
  return db.select().from(keyBonusPools).orderBy(desc(keyBonusPools.period)).limit(12);
}

/* ================================================================ payouts */

export interface PayoutPreviewRow {
  memberId: string;
  handle: string;
  email: string | null;
  name: string | null;
  method: PayoutMethod;
  payoutHandle: string | null;
  /** Store credit only because they never chose (the untouched default), not because they picked it. See payout-choice.ts. */
  neverChose: boolean;
  /**
   * Nothing usable on file for paying them: "never_chose" (the untouched store-credit default) or
   * "no_handle" (PayPal/Venmo with no working email / phone / @handle). "Approve & pay all" SKIPS a
   * held member: their earnings and bonuses stay unpaid and unclaimed and roll into the next batch
   * once they choose (David, Dec 29 2026). Null = payable.
   */
  hold: "never_chose" | "no_handle" | null;
  /** key_members.verified as stored (carries the "payout chosen" stamp), for the Back Room's payout form. */
  verified: unknown;
  commissionCents: number;
  salesNetCents: number;
  bonusCents: number;
  cashCents: number;
  creditCents: number;
  orderIds: string[];
  /** Quarterly Bonus and (since Dec 8 2026) cash invite bonuses: both are paid like earnings, in the member's method. */
  bonusItems: Array<{ id: string; cents: number; period: string | null; kind: string }>;
  /** The cash invite bonuses inside bonusCents (display only). */
  inviteCashCents: number;
  /** Invite bonuses approved before Dec 8 2026: flat LBH store credit whatever the payout method, no "+25%". Not part of cashCents. */
  inviteCreditCents: number;
  inviteItems: Array<{ id: string; cents: number }>;
}

/**
 * Everything payable now, per member: credited sales past the 3-day hold with
 * every unpaid reversal netted in (so a refund after a payout comes out of
 * new earnings), plus approved bonus payouts whose pay date has come.
 * Members under the minimum — or in the red — roll over.
 * Every member with something payable is listed, including the ones "Approve & pay all" will skip
 * (`hold`): the Payouts page shows those as "Waiting on payout info".
 */
export async function payoutPreview(now = new Date()): Promise<PayoutPreviewRow[]> {
  const [sales, bonus, invite] = await Promise.all([
    unpaidCreditedRows(),
    db.select().from(keyPayouts).where(and(eq(keyPayouts.kind, "quarterly_bonus"), eq(keyPayouts.status, "pending"), isNull(keyPayouts.batchId), lte(keyPayouts.payableOn, now))),
    db.select().from(keyPayouts).where(and(eq(keyPayouts.kind, INVITE_BONUS_KIND), eq(keyPayouts.status, "pending"), isNull(keyPayouts.batchId), lte(keyPayouts.payableOn, now))),
  ]);
  // Since Dec 8 2026 an invite bonus is cash, paid exactly like the Quarterly Bonus. Older ones stay flat store credit.
  const inviteCash = invite.filter((b) => !isLegacyCreditBonus(b));
  const inviteLegacy = invite.filter((b) => isLegacyCreditBonus(b));
  const acc = new Map<string, PayoutPreviewRow>();
  const get = (id: string) => {
    let r = acc.get(id);
    if (!r) {
      r = { memberId: id, handle: "", email: null, name: null, method: "store_credit", payoutHandle: null, neverChose: false, hold: null, verified: null, commissionCents: 0, salesNetCents: 0, bonusCents: 0, cashCents: 0, creditCents: 0, orderIds: [], bonusItems: [], inviteCashCents: 0, inviteCreditCents: 0, inviteItems: [] };
      acc.set(id, r);
    }
    return r;
  };
  for (const s of sales) {
    if (isPending(s.orderedAt, now)) continue; // still being checked (a refund carries its sale's date, so the pair matures together)
    const r = get(s.memberId);
    r.commissionCents += s.commissionCents;
    r.salesNetCents += s.netCents;
    r.orderIds.push(s.id);
  }
  for (const b of [...bonus, ...inviteCash]) {
    const r = get(b.memberId);
    r.bonusCents += b.cashCents;
    if (b.kind === INVITE_BONUS_KIND) r.inviteCashCents += b.cashCents;
    r.bonusItems.push({ id: b.id, cents: b.cashCents, period: b.period, kind: b.kind });
  }
  for (const b of inviteLegacy) {
    const r = get(b.memberId);
    r.inviteCreditCents += b.creditCents;
    r.inviteItems.push({ id: b.id, cents: b.creditCents });
  }
  if (!acc.size) return [];
  const members = await db.select().from(keyMembers).where(inArray(keyMembers.id, [...acc.keys()]));
  for (const m of members) {
    const r = acc.get(m.id)!;
    r.handle = handleOf(m);
    r.email = m.email;
    r.name = m.name;
    r.method = m.payoutMethod as PayoutMethod;
    r.payoutHandle = m.payoutHandle;
    r.verified = m.verified;
    const state = payoutState(m);
    r.neverChose = state.why === "never_chose";
    r.hold = state.why;
  }
  return [...acc.values()]
    .map((r) => {
      // A negative sales balance (refund after payout) also eats into a bonus before anything goes out.
      const cash = payableNow(r.commissionCents + r.bonusCents);
      // An older (store-credit) invite bonus is flat store credit on top: never cash, never the +25%, not eaten by refunds.
      return { ...r, cashCents: cash, creditCents: (r.method === "store_credit" ? storeCreditValue(cash) : 0) + r.inviteCreditCents };
    })
    .filter((r) => (r.cashCents > 0 || r.inviteCreditCents > 0) && r.handle)
    .sort((a, b) => b.cashCents - a.cashCents);
}

/** A member "Approve & pay all" skipped: nothing usable on file for paying them. Their money was not touched. */
export interface SkippedPayout {
  memberId: string;
  handle: string;
  email: string | null;
  /** The cash that stays waiting for them. */
  waitingCents: number;
  why: "never_chose" | "no_handle";
  method: PayoutMethod;
}

export interface ApprovePayAllResult {
  ok: boolean;
  message: string;
  batchId?: string;
  /** Members with at least one item in this batch. */
  paidMembers: number;
  /** Members left out because nothing usable is on file. Their earnings stay unpaid and unclaimed. */
  skipped: SkippedPayout[];
}

/** "2 skipped: no payout info on file, their $500 stays waiting." Empty when nobody was skipped. */
function skippedNote(skipped: SkippedPayout[]): string {
  if (!skipped.length) return "";
  return ` ${skipped.length} skipped: no payout info on file, so their ${formatMoney(skipped.reduce((s, r) => s + r.waitingCents, 0))} stays waiting and goes out with the next batch once they choose.`;
}

/**
 * "Approve & pay all": creates the batch + payout rows, marks the ledger rows
 * paid, then hands the batch to the payouts adapter. With KEY_PAYOUTS_LIVE=true
 * (and PayPal keys) cash goes out through PayPal Payouts and store credit
 * through Shopify; otherwise every item is recorded "ready — pay by hand".
 *
 * A member with nothing usable on file (`hold`: never chose, or PayPal/Venmo with no working
 * destination) is SKIPPED in both modes (David, Dec 29 2026): none of their sales or bonus rows is
 * claimed, nothing is marked paid and no store credit is issued for their earnings, so the same
 * rows are payable again in the next batch once they (or the team) set how they are paid. A member
 * who chose store credit on purpose is paid in store credit as before. The one thing a held member
 * still gets is an OLDER invite bonus (approved before Dec 8 2026): that was always flat store
 * credit to their email whatever their method, so no choice is needed for it and no cash moves.
 * Reminding the skipped members is the caller's job (payout-hold-service.ts).
 *
 * `only` limits the batch to one member (used by payMemberByHand); everyone else's rows stay untouched.
 */
export async function approveAndPayAll(approvedBy: string, now: Date = new Date(), opts: { adapter?: PayoutAdapter; only?: string } = {}): Promise<ApprovePayAllResult> {
  const all = (await payoutPreview(now)).filter((r) => !opts.only || r.memberId === opts.only);
  const skipped: SkippedPayout[] = all.filter((r) => r.hold && r.cashCents > 0).map((r) => ({ memberId: r.memberId, handle: r.handle, email: r.email, waitingCents: r.cashCents, why: r.hold!, method: r.method }));
  // In the batch: everyone payable, plus a held member who has an older store-credit invite bonus (only that part goes out).
  const rows = all.filter((r) => !r.hold || r.inviteItems.length > 0);
  if (!rows.length) return { ok: false, paidMembers: 0, skipped, message: skipped.length ? `Nobody was paid.${skippedNote(skipped)}` : "Nothing payable right now." };
  const adapter = opts.adapter ?? payoutAdapter();
  const paying = rows.filter((r) => !r.hold);
  const [batch] = await db
    .insert(keyPayoutBatches)
    .values({ approvedBy, itemCount: rows.length, live: adapter.live, totalCashCents: paying.reduce((s, r) => s + r.cashCents, 0), totalCreditCents: paying.reduce((s, r) => s + r.creditCents, 0) + rows.filter((r) => r.hold).reduce((s, r) => s + r.inviteCreditCents, 0) })
    .returning();
  const items: PayoutItem[] = [];
  /**
   * Claim ledger rows for a payout with a guarded UPDATE and pay only what was
   * actually claimed — so two "Approve & pay all" presses at the same moment
   * can never pay the same sale twice.
   */
  const claimSales = async (payoutId: string, ids: string[]): Promise<number> => {
    if (!ids.length) return 0;
    const claimed = await db
      .update(keyAttributedOrders)
      .set({ payoutId })
      .where(and(inArray(keyAttributedOrders.id, ids), isNull(keyAttributedOrders.payoutId), eq(keyAttributedOrders.status, "credited")))
      .returning({ cents: keyAttributedOrders.commissionCents });
    return claimed.reduce((s, c) => s + c.cents, 0);
  };
  for (const r of rows) {
    const credit = (cents: number) => (r.method === "store_credit" ? storeCreditValue(cents) : 0);
    // Bonus payouts keep their own rows. They are claimed first (guarded), then sales.
    // A member who is here only for an invite bonus (cash under the minimum, or in the red) keeps rolling their cash over, as before.
    // A held member (nothing usable on file) keeps every sale and bonus row untouched: nothing below claims them.
    const payable = r.cashCents > 0 && !r.hold;
    const orderIds = payable ? r.orderIds : [];
    const bonusClaimed: Array<{ id: string; cents: number; period: string | null; kind: string }> = [];
    for (const b of payable ? r.bonusItems : []) {
      const [mine] = await db
        .update(keyPayouts)
        .set({ batchId: batch.id, status: "approved", method: r.method, handle: r.payoutHandle })
        .where(and(eq(keyPayouts.id, b.id), isNull(keyPayouts.batchId), eq(keyPayouts.status, "pending")))
        .returning({ id: keyPayouts.id, cents: keyPayouts.cashCents });
      if (mine) bonusClaimed.push({ id: mine.id, cents: mine.cents, period: b.period, kind: b.kind });
    }
    // Older invite bonuses (store credit, approved before Dec 8 2026): each keeps its own row and goes out as flat store credit to the member's email, whatever their payout method.
    for (const v of r.inviteItems) {
      const [mine] = await db
        .update(keyPayouts)
        .set({ batchId: batch.id, status: "approved" })
        .where(and(eq(keyPayouts.id, v.id), isNull(keyPayouts.batchId), eq(keyPayouts.status, "pending")))
        .returning({ id: keyPayouts.id, credit: keyPayouts.creditCents });
      if (mine && mine.credit > 0) items.push({ payoutId: mine.id, memberId: r.memberId, method: "store_credit", handle: null, email: r.email, name: r.name, cents: 0, creditCents: mine.credit, note: "Laurel Bath House invite bonus" });
    }
    let salesCents = 0;
    if (orderIds.length) {
      const [earn] = await db
        .insert(keyPayouts)
        .values({ batchId: batch.id, memberId: r.memberId, kind: "earnings", period: batch.id, method: r.method, handle: r.payoutHandle, cashCents: 0, creditCents: 0, status: "approved" })
        .returning({ id: keyPayouts.id });
      salesCents = await claimSales(earn.id, orderIds);
      const earningsCash = Math.max(0, salesCents);
      await db
        .update(keyPayouts)
        .set({ cashCents: earningsCash, creditCents: credit(earningsCash), ...(earningsCash > 0 ? {} : { status: "sent", message: salesCents < 0 ? "Refunds taken out of the bonus in this batch" : "Nothing to pay" }) })
        .where(eq(keyPayouts.id, earn.id));
      if (earningsCash > 0) items.push({ payoutId: earn.id, memberId: r.memberId, method: r.method, handle: r.payoutHandle, email: r.email, name: r.name, cents: earningsCash, creditCents: credit(earningsCash), note: "Laurel Bath House creator earnings" });
    }
    // A negative sales balance (a refund after an earlier payout) is taken out of the bonus first.
    for (const b of settleMemberPayout(salesCents, bonusClaimed).bonus) {
      const claimed = bonusClaimed.find((x) => x.id === b.id);
      const period = claimed?.period ?? null;
      await db
        .update(keyPayouts)
        .set({ cashCents: b.cents, creditCents: credit(b.cents), ...(b.cents > 0 ? {} : { status: "sent", message: "Used up by refunds on earlier sales" }) })
        .where(eq(keyPayouts.id, b.id));
      const note = claimed?.kind === INVITE_BONUS_KIND ? "Laurel Bath House invite bonus" : `Laurel Bath House quarterly bonus ${period ?? ""}`.trim();
      if (b.cents > 0) items.push({ payoutId: b.id, memberId: r.memberId, method: r.method, handle: r.payoutHandle, email: r.email, name: r.name, cents: b.cents, creditCents: credit(b.cents), note });
    }
  }
  if (!items.length) {
    await db.update(keyPayoutBatches).set({ status: "sent", itemCount: 0, totalCashCents: 0, totalCreditCents: 0 }).where(eq(keyPayoutBatches.id, batch.id));
    return { ok: false, batchId: batch.id, paidMembers: 0, skipped, message: `Nothing left to pay — this batch was already approved a moment ago.${skippedNote(skipped)}` };
  }
  const paidMembers = new Set(items.map((i) => i.memberId)).size;
  await db
    .update(keyPayoutBatches)
    .set({ itemCount: paidMembers, totalCashCents: items.reduce((s, i) => s + i.cents, 0), totalCreditCents: items.reduce((s, i) => s + i.creditCents, 0) })
    .where(eq(keyPayoutBatches.id, batch.id));
  const run = await adapter.send(batch.id, items);
  for (const res of run.results) {
    await db.update(keyPayouts).set({ status: res.status, providerRef: res.providerRef, message: res.message }).where(eq(keyPayouts.id, res.payoutId));
  }
  const sent = run.results.filter((r) => r.status === "sent").length;
  const failed = run.results.filter((r) => r.status === "failed").length;
  const status = !run.live ? "manual" : failed === 0 && sent === run.results.length ? "sent" : failed === run.results.length ? "failed" : "partial";
  await db.update(keyPayoutBatches).set({ status, live: run.live, senderBatchId: run.senderBatchId, providerBatchId: run.providerBatchId, providerResult: run.results }).where(eq(keyPayoutBatches.id, batch.id));
  const people = `${paidMembers} ${paidMembers === 1 ? "member" : "members"}`;
  const message =
    (run.live
      ? `Batch approved: ${people} paid (${sent} sent${failed ? `, ${failed} failed` : ""}${run.results.length - sent - failed ? `, ${run.results.length - sent - failed} to pay by hand` : ""}).`
      : `Batch approved: ${people}. Live payouts are off, so every item is ready to pay by hand.`) + skippedNote(skipped);
  return { ok: true, batchId: batch.id, paidMembers, skipped, message };
}

/**
 * The adapter for money David already sent himself: it contacts nobody (no PayPal, no Shopify) and
 * reports every item as sent, so the rows are recorded as paid and never join another batch.
 */
export function byHandAdapter(by: string, now: Date = new Date()): PayoutAdapter {
  return {
    live: false,
    async send(batchId, items) {
      return { live: false, senderBatchId: `hand-${batchId}`, providerBatchId: null, results: items.map((i) => ({ payoutId: i.payoutId, status: "sent" as const, providerRef: null, message: byHandNote(by, now) })) };
    },
    async refresh() {
      return null;
    },
  };
}

export const byHandNote = (by: string, now: Date) => `Paid by hand · marked by ${by} ${keyIsoDay(now)}`;

/**
 * "I already paid this" on one creator in the next batch: records everything payable to them as paid.
 * NO MONEY MOVES. `shown` is what the page said when the button was pressed; if it changed since
 * (a new sale, a refund, or someone else paid it) nothing is recorded.
 */
export async function payMemberByHand(memberId: string, shown: { cashCents: number; creditCents: number }, by: string, now: Date = new Date()): Promise<{ ok: boolean; message: string }> {
  const row = (await payoutPreview(now)).find((r) => r.memberId === memberId);
  if (!row) return { ok: false, message: "Nothing changed: there is nothing to pay this creator right now." };
  if (row.hold) return { ok: false, message: `Nothing changed: set how ${row.handle} is paid first.` };
  if (row.cashCents !== shown.cashCents || row.creditCents !== shown.creditCents) return { ok: false, message: `Nothing changed: the amount for ${row.handle} is different now. Check it below.` };
  const res = await approveAndPayAll(by, now, { adapter: byHandAdapter(by, now), only: memberId });
  if (!res.ok || !res.batchId) return { ok: false, message: "Nothing changed: this was already paid a moment ago." };
  await db.update(keyPayoutBatches).set({ status: "sent" }).where(eq(keyPayoutBatches.id, res.batchId));
  return { ok: true, message: `Marked as paid: ${row.handle}, ${row.method === "store_credit" ? `${formatMoney(row.creditCents)} credit` : formatMoney(row.cashCents)}. It will not be paid again.` };
}

/** Admin: mark a pay-by-hand item as paid. */
export async function markPayoutPaid(payoutId: string, by: string): Promise<void> {
  await db
    .update(keyPayouts)
    .set({ status: "sent", message: sql`coalesce(${keyPayouts.message}, '') || ${` · marked paid by ${by} ${keyIsoDay(new Date())}`}` })
    .where(and(eq(keyPayouts.id, payoutId), inArray(keyPayouts.status, ["ready", "failed", "approved"])));
}

/** Pull per-item status from PayPal for a live batch. */
export async function refreshBatch(batchId: string): Promise<{ ok: boolean; message: string }> {
  const [batch] = await db.select().from(keyPayoutBatches).where(eq(keyPayoutBatches.id, batchId)).limit(1);
  if (!batch?.providerBatchId) return { ok: false, message: "This batch was not sent through PayPal." };
  const res = await payoutAdapter().refresh(batch.providerBatchId);
  if (!res) return { ok: false, message: "Could not reach PayPal (or live payouts are off)." };
  for (const item of res.items) await db.update(keyPayouts).set({ status: item.status, providerRef: item.providerRef, message: item.message }).where(and(eq(keyPayouts.id, item.payoutId), eq(keyPayouts.batchId, batchId)));
  return { ok: true, message: `PayPal says: ${res.batchStatus ?? "unknown"} · ${res.items.length} items updated.` };
}

export async function listBatches() {
  return db.select().from(keyPayoutBatches).orderBy(desc(keyPayoutBatches.approvedAt)).limit(20);
}

export async function listBatchItems(batchIds: string[]) {
  if (!batchIds.length) return [];
  return db
    .select({ p: keyPayouts, tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo })
    .from(keyPayouts)
    .innerJoin(keyMembers, eq(keyPayouts.memberId, keyMembers.id))
    .where(inArray(keyPayouts.batchId, batchIds))
    .orderBy(desc(keyPayouts.cashCents));
}

/* ============================================================== big win */

/** ADMIN ledger: army lifetime bottles, unlock status, the army's current share, each member's share. Never pays. */
export async function bigWinAdmin() {
  const rows = await bottlesByMember();
  const ledger = bigWinLedger(rows);
  const names = await handlesFor(ledger.rows.slice(0, 200).map((r) => r.memberId));
  return {
    status: bigWinStatus(ledger.totalBottles),
    totalBottles: ledger.totalBottles,
    membersSharing: ledger.rows.length,
    rows: ledger.rows.slice(0, 200).map((r) => ({ ...r, handle: names.get(r.memberId)?.handle ?? "@member", memberNo: names.get(r.memberId)?.memberNo ?? 0 })),
  };
}

/* ========================================================== admin stats */

/**
 * The Command Center. "This month" (the Bottles Sold total and its per-day chart) is the PACIFIC
 * month (David, Dec 2026): from midnight on the 1st in Los Angeles, and each chart day is a Pacific
 * day, so a 6pm sale in Los Angeles on Dec 31 is December's, not January's.
 */
export async function commandCenter(now = new Date()) {
  const q = quarterOf(now);
  const monthFrom = startOfKeyMonth(now);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const [month, week, quarter, members, waiting, held, receipts, preview, daily, [joinedWeek]] = await Promise.all([
    armyTotals({ from: monthFrom }),
    armyTotals({ from: weekAgo }),
    armyTotals({ from: q.start, to: q.end }),
    activeMemberCount(),
    waitlistCount(),
    heldSalesCount(),
    pendingReceiptCount(),
    payoutPreview(now),
    db
      .select({ day: sql<string>`to_char(${keyAttributedOrders.orderedAt} at time zone ${sql.raw(`'${KEY_ZONE}'`)}, 'YYYY-MM-DD')`, b: sql<number>`coalesce(sum(${keyAttributedOrders.bottles}), 0)` })
      .from(keyAttributedOrders)
      .where(and(eq(keyAttributedOrders.status, "credited"), gte(keyAttributedOrders.orderedAt, monthFrom)))
      .groupBy(sql`1`)
      .orderBy(sql`1`),
    db.select({ c: sql<number>`count(*)` }).from(keyMembers).where(and(eq(keyMembers.status, "active"), gte(keyMembers.joinedAt, weekAgo))),
  ]);
  return {
    now,
    q,
    /** The Pacific month the totals cover: its first instant (label it with keyMonth). */
    monthFrom,
    month,
    week,
    quarter,
    members,
    joinedWeek: n(joinedWeek?.c),
    waiting,
    held,
    pendingReceipts: receipts,
    payWaitingCents: preview.reduce((s, r) => s + r.cashCents, 0),
    payWaitingMembers: preview.length,
    preview,
    daily: daily.map((d) => ({ day: d.day, bottles: n(d.b) })),
    topN: KEY_CONFIG.quarterlyBonus.topN,
  };
}

/** Top sellers this quarter for the admin card. */
export async function topSellers(q: Quarter, limit = 5) {
  const ranked = rankSellers(await bottlesByMember(q.start, q.end)).slice(0, limit);
  const names = await handlesFor(ranked.map((r) => r.memberId));
  return ranked.map((r) => ({ ...r, handle: names.get(r.memberId)?.handle ?? "@member" }));
}
