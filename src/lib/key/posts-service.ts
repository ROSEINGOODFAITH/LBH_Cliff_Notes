/**
 * The Key — My posts (server only): every post a member has made, each with
 * its own Bottles Sold and earnings, plus "End link" / "Turn back on".
 *
 * NUMBERS. Nothing here changes how a number is worked out. The per-post
 * totals are the Submit tracker's query (postStats in service.ts) grouped by
 * post instead of run for one post: credited ledger rows only, so held and
 * rejected sales count nowhere and a refund (a negative credited row on the
 * same post) nets out, exactly as on the tracker. An Ulta receipt belongs to
 * a post when it came in through that post's receipt page (/r/word?p=3).
 * An approved in-store video's bonus is a ledger row on its post too (no
 * bottles), so it is in that post's "earned" here as it is on the tracker.
 * One query lists the posts with their totals; one more adds up the header;
 * one more reads the member's in-store video requests. None runs per row.
 *
 * ADDING UP. Sales that are not on a post (orders through the member's main
 * link or code, and Ulta receipts sent on her general receipt page) are the
 * "Main link" row. Main link + every post = every credited ledger row she
 * has, so with All selected the header's Bottles is Home's "All time"
 * (memberBottles) and, with the two bonuses Home lists on their own lines
 * (Quarterly Bonus, invite credit), its Earned is Home's "Earned"
 * (memberEarnings.totalCents). See memberPostsOverview.
 *
 * END LINK. Ending reuses switchOffLink (the admin's disable/rotate step in
 * service.ts) and marks the row as ended by the member, so the member can
 * undo her own action and nobody else's. Neon HTTP has no interactive
 * transactions, so every race-sensitive step is one guarded statement.
 */
import { and, desc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyAttributedOrders, keyDrops, keyInstoreVideos, keyLinks, keyPayouts, keyPosts } from "@/db/schema";
import { keyShopify } from "./adapters";
import { AD_RIGHTS_SOURCE } from "./ad-rights";
import { IN_STORE_SOURCE } from "./instore";
import { bonusClawbacks, CREDITED, n, ORDER_STILL_COUNTS, postStats, switchOffLink, type KeyLink, type KeyPost } from "./service";
import { canEndLink, canResumeLink, ENDED_BY_MEMBER, POSTS_PAGE_SIZE, postLinkState, postsHeader, type PostsSort, type PostsTab, type SalesTotals } from "./posts";

/**
 * The Submit tracker's numbers for one post: exactly what postStats returns
 * (orders and receipts counted, Bottles Sold, earned, earned from orders net
 * of refunds, earned from Ulta receipts, anything paid yet). Typed off
 * postStats itself, so if the tracker's numbers change this stops compiling
 * until the list is brought in line.
 */
export type PostStats = Awaited<ReturnType<typeof postStats>>;

/** A little more than the tracker shows: bottles by source, and the in-store video bonus on this post. */
export interface PostSplit {
  linkBottles: number;
  receiptBottles: number;
  /** The approved in-store video bonus credited to this post (0 when there is none). */
  videoCents: number;
  /** What Laurel Bath House paid for ad rights to this post's video (0 when there is none). */
  rightsCents: number;
}

/** Where a post's in-store video request stands ("requested" = sent for approval). */
export interface PostInStore {
  status: "requested" | "approved" | "declined";
  store: string;
  declineReason: string | null;
}

export interface MemberPostRow {
  post: KeyPost;
  link: KeyLink | null;
  dropName: string | null;
  stats: PostStats;
  split: PostSplit;
  /** The top performer among the posts in this tab (most Bottles Sold, at least one). */
  best: boolean;
  /** This post's in-store video request, if it has one. */
  inStore: PostInStore | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Credited ledger rows for this member, added up per post. The sums from
 * `ordered` to `paid` are postStats' own, word for word; the last two add
 * bottles from Ulta receipts and the in-store video bonus.
 */
function ledgerSums() {
  const o = keyAttributedOrders;
  return {
    entries: sql<number>`count(*)`.as("entries"),
    ordered: sql<number>`coalesce(sum(${ORDER_STILL_COUNTS}), 0)`.as("ordered"),
    receipts: sql<number>`coalesce(sum(case when ${o.source} = 'ulta_receipt' then 1 else 0 end), 0)`.as("receipts"),
    bottles: sql<number>`coalesce(sum(${o.bottles}), 0)`.as("bottles"),
    cash: sql<number>`coalesce(sum(${o.commissionCents}), 0)`.as("cash"),
    orderedCash: sql<number>`coalesce(sum(case when ${o.source} in ('shopify', 'adjustment') then ${o.commissionCents} else 0 end), 0)`.as("ordered_cash"),
    receiptCash: sql<number>`coalesce(sum(case when ${o.source} = 'ulta_receipt' then ${o.commissionCents} else 0 end), 0)`.as("receipt_cash"),
    paid: sql<number>`coalesce(sum(case when ${o.payoutId} is not null then 1 else 0 end), 0)`.as("paid"),
    receiptBottles: sql<number>`coalesce(sum(case when ${o.source} = 'ulta_receipt' then ${o.bottles} else 0 end), 0)`.as("receipt_bottles"),
    videoCash: sql<number>`coalesce(sum(case when ${o.source} = ${IN_STORE_SOURCE} then ${o.commissionCents} else 0 end), 0)`.as("video_cash"),
    rightsCash: sql<number>`coalesce(sum(case when ${o.source} = ${AD_RIGHTS_SOURCE} then ${o.commissionCents} else 0 end), 0)`.as("rights_cash"),
  };
}

type SumRow = { [K in keyof ReturnType<typeof ledgerSums>]: unknown };

/** One row of ledger sums as the two shapes the screens use. */
function statsOf(r: Partial<SumRow> | undefined): { stats: PostStats; split: PostSplit } {
  const total = n(r?.bottles);
  const receiptBottles = n(r?.receiptBottles);
  return {
    stats: { ordered: n(r?.ordered), receipts: n(r?.receipts), bottles: total, cashCents: n(r?.cash), orderedCents: n(r?.orderedCash), receiptCents: n(r?.receiptCash), anyPaid: n(r?.paid) > 0 },
    split: { linkBottles: total - receiptBottles, receiptBottles, videoCents: n(r?.videoCash), rightsCents: n(r?.rightsCash) },
  };
}

function totalsByPost(memberId: string) {
  const o = keyAttributedOrders;
  return db
    .select({ postId: o.postId, ...ledgerSums() })
    .from(o)
    .where(and(eq(o.memberId, memberId), isNotNull(o.postId), CREDITED))
    .groupBy(o.postId)
    .as("t");
}

/**
 * The "Main link" row: every credited ledger row of this member that is not
 * on a post. That is orders through her main link or code, Ulta receipts
 * sent on her general receipt page (/r/word, no ?p=), and their refunds —
 * the same sums as a post, over the rows no post has.
 */
export async function memberMainStats(memberId: string): Promise<{ stats: PostStats; split: PostSplit }> {
  const o = keyAttributedOrders;
  const [row] = await db
    .select(ledgerSums())
    .from(o)
    .where(and(eq(o.memberId, memberId), isNull(o.postId), CREDITED));
  return statsOf(row);
}

/**
 * The two bonuses that are not sales and are not on the sales ledger, read
 * the way Home's "Earned" reads them (memberEarnings): Quarterly Bonus in
 * cash, the invite bonus in cash (since Dec 8 2026) and, for invite bonuses
 * approved before that, in store credit.
 */
export async function memberBonuses(memberId: string): Promise<{ quarterlyCents: number; inviteCashCents: number; inviteCreditCents: number }> {
  const rows = await db
    .select({ kind: keyPayouts.kind, cash: sql<number>`coalesce(sum(${keyPayouts.cashCents}), 0)`, credit: sql<number>`coalesce(sum(case when ${keyPayouts.cashCents} <= 0 then ${keyPayouts.creditCents} else 0 end), 0)` })
    .from(keyPayouts)
    .where(and(eq(keyPayouts.memberId, memberId), inArray(keyPayouts.kind, ["quarterly_bonus", "invite_bonus"])))
    .groupBy(keyPayouts.kind);
  const invite = rows.find((r) => r.kind === "invite_bonus");
  // A refund a payout batch took out of a bonus is already on the sales ledger: add it back, as Home does.
  const clawed = await bonusClawbacks(memberId);
  return { quarterlyCents: n(rows.find((r) => r.kind === "quarterly_bonus")?.cash) + clawed.quarterlyCents, inviteCashCents: n(invite?.cash) + clawed.inviteCents, inviteCreditCents: n(invite?.credit) };
}

/** "Live": the post has a link that is not switched off and has not reached its end date (the tracker's own check). */
function liveLink(now: Date) {
  return and(isNotNull(keyLinks.id), isNull(keyLinks.disabledAt), or(isNull(keyLinks.expiresAt), gt(keyLinks.expiresAt, now)));
}

/**
 * A member's posts with their numbers, in one query. An untouched draft (the
 * link Submit makes before anything is pasted, with no sale on it) is not a
 * post yet and is left out; a draft that already sold something is kept.
 */
export async function listMemberPostRows(memberId: string, opts: { tab: PostsTab; sort: PostsSort; limit?: number; now?: Date }): Promise<{ rows: MemberPostRow[]; more: boolean; /** The best-selling post in this tab (whether or not it is on the loaded page), for comparing with the Main link row. */ top: SalesTotals | null }> {
  const now = opts.now ?? new Date();
  const limit = Math.max(1, opts.limit ?? POSTS_PAGE_SIZE);
  const t = totalsByPost(memberId);
  const bottles = sql<number>`coalesce(${t.bottles}, 0)`;
  const cash = sql<number>`coalesce(${t.cash}, 0)`;
  const shown = or(ne(keyPosts.status, "draft"), sql`coalesce(${t.entries}, 0) > 0`);
  const rows = await db
    .select({
      post: keyPosts,
      link: keyLinks,
      dropName: keyDrops.name,
      ordered: t.ordered,
      receipts: t.receipts,
      bottles: t.bottles,
      cash: t.cash,
      orderedCash: t.orderedCash,
      receiptCash: t.receiptCash,
      paid: t.paid,
      receiptBottles: t.receiptBottles,
      videoCash: t.videoCash,
      rightsCash: t.rightsCash,
      // Position in "Best" order among the posts in this tab (worked out before the page limit applies).
      place: sql<number>`row_number() over (order by ${bottles} desc, ${cash} desc, ${keyPosts.postNumber} desc)`,
      topBottles: sql<number>`first_value(${bottles}) over (order by ${bottles} desc, ${cash} desc, ${keyPosts.postNumber} desc)`,
      topCash: sql<number>`first_value(${cash}) over (order by ${bottles} desc, ${cash} desc, ${keyPosts.postNumber} desc)`,
    })
    .from(keyPosts)
    .leftJoin(keyLinks, eq(keyPosts.linkId, keyLinks.id))
    .leftJoin(keyDrops, eq(keyPosts.dropId, keyDrops.id))
    .leftJoin(t, eq(t.postId, keyPosts.id))
    .where(and(eq(keyPosts.memberId, memberId), shown, opts.tab === "live" ? liveLink(now) : undefined))
    .orderBy(...(opts.sort === "new" ? [desc(keyPosts.postNumber)] : [desc(bottles), desc(cash), desc(keyPosts.postNumber)]))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const inStore = await inStoreByPost(memberId, page.map((r) => r.post.id));
  return {
    more: rows.length > limit,
    top: rows.length ? { bottles: n(rows[0].topBottles), cashCents: n(rows[0].topCash) } : null,
    rows: page.map((r) => {
      const { stats, split } = statsOf(r);
      return { post: r.post, link: r.link, dropName: r.dropName, stats, split, best: n(r.place) === 1 && stats.bottles > 0, inStore: inStore.get(r.post.id) ?? null };
    }),
  };
}

/**
 * The member's in-store video requests for these posts, one per post: the one
 * that is approved or waiting, else the latest declined. A creator has a
 * handful of these at most, so this is one small query for the whole page.
 */
async function inStoreByPost(memberId: string, postIds: string[]): Promise<Map<string, PostInStore>> {
  const out = new Map<string, PostInStore>();
  if (!postIds.length) return out;
  const rows = await db
    .select({ postId: keyInstoreVideos.postId, status: keyInstoreVideos.status, store: keyInstoreVideos.store, declineReason: keyInstoreVideos.declineReason })
    .from(keyInstoreVideos)
    .where(and(eq(keyInstoreVideos.memberId, memberId), isNotNull(keyInstoreVideos.postId)))
    .orderBy(desc(keyInstoreVideos.createdAt));
  const weight = (status: string) => (status === "approved" ? 2 : status === "requested" ? 1 : 0);
  for (const r of rows) {
    if (!r.postId || !postIds.includes(r.postId) || (r.status !== "approved" && r.status !== "requested" && r.status !== "declined")) continue;
    const have = out.get(r.postId);
    if (!have || weight(r.status) > weight(have.status)) out.set(r.postId, { status: r.status, store: r.store, declineReason: r.declineReason });
  }
  return out;
}

export interface PostsTotals {
  count: number;
  bottles: number;
  cashCents: number;
}

/** The posts alone: how many, their Bottles Sold and earned, for the Live tab and for All. The Main link row and the header are added in memberPostsOverview. */
export async function memberPostsSummary(memberId: string, now: Date = new Date()): Promise<{ live: PostsTotals; all: PostsTotals }> {
  const t = totalsByPost(memberId);
  const live = liveLink(now);
  const [row] = await db
    .select({
      allCount: sql<number>`count(*)`,
      allBottles: sql<number>`coalesce(sum(coalesce(${t.bottles}, 0)), 0)`,
      allCash: sql<number>`coalesce(sum(coalesce(${t.cash}, 0)), 0)`,
      liveCount: sql<number>`coalesce(sum(case when ${live} then 1 else 0 end), 0)`,
      liveBottles: sql<number>`coalesce(sum(case when ${live} then coalesce(${t.bottles}, 0) else 0 end), 0)`,
      liveCash: sql<number>`coalesce(sum(case when ${live} then coalesce(${t.cash}, 0) else 0 end), 0)`,
    })
    .from(keyPosts)
    .leftJoin(keyLinks, eq(keyPosts.linkId, keyLinks.id))
    .leftJoin(t, eq(t.postId, keyPosts.id))
    .where(and(eq(keyPosts.memberId, memberId), or(ne(keyPosts.status, "draft"), sql`coalesce(${t.entries}, 0) > 0`)));
  return {
    live: { count: n(row?.liveCount), bottles: n(row?.liveBottles), cashCents: n(row?.liveCash) },
    all: { count: n(row?.allCount), bottles: n(row?.allBottles), cashCents: n(row?.allCash) },
  };
}

export interface PostsOverview {
  /** Posts only. */
  live: PostsTotals;
  all: PostsTotals;
  /** The Main link row. */
  main: { stats: PostStats; split: PostSplit };
  bonuses: { quarterlyCents: number; inviteCashCents: number; inviteCreditCents: number };
  /** The header tiles for each tab: everything shown in that tab, added up. */
  header: { live: SalesTotals; all: SalesTotals };
}

/**
 * Everything the header needs, in three small queries run together.
 *
 *   header.live = Main link + live posts
 *   header.all  = Main link + every post (+ the two bonuses, in Earned)
 *
 * header.all.bottles is Home's "All time" Bottles Sold (memberBottles), and
 * header.all.cashCents is Home's "Earned" (memberEarnings.totalCents) — the
 * test in tests/key-posts-db.test.ts holds them equal.
 */
export async function memberPostsOverview(memberId: string, now: Date = new Date()): Promise<PostsOverview> {
  const [sum, main, bonuses] = await Promise.all([memberPostsSummary(memberId, now), memberMainStats(memberId), memberBonuses(memberId)]);
  const parts = { live: sum.live, all: sum.all, main: main.stats, bonusCents: bonuses.quarterlyCents + bonuses.inviteCashCents + bonuses.inviteCreditCents };
  return { live: sum.live, all: sum.all, main, bonuses, header: { live: postsHeader("live", parts), all: postsHeader("all", parts) } };
}

/** One of the member's own posts by its number (/key/submit?post=3 and the notices on My posts). Null for anything else. */
export async function memberPostByNumber(memberId: string, raw: unknown): Promise<KeyPost | null> {
  const text = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
  if (!/^\d{1,5}$/.test(text)) return null;
  const [p] = await db.select().from(keyPosts).where(and(eq(keyPosts.memberId, memberId), eq(keyPosts.postNumber, Number(text)))).limit(1);
  return p ?? null;
}

/** A post with its link, but only if BOTH belong to this member. */
async function ownPostWithLink(memberId: string, postId: unknown): Promise<{ post: KeyPost; link: KeyLink | null } | null> {
  if (typeof postId !== "string" || !UUID.test(postId)) return null;
  const [row] = await db
    .select({ post: keyPosts, link: keyLinks })
    .from(keyPosts)
    .leftJoin(keyLinks, and(eq(keyPosts.linkId, keyLinks.id), eq(keyLinks.memberId, memberId)))
    .where(and(eq(keyPosts.id, postId), eq(keyPosts.memberId, memberId)))
    .limit(1);
  return row ?? null;
}

export type EndLinkResult =
  | { ok: true; postNumber: number; code: string; /** false = it was already ended (a second tap). */ changed: boolean }
  | { ok: false; reason: "not_found" | "no_link" | "main" | "not_live" };

/**
 * The creator ends one post's link and code. From this moment the code earns
 * no credit and the link stops resolving (and, once Shopify is connected, the
 * shopper discount is switched off) — the same switch-off the admin's Disable
 * uses. Sales already credited are not touched. Safe to call twice.
 */
export async function endPostLink(memberId: string, postId: unknown, now: Date = new Date()): Promise<EndLinkResult> {
  const own = await ownPostWithLink(memberId, postId);
  if (!own) return { ok: false, reason: "not_found" };
  const { post, link } = own;
  if (!link) return { ok: false, reason: "no_link" };
  // The main code is never ended or turned back on from My posts. Neither is a carried-over code (one the creator already used before The Key).
  if (!link.postNumber || link.carriedFrom) return { ok: false, reason: "main" };
  if (link.disabledAt && link.disabledReason === ENDED_BY_MEMBER) return { ok: true, postNumber: post.postNumber, code: link.code, changed: false };
  if (!canEndLink(link, now)) return { ok: false, reason: "not_live" };
  const changed = await switchOffLink(link, ENDED_BY_MEMBER);
  if (changed) return { ok: true, postNumber: post.postNumber, code: link.code, changed: true };
  // Lost a race: someone switched it off first. Ours only if it was this member (a double tap).
  const [again] = await db.select().from(keyLinks).where(eq(keyLinks.id, link.id)).limit(1);
  return again?.disabledReason === ENDED_BY_MEMBER ? { ok: true, postNumber: post.postNumber, code: link.code, changed: false } : { ok: false, reason: "not_live" };
}

export type ResumeLinkResult =
  | { ok: true; postNumber: number; code: string; /** false = it was already on (a second tap). */ changed: boolean }
  | { ok: false; reason: "not_found" | "no_link" | "main" | "not_yours" | "expired" | "shopify" };

/**
 * "Turn back on": undo the member's own End link while the code has not
 * reached its normal end date. A link Laurel Bath House switched off cannot
 * be turned on from here. The shopper discount is switched back on first
 * (when there is one in Shopify); if that fails the link stays ended, so the
 * app never says a code works when it does not. Sales made while it was off
 * stay as they were. Safe to call twice.
 */
export async function resumePostLink(memberId: string, postId: unknown, now: Date = new Date()): Promise<ResumeLinkResult> {
  const own = await ownPostWithLink(memberId, postId);
  if (!own) return { ok: false, reason: "not_found" };
  const { post, link } = own;
  if (!link) return { ok: false, reason: "no_link" };
  // The main code is never ended or turned back on from My posts. Neither is a carried-over code (one the creator already used before The Key).
  if (!link.postNumber || link.carriedFrom) return { ok: false, reason: "main" };
  const done = (changed: boolean): ResumeLinkResult => ({ ok: true, postNumber: post.postNumber, code: link.code, changed });
  const state = postLinkState(link, now);
  if (state === "live") return done(false);
  if (state === "expired") return { ok: false, reason: "expired" };
  if (!canResumeLink(link, now)) return { ok: false, reason: link.disabledReason === ENDED_BY_MEMBER ? "expired" : "not_yours" };
  if (link.shopifyDiscountId) {
    const res = await keyShopify().reactivateDiscountCode(link.shopifyDiscountId, link.expiresAt);
    if (!res.ok) return { ok: false, reason: "shopify" };
  }
  const [on] = await db
    .update(keyLinks)
    .set({ disabledAt: null, disabledReason: null })
    .where(
      and(
        eq(keyLinks.id, link.id),
        eq(keyLinks.memberId, memberId),
        isNotNull(keyLinks.postNumber),
        isNotNull(keyLinks.disabledAt),
        eq(keyLinks.disabledReason, ENDED_BY_MEMBER),
        or(isNull(keyLinks.expiresAt), gt(keyLinks.expiresAt, now)),
        // A slug has one live row at most (see the key_links note in the schema).
        sql`not exists (select 1 from key_links other where other.slug = ${keyLinks.slug} and other.id <> ${keyLinks.id} and other.disabled_at is null)`,
      ),
    )
    .returning({ id: keyLinks.id });
  if (on) return done(true);
  const [again] = await db.select().from(keyLinks).where(eq(keyLinks.id, link.id)).limit(1);
  return again && postLinkState(again, now) === "live" ? done(false) : { ok: false, reason: "not_yours" };
}
