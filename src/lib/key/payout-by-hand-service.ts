/**
 * The Key — an approved in-store video David already paid himself (server only). NO MONEY MOVES HERE.
 *
 * Marking it gives the video's bonus row a payout of its own, already "sent", so no later
 * "Approve & pay all" can pay it again. It works from the moment the video is approved, before the
 * hold is over. Undo puts the money back in line and keeps the record.
 */
import { and, eq, inArray, isNull, like } from "drizzle-orm";
import { db } from "@/db";
import { keyAttributedOrders, keyInstoreVideos, keyMembers, keyPayoutBatches, keyPayouts } from "@/db/schema";
import { firstApprovedByMember, IN_STORE_SOURCE, inStoreBonusFor } from "./instore";
import { formatMoney, storeCreditValue } from "./money";
import { payoutState } from "./payout-choice";
import { byHandNote } from "./payout-service";
import { handleOf } from "./service";
import { keyIsoDay } from "./time";

type Outcome = { ok: boolean; message: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The bonus row behind one approved video, with its creator. */
async function videoBonus(videoId: string) {
  if (!UUID.test(videoId)) return null;
  const [v] = await db.select().from(keyInstoreVideos).where(and(eq(keyInstoreVideos.id, videoId), eq(keyInstoreVideos.status, "approved"))).limit(1);
  if (!v) return null;
  const [m] = await db.select().from(keyMembers).where(eq(keyMembers.id, v.memberId)).limit(1);
  const theirs = await db.select({ id: keyInstoreVideos.id, memberId: keyInstoreVideos.memberId, status: keyInstoreVideos.status, reviewedAt: keyInstoreVideos.reviewedAt, createdAt: keyInstoreVideos.createdAt }).from(keyInstoreVideos).where(eq(keyInstoreVideos.memberId, v.memberId));
  const rows = await db.select().from(keyAttributedOrders).where(and(eq(keyAttributedOrders.source, IN_STORE_SOURCE), eq(keyAttributedOrders.memberId, v.memberId), inArray(keyAttributedOrders.externalId, [v.id, v.memberId])));
  const bonus = inStoreBonusFor(v, firstApprovedByMember(theirs).get(v.memberId), rows);
  return m && bonus ? { m, bonus } : null;
}

export async function markVideoPaidByHand(videoId: string, by: string, now: Date = new Date()): Promise<Outcome> {
  const x = await videoBonus(videoId);
  if (!x) return { ok: false, message: "Nothing changed: this video has no bonus to pay." };
  const { m, bonus } = x;
  if (payoutState(m).why) return { ok: false, message: `Nothing changed: set how ${handleOf(m)} is paid first.` };
  if (bonus.payoutId || bonus.status !== "credited") return { ok: false, message: "Nothing changed: this video was already paid." };
  const cents = bonus.commissionCents;
  const credit = m.payoutMethod === "store_credit" ? storeCreditValue(cents) : 0;
  // The records start empty and are filled only after the bonus row is really ours, so two presses can never count it twice.
  const [batch] = await db.insert(keyPayoutBatches).values({ approvedBy: by, approvedAt: now, status: "sent", itemCount: 0, live: false }).returning();
  const [payout] = await db
    .insert(keyPayouts)
    .values({ batchId: batch.id, memberId: m.id, kind: "earnings", period: batch.id, method: m.payoutMethod, handle: m.payoutHandle, cashCents: 0, creditCents: 0, status: "sent", message: "Nothing to pay" })
    .returning();
  const mine = await db
    .update(keyAttributedOrders)
    .set({ payoutId: payout.id })
    .where(and(eq(keyAttributedOrders.id, bonus.id), isNull(keyAttributedOrders.payoutId), eq(keyAttributedOrders.status, "credited")))
    .returning({ id: keyAttributedOrders.id });
  if (!mine.length) return { ok: false, message: "Nothing changed: this video was already paid." };
  await db.update(keyPayouts).set({ cashCents: cents, creditCents: credit, message: byHandNote(by, now) }).where(eq(keyPayouts.id, payout.id));
  await db.update(keyPayoutBatches).set({ itemCount: 1, totalCashCents: cents, totalCreditCents: credit }).where(eq(keyPayoutBatches.id, batch.id));
  return { ok: true, message: `Marked as paid: ${handleOf(m)}, ${formatMoney(cents)}. It will not be paid again.` };
}

/** Pressed by mistake. Only for a payment marked by hand that holds nothing but sales and video money. */
export async function undoPaidByHand(payoutId: string, by: string, now: Date = new Date()): Promise<Outcome> {
  const NO: Outcome = { ok: false, message: "Nothing changed: only a payment marked by hand can be undone." };
  if (!UUID.test(payoutId)) return NO;
  // Paid together with a quarterly or invite bonus: undoing half of it would leave the numbers wrong.
  const [old] = await db.select({ batchId: keyPayouts.batchId }).from(keyPayouts).where(eq(keyPayouts.id, payoutId)).limit(1);
  if (old?.batchId && (await db.select({ id: keyPayouts.id }).from(keyPayouts).where(eq(keyPayouts.batchId, old.batchId))).length > 1) return { ok: false, message: "Nothing changed: this payment also had a bonus in it, so it can't be undone here." };
  const [p] = await db
    .update(keyPayouts)
    .set({ status: "undone", cashCents: 0, creditCents: 0, message: `Undone by ${by} ${keyIsoDay(now)}: it was not paid by hand` })
    .where(and(eq(keyPayouts.id, payoutId), eq(keyPayouts.kind, "earnings"), eq(keyPayouts.status, "sent"), like(keyPayouts.message, "Paid by hand · %")))
    .returning();
  if (!p) return NO;
  await db.update(keyAttributedOrders).set({ payoutId: null }).where(eq(keyAttributedOrders.payoutId, payoutId));
  if (p.batchId) {
    const left = await db.select({ cash: keyPayouts.cashCents, credit: keyPayouts.creditCents }).from(keyPayouts).where(eq(keyPayouts.batchId, p.batchId));
    await db.update(keyPayoutBatches).set({ totalCashCents: left.reduce((s, r) => s + r.cash, 0), totalCreditCents: left.reduce((s, r) => s + r.credit, 0) }).where(eq(keyPayoutBatches.id, p.batchId));
  }
  return { ok: true, message: "Undone. The money is back in line for the next payout." };
}
