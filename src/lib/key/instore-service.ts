/**
 * The Key — in-store video bonus (server only). Rules live in instore.ts.
 *
 * Flow: a creator marks a post "Filmed inside Ulta" and picks the store →
 * the request waits in the Back Room (Posts) → David approves or declines by
 * hand. Approving writes ONE bonus row to the ledger; it is paid through the
 * normal payout batch, which David still signs off. Nothing pays from here.
 *
 * Neon HTTP has no interactive transactions, so every race-sensitive step is
 * one guarded statement:
 *  - a request is an INSERT … ON CONFLICT DO NOTHING against the partial
 *    unique index (one waiting-or-approved request per creator), so a double
 *    tap creates one row;
 *  - a decision is an UPDATE … WHERE status = 'requested' RETURNING, so two
 *    presses decide it once;
 *  - the bonus row is an INSERT … ON CONFLICT DO NOTHING on the ledger's
 *    unique (source, external_id = member id): one paid video per creator.
 */
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyAttributedOrders, keyInstoreVideos, keyMembers, keyPosts } from "@/db/schema";
import { AD_RIGHTS_SOURCE } from "./ad-rights";
import { KEY_CONFIG } from "./config";
import { IN_STORE_REFUSAL, IN_STORE_SOURCE, inStoreBonusLabel, inStoreBonusLedgerRow, inStoreOffer, judgeInStoreRequest, type InStoreRefusal } from "./instore";
import { isPending } from "./money";
import { ultaDoorLabel } from "./ulta-doors";
import { handleOf, n, type KeyMember } from "./service";

export type KeyInstoreVideo = typeof keyInstoreVideos.$inferSelect;

/* ------------------------------------------------------------- the creator */

/**
 * Creator: send a post in for the in-store video bonus. Refused with a plain
 * message when they already have one waiting or approved, when the post has
 * no submitted link, or when the store is not on the door list.
 */
export async function requestInStoreVideo(member: KeyMember, postId: string | null, storeNum: string | null): Promise<{ ok: boolean; message: string; reason?: InStoreRefusal }> {
  const refuse = (reason: InStoreRefusal) => ({ ok: false, message: IN_STORE_REFUSAL[reason], reason });
  const [post] = postId && /^[0-9a-f-]{36}$/i.test(postId) ? await db.select().from(keyPosts).where(and(eq(keyPosts.id, postId), eq(keyPosts.memberId, member.id))).limit(1) : [];
  const existing = await db.select({ status: keyInstoreVideos.status }).from(keyInstoreVideos).where(eq(keyInstoreVideos.memberId, member.id));
  const verdict = judgeInStoreRequest({ existing, postHasLink: Boolean(post && (post.tiktokLocked || post.igLocked)), storeNum });
  if (!verdict.ok) return refuse(verdict.reason);
  const inserted = await db
    .insert(keyInstoreVideos)
    .values({ memberId: member.id, postId: post!.id, storeNum: verdict.door.num, store: ultaDoorLabel(verdict.door), bonusCents: inStoreOffer().bonusCents })
    .onConflictDoNothing()
    .returning({ id: keyInstoreVideos.id });
  // Lost a race with a second tap: the other request is the one that counts.
  if (!inserted.length) return refuse("already_waiting");
  return { ok: true, message: "Sent for approval. Paid only once Laurel Bath House approves it." };
}

export interface MemberInStore {
  /** The request that is waiting or approved, if any. */
  live: KeyInstoreVideo | null;
  /** The most recent declined request (shown only when nothing is live). */
  lastDeclined: KeyInstoreVideo | null;
  /** Where the bonus money stands once approved. */
  money: "pending" | "ready" | "paid" | null;
  /** Post number the live request belongs to. */
  postNumber: number | null;
}

/** What the Submit screen shows this creator about their in-store video. */
export async function memberInStore(memberId: string, now = new Date()): Promise<MemberInStore> {
  const rows = await db
    .select({ v: keyInstoreVideos, postNumber: keyPosts.postNumber })
    .from(keyInstoreVideos)
    .leftJoin(keyPosts, eq(keyInstoreVideos.postId, keyPosts.id))
    .where(eq(keyInstoreVideos.memberId, memberId))
    .orderBy(desc(keyInstoreVideos.createdAt));
  const liveRow = rows.find((r) => r.v.status === "approved") ?? rows.find((r) => r.v.status === "requested") ?? null;
  const lastDeclined = liveRow ? null : rows.find((r) => r.v.status === "declined")?.v ?? null;
  let money: MemberInStore["money"] = null;
  if (liveRow?.v.status === "approved") {
    const [bonus] = await db
      .select({ payoutId: keyAttributedOrders.payoutId, orderedAt: keyAttributedOrders.orderedAt })
      .from(keyAttributedOrders)
      .where(and(eq(keyAttributedOrders.source, IN_STORE_SOURCE), eq(keyAttributedOrders.externalId, memberId)))
      .limit(1);
    money = !bonus ? "pending" : bonus.payoutId ? "paid" : isPending(bonus.orderedAt, now) ? "pending" : "ready";
  }
  return { live: liveRow?.v ?? null, lastDeclined, money, postNumber: liveRow?.postNumber ?? null };
}

/* --------------------------------------------------------------- the admin */

/**
 * Admin decision on a waiting in-store video.
 *  - Approve → the request is marked approved and ONE bonus row is added to
 *    the creator's earnings. It then goes out with the normal payout batch.
 *  - Decline → the reason is recorded (the creator sees it) and nothing is
 *    added. A reason is required.
 * Pressing twice decides once. Approving an already-approved request only
 * makes sure its bonus row exists (the insert is idempotent).
 */
export async function reviewInStoreVideo(id: string, approve: boolean, by: string, reason: string | null, now = new Date()): Promise<{ ok: boolean; message: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, message: "Missing video." };
  if (!approve) {
    const why = (reason ?? "").replace(/\s+/g, " ").trim().slice(0, KEY_CONFIG.inStoreVideo.maxDeclineReasonChars);
    if (!why) return { ok: false, message: "Say why in a few words. The creator sees it." };
    const [declined] = await db
      .update(keyInstoreVideos)
      .set({ status: "declined", declineReason: why, reviewedBy: by, reviewedAt: now })
      .where(and(eq(keyInstoreVideos.id, id), eq(keyInstoreVideos.status, "requested")))
      .returning({ id: keyInstoreVideos.id });
    return declined ? { ok: true, message: "Declined. No bonus was added." } : { ok: false, message: "That video was already decided." };
  }
  let [row] = await db
    .update(keyInstoreVideos)
    .set({ status: "approved", declineReason: null, reviewedBy: by, reviewedAt: now })
    .where(and(eq(keyInstoreVideos.id, id), eq(keyInstoreVideos.status, "requested")))
    .returning();
  const fresh = Boolean(row);
  if (!row) {
    [row] = await db.select().from(keyInstoreVideos).where(eq(keyInstoreVideos.id, id)).limit(1);
    if (!row || row.status !== "approved") return { ok: false, message: "That video was already decided." };
  }
  const inserted = await db
    .insert(keyAttributedOrders)
    .values(inStoreBonusLedgerRow({ memberId: row.memberId, postId: row.postId, bonusCents: row.bonusCents, requestedAt: row.createdAt, reviewedBy: row.reviewedBy ?? by, reviewedAt: row.reviewedAt ?? now }))
    .onConflictDoNothing()
    .returning({ id: keyAttributedOrders.id });
  const label = inStoreBonusLabel(row.bonusCents);
  if (inserted.length) return { ok: true, message: `Approved. ${label} added to their earnings. It goes out with the next payout batch you sign off.` };
  return { ok: !fresh, message: fresh ? `Approved, but this creator already had their one ${label} in-store bonus. Nothing more was added.` : `Already approved. The ${label} is in their earnings.` };
}

/** Back Room: in-store videos, waiting first, then the latest decided. */
export async function listInStoreVideos(now = new Date()) {
  const rows = await db
    .select({ v: keyInstoreVideos, tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo, postNumber: keyPosts.postNumber, tiktokUrl: keyPosts.tiktokUrl, igUrl: keyPosts.igUrl })
    .from(keyInstoreVideos)
    .innerJoin(keyMembers, eq(keyInstoreVideos.memberId, keyMembers.id))
    .leftJoin(keyPosts, eq(keyInstoreVideos.postId, keyPosts.id))
    .orderBy(sql`case when ${keyInstoreVideos.status} = 'requested' then 0 else 1 end`, desc(keyInstoreVideos.createdAt))
    .limit(100);
  const approved = rows.filter((r) => r.v.status === "approved").map((r) => r.v.memberId);
  const bonus = approved.length
    ? await db
        .select({ memberId: keyAttributedOrders.memberId, payoutId: keyAttributedOrders.payoutId, orderedAt: keyAttributedOrders.orderedAt, cents: keyAttributedOrders.commissionCents })
        .from(keyAttributedOrders)
        .where(and(eq(keyAttributedOrders.source, IN_STORE_SOURCE), inArray(keyAttributedOrders.externalId, approved)))
    : [];
  const byMember = new Map(bonus.map((b) => [b.memberId, b]));
  return rows.map((r) => {
    const b = r.v.status === "approved" ? byMember.get(r.v.memberId) : undefined;
    const money: "missing" | "pending" | "ready" | "paid" | null = r.v.status !== "approved" ? null : !b ? "missing" : b.payoutId ? "paid" : isPending(b.orderedAt, now) ? "pending" : "ready";
    return { v: r.v, handle: handleOf(r), memberNo: r.memberNo, postNumber: r.postNumber, tiktokUrl: r.tiktokUrl, igUrl: r.igUrl, money, payableOn: b && !b.payoutId ? new Date(b.orderedAt.getTime() + KEY_CONFIG.pendingHoldDays * 86_400_000) : null };
  });
}

export async function inStoreWaitingCount(): Promise<number> {
  const [row] = await db.select({ c: sql<number>`count(*)` }).from(keyInstoreVideos).where(eq(keyInstoreVideos.status, "requested"));
  return n(row?.c);
}

/** Post ids that have a waiting or approved in-store video (for the marker in the Posts table). */
export async function inStorePostMarks(postIds: string[]): Promise<Map<string, string>> {
  if (!postIds.length) return new Map();
  const rows = await db
    .select({ postId: keyInstoreVideos.postId, status: keyInstoreVideos.status })
    .from(keyInstoreVideos)
    .where(and(inArray(keyInstoreVideos.postId, postIds), inArray(keyInstoreVideos.status, ["requested", "approved"])));
  return new Map(rows.filter((r) => r.postId).map((r) => [r.postId as string, r.status]));
}

/**
 * Payout batch helper: of these ledger rows, how much is link/code commission,
 * how much is Ulta receipt commission, and how much is in-store video bonus.
 * Refund adjustments stay with link sales (only Shopify orders refund).
 */
export async function earningsBreakdown(ledgerIds: string[]) {
  const out = { linkNetCents: 0, linkCents: 0, receiptNetCents: 0, receiptCents: 0, videoCents: 0, videoByMember: new Map<string, number>(), rightsCents: 0, rightsByMember: new Map<string, number>() };
  if (!ledgerIds.length) return out;
  const rows = await db
    .select({ memberId: keyAttributedOrders.memberId, source: keyAttributedOrders.source, net: sql<number>`coalesce(sum(${keyAttributedOrders.netCents}), 0)`, cents: sql<number>`coalesce(sum(${keyAttributedOrders.commissionCents}), 0)` })
    .from(keyAttributedOrders)
    .where(inArray(keyAttributedOrders.id, ledgerIds))
    .groupBy(keyAttributedOrders.memberId, keyAttributedOrders.source);
  for (const r of rows) {
    if (r.source === IN_STORE_SOURCE) {
      out.videoCents += n(r.cents);
      out.videoByMember.set(r.memberId, (out.videoByMember.get(r.memberId) ?? 0) + n(r.cents));
    } else if (r.source === AD_RIGHTS_SOURCE) {
      out.rightsCents += n(r.cents);
      out.rightsByMember.set(r.memberId, (out.rightsByMember.get(r.memberId) ?? 0) + n(r.cents));
    } else if (r.source === "ulta_receipt") {
      out.receiptNetCents += n(r.net);
      out.receiptCents += n(r.cents);
    } else {
      out.linkNetCents += n(r.net);
      out.linkCents += n(r.cents);
    }
  }
  return out;
}
