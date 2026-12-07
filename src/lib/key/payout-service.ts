/**
 * The Key — the LBH Funded Quarterly Bonus, payout batches, the Big Win
 * ledger and admin read models (server only). Math lives in bonus.ts /
 * bigwin.ts / money.ts; sending lives behind the payouts adapter.
 *
 * NOTHING PAYS without the admin: the bonus needs "Approve", and money only
 * moves from "Approve & pay all" — and even then only with KEY_PAYOUTS_LIVE=true.
 */
import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyAttributedOrders, keyBonusPools, keyMembers, keyPayoutBatches, keyPayouts } from "@/db/schema";
import { KEY_CONFIG, type PayoutMethod } from "./config";
import { isPending, payableNow, settleMemberPayout, storeCreditValue } from "./money";
import { bonusTiming, parseQuarter, quarterOf, rankSellers, splitTopSellers, suggestedPoolCents, type BonusAllocation, type Quarter } from "./bonus";
import { bigWinLedger, bigWinStatus } from "./bigwin";
import { payouts as payoutAdapter, type PayoutItem } from "./adapters";
import { activeMemberCount, armyTotals, bottlesByMember, handleOf, handlesFor, monthStart, n, waitlistCount } from "./service";
import { keyIsoDay, ruleDay } from "./time";
import { heldSalesCount, pendingReceiptCount, unpaidCreditedRows } from "./sales-service";
import { scheduleBonusResults } from "./lounge-service";

export type KeyBonusPool = typeof keyBonusPools.$inferSelect;

/* ======================================================= quarterly bonus */

export async function getBonusPool(period: string): Promise<KeyBonusPool | null> {
  const [p] = await db.select().from(keyBonusPools).where(eq(keyBonusPools.period, period)).limit(1);
  return p ?? null;
}

/** The amount creators see for a quarter: only what the admin has set. Null = not announced yet. */
export async function bonusAmountCents(q: Quarter): Promise<number | null> {
  return (await getBonusPool(q.label))?.amountCents ?? null;
}

/** Admin sets (or changes) the pool dollar amount for a quarter. Locked once approved. */
export async function setBonusAmount(period: string, amountCents: number, by: string): Promise<{ ok: boolean; message: string }> {
  const q = parseQuarter(period);
  if (!q) return { ok: false, message: "Bad quarter." };
  if (!Number.isFinite(amountCents) || amountCents < 0) return { ok: false, message: "Enter a dollar amount." };
  const now = new Date();
  const cents = Math.round(amountCents);
  const rows = await db
    .insert(keyBonusPools)
    .values({ period: q.label, amountCents: cents, paysOn: q.paysOn, setBy: by, setAt: now })
    .onConflictDoUpdate({ target: keyBonusPools.period, set: { amountCents: cents, setBy: by, setAt: now, paysOn: q.paysOn }, setWhere: eq(keyBonusPools.status, "open") })
    .returning({ id: keyBonusPools.id });
  return rows.length ? { ok: true, message: `Bonus pool for ${q.label} set.` } : { ok: false, message: `${q.label} is already approved — the amount is locked.` };
}

export interface BonusPreview {
  quarter: Quarter;
  pool: KeyBonusPool | null;
  amountCents: number | null;
  /** ADMIN-ONLY: 5% of army-driven net sales this quarter. */
  suggestedCents: number;
  armyNetCents: number;
  allocations: Array<BonusAllocation & { handle: string; memberNo: number }>;
  timing: { quarterOver: boolean; payable: boolean };
}

/** Admin panel: live standing for an open quarter, the frozen allocations once approved. */
export async function bonusPreview(q: Quarter, now = new Date()): Promise<BonusPreview> {
  const [pool, rows] = await Promise.all([getBonusPool(q.label), bottlesByMember(q.start, q.end)]);
  const armyNet = pool?.status === "approved" ? pool.armyNetCents : rows.reduce((s, r) => s + r.netCents, 0);
  const amount = pool?.amountCents ?? null;
  const allocs = pool?.status === "approved" ? (pool.allocations as BonusAllocation[]) : splitTopSellers(amount ?? 0, rows);
  const names = await handlesFor(allocs.map((a) => a.memberId));
  return {
    quarter: q,
    pool,
    amountCents: amount,
    suggestedCents: suggestedPoolCents(armyNet),
    armyNetCents: armyNet,
    allocations: allocs.map((a) => ({ ...a, handle: names.get(a.memberId)?.handle ?? "@member", memberNo: names.get(a.memberId)?.memberNo ?? 0 })),
    timing: bonusTiming(q, now),
  };
}

/**
 * Approve a quarter's bonus: only after the quarter is over and an amount is
 * set. Freezes the top-10 allocations and queues one pending payout per
 * winner, payable from quarter end + 3 days. Nothing is sent here — the
 * payouts wait for "Approve & pay all".
 */
export async function approveBonus(period: string, by: string, now = new Date()): Promise<{ ok: boolean; message: string }> {
  const q = parseQuarter(period);
  if (!q) return { ok: false, message: "Bad quarter." };
  if (!bonusTiming(q, now).quarterOver) return { ok: false, message: `${q.label} isn't over yet. Approve it once the quarter ends.` };
  const pool = await getBonusPool(q.label);
  if (!pool || pool.amountCents == null) return { ok: false, message: "Set the pool amount first." };
  if (pool.status !== "open") return { ok: false, message: `${q.label} is already approved.` };
  const rows = await bottlesByMember(q.start, q.end);
  const allocations = splitTopSellers(pool.amountCents, rows);
  const armyNet = rows.reduce((s, r) => s + r.netCents, 0);
  const [approved] = await db
    .update(keyBonusPools)
    .set({ status: "approved", allocations, armyNetCents: armyNet, approvedBy: by, approvedAt: now, paysOn: q.paysOn })
    .where(and(eq(keyBonusPools.id, pool.id), eq(keyBonusPools.status, "open")))
    .returning({ id: keyBonusPools.id });
  if (!approved) return { ok: false, message: `${q.label} is already approved.` };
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
    await scheduleBonusResults(q.label, winners.map((w) => (byId.get(w.memberId) ? handleOf(byId.get(w.memberId)!) : "@member")), q.paysOn, by);
  }
  return { ok: true, message: `Approved ${q.label}: ${winners.length} bonus payouts queued, payable from ${ruleDay(q.paysOn)}.` };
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
  commissionCents: number;
  salesNetCents: number;
  bonusCents: number;
  cashCents: number;
  creditCents: number;
  orderIds: string[];
  bonusItems: Array<{ id: string; cents: number; period: string | null }>;
}

/**
 * Everything payable now, per member: credited sales past the 3-day hold with
 * every unpaid reversal netted in (so a refund after a payout comes out of
 * new earnings), plus approved bonus payouts whose pay date has come.
 * Members under the minimum — or in the red — roll over.
 */
export async function payoutPreview(now = new Date()): Promise<PayoutPreviewRow[]> {
  const [sales, bonus] = await Promise.all([
    unpaidCreditedRows(),
    db.select().from(keyPayouts).where(and(eq(keyPayouts.kind, "quarterly_bonus"), eq(keyPayouts.status, "pending"), isNull(keyPayouts.batchId), lte(keyPayouts.payableOn, now))),
  ]);
  const acc = new Map<string, PayoutPreviewRow>();
  const get = (id: string) => {
    let r = acc.get(id);
    if (!r) {
      r = { memberId: id, handle: "", email: null, name: null, method: "store_credit", payoutHandle: null, commissionCents: 0, salesNetCents: 0, bonusCents: 0, cashCents: 0, creditCents: 0, orderIds: [], bonusItems: [] };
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
  for (const b of bonus) {
    const r = get(b.memberId);
    r.bonusCents += b.cashCents;
    r.bonusItems.push({ id: b.id, cents: b.cashCents, period: b.period });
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
  }
  return [...acc.values()]
    .map((r) => {
      // A negative sales balance (refund after payout) also eats into a bonus before anything goes out.
      const cash = payableNow(r.commissionCents + r.bonusCents);
      return { ...r, cashCents: cash, creditCents: r.method === "store_credit" ? storeCreditValue(cash) : 0 };
    })
    .filter((r) => r.cashCents > 0 && r.handle)
    .sort((a, b) => b.cashCents - a.cashCents);
}

/**
 * "Approve & pay all": creates the batch + payout rows, marks the ledger rows
 * paid, then hands the batch to the payouts adapter. With KEY_PAYOUTS_LIVE=true
 * (and PayPal keys) cash goes out through PayPal Payouts and store credit
 * through Shopify; otherwise every item is recorded "ready — pay by hand".
 */
export async function approveAndPayAll(approvedBy: string): Promise<{ ok: boolean; message: string; batchId?: string }> {
  const rows = await payoutPreview();
  if (!rows.length) return { ok: false, message: "Nothing payable right now." };
  const adapter = payoutAdapter();
  const [batch] = await db
    .insert(keyPayoutBatches)
    .values({ approvedBy, itemCount: rows.length, live: adapter.live, totalCashCents: rows.reduce((s, r) => s + r.cashCents, 0), totalCreditCents: rows.reduce((s, r) => s + r.creditCents, 0) })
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
    const bonusClaimed: Array<{ id: string; cents: number; period: string | null }> = [];
    for (const b of r.bonusItems) {
      const [mine] = await db
        .update(keyPayouts)
        .set({ batchId: batch.id, status: "approved", method: r.method, handle: r.payoutHandle })
        .where(and(eq(keyPayouts.id, b.id), isNull(keyPayouts.batchId), eq(keyPayouts.status, "pending")))
        .returning({ id: keyPayouts.id, cents: keyPayouts.cashCents });
      if (mine) bonusClaimed.push({ id: mine.id, cents: mine.cents, period: b.period });
    }
    let salesCents = 0;
    if (r.orderIds.length) {
      const [earn] = await db
        .insert(keyPayouts)
        .values({ batchId: batch.id, memberId: r.memberId, kind: "earnings", period: batch.id, method: r.method, handle: r.payoutHandle, cashCents: 0, creditCents: 0, status: "approved" })
        .returning({ id: keyPayouts.id });
      salesCents = await claimSales(earn.id, r.orderIds);
      const earningsCash = Math.max(0, salesCents);
      await db
        .update(keyPayouts)
        .set({ cashCents: earningsCash, creditCents: credit(earningsCash), ...(earningsCash > 0 ? {} : { status: "sent", message: salesCents < 0 ? "Refunds taken out of the bonus in this batch" : "Nothing to pay" }) })
        .where(eq(keyPayouts.id, earn.id));
      if (earningsCash > 0) items.push({ payoutId: earn.id, memberId: r.memberId, method: r.method, handle: r.payoutHandle, email: r.email, name: r.name, cents: earningsCash, creditCents: credit(earningsCash), note: "Laurel Bath House creator earnings" });
    }
    // A negative sales balance (a refund after an earlier payout) is taken out of the bonus first.
    for (const b of settleMemberPayout(salesCents, bonusClaimed).bonus) {
      const period = bonusClaimed.find((x) => x.id === b.id)?.period ?? null;
      await db
        .update(keyPayouts)
        .set({ cashCents: b.cents, creditCents: credit(b.cents), ...(b.cents > 0 ? {} : { status: "sent", message: "Used up by refunds on earlier sales" }) })
        .where(eq(keyPayouts.id, b.id));
      if (b.cents > 0) items.push({ payoutId: b.id, memberId: r.memberId, method: r.method, handle: r.payoutHandle, email: r.email, name: r.name, cents: b.cents, creditCents: credit(b.cents), note: `Laurel Bath House quarterly bonus ${period ?? ""}`.trim() });
    }
  }
  if (!items.length) {
    await db.update(keyPayoutBatches).set({ status: "sent", itemCount: 0, totalCashCents: 0, totalCreditCents: 0 }).where(eq(keyPayoutBatches.id, batch.id));
    return { ok: false, batchId: batch.id, message: "Nothing left to pay — this batch was already approved a moment ago." };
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
  const message = run.live
    ? `Batch approved: ${sent} sent${failed ? `, ${failed} failed` : ""}${run.results.length - sent - failed ? `, ${run.results.length - sent - failed} to pay by hand` : ""}.`
    : `Batch approved: ${paidMembers} ${paidMembers === 1 ? "member" : "members"}. Live payouts are off, so every item is ready to pay by hand.`;
  return { ok: true, batchId: batch.id, message };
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

export async function commandCenter(now = new Date()) {
  const q = quarterOf(now);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const [month, week, quarter, members, waiting, held, receipts, preview, daily, [joinedWeek]] = await Promise.all([
    armyTotals({ from: monthStart(now) }),
    armyTotals({ from: weekAgo }),
    armyTotals({ from: q.start, to: q.end }),
    activeMemberCount(),
    waitlistCount(),
    heldSalesCount(),
    pendingReceiptCount(),
    payoutPreview(now),
    db
      .select({ day: sql<string>`to_char(${keyAttributedOrders.orderedAt} at time zone 'UTC', 'YYYY-MM-DD')`, b: sql<number>`coalesce(sum(${keyAttributedOrders.bottles}), 0)` })
      .from(keyAttributedOrders)
      .where(and(eq(keyAttributedOrders.status, "credited"), gte(keyAttributedOrders.orderedAt, monthStart(now))))
      .groupBy(sql`1`)
      .orderBy(sql`1`),
    db.select({ c: sql<number>`count(*)` }).from(keyMembers).where(and(eq(keyMembers.status, "active"), gte(keyMembers.joinedAt, weekAgo))),
  ]);
  return {
    now,
    q,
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
