/**
 * The Key — read-only queries used only by the Home dashboard (server only).
 * Nothing here writes, and nothing here changes how a number is worked out:
 * the same "credited rows only" rule as service.ts, just grouped for display.
 */
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyAttributedOrders, keyLoungePosts, keyMembers } from "@/db/schema";
import { CREDITED, handleOf, n } from "./service";

/**
 * One member's Bottles Sold in a range, split the same way armyTotals splits
 * the army's: bottles from approved Ulta receipts, and everything else
 * (orders through their link or code, net of refunds).
 */
export async function memberBottleSplit(memberId: string, from?: Date, to?: Date): Promise<{ bottles: number; receiptBottles: number; linkBottles: number }> {
  const conds = [eq(keyAttributedOrders.memberId, memberId), CREDITED];
  if (from) conds.push(gte(keyAttributedOrders.orderedAt, from));
  if (to) conds.push(lt(keyAttributedOrders.orderedAt, to));
  const [row] = await db
    .select({
      bottles: sql<number>`coalesce(sum(${keyAttributedOrders.bottles}), 0)`,
      receiptBottles: sql<number>`coalesce(sum(case when ${keyAttributedOrders.source} = 'ulta_receipt' then ${keyAttributedOrders.bottles} else 0 end), 0)`,
    })
    .from(keyAttributedOrders)
    .where(and(...conds));
  const bottles = n(row?.bottles);
  const receiptBottles = n(row?.receiptBottles);
  return { bottles, receiptBottles, linkBottles: bottles - receiptBottles };
}

/** The newest post everyone can see in The Lounge, for the one-line preview on Home. */
export async function loungeLatest(): Promise<{ author: string; body: string } | null> {
  const [row] = await db
    .select({ body: keyLoungePosts.body, kind: keyLoungePosts.kind, memberId: keyLoungePosts.memberId, tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo })
    .from(keyLoungePosts)
    .leftJoin(keyMembers, eq(keyLoungePosts.memberId, keyMembers.id))
    .where(eq(keyLoungePosts.status, "visible"))
    .orderBy(desc(sql`coalesce(${keyLoungePosts.publishedAt}, ${keyLoungePosts.createdAt})`))
    .limit(1);
  if (!row) return null;
  const author = row.memberId ? handleOf(row) : "Laurel Bath House";
  return { author, body: row.body.replace(/\s+/g, " ").trim() };
}
