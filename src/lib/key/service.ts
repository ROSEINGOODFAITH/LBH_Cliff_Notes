/**
 * The Key — DB-backed service layer (server only). All money math is delegated
 * to the pure modules (money / pools / invites / receipts) so it stays tested.
 *
 * Neon HTTP has no interactive transactions, so every race-sensitive step is a
 * single guarded statement (UPDATE … WHERE … RETURNING / ON CONFLICT DO NOTHING).
 */
import { and, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  affiliates,
  keyAttributedOrders,
  keyDrops,
  keyInvites,
  keyLinks,
  keyMembers,
  keyPayoutBatches,
  keyPayouts,
  keyPoolSnapshots,
  keyPosts,
  keyReceipts,
  keyWaitlist,
} from "@/db/schema";
import { KEY_CONFIG, type PayoutMethod } from "./config";
import { commissionCents, countedBottles, isPending, refundReversal, storeCreditValue } from "./money";
import { armyPoolCents, quarterOf, splitPool, type Quarter } from "./pools";
import { freshKeysDue, generateInviteToken, inviteExpiry, inviteValidity, kickerCents } from "./invites";
import { receiptDecision, receiptDedupeKey } from "./receipts";
import { codeFor, slugFor } from "./vanity";
import {
  bottlesInOrder,
  extractAttribution,
  orderNetCents,
  refundTotals,
  type ShopifyOrderPayload,
  type ShopifyRefundPayload,
} from "./shopify-order";
import { payouts as payoutAdapter } from "./adapters";

export type KeyMember = typeof keyMembers.$inferSelect;
export type KeyInvite = typeof keyInvites.$inferSelect;
export type KeyPost = typeof keyPosts.$inferSelect;
export type KeyReceipt = typeof keyReceipts.$inferSelect;
export type KeyDrop = typeof keyDrops.$inferSelect;

const n = (v: unknown) => Number(v ?? 0);

/* ================================================================ members */

export async function getMemberByClerkId(clerkUserId: string): Promise<KeyMember | null> {
  const [m] = await db.select().from(keyMembers).where(eq(keyMembers.clerkUserId, clerkUserId)).limit(1);
  return m ?? null;
}

export async function getMemberByVanity(word: string): Promise<KeyMember | null> {
  const [m] = await db.select().from(keyMembers).where(eq(keyMembers.vanity, word.toLowerCase())).limit(1);
  return m ?? null;
}

export async function getInviteByToken(token: string): Promise<(KeyInvite & { inviterName: string | null; inviterHandle: string | null }) | null> {
  const [row] = await db
    .select({ invite: keyInvites, inviterName: keyMembers.name, inviterHandle: keyMembers.tiktokHandle })
    .from(keyInvites)
    .leftJoin(keyMembers, eq(keyInvites.inviterId, keyMembers.id))
    .where(eq(keyInvites.token, token))
    .limit(1);
  return row ? { ...row.invite, inviterName: row.inviterName, inviterHandle: row.inviterHandle } : null;
}

/**
 * Claim a one-time invite and create the member. The UPDATE is the single-use
 * guard: only one request can flip `open → used` on an unexpired token.
 */
export async function claimInviteAndCreateMember(args: {
  token: string;
  clerkUserId: string;
  email: string | null;
  name: string | null;
}): Promise<{ ok: true; member: KeyMember } | { ok: false; reason: string }> {
  const existing = await getMemberByClerkId(args.clerkUserId);
  if (existing) return { ok: true, member: existing };

  const invite = await getInviteByToken(args.token);
  const validity = inviteValidity(invite);
  if (validity !== "ok" || !invite) return { ok: false, reason: validity };

  const [claimed] = await db
    .update(keyInvites)
    .set({ status: "used", usedAt: new Date() })
    .where(and(eq(keyInvites.id, invite.id), eq(keyInvites.status, "open"), gte(keyInvites.expiresAt, new Date())))
    .returning();
  if (!claimed) return { ok: false, reason: "used" };

  const [{ next }] = await db.select({ next: sql<number>`coalesce(max(${keyMembers.memberNo}), 0) + 1` }).from(keyMembers);
  const [member] = await db
    .insert(keyMembers)
    .values({
      clerkUserId: args.clerkUserId,
      email: args.email,
      name: args.name,
      memberNo: n(next),
      invitedById: invite.inviterId,
      inviteId: invite.id,
      keysAvailable: KEY_CONFIG.invites.keysPerMember,
      verified: { email: Boolean(args.email) },
    })
    .returning();
  await db.update(keyInvites).set({ usedById: member.id }).where(eq(keyInvites.id, invite.id));
  return { ok: true, member };
}

export async function updateMember(id: string, patch: Partial<typeof keyMembers.$inferInsert>): Promise<void> {
  await db.update(keyMembers).set(patch).where(eq(keyMembers.id, id));
}

/** Claim the vanity word and create the base link (/word, WORD). Fails if taken. */
export async function claimVanity(member: KeyMember, word: string): Promise<{ ok: boolean; reason?: string }> {
  if (member.vanity) return { ok: member.vanity === word, reason: member.vanity === word ? undefined : "You already have a word." };
  const taken = await db.select({ id: keyLinks.id }).from(keyLinks).where(eq(keyLinks.slug, word)).limit(1);
  if (taken.length) return { ok: false, reason: "That word is taken." };
  try {
    await db.insert(keyLinks).values({ memberId: member.id, slug: slugFor(word), code: codeFor(word) });
    await db.update(keyMembers).set({ vanity: word }).where(eq(keyMembers.id, member.id));
    return { ok: true };
  } catch {
    return { ok: false, reason: "That word is taken." };
  }
}

/* ================================================================== posts */

export async function getOpenDrop(): Promise<KeyDrop | null> {
  const [d] = await db
    .select()
    .from(keyDrops)
    .where(eq(keyDrops.status, "open"))
    .orderBy(desc(keyDrops.createdAt))
    .limit(1);
  return d ?? null;
}

/** The member's current draft post (with its own /word/n link), created on first tap. */
export async function getOrCreateDraftPost(member: KeyMember): Promise<KeyPost> {
  const [draft] = await db
    .select()
    .from(keyPosts)
    .where(and(eq(keyPosts.memberId, member.id), eq(keyPosts.status, "draft")))
    .orderBy(desc(keyPosts.postNumber))
    .limit(1);
  if (draft) return draft;
  if (!member.vanity) throw new Error("Pick your word first.");
  const [{ maxN }] = await db
    .select({ maxN: sql<number>`coalesce(max(${keyPosts.postNumber}), 0)` })
    .from(keyPosts)
    .where(eq(keyPosts.memberId, member.id));
  const postNumber = n(maxN) + 1;
  const [link] = await db
    .insert(keyLinks)
    .values({ memberId: member.id, slug: slugFor(member.vanity, postNumber), code: codeFor(member.vanity, postNumber), postNumber })
    .onConflictDoNothing()
    .returning();
  const drop = await getOpenDrop();
  const [post] = await db
    .insert(keyPosts)
    .values({ memberId: member.id, postNumber, linkId: link?.id ?? null, dropId: drop?.id ?? null })
    .returning();
  return post;
}

export async function listMemberPosts(memberId: string): Promise<KeyPost[]> {
  return db.select().from(keyPosts).where(eq(keyPosts.memberId, memberId)).orderBy(desc(keyPosts.postNumber)).limit(20);
}

export async function savePostUrl(memberId: string, postId: string, platform: "tiktok" | "instagram", url: string | null, locked: boolean) {
  const patch = platform === "tiktok" ? { tiktokUrl: url, tiktokLocked: locked } : { igUrl: url, igLocked: locked };
  const [post] = await db
    .update(keyPosts)
    .set({ ...patch, ...(locked ? { status: "submitted", submittedAt: new Date() } : {}) })
    .where(and(eq(keyPosts.id, postId), eq(keyPosts.memberId, memberId)))
    .returning();
  return post ?? null;
}

export async function postStats(postId: string) {
  const [row] = await db
    .select({
      ordered: sql<number>`coalesce(sum(case when ${keyAttributedOrders.source} = 'shopify' then 1 else 0 end), 0)`,
      receipts: sql<number>`coalesce(sum(case when ${keyAttributedOrders.source} = 'ulta_receipt' then 1 else 0 end), 0)`,
      bottles: sql<number>`coalesce(sum(${keyAttributedOrders.countedBottles}), 0)`,
      cash: sql<number>`coalesce(sum(${keyAttributedOrders.commissionCents}), 0)`,
    })
    .from(keyAttributedOrders)
    .where(eq(keyAttributedOrders.postId, postId));
  return { ordered: n(row?.ordered), receipts: n(row?.receipts), bottles: n(row?.bottles), cashCents: n(row?.cash) };
}

/* ================================================================== stats */

function monthStart(d = new Date()): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

export async function armyTotals(range?: { from?: Date; to?: Date }) {
  const conds = [];
  if (range?.from) conds.push(gte(keyAttributedOrders.orderedAt, range.from));
  if (range?.to) conds.push(lt(keyAttributedOrders.orderedAt, range.to));
  const [row] = await db
    .select({
      net: sql<number>`coalesce(sum(${keyAttributedOrders.netCents}), 0)`,
      bottles: sql<number>`coalesce(sum(${keyAttributedOrders.countedBottles}), 0)`,
      commission: sql<number>`coalesce(sum(${keyAttributedOrders.commissionCents}), 0)`,
      kicker: sql<number>`coalesce(sum(${keyAttributedOrders.kickerCents}), 0)`,
    })
    .from(keyAttributedOrders)
    .where(conds.length ? and(...conds) : undefined);
  const [{ members }] = await db.select({ members: sql<number>`count(*)` }).from(keyMembers).where(eq(keyMembers.status, "active"));
  return { netCents: n(row?.net), bottles: n(row?.bottles), commissionCents: n(row?.commission), kickerCents: n(row?.kicker), members: n(members) };
}

export async function memberBottles(memberId: string, from?: Date, to?: Date): Promise<number> {
  const conds = [eq(keyAttributedOrders.memberId, memberId)];
  if (from) conds.push(gte(keyAttributedOrders.orderedAt, from));
  if (to) conds.push(lt(keyAttributedOrders.orderedAt, to));
  const [row] = await db.select({ b: sql<number>`coalesce(sum(${keyAttributedOrders.countedBottles}), 0)` }).from(keyAttributedOrders).where(and(...conds));
  return n(row?.b);
}

/** Per-member counted bottles in a range — feeds the leaderboard and pool splits. */
export async function bottlesByMember(from?: Date, to?: Date): Promise<Array<{ memberId: string; bottles: number; netCents: number }>> {
  const conds = [];
  if (from) conds.push(gte(keyAttributedOrders.orderedAt, from));
  if (to) conds.push(lt(keyAttributedOrders.orderedAt, to));
  const rows = await db
    .select({
      memberId: keyAttributedOrders.memberId,
      bottles: sql<number>`coalesce(sum(${keyAttributedOrders.countedBottles}), 0)`,
      net: sql<number>`coalesce(sum(${keyAttributedOrders.netCents}), 0)`,
    })
    .from(keyAttributedOrders)
    .where(conds.length ? and(...conds) : undefined)
    .groupBy(keyAttributedOrders.memberId);
  return rows.map((r) => ({ memberId: r.memberId, bottles: n(r.bottles), netCents: n(r.net) }));
}

export interface LeaderRow {
  rank: number;
  memberId: string;
  handle: string;
  bottles: number;
}

export async function leaderboard(period: "month" | "all", limit = 50): Promise<LeaderRow[]> {
  const rows = await bottlesByMember(period === "month" ? monthStart() : undefined);
  const ids = rows.map((r) => r.memberId);
  const members = ids.length
    ? await db.select({ id: keyMembers.id, tt: keyMembers.tiktokHandle, ig: keyMembers.igHandle, vanity: keyMembers.vanity }).from(keyMembers).where(inArray(keyMembers.id, ids))
    : [];
  const byId = new Map(members.map((m) => [m.id, m]));
  return rows
    .filter((r) => r.bottles > 0)
    .sort((a, b) => b.bottles - a.bottles)
    .slice(0, limit)
    .map((r, i) => {
      const m = byId.get(r.memberId);
      return { rank: i + 1, memberId: r.memberId, handle: `@${m?.tt ?? m?.ig ?? m?.vanity ?? "member"}`, bottles: r.bottles };
    });
}

export async function memberEarnings(memberId: string, now = new Date()) {
  const rows = await db
    .select({ orderedAt: keyAttributedOrders.orderedAt, commission: keyAttributedOrders.commissionCents, payoutId: keyAttributedOrders.payoutId })
    .from(keyAttributedOrders)
    .where(eq(keyAttributedOrders.memberId, memberId));
  const kickers = await db
    .select({ orderedAt: keyAttributedOrders.orderedAt, kicker: keyAttributedOrders.kickerCents, payoutId: keyAttributedOrders.kickerPayoutId })
    .from(keyAttributedOrders)
    .where(eq(keyAttributedOrders.kickerMemberId, memberId));
  let earned = 0;
  let pending = 0;
  let paid = 0;
  const all = [
    ...rows.map((r) => ({ at: r.orderedAt, cents: r.commission, paid: Boolean(r.payoutId) })),
    ...kickers.map((r) => ({ at: r.orderedAt, cents: r.kicker, paid: Boolean(r.payoutId) })),
  ];
  for (const r of all) {
    if (r.paid) paid += r.cents;
    else if (isPending(r.at, now)) pending += r.cents;
    else earned += r.cents;
  }
  return { earnedCents: earned, asCreditCents: storeCreditValue(earned), pendingCents: pending, paidCents: paid };
}

export async function lineage(memberId: string) {
  return db
    .select({ id: keyMembers.id, handle: keyMembers.tiktokHandle, ig: keyMembers.igHandle, vanity: keyMembers.vanity, joinedAt: keyMembers.joinedAt, status: keyMembers.status })
    .from(keyMembers)
    .where(eq(keyMembers.invitedById, memberId))
    .orderBy(desc(keyMembers.joinedAt));
}

/* ================================================================ invites */

export async function listInvites(memberId: string): Promise<KeyInvite[]> {
  return db.select().from(keyInvites).where(eq(keyInvites.inviterId, memberId)).orderBy(desc(keyInvites.createdAt)).limit(20);
}

/** Spend one Key → one-time invite link. Guarded decrement so Keys can't go negative. */
export async function createMemberInvite(memberId: string): Promise<{ ok: true; invite: KeyInvite } | { ok: false; reason: string }> {
  const [spent] = await db
    .update(keyMembers)
    .set({ keysAvailable: sql`${keyMembers.keysAvailable} - 1` })
    .where(and(eq(keyMembers.id, memberId), sql`${keyMembers.keysAvailable} > 0`))
    .returning({ id: keyMembers.id });
  if (!spent) return { ok: false, reason: "No Keys left." };
  const now = new Date();
  const [invite] = await db.insert(keyInvites).values({ inviterId: memberId, token: generateInviteToken(), expiresAt: inviteExpiry(now) }).returning();
  return { ok: true, invite };
}

/** Admin/house invite (e.g. from the waitlist). Spends no member Key. */
export async function createHouseInvite(note?: string): Promise<KeyInvite> {
  const [invite] = await db.insert(keyInvites).values({ inviterId: null, token: generateInviteToken(), expiresAt: inviteExpiry(new Date()), note: note ?? null }).returning();
  return invite;
}

async function grantMilestoneKeys(memberId: string): Promise<void> {
  const [m] = await db.select().from(keyMembers).where(eq(keyMembers.id, memberId)).limit(1);
  if (!m) return;
  const lifetime = await memberBottles(memberId);
  const due = freshKeysDue(lifetime, m.keyMilestonesGranted ?? []);
  if (!due.keys) return;
  await db
    .update(keyMembers)
    .set({ keysAvailable: m.keysAvailable + due.keys, keyMilestonesGranted: [...(m.keyMilestonesGranted ?? []), ...due.milestones] })
    .where(eq(keyMembers.id, memberId));
}

/* ================================================================ waitlist */

export async function addToWaitlist(v: { name: string | null; email: string; tiktokHandle: string | null; igHandle: string | null; why: string | null }) {
  await db.insert(keyWaitlist).values(v).onConflictDoNothing();
}

export async function listWaitlist() {
  return db.select().from(keyWaitlist).orderBy(desc(keyWaitlist.createdAt)).limit(100);
}

export async function inviteFromWaitlist(id: string): Promise<KeyInvite | null> {
  const [w] = await db.select().from(keyWaitlist).where(eq(keyWaitlist.id, id)).limit(1);
  if (!w) return null;
  const invite = await createHouseInvite(`waitlist:${w.email}`);
  await db.update(keyWaitlist).set({ status: "invited", inviteId: invite.id }).where(eq(keyWaitlist.id, id));
  return invite;
}

/* ============================================================ attribution */

async function kickerFor(member: KeyMember, commission: number, saleAt: Date): Promise<{ kickerMemberId: string | null; kickerCents: number }> {
  if (!member.invitedById) return { kickerMemberId: null, kickerCents: 0 };
  const [row] = await db
    .select({ s: sql<number>`coalesce(sum(${keyAttributedOrders.kickerCents}), 0)` })
    .from(keyAttributedOrders)
    .where(eq(keyAttributedOrders.memberId, member.id));
  const cents = kickerCents({ inviteeCommissionCents: commission, inviteeJoinedAt: member.joinedAt, saleAt, alreadyEarnedCents: n(row?.s) });
  return { kickerMemberId: cents > 0 ? member.invitedById : null, kickerCents: cents };
}

/** Find the member + (optional) post for an order's attribution signals. Code beats link cookie. */
export async function resolveAttribution(order: ShopifyOrderPayload) {
  const sig = extractAttribution(order);
  if (sig.codes.length) {
    const [link] = await db.select().from(keyLinks).where(inArray(keyLinks.code, sig.codes)).limit(1);
    if (link) return { memberId: link.memberId, postNumber: link.postNumber, code: link.code, matchedBy: "code" as const };
    // Reuse the existing CRM affiliate code table: affiliate → creator → key member.
    const [aff] = await db
      .select({ creatorId: affiliates.creatorId, code: affiliates.discountCode })
      .from(affiliates)
      .where(inArray(sql`upper(${affiliates.discountCode})`, sig.codes))
      .limit(1);
    if (aff) {
      const [m] = await db.select({ id: keyMembers.id }).from(keyMembers).where(eq(keyMembers.creatorId, aff.creatorId)).limit(1);
      if (m) return { memberId: m.id, postNumber: null, code: aff.code.toUpperCase(), matchedBy: "code" as const };
    }
  }
  if (sig.vanity) {
    const [link] = await db.select().from(keyLinks).where(eq(keyLinks.slug, slugFor(sig.vanity, sig.postNumber))).limit(1);
    const base = link ?? (await db.select().from(keyLinks).where(eq(keyLinks.slug, sig.vanity)).limit(1))[0];
    if (base) return { memberId: base.memberId, postNumber: link?.postNumber ?? null, code: null, matchedBy: "link" as const };
  }
  return null;
}

export async function attributeShopifyOrder(order: ShopifyOrderPayload): Promise<{ status: "recorded" | "duplicate" | "unattributed" | "ignored"; memberId?: string }> {
  if (order.test || order.cancelled_at) return { status: "ignored" };
  const match = await resolveAttribution(order);
  if (!match) return { status: "unattributed" };
  const [member] = await db.select().from(keyMembers).where(eq(keyMembers.id, match.memberId)).limit(1);
  if (!member) return { status: "unattributed" };

  const net = orderNetCents(order);
  const bottles = bottlesInOrder(order);
  const commission = commissionCents(net);
  const orderedAt = new Date(order.processed_at ?? order.created_at ?? Date.now());
  const kicker = await kickerFor(member, commission, orderedAt);
  let postId: string | null = null;
  if (match.postNumber) {
    const [p] = await db.select({ id: keyPosts.id }).from(keyPosts).where(and(eq(keyPosts.memberId, member.id), eq(keyPosts.postNumber, match.postNumber))).limit(1);
    postId = p?.id ?? null;
  }
  const inserted = await db
    .insert(keyAttributedOrders)
    .values({
      source: "shopify",
      externalId: String(order.id),
      shopifyOrderId: String(order.id),
      memberId: member.id,
      postId,
      matchedBy: match.matchedBy,
      code: match.code,
      netCents: net,
      bottles,
      countedBottles: countedBottles(bottles, "shopify"),
      commissionCents: commission,
      kickerMemberId: kicker.kickerMemberId,
      kickerCents: kicker.kickerCents,
      orderedAt,
    })
    .onConflictDoNothing()
    .returning({ id: keyAttributedOrders.id });
  if (!inserted.length) return { status: "duplicate", memberId: member.id };
  await grantMilestoneKeys(member.id);
  return { status: "recorded", memberId: member.id };
}

/** Refund → negative ledger adjustment (idempotent per refund id). */
export async function reverseShopifyRefund(refund: ShopifyRefundPayload): Promise<{ status: "reversed" | "duplicate" | "not_attributed" }> {
  const orderId = String(refund.order_id);
  const [sale] = await db
    .select()
    .from(keyAttributedOrders)
    .where(and(eq(keyAttributedOrders.source, "shopify"), eq(keyAttributedOrders.externalId, orderId)))
    .limit(1);
  if (!sale) return { status: "not_attributed" };
  const [prev] = await db
    .select({
      net: sql<number>`coalesce(sum(${keyAttributedOrders.netCents}), 0)`,
      commission: sql<number>`coalesce(sum(${keyAttributedOrders.commissionCents}), 0)`,
      bottles: sql<number>`coalesce(sum(${keyAttributedOrders.bottles}), 0)`,
      counted: sql<number>`coalesce(sum(${keyAttributedOrders.countedBottles}), 0)`,
      kicker: sql<number>`coalesce(sum(${keyAttributedOrders.kickerCents}), 0)`,
    })
    .from(keyAttributedOrders)
    .where(and(eq(keyAttributedOrders.source, "adjustment"), eq(keyAttributedOrders.shopifyOrderId, orderId)));
  const totals = refundTotals(refund);
  const delta = refundReversal(sale, {
    refundedNetCents: totals.netCents,
    refundedBottles: totals.bottles,
    alreadyReversed: { netCents: n(prev?.net), commissionCents: n(prev?.commission), bottles: n(prev?.bottles), countedBottles: n(prev?.counted), kickerCents: n(prev?.kicker) },
  });
  const inserted = await db
    .insert(keyAttributedOrders)
    .values({
      source: "adjustment",
      externalId: `${orderId}:refund:${refund.id}`,
      shopifyOrderId: orderId,
      memberId: sale.memberId,
      postId: sale.postId,
      matchedBy: "refund",
      code: sale.code,
      ...delta,
      kickerMemberId: sale.kickerMemberId,
      orderedAt: new Date(refund.created_at ?? Date.now()),
    })
    .onConflictDoNothing()
    .returning({ id: keyAttributedOrders.id });
  return { status: inserted.length ? "reversed" : "duplicate" };
}

/* =============================================================== receipts */

export async function submitReceipt(args: {
  member: KeyMember;
  imageUrl: string;
  receiptNumber: string | null;
  storeNumber: string | null;
  purchaseDate: string | null;
  totalCents: number | null;
  bottles: number;
  miniPick: string | null;
  shopperEmail: string;
  shipTo: Record<string, string | null>;
  ocr: unknown;
}): Promise<{ status: "approved" | "pending" | "duplicate" }> {
  const dedupeKey = receiptDedupeKey(args);
  let isDuplicate = false;
  if (dedupeKey) {
    const hit = await db.select({ id: keyReceipts.id }).from(keyReceipts).where(eq(keyReceipts.dedupeKey, dedupeKey)).limit(1);
    isDuplicate = hit.length > 0;
  }
  const decision = receiptDecision({ dedupeKey, isDuplicate, totalCents: args.totalCents, bottles: args.bottles });
  const status = decision === "duplicate" ? "duplicate" : "pending";
  const [receipt] = await db
    .insert(keyReceipts)
    .values({
      memberId: args.member.id,
      imageUrl: args.imageUrl,
      receiptNumber: args.receiptNumber,
      storeNumber: args.storeNumber,
      purchaseDate: args.purchaseDate,
      totalCents: args.totalCents,
      bottles: Math.max(1, args.bottles),
      dedupeKey: decision === "duplicate" ? null : dedupeKey,
      miniPick: args.miniPick,
      shopperEmail: args.shopperEmail,
      shipTo: args.shipTo,
      ocr: args.ocr as object,
      status,
    })
    .onConflictDoNothing()
    .returning();
  if (!receipt) return { status: "duplicate" }; // lost a race on the dedupe key
  if (decision === "auto_approve") {
    await approveReceipt(receipt.id, "auto", true);
    return { status: "approved" };
  }
  return { status };
}

/** Approve → credit the creator (1× cash, 2× Bottles Sold) via one ledger row. Idempotent. */
export async function approveReceipt(id: string, reviewer: string, auto = false): Promise<boolean> {
  const [r] = await db
    .update(keyReceipts)
    .set({ status: "approved", reviewedBy: reviewer, reviewedAt: new Date(), autoApproved: auto })
    .where(and(eq(keyReceipts.id, id), eq(keyReceipts.status, "pending")))
    .returning();
  if (!r) return false;
  const [member] = await db.select().from(keyMembers).where(eq(keyMembers.id, r.memberId)).limit(1);
  if (!member) return false;
  const net = r.totalCents ?? r.bottles * KEY_CONFIG.receipts.fallbackBottleNetCents;
  const commission = commissionCents(net);
  const orderedAt = r.purchaseDate ? new Date(`${r.purchaseDate}T12:00:00Z`) : r.createdAt;
  const kicker = await kickerFor(member, commission, orderedAt);
  await db
    .insert(keyAttributedOrders)
    .values({
      source: "ulta_receipt",
      externalId: r.id,
      receiptId: r.id,
      memberId: member.id,
      matchedBy: "receipt",
      netCents: net,
      bottles: r.bottles,
      countedBottles: countedBottles(r.bottles, "ulta_receipt"),
      commissionCents: commission,
      kickerMemberId: kicker.kickerMemberId,
      kickerCents: kicker.kickerCents,
      orderedAt: Number.isNaN(orderedAt.getTime()) ? r.createdAt : orderedAt,
    })
    .onConflictDoNothing();
  await grantMilestoneKeys(member.id);
  return true;
}

export async function rejectReceipt(id: string, reviewer: string): Promise<void> {
  await db.update(keyReceipts).set({ status: "rejected", reviewedBy: reviewer, reviewedAt: new Date() }).where(and(eq(keyReceipts.id, id), eq(keyReceipts.status, "pending")));
}

export async function listReceipts(status: string) {
  return db
    .select({ r: keyReceipts, vanity: keyMembers.vanity })
    .from(keyReceipts)
    .innerJoin(keyMembers, eq(keyReceipts.memberId, keyMembers.id))
    .where(eq(keyReceipts.status, status))
    .orderBy(desc(keyReceipts.createdAt))
    .limit(100);
}

/* ================================================================== posts (admin) */

export async function listPostQueue() {
  return db
    .select({ p: keyPosts, vanity: keyMembers.vanity, tt: keyMembers.tiktokHandle })
    .from(keyPosts)
    .innerJoin(keyMembers, eq(keyPosts.memberId, keyMembers.id))
    .where(eq(keyPosts.status, "submitted"))
    .orderBy(desc(keyPosts.submittedAt))
    .limit(100);
}

export async function reviewPost(id: string, approve: boolean, adFlag: boolean | null, note: string | null) {
  await db
    .update(keyPosts)
    .set({ status: approve ? "approved" : "rejected", adFlag, reviewNote: note, reviewedAt: new Date() })
    .where(eq(keyPosts.id, id));
}

/* ================================================================== drops */

export async function createDrop(v: { name: string; product: string; ultaOnly: boolean; brief: string | null; closesAt: Date | null }) {
  await db.insert(keyDrops).values({ ...v, status: "open" });
}
export async function listDrops() {
  return db.select().from(keyDrops).orderBy(desc(keyDrops.createdAt)).limit(50);
}
export async function closeDrop(id: string) {
  await db.update(keyDrops).set({ status: "closed" }).where(eq(keyDrops.id, id));
}

/* ================================================================== pools */

export async function armyQuarterPreview(q: Quarter) {
  const rows = await bottlesByMember(q.start, q.end);
  const armyNet = rows.reduce((s, r) => s + r.netCents, 0);
  const pool = armyPoolCents(armyNet);
  const shares = splitPool(pool, rows.map((r) => ({ memberId: r.memberId, bottles: r.bottles })));
  return { quarter: q, armyNetCents: armyNet, poolCents: pool, totalBottles: rows.reduce((s, r) => s + Math.max(0, r.bottles), 0), shares };
}

/** Save (or refresh) the quarter's preview snapshot. Approved snapshots are frozen. */
export async function saveQuarterSnapshot(q: Quarter) {
  const p = await armyQuarterPreview(q);
  await db
    .insert(keyPoolSnapshots)
    .values({ kind: "army_quarter", period: q.label, armyNetCents: p.armyNetCents, poolCents: p.poolCents, totalBottles: p.totalBottles, tierPct: KEY_CONFIG.armyPool.rate, shares: p.shares })
    .onConflictDoUpdate({
      target: [keyPoolSnapshots.kind, keyPoolSnapshots.period],
      set: { armyNetCents: p.armyNetCents, poolCents: p.poolCents, totalBottles: p.totalBottles, shares: p.shares, createdAt: new Date() },
      setWhere: eq(keyPoolSnapshots.status, "preview"),
    });
  return p;
}

/** Approve a quarter: freezes the snapshot and queues one pending army_pool payout per member. */
export async function approveQuarterSnapshot(period: string, approvedBy: string): Promise<{ ok: boolean; message: string }> {
  const [snap] = await db
    .update(keyPoolSnapshots)
    .set({ status: "approved", approvedBy, approvedAt: new Date() })
    .where(and(eq(keyPoolSnapshots.kind, "army_quarter"), eq(keyPoolSnapshots.period, period), eq(keyPoolSnapshots.status, "preview")))
    .returning();
  if (!snap) return { ok: false, message: "No preview snapshot to approve (already approved?)." };
  const shares = (snap.shares as Array<{ memberId: string; cents: number }>).filter((s) => s.cents > 0);
  if (shares.length) {
    const members = await db.select().from(keyMembers).where(inArray(keyMembers.id, shares.map((s) => s.memberId)));
    const byId = new Map(members.map((m) => [m.id, m]));
    await db
      .insert(keyPayouts)
      .values(
        shares.map((s) => {
          const m = byId.get(s.memberId);
          const method = (m?.payoutMethod ?? "store_credit") as PayoutMethod;
          return {
            memberId: s.memberId,
            kind: "army_pool",
            period,
            method,
            handle: m?.payoutHandle ?? null,
            cashCents: s.cents,
            creditCents: method === "store_credit" ? storeCreditValue(s.cents) : 0,
          };
        }),
      )
      .onConflictDoNothing();
  }
  return { ok: true, message: `Approved ${period}: ${shares.length} pool payouts queued for the next batch.` };
}

export async function listPoolSnapshots() {
  return db.select().from(keyPoolSnapshots).orderBy(desc(keyPoolSnapshots.createdAt)).limit(20);
}

/* ================================================================ payouts */

export interface PayoutPreviewRow {
  memberId: string;
  handle: string;
  method: PayoutMethod;
  payoutHandle: string | null;
  commissionCents: number;
  kickerCents: number;
  poolCents: number;
  cashCents: number;
  creditCents: number;
  orderIds: string[];
  kickerOrderIds: string[];
  poolItems: Array<{ id: string; cents: number }>;
}

/** Everything payable now: unpaid, out of the hold window, plus approved pool shares. */
export async function payoutPreview(now = new Date()): Promise<PayoutPreviewRow[]> {
  const cutoff = new Date(now.getTime() - KEY_CONFIG.pendingHoldDays * 86_400_000);
  const comm = await db
    .select({ id: keyAttributedOrders.id, memberId: keyAttributedOrders.memberId, cents: keyAttributedOrders.commissionCents })
    .from(keyAttributedOrders)
    .where(and(isNull(keyAttributedOrders.payoutId), lt(keyAttributedOrders.orderedAt, cutoff)));
  const kick = await db
    .select({ id: keyAttributedOrders.id, memberId: keyAttributedOrders.kickerMemberId, cents: keyAttributedOrders.kickerCents })
    .from(keyAttributedOrders)
    .where(and(isNull(keyAttributedOrders.kickerPayoutId), lt(keyAttributedOrders.orderedAt, cutoff), sql`${keyAttributedOrders.kickerMemberId} is not null`, sql`${keyAttributedOrders.kickerCents} <> 0`));
  const pool = await db.select().from(keyPayouts).where(and(eq(keyPayouts.kind, "army_pool"), eq(keyPayouts.status, "pending"), isNull(keyPayouts.batchId)));

  const acc = new Map<string, PayoutPreviewRow>();
  const get = (id: string) => {
    let r = acc.get(id);
    if (!r) {
      r = { memberId: id, handle: "", method: "store_credit", payoutHandle: null, commissionCents: 0, kickerCents: 0, poolCents: 0, cashCents: 0, creditCents: 0, orderIds: [], kickerOrderIds: [], poolItems: [] };
      acc.set(id, r);
    }
    return r;
  };
  for (const c of comm) { const r = get(c.memberId); r.commissionCents += c.cents; r.orderIds.push(c.id); }
  for (const k of kick) { if (!k.memberId) continue; const r = get(k.memberId); r.kickerCents += k.cents; r.kickerOrderIds.push(k.id); }
  for (const p of pool) { const r = get(p.memberId); r.poolCents += p.cashCents; r.poolItems.push({ id: p.id, cents: p.cashCents }); }
  if (!acc.size) return [];
  const members = await db.select().from(keyMembers).where(inArray(keyMembers.id, [...acc.keys()]));
  for (const m of members) {
    const r = acc.get(m.id)!;
    r.handle = `@${m.tiktokHandle ?? m.igHandle ?? m.vanity ?? m.memberNo}`;
    r.method = m.payoutMethod as PayoutMethod;
    r.payoutHandle = m.payoutHandle;
  }
  return [...acc.values()]
    .map((r) => {
      const cash = r.commissionCents + r.kickerCents + r.poolCents;
      return { ...r, cashCents: cash, creditCents: r.method === "store_credit" ? storeCreditValue(cash) : 0 };
    })
    .filter((r) => r.cashCents >= KEY_CONFIG.payouts.minPayoutCents)
    .sort((a, b) => b.cashCents - a.cashCents);
}

/** "Approve & pay all": creates the batch + payout rows, marks ledger rows paid, calls the (stub) adapter. */
export async function approveAndPayAll(approvedBy: string): Promise<{ ok: boolean; message: string; batchId?: string }> {
  const rows = await payoutPreview();
  if (!rows.length) return { ok: false, message: "Nothing payable right now." };
  const [batch] = await db
    .insert(keyPayoutBatches)
    .values({
      approvedBy,
      itemCount: rows.length,
      totalCashCents: rows.reduce((s, r) => s + r.cashCents, 0),
      totalCreditCents: rows.reduce((s, r) => s + r.creditCents, 0),
    })
    .returning();
  const instructions = [];
  for (const r of rows) {
    const earningsCash = r.commissionCents + r.kickerCents;
    if (earningsCash !== 0) {
      const [p] = await db
        .insert(keyPayouts)
        .values({ batchId: batch.id, memberId: r.memberId, kind: "earnings", period: batch.id, method: r.method, handle: r.payoutHandle, cashCents: earningsCash, creditCents: r.method === "store_credit" ? storeCreditValue(earningsCash) : 0, status: "approved" })
        .returning({ id: keyPayouts.id });
      if (r.orderIds.length) await db.update(keyAttributedOrders).set({ payoutId: p.id }).where(and(inArray(keyAttributedOrders.id, r.orderIds), isNull(keyAttributedOrders.payoutId)));
      if (r.kickerOrderIds.length) await db.update(keyAttributedOrders).set({ kickerPayoutId: p.id }).where(and(inArray(keyAttributedOrders.id, r.kickerOrderIds), isNull(keyAttributedOrders.kickerPayoutId)));
      instructions.push({ payoutId: p.id, memberId: r.memberId, method: r.method, handle: r.payoutHandle, cents: earningsCash });
    }
    if (r.poolItems.length) {
      await db.update(keyPayouts).set({ batchId: batch.id, status: "approved" }).where(inArray(keyPayouts.id, r.poolItems.map((i) => i.id)));
      for (const i of r.poolItems) instructions.push({ payoutId: i.id, memberId: r.memberId, method: r.method, handle: r.payoutHandle, cents: i.cents });
    }
  }
  const results = await payoutAdapter().send(batch.id, instructions);
  for (const res of results) {
    await db.update(keyPayouts).set({ status: res.status, providerRef: res.providerRef, message: res.message }).where(eq(keyPayouts.id, res.payoutId));
  }
  const allSent = results.every((r) => r.status === "sent");
  await db.update(keyPayoutBatches).set({ status: allSent ? "sent" : "approved", providerResult: results }).where(eq(keyPayoutBatches.id, batch.id));
  return { ok: true, batchId: batch.id, message: `Batch created: ${rows.length} members. Sending is stubbed — pay manually from the batch list.` };
}

export async function listBatches() {
  return db.select().from(keyPayoutBatches).orderBy(desc(keyPayoutBatches.approvedAt)).limit(20);
}

/* ================================================================== admin stats */

export async function adminStats() {
  const now = new Date();
  const q = quarterOf(now);
  const [all, month, quarter] = await Promise.all([armyTotals(), armyTotals({ from: monthStart(now) }), armyTotals({ from: q.start, to: q.end })]);
  const [pendingReceipts] = await db.select({ c: sql<number>`count(*)` }).from(keyReceipts).where(eq(keyReceipts.status, "pending"));
  const [pendingPosts] = await db.select({ c: sql<number>`count(*)` }).from(keyPosts).where(eq(keyPosts.status, "submitted"));
  const [waitlist] = await db.select({ c: sql<number>`count(*)` }).from(keyWaitlist).where(eq(keyWaitlist.status, "new"));
  return { all, month, quarter, q, pendingReceipts: n(pendingReceipts?.c), pendingPosts: n(pendingPosts?.c), waitlist: n(waitlist?.c) };
}

export async function bigWinLedger() {
  const rows = await bottlesByMember();
  const ids = rows.map((r) => r.memberId);
  const members = ids.length ? await db.select({ id: keyMembers.id, tt: keyMembers.tiktokHandle, vanity: keyMembers.vanity, no: keyMembers.memberNo }).from(keyMembers).where(inArray(keyMembers.id, ids)) : [];
  const byId = new Map(members.map((m) => [m.id, m]));
  const total = rows.reduce((s, r) => s + Math.max(0, r.bottles), 0);
  return {
    totalBottles: total,
    rows: rows
      .filter((r) => r.bottles > 0)
      .sort((a, b) => b.bottles - a.bottles)
      .map((r) => ({ ...r, handle: `@${byId.get(r.memberId)?.tt ?? byId.get(r.memberId)?.vanity ?? "member"}`, memberNo: byId.get(r.memberId)?.no ?? 0, share: total ? r.bottles / total : 0 })),
  };
}
