/**
 * THE LOUNGE — DB-backed service (server only). An in-app feed, not realtime
 * chat: posts (text, optional image, optional attached Drop), one key
 * reaction per member, replies one level deep, one pinned post, system posts
 * (rank changes, army milestones, new Drops), and member reports → flagged.
 * Pure rules live in lounge.ts.
 */
import { and, desc, eq, gte, inArray, isNotNull, lte, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyDrops, keyLoungeFlags, keyLoungePosts, keyLoungeReactions, keyLoungeReplies, keyMembers } from "@/db/schema";
import { KEY_CONFIG } from "./config";
import { quarterOf, rankSellers } from "./bonus";
import { keyDay } from "./time";
import { autoFlagReason, isTopic, milestonesCrossed, rankShoutout, systemKey, validateBody, type LoungeSystemType } from "./lounge";
import { armyLifetimeBottles, bottlesByMember, handleOf, handlesFor, n, type KeyDrop, type KeyMember } from "./service";

export type LoungePost = typeof keyLoungePosts.$inferSelect;
export type LoungeReply = typeof keyLoungeReplies.$inferSelect;

export interface FeedReply {
  id: string;
  body: string;
  author: string;
  isLbh: boolean;
  mine: boolean;
  createdAt: Date;
}

export interface FeedPost {
  post: LoungePost;
  author: string | null;
  /** The author's rank this quarter, when they are on the board. */
  authorRank: number | null;
  mine: boolean;
  reactions: number;
  reacted: boolean;
  replies: FeedReply[];
  drop: { id: string; name: string; closesAt: Date | null } | null;
  openFlags: Array<{ reason: string | null; reporter: string | null }>;
}

async function decorate(posts: LoungePost[], viewerId: string | null, opts: { admin?: boolean } = {}): Promise<FeedPost[]> {
  if (!posts.length) return [];
  const ids = posts.map((p) => p.id);
  const q = quarterOf(new Date());
  const [reactionRows, mineRows, replyRows, flagRows, ranked] = await Promise.all([
    db.select({ postId: keyLoungeReactions.postId, c: sql<number>`count(*)` }).from(keyLoungeReactions).where(inArray(keyLoungeReactions.postId, ids)).groupBy(keyLoungeReactions.postId),
    viewerId ? db.select({ postId: keyLoungeReactions.postId }).from(keyLoungeReactions).where(and(inArray(keyLoungeReactions.postId, ids), eq(keyLoungeReactions.memberId, viewerId))) : Promise.resolve([]),
    db
      .select()
      .from(keyLoungeReplies)
      .where(and(inArray(keyLoungeReplies.postId, ids), opts.admin ? ne(keyLoungeReplies.status, "removed") : eq(keyLoungeReplies.status, "visible")))
      .orderBy(keyLoungeReplies.createdAt),
    opts.admin ? db.select().from(keyLoungeFlags).where(and(inArray(keyLoungeFlags.postId, ids), eq(keyLoungeFlags.status, "open"))) : Promise.resolve([]),
    bottlesByMember(q.start, q.end).then(rankSellers),
  ]);
  const dropIds = [...new Set(posts.map((p) => p.dropId).filter((d): d is string => Boolean(d)))];
  const drops = dropIds.length ? await db.select({ id: keyDrops.id, name: keyDrops.name, closesAt: keyDrops.closesAt }).from(keyDrops).where(inArray(keyDrops.id, dropIds)) : [];
  const memberIds = [
    ...new Set([...posts.map((p) => p.memberId), ...replyRows.map((r) => r.memberId), ...flagRows.map((f) => f.reporterId)].filter((v): v is string => Boolean(v))),
  ];
  const names = await handlesFor(memberIds);
  const rankOf = new Map(ranked.map((r) => [r.memberId, r.rank]));
  const reactions = new Map(reactionRows.map((r) => [r.postId, n(r.c)]));
  const mine = new Set(mineRows.map((r) => r.postId));
  const dropById = new Map(drops.map((d) => [d.id, d]));
  return posts.map((post) => ({
    post,
    author: post.memberId ? names.get(post.memberId)?.handle ?? "@member" : null,
    authorRank: post.memberId ? rankOf.get(post.memberId) ?? null : null,
    mine: Boolean(viewerId && post.memberId === viewerId),
    reactions: reactions.get(post.id) ?? 0,
    reacted: mine.has(post.id),
    replies: replyRows
      .filter((r) => r.postId === post.id)
      .map((r) => ({ id: r.id, body: r.body, author: r.memberId ? names.get(r.memberId)?.handle ?? "@member" : "Laurel Bath House", isLbh: !r.memberId, mine: Boolean(viewerId && r.memberId === viewerId), createdAt: r.createdAt })),
    drop: post.dropId ? dropById.get(post.dropId) ?? null : null,
    openFlags: flagRows.filter((f) => f.postId === post.id).map((f) => ({ reason: f.reason, reporter: f.reporterId ? names.get(f.reporterId)?.handle ?? null : null })),
  }));
}

/* ------------------------------------------------------------------ feeds */

/**
 * Creator thread: visible posts (plus the viewer's own held posts), oldest
 * first like a text chain. Returns the newest `limit` posts; `hasMore` says
 * there are earlier ones to load.
 */
export async function loungeFeed(viewer: KeyMember, topic?: string | null, limit: number = KEY_CONFIG.lounge.feedSize): Promise<{ pinned: FeedPost | null; posts: FeedPost[]; hasMore: boolean }> {
  await publishDuePosts();
  const take = Math.max(1, Math.min(KEY_CONFIG.lounge.feedMax, Math.floor(limit)));
  const visible = or(eq(keyLoungePosts.status, "visible"), and(eq(keyLoungePosts.status, "flagged"), eq(keyLoungePosts.memberId, viewer.id)));
  const conds = [visible, eq(keyLoungePosts.pinned, false)];
  if (isTopic(topic)) conds.push(eq(keyLoungePosts.topic, topic));
  const [rows, pinnedRows] = await Promise.all([
    db
      .select()
      .from(keyLoungePosts)
      .where(and(...conds))
      .orderBy(desc(sql`coalesce(${keyLoungePosts.publishedAt}, ${keyLoungePosts.createdAt})`), desc(keyLoungePosts.id))
      .limit(take + 1),
    db.select().from(keyLoungePosts).where(and(eq(keyLoungePosts.pinned, true), eq(keyLoungePosts.status, "visible"))).orderBy(desc(keyLoungePosts.publishedAt)).limit(1),
  ]);
  const hasMore = rows.length > take;
  const [posts, pinned] = await Promise.all([decorate(rows.slice(0, take).reverse(), viewer.id), decorate(pinnedRows, viewer.id)]);
  return { pinned: pinned[0] ?? null, posts, hasMore };
}

export type AdminFilter = "all" | "flagged" | "hidden" | string;

/** Admin feed: everything, newest first, with open flags. */
export async function adminLoungeFeed(filter: AdminFilter = "all"): Promise<{ pinned: FeedPost | null; posts: FeedPost[]; flaggedCount: number }> {
  await publishDuePosts();
  const conds = [ne(keyLoungePosts.status, "scheduled"), ne(keyLoungePosts.status, "removed")];
  if (filter === "flagged") conds.push(eq(keyLoungePosts.status, "flagged"));
  else if (filter === "hidden") conds.push(eq(keyLoungePosts.status, "hidden"));
  else if (isTopic(filter)) conds.push(eq(keyLoungePosts.topic, filter));
  const [rows, pinnedRows, [flagged]] = await Promise.all([
    db.select().from(keyLoungePosts).where(and(...conds, eq(keyLoungePosts.pinned, false))).orderBy(desc(sql`coalesce(${keyLoungePosts.publishedAt}, ${keyLoungePosts.createdAt})`)).limit(60),
    db.select().from(keyLoungePosts).where(and(eq(keyLoungePosts.pinned, true), eq(keyLoungePosts.status, "visible"))).limit(1),
    db.select({ c: sql<number>`count(*)` }).from(keyLoungePosts).where(eq(keyLoungePosts.status, "flagged")),
  ]);
  const [posts, pinned] = await Promise.all([decorate(rows, null, { admin: true }), decorate(pinnedRows, null, { admin: true })]);
  return { pinned: pinned[0] ?? null, posts, flaggedCount: n(flagged?.c) };
}

export async function pinnedPost(): Promise<LoungePost | null> {
  const [p] = await db.select().from(keyLoungePosts).where(and(eq(keyLoungePosts.pinned, true), eq(keyLoungePosts.status, "visible"))).limit(1);
  return p ?? null;
}

/* --------------------------------------------------------- unread / alerts */

/** Badge + Home card: new posts since the member last opened The Lounge, and the latest alert (e.g. a new Drop). */
export async function loungeUnread(member: KeyMember): Promise<{ count: number; alert: { body: string; dropName: string | null; closesAt: Date | null } | null; faces: string[] }> {
  await publishDuePosts();
  const since = member.loungeSeenAt ?? member.joinedAt;
  const [[row], [alert], recent] = await Promise.all([
    db
      .select({ c: sql<number>`count(*)` })
      .from(keyLoungePosts)
      .where(and(eq(keyLoungePosts.status, "visible"), gte(keyLoungePosts.publishedAt, since), or(sql`${keyLoungePosts.memberId} is null`, ne(keyLoungePosts.memberId, member.id)))),
    db
      .select({ body: keyLoungePosts.body, dropName: keyDrops.name, closesAt: keyDrops.closesAt })
      .from(keyLoungePosts)
      .leftJoin(keyDrops, eq(keyLoungePosts.dropId, keyDrops.id))
      .where(and(eq(keyLoungePosts.status, "visible"), eq(keyLoungePosts.isAlert, true), gte(keyLoungePosts.publishedAt, since)))
      .orderBy(desc(keyLoungePosts.publishedAt))
      .limit(1),
    db
      .select({ memberId: keyLoungePosts.memberId })
      .from(keyLoungePosts)
      .where(and(eq(keyLoungePosts.status, "visible"), eq(keyLoungePosts.kind, "member")))
      .orderBy(desc(keyLoungePosts.publishedAt))
      .limit(12),
  ]);
  const faceIds = [...new Set(recent.map((r) => r.memberId).filter((v): v is string => Boolean(v)))].slice(0, 3);
  const names = await handlesFor(faceIds);
  return { count: n(row?.c), alert: alert ?? null, faces: faceIds.map((id) => names.get(id)?.handle ?? "@member") };
}

export async function markLoungeSeen(memberId: string): Promise<void> {
  await db.update(keyMembers).set({ loungeSeenAt: new Date() }).where(eq(keyMembers.id, memberId));
}

/* ----------------------------------------------------------- member posts */

export async function createMemberPost(args: { member: KeyMember; body: string | null; topic: string | null; imageUrl: string | null; dropId: string | null }): Promise<{ ok: boolean; reason?: string; held?: boolean }> {
  const check = validateBody(args.body, KEY_CONFIG.lounge.maxPostChars, Boolean(args.imageUrl));
  if (!check.ok) return { ok: false, reason: check.reason };
  const flag = autoFlagReason(check.body);
  const now = new Date();
  const [post] = await db
    .insert(keyLoungePosts)
    .values({
      memberId: args.member.id,
      kind: "member",
      topic: isTopic(args.topic) ? args.topic : null,
      body: check.body,
      imageUrl: args.imageUrl,
      dropId: args.dropId,
      status: flag ? "flagged" : "visible",
      flagReason: flag,
      publishedAt: now,
    })
    .returning({ id: keyLoungePosts.id });
  if (flag) await db.insert(keyLoungeFlags).values({ postId: post.id, reporterId: null, reason: flag }).onConflictDoNothing();
  return { ok: true, held: Boolean(flag) };
}

async function visiblePost(postId: string): Promise<LoungePost | null> {
  if (!/^[0-9a-f-]{36}$/i.test(postId)) return null;
  const [p] = await db.select().from(keyLoungePosts).where(and(eq(keyLoungePosts.id, postId), eq(keyLoungePosts.status, "visible"))).limit(1);
  return p ?? null;
}

/** Replies are one level deep: a reply always hangs off a post, never off another reply. */
export async function createReply(args: { postId: string; member: KeyMember | null; body: string | null; by?: string }): Promise<{ ok: boolean; reason?: string }> {
  const check = validateBody(args.body, KEY_CONFIG.lounge.maxReplyChars);
  if (!check.ok) return { ok: false, reason: check.reason };
  const post = args.member ? await visiblePost(args.postId) : (await db.select().from(keyLoungePosts).where(eq(keyLoungePosts.id, args.postId)).limit(1))[0];
  if (!post) return { ok: false, reason: "That post is gone." };
  const flag = args.member ? autoFlagReason(check.body) : null;
  const [reply] = await db
    .insert(keyLoungeReplies)
    .values({ postId: post.id, memberId: args.member?.id ?? null, body: check.body, status: flag ? "flagged" : "visible", createdBy: args.by ?? null })
    .returning({ id: keyLoungeReplies.id });
  if (flag) await db.insert(keyLoungeFlags).values({ postId: post.id, replyId: reply.id, reporterId: null, reason: `Reply: ${flag}` });
  return { ok: true };
}

/** The key reaction (also the "Cheer" button on shoutouts): tap to add, tap again to take back. */
export async function toggleReaction(postId: string, memberId: string): Promise<void> {
  const post = await visiblePost(postId);
  if (!post) return;
  const added = await db.insert(keyLoungeReactions).values({ postId, memberId }).onConflictDoNothing().returning({ id: keyLoungeReactions.id });
  if (!added.length) await db.delete(keyLoungeReactions).where(and(eq(keyLoungeReactions.postId, postId), eq(keyLoungeReactions.memberId, memberId)));
}

/** Member report → the post is flagged and held back from the army until the admin decides. */
export async function reportPost(postId: string, member: KeyMember, reason: string | null): Promise<{ ok: boolean }> {
  const post = await visiblePost(postId);
  if (!post || post.kind !== "member" || post.memberId === member.id) return { ok: false };
  await db.insert(keyLoungeFlags).values({ postId, reporterId: member.id, reason: reason?.slice(0, 200) ?? "Reported by a member" }).onConflictDoNothing();
  await db.update(keyLoungePosts).set({ status: "flagged", flagReason: reason?.slice(0, 200) ?? "Reported by a member" }).where(and(eq(keyLoungePosts.id, postId), eq(keyLoungePosts.status, "visible")));
  return { ok: true };
}

/* ------------------------------------------------------------------ admin */

export async function pinPost(postId: string): Promise<void> {
  await db.update(keyLoungePosts).set({ pinned: false }).where(and(eq(keyLoungePosts.pinned, true), ne(keyLoungePosts.id, postId)));
  await db.update(keyLoungePosts).set({ pinned: true }).where(and(eq(keyLoungePosts.id, postId), eq(keyLoungePosts.status, "visible")));
}

export async function unpinPost(postId: string): Promise<void> {
  await db.update(keyLoungePosts).set({ pinned: false }).where(eq(keyLoungePosts.id, postId));
}

export async function setPostHidden(postId: string, hidden: boolean): Promise<void> {
  if (hidden) await db.update(keyLoungePosts).set({ status: "hidden", pinned: false }).where(and(eq(keyLoungePosts.id, postId), inArray(keyLoungePosts.status, ["visible", "flagged"])));
  else await db.update(keyLoungePosts).set({ status: "visible" }).where(and(eq(keyLoungePosts.id, postId), eq(keyLoungePosts.status, "hidden")));
}

/** Flagged review: Approve puts the post (back) in front of the army; Remove takes it down for good. */
export async function resolveFlagged(postId: string, decision: "approve" | "remove", by: string): Promise<void> {
  const now = new Date();
  if (decision === "approve") {
    await db.update(keyLoungePosts).set({ status: "visible", flagReason: null }).where(and(eq(keyLoungePosts.id, postId), eq(keyLoungePosts.status, "flagged")));
    await db.update(keyLoungeReplies).set({ status: "visible" }).where(and(eq(keyLoungeReplies.postId, postId), eq(keyLoungeReplies.status, "flagged")));
  } else {
    const flagged = await db.select({ replyId: keyLoungeFlags.replyId }).from(keyLoungeFlags).where(and(eq(keyLoungeFlags.postId, postId), eq(keyLoungeFlags.status, "open")));
    const replyIds = flagged.map((f) => f.replyId).filter((v): v is string => Boolean(v));
    if (replyIds.length) await db.update(keyLoungeReplies).set({ status: "removed" }).where(inArray(keyLoungeReplies.id, replyIds));
    // A flag on the post itself (no reply id) removes the post.
    if (flagged.some((f) => !f.replyId)) await db.update(keyLoungePosts).set({ status: "removed", pinned: false }).where(eq(keyLoungePosts.id, postId));
  }
  await db
    .update(keyLoungeFlags)
    .set({ status: decision === "approve" ? "approved" : "removed", resolvedBy: by, resolvedAt: now })
    .where(and(eq(keyLoungeFlags.postId, postId), eq(keyLoungeFlags.status, "open")));
}

/**
 * "Post to the army" as Laurel Bath House. Pin to top replaces the current
 * pinned post; Send as alert lights the badge / Home card for every member;
 * a future `scheduledFor` holds the post until the Inngest job publishes it.
 */
export async function createLbhPost(args: { body: string | null; pin: boolean; alert: boolean; dropId: string | null; scheduledFor: Date | null; by: string; topic?: string | null }): Promise<{ ok: boolean; reason?: string; scheduled?: boolean }> {
  const check = validateBody(args.body, 2_000);
  if (!check.ok) return { ok: false, reason: check.reason };
  const now = new Date();
  const scheduled = Boolean(args.scheduledFor && args.scheduledFor.getTime() > now.getTime());
  const [post] = await db
    .insert(keyLoungePosts)
    .values({
      memberId: null,
      kind: "lbh",
      topic: isTopic(args.topic) ? args.topic : null,
      body: check.body,
      dropId: args.dropId,
      isAlert: args.alert,
      status: scheduled ? "scheduled" : "visible",
      scheduledFor: scheduled ? args.scheduledFor : null,
      publishedAt: scheduled ? null : now,
      meta: { pinOnPublish: args.pin },
      createdBy: args.by,
    })
    .returning({ id: keyLoungePosts.id });
  if (args.pin && !scheduled) await pinPost(post.id);
  return { ok: true, scheduled };
}

export async function listScheduled(): Promise<LoungePost[]> {
  return db.select().from(keyLoungePosts).where(eq(keyLoungePosts.status, "scheduled")).orderBy(keyLoungePosts.scheduledFor).limit(30);
}

export async function cancelScheduled(postId: string): Promise<void> {
  await db.update(keyLoungePosts).set({ status: "removed" }).where(and(eq(keyLoungePosts.id, postId), eq(keyLoungePosts.status, "scheduled")));
}

export async function reschedule(postId: string, when: Date): Promise<void> {
  await db.update(keyLoungePosts).set({ scheduledFor: when }).where(and(eq(keyLoungePosts.id, postId), eq(keyLoungePosts.status, "scheduled")));
}

/**
 * Publish scheduled posts whose time has come. Run by the Inngest cron
 * (key-lounge-publish) and, as a safety net, whenever a feed is read. The
 * UPDATE … WHERE status = 'scheduled' guard makes double runs harmless.
 */
export async function publishDuePosts(now = new Date()): Promise<number> {
  const due = await db
    .update(keyLoungePosts)
    .set({ status: "visible", publishedAt: now })
    .where(and(eq(keyLoungePosts.status, "scheduled"), isNotNull(keyLoungePosts.scheduledFor), lte(keyLoungePosts.scheduledFor, now)))
    .returning({ id: keyLoungePosts.id, meta: keyLoungePosts.meta });
  for (const p of due) if ((p.meta as { pinOnPublish?: boolean } | null)?.pinOnPublish) await pinPost(p.id);
  return due.length;
}

export async function loungeStats(now = new Date()) {
  const dayStart = new Date(now.getTime() - 86_400_000);
  const weekStart = new Date(now.getTime() - 7 * 86_400_000);
  const count = async (from: Date, extra?: ReturnType<typeof eq>) => {
    const conds = [gte(keyLoungePosts.publishedAt, from), inArray(keyLoungePosts.status, ["visible", "flagged"])];
    if (extra) conds.push(extra);
    const [r] = await db.select({ c: sql<number>`count(*)` }).from(keyLoungePosts).where(and(...conds));
    return n(r?.c);
  };
  const active = async (from: Date) => {
    const [r] = await db.select({ c: sql<number>`count(*)` }).from(keyMembers).where(gte(keyMembers.loungeSeenAt, from));
    return n(r?.c);
  };
  const [postsToday, postsWeek, activeToday, activeWeek, [flagged], [photos]] = await Promise.all([
    count(dayStart),
    count(weekStart),
    active(dayStart),
    active(weekStart),
    db.select({ c: sql<number>`count(*)` }).from(keyLoungePosts).where(eq(keyLoungePosts.status, "flagged")),
    db.select({ c: sql<number>`count(*)` }).from(keyLoungePosts).where(and(gte(keyLoungePosts.publishedAt, weekStart), isNotNull(keyLoungePosts.imageUrl))),
  ]);
  return { postsToday, postsWeek, activeToday, activeWeek, flagged: n(flagged?.c), photosWeek: n(photos?.c) };
}

/* ----------------------------------------------------------- system posts */

/** One system post per event: the unique system_key makes retries a no-op. */
async function postSystem(v: { type: LoungeSystemType; key: string; body: string; meta?: Record<string, unknown>; topic?: string | null }): Promise<void> {
  await db
    .insert(keyLoungePosts)
    .values({ memberId: null, kind: "system", systemType: v.type, systemKey: v.key, topic: v.topic ?? null, body: v.body, meta: v.meta ?? {}, status: "visible", publishedAt: new Date() })
    .onConflictDoNothing();
}

/**
 * After a sale is credited: post army milestones it crossed and a shoutout if
 * the member moved up inside the top group (config: rankShoutoutTop) this quarter. Never throws — a
 * Lounge hiccup must not fail a sale.
 */
/** `now` is the sale's own time (its orderedAt): the rank shout-out is about the quarter the sale counts in. */
export async function announceSale(memberId: string, bottles: number, now = new Date()): Promise<void> {
  if (bottles <= 0) return;
  try {
    const after = await armyLifetimeBottles();
    for (const m of milestonesCrossed(after - bottles, after)) {
      await postSystem({ type: "milestone", key: systemKey.milestone(m), body: `Army hit ${m.toLocaleString("en-US")} bottles. Every bottle counts toward The Big Win.`, meta: { bottles: m } });
    }
    const q = quarterOf(now);
    const rows = await bottlesByMember(q.start, q.end);
    const afterRank = rankSellers(rows).find((r) => r.memberId === memberId)?.rank ?? null;
    const beforeRank = rankSellers(rows.map((r) => (r.memberId === memberId ? { ...r, bottles: r.bottles - bottles } : r))).find((r) => r.memberId === memberId)?.rank ?? null;
    const shout = rankShoutout(beforeRank, afterRank);
    if (shout !== null) {
      const [m] = await db.select({ tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity }).from(keyMembers).where(eq(keyMembers.id, memberId)).limit(1);
      const handle = m ? handleOf(m) : "@member";
      await postSystem({
        type: "rank_change",
        key: systemKey.rank(memberId, shout, q.label),
        topic: "Shoutouts",
        body: `${handle} just moved up to No. ${shout}. The top ${KEY_CONFIG.quarterlyBonus.topN} sellers split the pot.`,
        meta: { rank: shout, memberId, handle },
      });
    }
  } catch (e) {
    console.error("[key] announceSale failed", e);
  }
}

/** A new Drop automatically becomes the pinned Lounge post and lights the alert badge. */
export async function announceDrop(drop: KeyDrop): Promise<void> {
  const closes = drop.closesAt ? ` Closes ${keyDay(drop.closesAt)}.` : "";
  const inserted = await db
    .insert(keyLoungePosts)
    .values({
      memberId: null,
      kind: "lbh",
      systemType: "drop",
      systemKey: systemKey.drop(drop.id),
      body: `${drop.name.toUpperCase()} Drop is live. Hooks and brief inside.${closes}`,
      dropId: drop.id,
      isAlert: true,
      status: "visible",
      publishedAt: new Date(),
      meta: { title: `${drop.name.toUpperCase()} Drop is live.` },
    })
    .onConflictDoNothing()
    .returning({ id: keyLoungePosts.id });
  if (inserted[0]) await pinPost(inserted[0].id);
}

/** The pot's results go out as a scheduled LBH post on the pay date (names only — no dollar amounts). */
export async function scheduleBonusResults(period: string, handles: string[], paysOn: Date, by: string): Promise<void> {
  const now = new Date();
  const due = paysOn.getTime() <= now.getTime();
  await db
    .insert(keyLoungePosts)
    .values({
      memberId: null,
      kind: "lbh",
      systemType: "bonus",
      systemKey: systemKey.bonus(period),
      topic: "Shoutouts",
      body: `The pot for ${period.replace("-", " ")} is closed. The ${handles.length === 1 ? "seller who takes it" : `${handles.length} sellers who split it`}: ${handles.join(", ")}. New quarter, new pot.`,
      isAlert: true,
      status: due ? "visible" : "scheduled",
      scheduledFor: due ? null : paysOn,
      publishedAt: due ? now : null,
      meta: { title: "The pot results" },
      createdBy: by,
    })
    .onConflictDoNothing();
}
