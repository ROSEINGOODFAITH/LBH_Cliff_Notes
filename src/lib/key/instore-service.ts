/**
 * The Key — in-store video bonus (server only). Rules live in instore.ts.
 *
 * Flow: a creator marks a post "Filmed inside Ulta" and picks the store →
 * the request waits in the Back Room (Posts) → David approves or declines by
 * hand. Approving writes ONE bonus row per video to the ledger; it is paid through the
 * normal payout batch, which David still signs off. Nothing pays from here.
 * Up to KEY_CONFIG.inStoreVideo.maxPerCreator (5) paid videos per creator,
 * counting approved and waiting ones; declined ones free their spot.
 *
 * Neon HTTP has no interactive transactions, so every race-sensitive step is
 * one guarded statement:
 *  - a request takes the lowest free spot (1..max) with an INSERT … ON CONFLICT
 *    DO NOTHING against the partial unique index (member, spot) over waiting-or-
 *    approved rows, so two taps can't take the same spot or go past the limit;
 *    a lost race retries with the next spot (migration 0026);
 *  - a decision is an UPDATE … WHERE status = 'requested' RETURNING, so two
 *    presses decide it once;
 *  - the bonus row is an INSERT … ON CONFLICT DO NOTHING on the ledger's
 *    unique (source, external_id = video id): each video is credited once.
 *    Rows from before Dec 28 2026 are keyed by member id; they stay valid and
 *    belong to the creator's first approved video (see inStoreBonusFor).
 */
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyAttributedOrders, keyInstoreVideos, keyMembers, keyPosts } from "@/db/schema";
import { AD_RIGHTS_SOURCE } from "./ad-rights";
import { KEY_CONFIG } from "./config";
import { IN_STORE_REFUSAL, IN_STORE_SOURCE, firstApprovedByMember, inStoreAdTerms, inStoreBonusFor, inStoreBonusLabel, inStoreBonusLedgerRow, inStoreFreeSlot, inStoreOffer, inStoreUsed, isLiveInStore, judgeInStoreRequest, type InStoreRefusal } from "./instore";
import { isMemberVideoPath } from "./instore-upload";
import { envSet, keyMockMode } from "./adapters/mode";
import { isPending } from "./money";
import { memberRates, rateLabel } from "./rates";
import { ultaDoorLabel } from "./ulta-doors";
import { getOrCreateDraftPost, handleOf, n, savePostUrl, type KeyMember } from "./service";
import { fullLink, normalizePostUrl, validatePostUrl } from "./vanity";

export type KeyInstoreVideo = typeof keyInstoreVideos.$inferSelect;

/* ------------------------------------------------------------- the creator */

/** The creator's link rate as they read it ("15%"): what they earn on sales from an ad built with their video. */
export function memberLinkRateLabel(member: Parameters<typeof memberRates>[0]): string {
  return rateLabel(memberRates(member).link);
}

/**
 * The uploaded file is really there, is a video, and is not too big (real blob store only;
 * in mock mode the path check alone decides). Never throws.
 */
async function storedVideoOk(pathname: string): Promise<boolean> {
  if (keyMockMode() || !envSet("BLOB_READ_WRITE_TOKEN")) return true;
  try {
    const { head } = await import("@vercel/blob");
    const h = await head(pathname);
    return (h.contentType ?? "").startsWith("video/") && h.size > 0 && h.size <= KEY_CONFIG.inStoreVideo.upload.maxBytes;
  } catch {
    return false;
  }
}

export interface InStoreRequestInput {
  postId: string | null;
  storeNum: string | null;
  /** The uploaded file's blob path (from the phone). Checked: it must be under key-instore/<this member>/. */
  videoPath?: string | null;
  /** The ad terms box was ticked. Required on the server while the week's offer covers ads. */
  acceptedTerms?: boolean;
  now?: Date;
}

/**
 * Creator: send a video in for the in-store video bonus: their post link and/or the uploaded
 * file. Refused with a plain message when their approved + waiting videos already reach the
 * limit (5), when the same video is already waiting or approved, when
 * there is neither a submitted link nor a file, when the store is not on the door list, or,
 * during the week, when the ad terms box was not ticked. A week request saves the exact
 * terms, their version, when they were accepted, the creator's own link (ads point there,
 * so they earn on sales) and the faster payout.
 */
export async function requestInStoreVideo(member: KeyMember, input: InStoreRequestInput): Promise<{ ok: boolean; message: string; reason?: InStoreRefusal; store?: string; storeNum?: string }> {
  const refuse = (reason: InStoreRefusal) => ({ ok: false, message: IN_STORE_REFUSAL[reason], reason });
  const now = input.now ?? new Date();
  const { postId, storeNum } = input;
  const [post] = postId && /^[0-9a-f-]{36}$/i.test(postId) ? await db.select().from(keyPosts).where(and(eq(keyPosts.id, postId), eq(keyPosts.memberId, member.id))).limit(1) : [];
  const videoPath = isMemberVideoPath(input.videoPath, member.id) ? input.videoPath : null;
  if (input.videoPath && !videoPath) return { ok: false, message: "That upload didn't work. Pick the video again." };
  if (videoPath && !(await storedVideoOk(videoPath))) return { ok: false, message: "Your video didn't finish uploading. Pick it again." };
  const existing = await db.select({ status: keyInstoreVideos.status, slot: keyInstoreVideos.slot, postId: keyInstoreVideos.postId, videoPath: keyInstoreVideos.videoPath }).from(keyInstoreVideos).where(eq(keyInstoreVideos.memberId, member.id));
  const offer = inStoreOffer(now);
  const verdict = judgeInStoreRequest({ existing, postHasLink: Boolean(post && (post.tiktokLocked || post.igLocked)), hasVideoFile: Boolean(videoPath), storeNum, needsTerms: offer.coversAds, acceptedTerms: input.acceptedTerms === true });
  if (!verdict.ok) return refuse(verdict.reason);
  // The same video twice: the same file, or the same post with no file.
  const live = existing.filter((e) => isLiveInStore(e.status));
  if (videoPath ? live.some((e) => e.videoPath === videoPath) : live.some((e) => !e.videoPath && post && e.postId === post.id)) return refuse("already_waiting");
  const week = offer.coversAds
    ? {
        adTerms: inStoreAdTerms(memberLinkRateLabel(member), offer).join("\n"),
        adTermsVersion: KEY_CONFIG.inStoreVideo.week.termsVersion,
        adTermsAcceptedAt: now,
        adLink: member.vanity ? fullLink(member.vanity) : null,
        payDaysAfterApproval: offer.payDaysAfterApproval,
      }
    : {};
  // Take the lowest free spot. Losing a race (a second tap took it) re-reads and tries the next one;
  // the unique (member, spot) index means nobody goes past the limit, whatever the timing.
  let rows = existing;
  for (let attempt = 0; attempt < KEY_CONFIG.inStoreVideo.maxPerCreator + 1; attempt++) {
    const slot = inStoreFreeSlot(rows);
    if (slot == null) return refuse("limit_reached");
    const inserted = await db
      .insert(keyInstoreVideos)
      .values({ memberId: member.id, postId: post?.id ?? null, storeNum: verdict.door.num, store: ultaDoorLabel(verdict.door), bonusCents: offer.bonusCents, videoPath, slot, ...week })
      .onConflictDoNothing()
      .returning({ id: keyInstoreVideos.id });
    if (inserted.length) return { ok: true, message: "Sent for approval. Paid only once Laurel Bath House approves it.", store: ultaDoorLabel(verdict.door), storeNum: verdict.door.num };
    rows = await db.select({ status: keyInstoreVideos.status, slot: keyInstoreVideos.slot, postId: keyInstoreVideos.postId, videoPath: keyInstoreVideos.videoPath }).from(keyInstoreVideos).where(eq(keyInstoreVideos.memberId, member.id));
    // The same file went in on the other tap: that one counts.
    if (videoPath && rows.some((e) => isLiveInStore(e.status) && e.videoPath === videoPath)) return refuse("already_waiting");
  }
  return refuse("already_waiting");
}

/**
 * The endcap page's "I posted it, paste the link" (instead of, or with, the file): the link is saved
 * on one of the creator's own posts through the normal post-link path (savePostUrl), and that post
 * is what the in-store request then points at. Which post: the one they are on when it has no
 * submitted link yet, or already has this very link; otherwise their open draft (a new post is
 * made if there is none), so a second in-store video never overwrites an earlier post's link.
 */
export async function attachInStorePostLink(member: KeyMember, postId: string | null, rawUrl: string): Promise<{ ok: true; postId: string; url: string } | { ok: false; message: string }> {
  const raw = rawUrl.trim().slice(0, 500);
  const platform = validatePostUrl("tiktok", raw) ? "tiktok" : validatePostUrl("instagram", raw) ? "instagram" : null;
  if (!platform) return { ok: false, message: "That doesn't look like a TikTok or Instagram post link." };
  const url = normalizePostUrl(raw);
  const [given] = postId && /^[0-9a-f-]{36}$/i.test(postId) ? await db.select().from(keyPosts).where(and(eq(keyPosts.id, postId), eq(keyPosts.memberId, member.id))).limit(1) : [];
  const same = (p: typeof given) => Boolean(p && ((p.tiktokLocked && p.tiktokUrl === url) || (p.igLocked && p.igUrl === url)));
  const free = (p: typeof given) => Boolean(p && !p.tiktokLocked && !p.igLocked);
  if (same(given)) return { ok: true, postId: given.id, url };
  const post = free(given) ? given : await getOrCreateDraftPost(member);
  const saved = await savePostUrl(member.id, post.id, platform, url, true);
  return saved ? { ok: true, postId: saved.id, url } : { ok: false, message: "We couldn't save that link. Try again." };
}

export interface MemberInStore {
  /** The latest waiting request, else the latest approved one, if any. */
  live: KeyInstoreVideo | null;
  /** The most recent declined request, when it is newer than every live one. */
  lastDeclined: KeyInstoreVideo | null;
  /** Where the money for `live` stands once approved. */
  money: "pending" | "ready" | "paid" | null;
  /** Post number the live request belongs to. */
  postNumber: number | null;
  /** Approved videos, waiting videos, and the two together (the spots used, out of `max`). */
  approved: number;
  waiting: number;
  used: number;
  max: number;
  /** They can still send one in (used < max). */
  canSend: boolean;
}

/** What the Submit screen shows this creator about their in-store video. */
export async function memberInStore(memberId: string, now = new Date()): Promise<MemberInStore> {
  const rows = await db
    .select({ v: keyInstoreVideos, postNumber: keyPosts.postNumber })
    .from(keyInstoreVideos)
    .leftJoin(keyPosts, eq(keyInstoreVideos.postId, keyPosts.id))
    .where(eq(keyInstoreVideos.memberId, memberId))
    .orderBy(desc(keyInstoreVideos.createdAt));
  const liveRow = rows.find((r) => r.v.status === "requested") ?? rows.find((r) => r.v.status === "approved") ?? null;
  // The latest decline, while they haven't sent anything in since it was decided.
  const lastSent = Math.max(0, ...rows.filter((r) => isLiveInStore(r.v.status)).map((r) => r.v.createdAt.getTime()));
  const declined = rows.filter((r) => r.v.status === "declined").sort((a, z) => (z.v.reviewedAt ?? z.v.createdAt).getTime() - (a.v.reviewedAt ?? a.v.createdAt).getTime())[0]?.v ?? null;
  const lastDeclined = declined && (declined.reviewedAt ?? declined.createdAt).getTime() > lastSent ? declined : null;
  let money: MemberInStore["money"] = null;
  if (liveRow?.v.status === "approved") {
    const bonuses = await db
      .select({ externalId: keyAttributedOrders.externalId, payoutId: keyAttributedOrders.payoutId, orderedAt: keyAttributedOrders.orderedAt })
      .from(keyAttributedOrders)
      .where(and(eq(keyAttributedOrders.source, IN_STORE_SOURCE), inArray(keyAttributedOrders.externalId, [liveRow.v.id, memberId])));
    const bonus = inStoreBonusFor(liveRow.v, firstApprovedByMember(rows.map((r) => r.v)).get(memberId), bonuses);
    money = !bonus ? "pending" : bonus.payoutId ? "paid" : isPending(bonus.orderedAt, now) ? "pending" : "ready";
  }
  const vids = rows.map((r) => r.v);
  const approved = vids.filter((v) => v.status === "approved").length;
  const waiting = vids.filter((v) => v.status === "requested").length;
  const used = inStoreUsed(vids);
  const max = KEY_CONFIG.inStoreVideo.maxPerCreator;
  return { live: liveRow?.v ?? null, lastDeclined, money, postNumber: liveRow?.postNumber ?? null, approved, waiting, used, max, canSend: used < max };
}

/* --------------------------------------------------------------- the admin */

/**
 * Admin decision on a waiting in-store video.
 *  - Approve → the request is marked approved and ONE bonus row (keyed by this
 *    video's id) is added to the creator's earnings. It then goes out with the
 *    normal payout batch.
 *  - Decline → the reason is recorded (the creator sees it) and nothing is
 *    added. A reason is required.
 * Pressing twice decides once. Approving an already-approved request only
 * makes sure its bonus row exists (the insert is idempotent).
 * The creator's "your video is approved" email is sent by reviewInStoreVideoAndEmail
 * (instore-approved-email-service.ts), which is what the Back Room calls.
 */
export async function reviewInStoreVideo(id: string, approve: boolean, by: string, reason: string | null, now = new Date()): Promise<{ ok: boolean; message: string; approvedNow?: boolean }> {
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
  // A video approved before Dec 28 2026 is paid by a row keyed by the member id: never add a second one for it.
  if (!fresh) {
    const mine = await db.select().from(keyInstoreVideos).where(and(eq(keyInstoreVideos.memberId, row.memberId), eq(keyInstoreVideos.status, "approved")));
    const legacy = await db
      .select({ externalId: keyAttributedOrders.externalId })
      .from(keyAttributedOrders)
      .where(and(eq(keyAttributedOrders.source, IN_STORE_SOURCE), inArray(keyAttributedOrders.externalId, [row.id, row.memberId])));
    if (inStoreBonusFor(row, firstApprovedByMember(mine).get(row.memberId), legacy)) return { ok: true, message: `Already approved. The ${inStoreBonusLabel(row.bonusCents)} is in their earnings.` };
  }
  const inserted = await db
    .insert(keyAttributedOrders)
    .values(inStoreBonusLedgerRow({ videoId: row.id, memberId: row.memberId, postId: row.postId, bonusCents: row.bonusCents, requestedAt: row.createdAt, reviewedBy: row.reviewedBy ?? by, reviewedAt: row.reviewedAt ?? now, payDaysAfterApproval: row.payDaysAfterApproval }))
    .onConflictDoNothing()
    .returning({ id: keyAttributedOrders.id });
  const label = inStoreBonusLabel(row.bonusCents);
  const when = row.payDaysAfterApproval != null ? `It is ready for a payout batch in ${row.payDaysAfterApproval} day${row.payDaysAfterApproval === 1 ? "" : "s"} (endcap week terms).` : "It goes out with the next payout batch you sign off.";
  // `approvedNow` is true for exactly one call per video (the UPDATE above that flipped it to approved):
  // the "your video is approved" email hangs on it, so a second press or "Add the bonus line" never sends again.
  if (inserted.length) return { ok: true, approvedNow: fresh, message: `Approved. ${label} added to their earnings. ${when}` };
  return { ok: !fresh, approvedNow: fresh, message: fresh ? `Approved, but this video's ${label} was already in their earnings. Nothing more was added.` : `Already approved. The ${label} is in their earnings.` };
}

/** Back Room: in-store videos, waiting first, then the latest decided. */
export async function listInStoreVideos(now = new Date()) {
  const rows = await db
    .select({ v: keyInstoreVideos, tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo, payoutMethod: keyMembers.payoutMethod, payoutHandle: keyMembers.payoutHandle, verified: keyMembers.verified, postNumber: keyPosts.postNumber, tiktokUrl: keyPosts.tiktokUrl, igUrl: keyPosts.igUrl })
    .from(keyInstoreVideos)
    .innerJoin(keyMembers, eq(keyInstoreVideos.memberId, keyMembers.id))
    .leftJoin(keyPosts, eq(keyInstoreVideos.postId, keyPosts.id))
    .orderBy(sql`case when ${keyInstoreVideos.status} = 'requested' then 0 else 1 end`, desc(keyInstoreVideos.createdAt))
    .limit(100);
  // Every video of the creators on this page (not just the 100 shown): which approved one is each creator's
  // first (it owns any older member-keyed bonus row), and how many spots each creator has used.
  const memberIds = [...new Set(rows.map((r) => r.v.memberId))];
  const all = memberIds.length ? await db.select({ id: keyInstoreVideos.id, memberId: keyInstoreVideos.memberId, status: keyInstoreVideos.status, reviewedAt: keyInstoreVideos.reviewedAt, createdAt: keyInstoreVideos.createdAt }).from(keyInstoreVideos).where(inArray(keyInstoreVideos.memberId, memberIds)) : [];
  const first = firstApprovedByMember(all);
  const keys = [...new Set([...rows.filter((r) => r.v.status === "approved").flatMap((r) => [r.v.id, r.v.memberId])])];
  const bonus = keys.length
    ? await db
        .select({ externalId: keyAttributedOrders.externalId, memberId: keyAttributedOrders.memberId, payoutId: keyAttributedOrders.payoutId, orderedAt: keyAttributedOrders.orderedAt, cents: keyAttributedOrders.commissionCents })
        .from(keyAttributedOrders)
        .where(and(eq(keyAttributedOrders.source, IN_STORE_SOURCE), inArray(keyAttributedOrders.externalId, keys)))
    : [];
  return rows.map((r) => {
    const b = r.v.status === "approved" ? inStoreBonusFor(r.v, first.get(r.v.memberId), bonus) : undefined;
    const money: "missing" | "pending" | "ready" | "paid" | null = r.v.status !== "approved" ? null : !b ? "missing" : b.payoutId ? "paid" : isPending(b.orderedAt, now) ? "pending" : "ready";
    const theirs = all.filter((x) => x.memberId === r.v.memberId);
    /** Which of their spots this is ("video 3 of 5"): live videos in the order they were sent. */
    const liveOrder = theirs.filter((x) => isLiveInStore(x.status)).sort((a, z) => a.createdAt.getTime() - z.createdAt.getTime());
    const videoNo = isLiveInStore(r.v.status) ? liveOrder.findIndex((x) => x.id === r.v.id) + 1 : null;
    return { v: r.v, handle: handleOf(r), memberNo: r.memberNo, payout: { payoutMethod: r.payoutMethod, payoutHandle: r.payoutHandle, verified: r.verified }, postNumber: r.postNumber, tiktokUrl: r.tiktokUrl, igUrl: r.igUrl, money, payableOn: b && !b.payoutId ? new Date(b.orderedAt.getTime() + KEY_CONFIG.pendingHoldDays * 86_400_000) : null, videoNo, used: inStoreUsed(theirs), approvedCount: theirs.filter((x) => x.status === "approved").length };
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
