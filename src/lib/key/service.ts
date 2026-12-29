/**
 * The Key — core DB-backed service (server only): members, invites, waitlist,
 * codes + links, posts, drops, the ship list (scents + VIP boxes), and the read models every screen
 * uses. All rules/math live in the pure modules (money / bonus / bigwin /
 * leak / invites / receipts / lounge) so they stay unit tested.
 *
 * Sales live in sales-service.ts, the bonus + payouts in payout-service.ts,
 * The Lounge in lounge-service.ts.
 *
 * Neon HTTP has no interactive transactions, so every race-sensitive step is a
 * single guarded statement (UPDATE … WHERE … RETURNING / ON CONFLICT DO NOTHING).
 */
import { and, desc, eq, gt, gte, inArray, isNotNull, isNull, like, lt, ne, notInArray, or, sql } from "drizzle-orm";
import { after } from "next/server";
import { db } from "@/db";
import { keyAttributedOrders, keyDrops, keyGiftBoxRequests, keyInstoreVideos, keyInvites, keyLinks, keyMembers, keyMonthScents, keyPayouts, keyPosts, keyWaitlist } from "@/db/schema";
import { KEY_CONFIG } from "./config";
import { storeCreditValue, summarizeEarnings } from "./money";
import { isLegacyCreditBonus } from "./invite-bonus";
import { bottlesToTopN, quarterOf, rankSellers, risingMembers, type RankedSeller } from "./bonus";
import { generateInviteToken, inviteExpiry, inviteValidity, keysAfterGrant, needsRequest } from "./invites";
import { applicationPrefill, approveWaitlistEntry, isUuid, memberSeedFromApplication, type ApplicationPrefill, type ApprovalResult, type ApprovalStore } from "./approval";
import { codeExpiry, rotatedCode } from "./leak";
import { codeFor, slugFor, validateVanity, vanityCandidates } from "./vanity";
import { isWordTakenOnStorefront, STOREFRONT_TAKEN_MESSAGE } from "./storefront-words";
import { adChecker, adFlagFrom, clerkInvite, isOrderName, keyEmail, keyShopify, type AdCheck, type ClerkInviteAdapter, type DraftChange, type GiftBoxInput, type KeyEmailAdapter, type ShipTo } from "./adapters";
import { addressComplete, changeScentWith, claimVipBoxWith, monthScentRows, monthScentsFrom, pathState, requestScentWith, scentOffered, type BoxClaimResult, type MonthScent, type PathState, type ScentChangeResult, type ScentChangeStore, type ScentOfferMember, type ScentRequestResult, type ShipKind, type ShipStore } from "./path";
import { shopifyCodeForNewLink, wordCollidesWithCode, type CarriedCode } from "./prebuilt";
import { applyPrebuildToMember, prebuiltEmailArgs, wordSetAside } from "./prebuilt-store";

export type KeyMember = typeof keyMembers.$inferSelect;
export type KeyInvite = typeof keyInvites.$inferSelect;
export type KeyPost = typeof keyPosts.$inferSelect;
export type KeyDrop = typeof keyDrops.$inferSelect;
export type KeyLink = typeof keyLinks.$inferSelect;
export type KeyGiftBox = typeof keyGiftBoxRequests.$inferSelect;

export const n = (v: unknown) => Number(v ?? 0);

/** Only credited rows count — held and rejected sales count nowhere. */
export const CREDITED = eq(keyAttributedOrders.status, "credited");

export function handleOf(m: { tiktokHandle?: string | null; igHandle?: string | null; vanity?: string | null; memberNo?: number | null }): string {
  return `@${m.tiktokHandle ?? m.igHandle ?? m.vanity ?? (m.memberNo ? `member${m.memberNo}` : "member")}`;
}

export function memberNoLabel(no: number): string {
  return String(no).padStart(4, "0");
}

/* ================================================================ members */

export async function getMemberByClerkId(clerkUserId: string): Promise<KeyMember | null> {
  const [m] = await db.select().from(keyMembers).where(eq(keyMembers.clerkUserId, clerkUserId)).limit(1);
  return m ?? null;
}

/** Clerk relink (src/lib/key/relink.ts): up to two members with this email, case-insensitive. */
export async function findMembersByEmailForRelink(email: string): Promise<Array<{ id: string; clerkUserId: string | null }>> {
  return db
    .select({ id: keyMembers.id, clerkUserId: keyMembers.clerkUserId })
    .from(keyMembers)
    .where(sql`lower(trim(${keyMembers.email})) = ${email.trim().toLowerCase()}`)
    .limit(2);
}

/** Clerk relink: the single guarded swap. Moves the row only if its Clerk id is still the one we checked. */
export async function swapMemberClerkId(memberId: string, oldClerkUserId: string | null, newClerkUserId: string): Promise<boolean> {
  const moved = await db
    .update(keyMembers)
    .set({ clerkUserId: newClerkUserId })
    .where(and(eq(keyMembers.id, memberId), sql`${keyMembers.clerkUserId} is not distinct from ${oldClerkUserId}::text`))
    .returning({ id: keyMembers.id });
  return moved.length === 1;
}

export async function getMemberByVanity(word: string): Promise<KeyMember | null> {
  const [m] = await db.select().from(keyMembers).where(eq(keyMembers.vanity, word.toLowerCase())).limit(1);
  return m ?? null;
}

/**
 * Whose page is this word? Their word now, else a word they had before the team changed it (their
 * link rows keep it). wordTaken never gives an earlier word to anyone else, so it can only be theirs.
 */
export async function getMemberByWord(word: string): Promise<KeyMember | null> {
  const now = await getMemberByVanity(word);
  if (now) return now;
  const [l] = await db.select({ memberId: keyLinks.memberId }).from(keyLinks).where(and(eq(keyLinks.slug, word.toLowerCase()), isNull(keyLinks.postNumber))).orderBy(desc(keyLinks.createdAt)).limit(1);
  return l ? getMemberById(l.memberId) : null;
}

export async function getMemberById(id: string): Promise<KeyMember | null> {
  const [m] = await db.select().from(keyMembers).where(eq(keyMembers.id, id)).limit(1);
  return m ?? null;
}

export async function activeMemberCount(): Promise<number> {
  const [row] = await db.select({ c: sql<number>`count(*)` }).from(keyMembers).where(eq(keyMembers.status, "active"));
  return n(row?.c);
}

export async function getInviteByToken(token: string): Promise<(KeyInvite & { inviterName: string | null; inviterHandle: string | null; inviterNo: number | null }) | null> {
  const [row] = await db
    .select({ invite: keyInvites, inviterName: keyMembers.name, tt: keyMembers.tiktokHandle, ig: keyMembers.igHandle, vanity: keyMembers.vanity, no: keyMembers.memberNo })
    .from(keyInvites)
    .leftJoin(keyMembers, eq(keyInvites.inviterId, keyMembers.id))
    .where(eq(keyInvites.token, token))
    .limit(1);
  if (!row) return null;
  return { ...row.invite, inviterName: row.inviterName, inviterHandle: row.no ? handleOf({ tiktokHandle: row.tt, igHandle: row.ig, vanity: row.vanity }) : null, inviterNo: row.no };
}

export async function nextMemberNo(): Promise<number> {
  const [{ next }] = await db.select({ next: sql<number>`coalesce(max(${keyMembers.memberNo}), 0) + 1` }).from(keyMembers);
  return n(next);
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
  // A member's Key no longer opens an account (David, Dec 9 2026): it makes a request for David to approve.
  if (needsRequest(invite)) return { ok: false, reason: "request" };

  const [claimed] = await db
    .update(keyInvites)
    .set({ status: "used", usedAt: new Date() })
    .where(and(eq(keyInvites.id, invite.id), eq(keyInvites.status, "open"), gte(keyInvites.expiresAt, new Date())))
    .returning();
  if (!claimed) return { ok: false, reason: "used" };

  // A waitlist approval already gave us the handle: save it and start them on "Pick your scent".
  const seed = memberSeedFromApplication(await applicationForInvite({ inviteId: invite.id }).catch(() => null));
  // Skipped all three proofs on the apply page: a TRIAL member (not on the VIP List until their first sale).
  const trial = await trialSeedForInvite(invite.waitlistId).catch(() => null);
  // Came in on a member's Key (a request, then approved or sent the trial): that member is their inviter,
  // so the invite bonus is credited exactly as when a Key opened the account directly.
  const viaKey = await memberKeyForWaitlist(invite.waitlistId).catch(() => null);
  const [member] = await db
    .insert(keyMembers)
    .values({
      clerkUserId: args.clerkUserId,
      email: args.email,
      name: args.name,
      memberNo: await nextMemberNo(),
      invitedById: invite.inviterId ?? viaKey?.inviterId ?? null,
      inviteId: invite.id,
      keysAvailable: KEY_CONFIG.invites.keysPerMember,
      verified: { email: Boolean(args.email) },
      ...(seed ?? {}),
      ...(trial ?? {}),
    })
    .returning();
  await db.update(keyInvites).set({ usedById: member.id }).where(eq(keyInvites.id, invite.id));
  // The member's Key that made the request now shows who joined with it (Share Key).
  if (viaKey) await db.update(keyInvites).set({ usedById: member.id }).where(and(eq(keyInvites.id, viaKey.id), isNull(keyInvites.usedById)));
  // A pre-built account ("Add a creator"): tie it to this member and give them the rates that were set for them.
  const preset = await applyPrebuildToMember(invite.id, member.id).catch(() => null);
  return { ok: true, member: preset ? { ...member, ...preset } : member };
}

/** The member's Key a waitlist row was requested with (see invite-request-service.ts), if any. */
async function memberKeyForWaitlist(waitlistId: string | null | undefined): Promise<{ id: string; inviterId: string } | null> {
  if (!isUuid(waitlistId)) return null;
  const [k] = await db
    .select({ id: keyInvites.id, inviterId: keyInvites.inviterId })
    .from(keyInvites)
    .where(and(eq(keyInvites.waitlistId, waitlistId), isNotNull(keyInvites.inviterId)))
    .orderBy(keyInvites.createdAt)
    .limit(1);
  return k?.inviterId ? { id: k.id, inviterId: k.inviterId } : null;
}

/** The trial fields for a member who joins through a trial link (null for everyone else). */
async function trialSeedForInvite(waitlistId: string | null | undefined): Promise<{ vip: false; trialStartedAt: Date; trialCode: string | null; keysAvailable: number } | null> {
  if (!isUuid(waitlistId)) return null;
  const [w] = await db.select({ status: keyWaitlist.status, trialCode: keyWaitlist.trialCode }).from(keyWaitlist).where(eq(keyWaitlist.id, waitlistId)).limit(1);
  // No Keys to hand out until the first sale (a Key skips the door's filter); they get the usual Keys on the VIP List.
  return w?.status === "trial" ? { vip: false, trialStartedAt: new Date(), trialCode: w.trialCode, keysAvailable: 0 } : null;
}

export async function updateMember(id: string, patch: Partial<typeof keyMembers.$inferInsert>): Promise<void> {
  await db.update(keyMembers).set(patch).where(eq(keyMembers.id, id));
}

/* ========================================================== codes + links */

/** The live row for a slug (a rotated slug has older, disabled rows too). */
export async function activeLinkForSlug(slug: string): Promise<KeyLink | null> {
  const [l] = await db
    .select()
    .from(keyLinks)
    .where(and(eq(keyLinks.slug, slug.toLowerCase()), isNull(keyLinks.disabledAt)))
    .orderBy(desc(keyLinks.createdAt))
    .limit(1);
  return l ?? null;
}

/** For the storefront: which code should /word or /word/n apply right now? */
export async function resolveSlug(slug: string, now = new Date()): Promise<{ slug: string; code: string; active: boolean; expiresAt: Date | null } | null> {
  const link = await activeLinkForSlug(slug);
  if (!link) return null;
  const active = !link.expiresAt || link.expiresAt.getTime() > now.getTime();
  return { slug: link.slug, code: link.code, active, expiresAt: link.expiresAt };
}

/**
 * Create a link row + its Shopify discount code (10% off; per-post codes end
 * after 30 days). The Shopify call goes through the adapter — a mock by
 * default — and a failure never blocks the creator: the row is kept and the
 * admin code list shows it as "not in Shopify yet".
 */
export async function issueLink(v: { memberId: string; slug: string; code: string; postNumber: number | null; rotatedFromId?: string | null; expiresAt?: Date | null; carried?: CarriedCode | null }): Promise<KeyLink | null> {
  const now = new Date();
  const expiresAt = v.expiresAt !== undefined ? v.expiresAt : codeExpiry(now, v.postNumber);
  // A carried-over code (one the creator already used before The Key) is only recorded here. It already exists in Shopify.
  const carried = v.carried ? { carriedFrom: v.carried.from, carriedDiscountId: v.carried.discountId, carriedPercentBps: v.carried.percentBps } : {};
  const [link] = await db
    .insert(keyLinks)
    .values({ memberId: v.memberId, slug: v.slug, code: v.code, postNumber: v.postNumber, rotatedFromId: v.rotatedFromId ?? null, expiresAt, ...carried })
    .onConflictDoNothing()
    .returning();
  if (!link) return null;
  const ref = await shopifyCodeForNewLink(link, keyShopify(), now); // never called for a carried-over code
  if (ref) {
    await db.update(keyLinks).set({ shopifyDiscountId: ref }).where(eq(keyLinks.id, link.id));
    return { ...link, shopifyDiscountId: ref };
  }
  return link;
}

export async function wordTaken(word: string, exceptMemberId: string): Promise<boolean> {
  const [m] = await db.select({ id: keyMembers.id }).from(keyMembers).where(and(eq(keyMembers.vanity, word), ne(keyMembers.id, exceptMemberId))).limit(1);
  if (m) return true;
  const [l] = await db.select({ id: keyLinks.id }).from(keyLinks).where(and(or(eq(keyLinks.code, codeFor(word)), eq(keyLinks.slug, slugFor(word))), ne(keyLinks.memberId, exceptMemberId))).limit(1);
  if (l) return true;
  // Set aside for a pre-built account, or it would run into someone's carried-over code.
  return wordSetAside(word, exceptMemberId);
}

/**
 * Give the member their word (/word, code WORD). While still onboarding they
 * can swap it: the old main code is switched off and a new one issued.
 */
export async function claimVanity(member: KeyMember, input: string): Promise<{ ok: boolean; reason?: string; word?: string }> {
  const check = validateVanity(input);
  if (!check.ok) return { ok: false, reason: check.reason };
  const word = check.word;
  if (member.vanity === word) return { ok: true, word };
  if (member.vanity && member.status !== "onboarding") return { ok: false, reason: "Your word is set. Ask us if it needs to change." };
  if (await wordTaken(word, member.id)) return { ok: false, reason: "That word is taken." };
  // A real page or a Shopify URL redirect (Simple Affiliate) on laurelbathhouse.com/<word> would win over the link.
  if (await isWordTakenOnStorefront(word)) return { ok: false, reason: STOREFRONT_TAKEN_MESSAGE };
  try {
    await db.update(keyMembers).set({ vanity: word }).where(eq(keyMembers.id, member.id));
  } catch {
    return { ok: false, reason: "That word is taken." };
  }
  if (member.vanity) {
    const old = await db.select().from(keyLinks).where(and(eq(keyLinks.memberId, member.id), isNull(keyLinks.disabledAt)));
    // A carried-over main code stays theirs when they swap the word: only the link moves to the new word.
    const kept = old.find((l) => l.carriedFrom && l.postNumber === null);
    if (kept) {
      if (wordCollidesWithCode(word, kept.code)) {
        await db.update(keyMembers).set({ vanity: member.vanity }).where(eq(keyMembers.id, member.id));
        return { ok: false, reason: "Pick another word. That one would run into your code." };
      }
      await db.update(keyLinks).set({ slug: slugFor(word) }).where(eq(keyLinks.id, kept.id));
      return { ok: true, word };
    }
    for (const l of old) await switchOffLink(l, "disabled");
  }
  const link = await issueLink({ memberId: member.id, slug: slugFor(word), code: codeFor(word), postNumber: null });
  if (!link) {
    await db.update(keyMembers).set({ vanity: member.vanity }).where(eq(keyMembers.id, member.id));
    return { ok: false, reason: "That word is taken." };
  }
  return { ok: true, word };
}

/** Auto-pick the member's word from their handles (first free candidate). */
export async function assignVanity(member: KeyMember): Promise<string | null> {
  if (member.vanity) return member.vanity;
  for (const word of vanityCandidates([member.tiktokHandle, member.igHandle], member.name)) {
    const res = await claimVanity(member, word);
    if (res.ok) return word;
  }
  return null;
}

export async function switchOffLink(link: KeyLink, reason: "disabled" | "rotated" | "member"): Promise<boolean> {
  const [off] = await db
    .update(keyLinks)
    .set({ disabledAt: new Date(), disabledReason: reason })
    .where(and(eq(keyLinks.id, link.id), isNull(keyLinks.disabledAt)))
    .returning({ id: keyLinks.id });
  if (!off) return false;
  // A carried-over code was not made by The Key: it is never switched off in Shopify from here, whatever the row holds.
  if (link.shopifyDiscountId && !link.carriedFrom) await keyShopify().deactivateDiscountCode(link.shopifyDiscountId);
  return true;
}

/** A carried-over code was not made by The Key, so The Key never switches it off in Shopify. Say so. */
const carriedNote = (link: KeyLink) => (link.carriedFrom ? ` It was carried over, so it still gives its discount at checkout until you switch it off in Shopify.` : "");

/** Admin: stop a code. Credit stops from this moment; the shopper discount is switched off in Shopify. */
export async function disableCode(linkId: string): Promise<{ ok: boolean; message: string }> {
  const [link] = await db.select().from(keyLinks).where(eq(keyLinks.id, linkId)).limit(1);
  if (!link) return { ok: false, message: "Code not found." };
  const off = await switchOffLink(link, "disabled");
  return { ok: off, message: off ? `${link.code} is off. No credit from now on.${carriedNote(link)}` : `${link.code} was already off.` };
}

/** Admin: rotate a code — the old one stops earning from this moment and a new one takes over the same link. */
export async function rotateCode(linkId: string): Promise<{ ok: boolean; message: string; code?: string }> {
  const [link] = await db.select().from(keyLinks).where(eq(keyLinks.id, linkId)).limit(1);
  if (!link) return { ok: false, message: "Code not found." };
  if (link.disabledAt) return { ok: false, message: `${link.code} is already off.` };
  const word = link.slug.split("/")[0];
  const taken = new Set((await db.select({ code: keyLinks.code }).from(keyLinks).where(sql`${keyLinks.code} like ${`${word.toUpperCase()}%`}`)).map((r) => r.code));
  const off = await switchOffLink(link, "rotated");
  if (!off) return { ok: false, message: `${link.code} is already off.` };
  for (let i = 0; i < 5; i++) {
    const code = rotatedCode(word, link.postNumber, taken);
    const fresh = await issueLink({ memberId: link.memberId, slug: link.slug, code, postNumber: link.postNumber, rotatedFromId: link.id, expiresAt: link.expiresAt });
    if (fresh) {
      await db.update(keyPosts).set({ linkId: fresh.id }).where(eq(keyPosts.linkId, link.id));
      return { ok: true, code, message: `${link.code} is off. New code: ${code}.${carriedNote(link)}` };
    }
    taken.add(code);
  }
  return { ok: false, message: "Old code is off, but a new one could not be issued. Try again." };
}

export async function memberLinks(memberId: string): Promise<KeyLink[]> {
  return db.select().from(keyLinks).where(eq(keyLinks.memberId, memberId)).orderBy(desc(keyLinks.createdAt));
}

/** The member's live main link (survives a rotation). */
export async function mainLink(member: KeyMember): Promise<KeyLink | null> {
  return member.vanity ? activeLinkForSlug(slugFor(member.vanity)) : null;
}

/* ================================================================== drops */

export async function getOpenDrop(): Promise<KeyDrop | null> {
  const [d] = await db.select().from(keyDrops).where(eq(keyDrops.status, "open")).orderBy(desc(keyDrops.createdAt)).limit(1);
  return d ?? null;
}

export async function getDrop(id: string): Promise<KeyDrop | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [d] = await db.select().from(keyDrops).where(eq(keyDrops.id, id)).limit(1);
  return d ?? null;
}

export async function listDrops(): Promise<KeyDrop[]> {
  return db.select().from(keyDrops).orderBy(desc(keyDrops.createdAt)).limit(50);
}

export async function nextDropNumber(): Promise<number> {
  const [{ next }] = await db.select({ next: sql<number>`coalesce(max(${keyDrops.number}), 0) + 1` }).from(keyDrops);
  return n(next);
}

export async function insertDrop(v: {
  name: string;
  product: string;
  ultaOnly: boolean;
  brief: string | null;
  hooks: string[];
  budgetCapCents: number | null;
  keysToRelease: number | null;
  releaseNear: string | null;
  openTo: string | null;
  closesAt: Date | null;
}): Promise<KeyDrop> {
  const [d] = await db.insert(keyDrops).values({ ...v, number: await nextDropNumber(), status: "open" }).returning();
  return d;
}

export async function closeDrop(id: string) {
  await db.update(keyDrops).set({ status: "closed" }).where(eq(keyDrops.id, id));
}

/* ================================================================== posts */

/** The member's current draft post (with its own /word/n link + code), created on first tap. */
export async function getOrCreateDraftPost(member: KeyMember): Promise<KeyPost> {
  const [draft] = await db
    .select()
    .from(keyPosts)
    .where(and(eq(keyPosts.memberId, member.id), eq(keyPosts.status, "draft")))
    .orderBy(desc(keyPosts.postNumber))
    .limit(1);
  if (draft) return draft;
  if (!member.vanity) throw new Error("Finish setting up your code first.");
  const [{ maxN }] = await db.select({ maxN: sql<number>`coalesce(max(${keyPosts.postNumber}), 0)` }).from(keyPosts).where(eq(keyPosts.memberId, member.id));
  const postNumber = n(maxN) + 1;
  const link = await issueLink({ memberId: member.id, slug: slugFor(member.vanity, postNumber), code: codeFor(member.vanity, postNumber), postNumber });
  const drop = await getOpenDrop();
  const [post] = await db
    .insert(keyPosts)
    .values({ memberId: member.id, postNumber, linkId: link?.id ?? null, dropId: drop?.id ?? null })
    .onConflictDoNothing()
    .returning();
  if (post) return post;
  const [again] = await db.select().from(keyPosts).where(and(eq(keyPosts.memberId, member.id), eq(keyPosts.postNumber, postNumber))).limit(1);
  return again;
}

/** The post shown on Submit: the open draft, else the latest post. */
export async function currentPost(memberId: string): Promise<KeyPost | null> {
  const [p] = await db.select().from(keyPosts).where(eq(keyPosts.memberId, memberId)).orderBy(desc(keyPosts.postNumber)).limit(1);
  return p ?? null;
}

export async function getPostLink(post: KeyPost): Promise<KeyLink | null> {
  if (!post.linkId) return null;
  const [l] = await db.select().from(keyLinks).where(eq(keyLinks.id, post.linkId)).limit(1);
  return l ?? null;
}

export async function listMemberPosts(memberId: string): Promise<KeyPost[]> {
  return db.select().from(keyPosts).where(eq(keyPosts.memberId, memberId)).orderBy(desc(keyPosts.postNumber)).limit(20);
}

/**
 * Save (lock) or unlock one platform's post URL. Locking runs the #ad check
 * for that platform through the adapter (TikTok oEmbed; Instagram manual
 * unless a token is set) and stores what it found.
 */
export async function savePostUrl(memberId: string, postId: string, platform: "tiktok" | "instagram", url: string | null, locked: boolean): Promise<KeyPost | null> {
  const [current] = await db.select().from(keyPosts).where(and(eq(keyPosts.id, postId), eq(keyPosts.memberId, memberId))).limit(1);
  if (!current) return null;
  const checks = { ...((current.adCheck ?? {}) as Record<string, AdCheck>) };
  if (locked && url) checks[platform] = await adChecker().check(platform, url);
  else delete checks[platform];
  const patch = platform === "tiktok" ? { tiktokUrl: url, tiktokLocked: locked } : { igUrl: url, igLocked: locked };
  const otherLocked = platform === "tiktok" ? current.igLocked : current.tiktokLocked;
  const anyLocked = locked || otherLocked;
  const [post] = await db
    .update(keyPosts)
    .set({
      ...patch,
      adCheck: checks,
      adFlag: adFlagFrom(Object.values(checks)),
      ...(locked ? { status: current.status === "draft" ? "submitted" : current.status, submittedAt: current.submittedAt ?? new Date() } : anyLocked ? {} : { status: "draft" }),
    })
    .where(and(eq(keyPosts.id, postId), eq(keyPosts.memberId, memberId)))
    .returning();
  return post ?? null;
}

/**
 * 1 for a credited Shopify order that still counts after its refunds (some bottle or some money is left), else 0.
 * "Ordered" on Submit and Posts counts these, so an order refunded in full stops counting, the same as its bottles.
 */
export const ORDER_STILL_COUNTS = sql<number>`case when ${keyAttributedOrders.source} = 'shopify' and (
  ${keyAttributedOrders.bottles} + coalesce((select sum(r.bottles) from key_attributed_orders r where r.source = 'adjustment' and r.status = 'credited' and r.shopify_order_id = ${keyAttributedOrders.shopifyOrderId}), 0) > 0
  or ${keyAttributedOrders.netCents} + coalesce((select sum(r.net_cents) from key_attributed_orders r where r.source = 'adjustment' and r.status = 'credited' and r.shopify_order_id = ${keyAttributedOrders.shopifyOrderId}), 0) > 0
) then 1 else 0 end`;

export async function postStats(postId: string) {
  const [row] = await db
    .select({
      ordered: sql<number>`coalesce(sum(${ORDER_STILL_COUNTS}), 0)`,
      receipts: sql<number>`coalesce(sum(case when ${keyAttributedOrders.source} = 'ulta_receipt' then 1 else 0 end), 0)`,
      bottles: sql<number>`coalesce(sum(${keyAttributedOrders.bottles}), 0)`,
      cash: sql<number>`coalesce(sum(${keyAttributedOrders.commissionCents}), 0)`,
      // The same earnings, grouped for display: orders through the link or code (net of their refunds), and approved Ulta receipts.
      orderedCash: sql<number>`coalesce(sum(case when ${keyAttributedOrders.source} in ('shopify', 'adjustment') then ${keyAttributedOrders.commissionCents} else 0 end), 0)`,
      receiptCash: sql<number>`coalesce(sum(case when ${keyAttributedOrders.source} = 'ulta_receipt' then ${keyAttributedOrders.commissionCents} else 0 end), 0)`,
      paid: sql<number>`coalesce(sum(case when ${keyAttributedOrders.payoutId} is not null then 1 else 0 end), 0)`,
    })
    .from(keyAttributedOrders)
    .where(and(eq(keyAttributedOrders.postId, postId), CREDITED));
  return { ordered: n(row?.ordered), receipts: n(row?.receipts), bottles: n(row?.bottles), cashCents: n(row?.cash), orderedCents: n(row?.orderedCash), receiptCents: n(row?.receiptCash), anyPaid: n(row?.paid) > 0 };
}

export async function listPostQueue() {
  return db
    .select({ p: keyPosts, vanity: keyMembers.vanity, tt: keyMembers.tiktokHandle, ig: keyMembers.igHandle, no: keyMembers.memberNo, drop: keyDrops.name })
    .from(keyPosts)
    .innerJoin(keyMembers, eq(keyPosts.memberId, keyMembers.id))
    .leftJoin(keyDrops, eq(keyPosts.dropId, keyDrops.id))
    .where(inArray(keyPosts.status, ["submitted", "approved"]))
    .orderBy(desc(keyPosts.submittedAt))
    .limit(60);
}

export async function reviewPost(id: string, approve: boolean, adFlag: boolean | null, note: string | null) {
  await db
    .update(keyPosts)
    .set({ status: approve ? "approved" : "rejected", ...(adFlag === null ? {} : { adFlag }), reviewNote: note, reviewedAt: new Date() })
    .where(eq(keyPosts.id, id));
}

/* ================================================================== stats */

export function monthStart(d = new Date()): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

export async function armyTotals(range?: { from?: Date; to?: Date }) {
  const conds = [CREDITED];
  if (range?.from) conds.push(gte(keyAttributedOrders.orderedAt, range.from));
  if (range?.to) conds.push(lt(keyAttributedOrders.orderedAt, range.to));
  const [row] = await db
    .select({
      net: sql<number>`coalesce(sum(${keyAttributedOrders.netCents}), 0)`,
      bottles: sql<number>`coalesce(sum(${keyAttributedOrders.bottles}), 0)`,
      commission: sql<number>`coalesce(sum(${keyAttributedOrders.commissionCents}), 0)`,
      receiptBottles: sql<number>`coalesce(sum(case when ${keyAttributedOrders.source} = 'ulta_receipt' then ${keyAttributedOrders.bottles} else 0 end), 0)`,
    })
    .from(keyAttributedOrders)
    .where(and(...conds));
  const bottles = n(row?.bottles);
  const receiptBottles = n(row?.receiptBottles);
  return { netCents: n(row?.net), bottles, commissionCents: n(row?.commission), receiptBottles, linkBottles: bottles - receiptBottles };
}

/** Army lifetime Bottles Sold (credited only). */
export async function armyLifetimeBottles(): Promise<number> {
  return (await armyTotals()).bottles;
}

export async function memberBottles(memberId: string, from?: Date, to?: Date): Promise<number> {
  const conds = [eq(keyAttributedOrders.memberId, memberId), CREDITED];
  if (from) conds.push(gte(keyAttributedOrders.orderedAt, from));
  if (to) conds.push(lt(keyAttributedOrders.orderedAt, to));
  const [row] = await db.select({ b: sql<number>`coalesce(sum(${keyAttributedOrders.bottles}), 0)` }).from(keyAttributedOrders).where(and(...conds));
  return n(row?.b);
}

/** Per-member Bottles Sold in a range — feeds the leaderboard, the bonus split and the Big Win ledger. */
export async function bottlesByMember(from?: Date, to?: Date): Promise<Array<{ memberId: string; bottles: number; netCents: number }>> {
  const conds = [CREDITED];
  if (from) conds.push(gte(keyAttributedOrders.orderedAt, from));
  if (to) conds.push(lt(keyAttributedOrders.orderedAt, to));
  const rows = await db
    .select({
      memberId: keyAttributedOrders.memberId,
      bottles: sql<number>`coalesce(sum(${keyAttributedOrders.bottles}), 0)`,
      net: sql<number>`coalesce(sum(${keyAttributedOrders.netCents}), 0)`,
    })
    .from(keyAttributedOrders)
    .where(and(...conds))
    .groupBy(keyAttributedOrders.memberId);
  return rows.map((r) => ({ memberId: r.memberId, bottles: n(r.bottles), netCents: n(r.net) }));
}

export async function handlesFor(ids: string[]): Promise<Map<string, { handle: string; memberNo: number }>> {
  if (!ids.length) return new Map();
  const rows = await db
    .select({ id: keyMembers.id, tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo })
    .from(keyMembers)
    .where(inArray(keyMembers.id, ids));
  return new Map(rows.map((m) => [m.id, { handle: handleOf(m), memberNo: m.memberNo }]));
}

export type BoardPeriod = "quarter" | "all";

export interface LeaderRow {
  rank: number;
  memberId: string;
  handle: string;
  bottles: number;
  rising: boolean;
}

export interface Board {
  period: BoardPeriod;
  rows: LeaderRow[];
  /** Everyone ranked, for standing lookups. */
  ranked: RankedSeller[];
}

/** Leaderboard: "This quarter" (the one the bonus is split on) or "All time". */
export async function leaderboard(period: BoardPeriod, limit = 25, now = new Date()): Promise<Board> {
  const q = quarterOf(now);
  const [rows, week] = await Promise.all([
    bottlesByMember(period === "quarter" ? q.start : undefined, period === "quarter" ? q.end : undefined),
    bottlesByMember(new Date(now.getTime() - 7 * 86_400_000)),
  ]);
  const ranked = rankSellers(rows);
  const rising = risingMembers(ranked, rankSellers(week));
  const top = ranked.slice(0, limit);
  const names = await handlesFor(top.map((r) => r.memberId));
  return {
    period,
    ranked,
    rows: top.map((r) => ({ rank: r.rank, memberId: r.memberId, handle: names.get(r.memberId)?.handle ?? "@member", bottles: r.bottles, rising: rising.has(r.memberId) })),
  };
}

/** A member's own standing on a board: rank (null = not on it yet), bottles, and bottles to the top group that splits the pot. */
export function standing(board: Board, memberId: string) {
  const me = board.ranked.find((r) => r.memberId === memberId) ?? null;
  const bottles = me?.bottles ?? 0;
  return { rank: me?.rank ?? null, bottles, toTop: bottlesToTopN(bottles, board.ranked, memberId), inTop: Boolean(me && me.rank <= KEY_CONFIG.quarterlyBonus.topN) };
}

/**
 * Refunds on sales that were already paid, which a payout batch took out of a bonus paid in the
 * same batch (settleMemberPayout): the bonus row then holds only what was sent. The refund itself
 * is already on the sales ledger (a negative row, swept into that batch's earnings payout), so to
 * show what the member WON the amount taken is added back to the bonus here, or it would be counted
 * twice. The batch takes from the quarterly bonus first, then the invite bonus (payoutPreview order).
 */
export async function bonusClawbacks(memberId: string): Promise<{ quarterlyCents: number; inviteCents: number }> {
  const [swept, bonusRows] = await Promise.all([
    db
      .select({ batchId: keyPayouts.batchId, cents: sql<number>`coalesce(sum(${keyAttributedOrders.commissionCents}), 0)` })
      .from(keyPayouts)
      .innerJoin(keyAttributedOrders, eq(keyAttributedOrders.payoutId, keyPayouts.id))
      .where(and(eq(keyPayouts.memberId, memberId), eq(keyPayouts.kind, "earnings")))
      .groupBy(keyPayouts.id, keyPayouts.batchId),
    db
      .select({ batchId: keyPayouts.batchId, kind: keyPayouts.kind })
      .from(keyPayouts)
      .where(and(eq(keyPayouts.memberId, memberId), eq(keyPayouts.kind, "quarterly_bonus"))),
  ]);
  const quarterlyBatches = new Set(bonusRows.map((b) => b.batchId).filter(Boolean));
  let quarterlyCents = 0;
  let inviteCents = 0;
  for (const s of swept) {
    const taken = Math.max(0, -n(s.cents));
    if (!taken) continue;
    if (s.batchId && quarterlyBatches.has(s.batchId)) quarterlyCents += taken;
    else inviteCents += taken;
  }
  return { quarterlyCents, inviteCents };
}

export async function memberEarnings(memberId: string, now = new Date()) {
  const [rows, bonus, clawed] = await Promise.all([
    db
      .select({ orderedAt: keyAttributedOrders.orderedAt, commissionCents: keyAttributedOrders.commissionCents, payoutId: keyAttributedOrders.payoutId, status: keyAttributedOrders.status })
      .from(keyAttributedOrders)
      .where(eq(keyAttributedOrders.memberId, memberId)),
    db
      .select({ kind: keyPayouts.kind, cashCents: keyPayouts.cashCents, creditCents: keyPayouts.creditCents, status: keyPayouts.status })
      .from(keyPayouts)
      .where(and(eq(keyPayouts.memberId, memberId), inArray(keyPayouts.kind, ["quarterly_bonus", "invite_bonus"]))),
    bonusClawbacks(memberId),
  ]);
  const s = summarizeEarnings(rows.map((r) => ({ commissionCents: r.commissionCents, orderedAt: r.orderedAt, status: r.status, paid: Boolean(r.payoutId) })), now);
  // What they won: the bonus rows, plus any refund a batch took out of them (already on the sales ledger, see bonusClawbacks).
  const bonusCents = bonus.filter((b) => b.kind === "quarterly_bonus").reduce((t, b) => t + b.cashCents, 0) + clawed.quarterlyCents;
  const invite = bonus.filter((b) => b.kind === "invite_bonus");
  /** The quarterly bonus she won, not paid yet (approved, waiting for its pay day or the batch): "on the way", like an invite bonus. */
  const bonusOnTheWayCents = bonus.filter((b) => b.kind === "quarterly_bonus" && b.status !== "sent").reduce((t, b) => t + b.cashCents, 0);
  /** Approved invite bonuses paid in cash with the payout (since Dec 8 2026). */
  const inviteCashCents = invite.filter((b) => !isLegacyCreditBonus(b)).reduce((t, b) => t + b.cashCents, 0) + clawed.inviteCents;
  /** Of those, the ones not paid yet: they are "on the way" until the batch that pays them is sent. */
  const inviteOnTheWayCents = invite.filter((b) => !isLegacyCreditBonus(b) && b.status !== "sent").reduce((t, b) => t + b.cashCents, 0);
  /** Invite bonuses approved before Dec 8 2026: flat LBH store credit (never cash, never the +25%). */
  const inviteCreditCents = invite.filter((b) => isLegacyCreditBonus(b)).reduce((t, b) => t + b.creditCents, 0);
  return {
    /** "Total earned": commission net of refunds + quarterly bonuses awarded + invite bonuses (cash, and older store credit). */
    totalCents: s.totalCents + bonusCents + inviteCashCents + inviteCreditCents,
    pendingCents: s.pendingCents,
    payableCents: Math.max(0, s.payableCents),
    /** Refunds on sales that were already paid, not yet taken back: they come out of the next payout. 0 when nothing is owed. */
    owedCents: Math.max(0, -s.payableCents),
    /** Home's "on the way": sales being checked or ready to pay, less refunds still owed, plus approved quarterly and invite bonuses not paid yet. */
    onTheWayCents: Math.max(0, s.pendingCents + s.payableCents) + inviteOnTheWayCents + bonusOnTheWayCents,
    paidCents: s.paidCents,
    bonusCents,
    inviteCashCents,
    inviteOnTheWayCents,
    inviteCreditCents,
    asCreditCents: storeCreditValue(Math.max(0, s.payableCents)),
  };
}

/** Lineage for Share Key: who sent you, your picks, and their picks. Names only — never money. */
export async function lineage(member: KeyMember) {
  const sel = { id: keyMembers.id, tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo, joinedAt: keyMembers.joinedAt, invitedById: keyMembers.invitedById, inviteId: keyMembers.inviteId };
  const [inviter] = member.invitedById ? await db.select(sel).from(keyMembers).where(eq(keyMembers.id, member.invitedById)).limit(1) : [];
  const picks = await db.select(sel).from(keyMembers).where(eq(keyMembers.invitedById, member.id)).orderBy(keyMembers.joinedAt);
  const theirs = picks.length ? await db.select(sel).from(keyMembers).where(inArray(keyMembers.invitedById, picks.map((p) => p.id))).orderBy(keyMembers.joinedAt) : [];
  return {
    inviter: inviter ? handleOf(inviter) : null,
    picks: picks.map((p) => ({ id: p.id, handle: handleOf(p), joinedAt: p.joinedAt, inviteId: p.inviteId, picks: theirs.filter((t) => t.invitedById === p.id).map((t) => handleOf(t)) })),
  };
}

/* ================================================================ invites */

export async function listInvites(memberId: string): Promise<KeyInvite[]> {
  return db.select().from(keyInvites).where(eq(keyInvites.inviterId, memberId)).orderBy(keyInvites.createdAt).limit(40);
}

/**
 * Spend one Key → one-time invite link. Guarded decrement so Keys can't go negative.
 * A paused member makes no invite links (David, Dec 8 2026): refused here, in the same guarded
 * update, so a stale page or a replayed form can't get one either.
 */
export async function createMemberInvite(memberId: string): Promise<{ ok: true; invite: KeyInvite } | { ok: false; reason: string; code: "paused" | "nokeys" }> {
  const [spent] = await db
    .update(keyMembers)
    .set({ keysAvailable: sql`${keyMembers.keysAvailable} - 1` })
    .where(and(eq(keyMembers.id, memberId), sql`${keyMembers.keysAvailable} > 0`, ne(keyMembers.status, "paused")))
    .returning({ id: keyMembers.id });
  if (!spent) {
    const [m] = await db.select({ status: keyMembers.status }).from(keyMembers).where(eq(keyMembers.id, memberId)).limit(1);
    return m?.status === "paused" ? { ok: false, reason: "Your Key is paused, so new invite links wait until it's back on.", code: "paused" } : { ok: false, reason: "No Keys left.", code: "nokeys" };
  }
  const now = new Date();
  const [invite] = await db.insert(keyInvites).values({ inviterId: memberId, token: generateInviteToken(), expiresAt: inviteExpiry(now) }).returning();
  return { ok: true, invite };
}

/** A link that expired unused gives its Key back (guarded so it only happens once). */
export async function reclaimExpiredInvites(memberId: string, now = new Date()): Promise<number> {
  const back = await db
    .update(keyInvites)
    .set({ status: "revoked", note: "expired — Key returned" })
    .where(and(eq(keyInvites.inviterId, memberId), eq(keyInvites.status, "open"), lt(keyInvites.expiresAt, now)))
    .returning({ id: keyInvites.id });
  if (back.length) await db.update(keyMembers).set({ keysAvailable: sql`${keyMembers.keysAvailable} + ${back.length}` }).where(eq(keyMembers.id, memberId));
  return back.length;
}

/** Admin/house invite (e.g. from the waitlist). Spends no member Key. */
export async function createHouseInvite(note?: string): Promise<KeyInvite> {
  const [invite] = await db.insert(keyInvites).values({ inviterId: null, token: generateInviteToken(), expiresAt: inviteExpiry(new Date()), note: note ?? null }).returning();
  return invite;
}

/** Admin: grant (or take back) Keys. */
export async function grantKeys(memberId: string, grant: number): Promise<number | null> {
  const m = await getMemberById(memberId);
  if (!m) return null;
  const next = keysAfterGrant(m.keysAvailable, grant);
  await db.update(keyMembers).set({ keysAvailable: next }).where(eq(keyMembers.id, memberId));
  return next;
}

export async function listMembers(limit = 200) {
  const rows = await db.select().from(keyMembers).orderBy(desc(keyMembers.joinedAt)).limit(limit);
  const bottles = new Map((await bottlesByMember()).map((b) => [b.memberId, b.bottles]));
  return rows.map((m) => ({ ...m, handle: handleOf(m), lifetimeBottles: bottles.get(m.id) ?? 0 }));
}

export async function setMemberStatus(memberId: string, status: "active" | "paused" | "removed") {
  await db.update(keyMembers).set({ status }).where(eq(keyMembers.id, memberId));
}

/* ================================================================ waitlist */

/**
 * Add an application. Applying again with the same email is not ignored:
 *  - still waiting (or passed over before) → the handle is updated and they are back in line;
 *  - already approved → nothing changes; they are told to look for their Key.
 */
export async function addToWaitlist(v: { name: string | null; email: string; tiktokHandle: string | null; igHandle: string | null; why: string | null }): Promise<"added" | "updated" | "approved"> {
  const inserted = await db.insert(keyWaitlist).values(v).onConflictDoNothing().returning({ id: keyWaitlist.id });
  if (inserted.length) return "added";
  const [row] = await db.select().from(keyWaitlist).where(eq(keyWaitlist.email, v.email)).limit(1);
  if (!row) return "added";
  if (row.status === "invited") return "approved";
  // Keep the handle they gave before for the other platform; replace the one they just gave.
  await db
    .update(keyWaitlist)
    .set({ tiktokHandle: v.tiktokHandle ?? row.tiktokHandle, igHandle: v.igHandle ?? row.igHandle, name: v.name ?? row.name, why: v.why ?? row.why, status: "new" })
    .where(and(eq(keyWaitlist.id, row.id), ne(keyWaitlist.status, "invited")));
  return "updated";
}

export async function waitlistCount(): Promise<number> {
  const [row] = await db.select({ c: sql<number>`count(*)` }).from(keyWaitlist).where(eq(keyWaitlist.status, "new"));
  return n(row?.c);
}

/** The waitlist, newest first, with where each person's current Key stands (emailed? used?). */
export async function listWaitlist() {
  const rows = await db
    .select({ w: keyWaitlist, inviteStatus: keyInvites.status, inviteUsedAt: keyInvites.usedAt, inviteExpiresAt: keyInvites.expiresAt, emailStatus: keyInvites.emailStatus, inviteNote: keyInvites.note })
    .from(keyWaitlist)
    .leftJoin(keyInvites, eq(keyWaitlist.inviteId, keyInvites.id))
    // Held by the bot checks ("spam") or archived: their own section (spam-service.ts listSuspectedSpam), never here.
    .where(notInArray(keyWaitlist.status, ["spam", "archived"]))
    .orderBy(desc(keyWaitlist.createdAt))
    .limit(200);
  // notNowTrial: a trial the team started with "Not now" (its link's note; see NOT_NOW_TRIAL_NOTE in filter-service.ts).
  return rows.map((r) => ({ ...r.w, joined: r.inviteStatus === "used" || Boolean(r.inviteUsedAt), emailStatus: r.emailStatus ?? null, inviteExpiresAt: r.inviteExpiresAt ?? null, notNowTrial: (r.inviteNote ?? "").startsWith("trial-notnow:") }));
}

/** The database side of approving. Each step is one guarded statement — see ApprovalStore. */
export const approvalStore: ApprovalStore = {
  async getWaitlist(id) {
    const [w] = await db.select().from(keyWaitlist).where(eq(keyWaitlist.id, id)).limit(1);
    // A pre-built account gets the "you've been selling with us" opening and its own figures in the email.
    return w ? { ...w, prebuilt: await prebuiltEmailArgs(w.id).catch(() => null) } : null;
  },
  async getInvite(id) {
    const [i] = await db.select().from(keyInvites).where(eq(keyInvites.id, id)).limit(1);
    return i ?? null;
  },
  async createInvite(entry) {
    const [invite] = await db
      .insert(keyInvites)
      .values({ inviterId: null, token: generateInviteToken(), expiresAt: inviteExpiry(new Date()), note: `waitlist:${entry.email}`, waitlistId: entry.id })
      .returning();
    return invite;
  },
  async swapInvite(waitlistId, expected, next) {
    const rows = await db
      .update(keyWaitlist)
      .set({ status: "invited", inviteId: next })
      .where(and(eq(keyWaitlist.id, waitlistId), expected ? eq(keyWaitlist.inviteId, expected) : isNull(keyWaitlist.inviteId)))
      .returning({ id: keyWaitlist.id });
    return rows.length > 0;
  },
  async retireInvite(inviteId) {
    await db.update(keyInvites).set({ status: "revoked" }).where(and(eq(keyInvites.id, inviteId), eq(keyInvites.status, "open"), isNull(keyInvites.emailStatus)));
  },
  async retireOlderInvites(waitlistId, keepInviteId) {
    return db
      .update(keyInvites)
      .set({ status: "revoked" })
      .where(and(eq(keyInvites.waitlistId, waitlistId), ne(keyInvites.id, keepInviteId), eq(keyInvites.status, "open"), isNull(keyInvites.inviterId)))
      .returning({ id: keyInvites.id, clerkInvitationId: keyInvites.clerkInvitationId });
  },
  async setLink(inviteId, link) {
    await db.update(keyInvites).set({ linkKind: link.kind, linkNote: link.note ? link.note.slice(0, 300) : null, clerkInvitationId: link.clerkInvitationId, clerkInvitationUrl: link.clerkInvitationUrl }).where(eq(keyInvites.id, inviteId));
  },
  async claimEmail(inviteId) {
    const rows = await db.update(keyInvites).set({ emailStatus: "sending" }).where(and(eq(keyInvites.id, inviteId), isNull(keyInvites.emailStatus))).returning({ id: keyInvites.id });
    return rows.length > 0;
  },
  async recordEmail(inviteId, r) {
    await db
      .update(keyInvites)
      .set({ emailStatus: r.status, emailError: r.error ? r.error.slice(0, 300) : null, emailedAt: r.status === "sent" ? r.at : null })
      .where(eq(keyInvites.id, inviteId));
  },
};

/**
 * "Approve" / "Resend" on the Waitlist: make the one-time house link (spends no
 * member Key), tie it to the application, and email it. The approval and the
 * link are saved before the email is tried, so a failed email loses nothing.
 */
export async function inviteFromWaitlist(
  waitlistId: string,
  expectedInviteId: string | null | undefined,
  origin: string,
  adapters: { mailer?: KeyEmailAdapter; clerk?: ClerkInviteAdapter; now?: () => Date } = {},
): Promise<ApprovalResult> {
  return approveWaitlistEntry({ waitlistId, expectedInviteId, origin }, { store: approvalStore, mailer: adapters.mailer ?? keyEmail(), clerk: adapters.clerk ?? clerkInvite(), now: adapters.now });
}

/** A waitlist Key for the admin page: the link, the person it is for, and how the email went. Member invites are never returned. */
export async function getWaitlistInvite(inviteId: string): Promise<{ invite: KeyInvite; email: string } | null> {
  if (!isUuid(inviteId)) return null;
  const [row] = await db
    .select({ invite: keyInvites, email: keyWaitlist.email })
    .from(keyInvites)
    .innerJoin(keyWaitlist, eq(keyInvites.waitlistId, keyWaitlist.id))
    .where(and(eq(keyInvites.id, inviteId), isNull(keyInvites.inviterId)))
    .limit(1);
  return row ?? null;
}

/**
 * What the person typed when they applied, for the invite they came in on.
 * Looked up on the server from the invite (by its one-time token while the
 * Key is still unclaimed, or by id once they are a member) — never from a URL.
 */
export async function applicationForInvite(by: { token: string; mustBeOpen: true } | { inviteId: string | null | undefined }): Promise<ApplicationPrefill | null> {
  if ("inviteId" in by && !isUuid(by.inviteId)) return null;
  const [row] = await db
    .select({ invite: keyInvites, entry: keyWaitlist })
    .from(keyInvites)
    .innerJoin(keyWaitlist, eq(keyInvites.waitlistId, keyWaitlist.id))
    .where("token" in by ? eq(keyInvites.token, by.token) : eq(keyInvites.id, by.inviteId as string))
    .limit(1);
  if (!row) return null;
  if ("token" in by && inviteValidity(row.invite) !== "ok") return null;
  return applicationPrefill(row.invite, row.entry);
}

/* ================================================= the ship list (scent + VIP box) */

export function shipToComplete(s: ShipTo | null | undefined): s is ShipTo {
  return addressComplete(s);
}

/** The scents on the "Pick your scent" screen: what David saved in the Back Room, or the starting list in config. */
export async function getMonthScents(): Promise<MonthScent[]> {
  return monthScentsFrom(await db.select().from(keyMonthScents));
}

/** Back Room: replace this month's scents (up to four). Rows with no name are empty slots; an empty list brings back the starting list. */
export async function saveMonthScents(input: Parameters<typeof monthScentRows>[0], by: string): Promise<MonthScent[]> {
  const rows = monthScentRows(input);
  for (const r of rows) {
    await db
      .insert(keyMonthScents)
      .values({ ...r, updatedBy: by, updatedAt: new Date() })
      .onConflictDoUpdate({ target: keyMonthScents.slot, set: { name: r.name, image: r.image, shopifyVariantId: r.shopifyVariantId, updatedBy: by, updatedAt: new Date() } });
  }
  // Slots past the ones just saved are cleared (settings, not history: every request keeps its own scent name).
  await db.delete(keyMonthScents).where(gt(keyMonthScents.slot, rows.length));
  return getMonthScents();
}

/** The real ShipStore: each method is one guarded statement. */
const shipStore: ShipStore = {
  async get(memberId, kind) {
    const [g] = await db.select().from(keyGiftBoxRequests).where(and(eq(keyGiftBoxRequests.memberId, memberId), eq(keyGiftBoxRequests.kind, kind))).limit(1);
    return g ?? null;
  },
  async insert(row) {
    const inserted = await db
      .insert(keyGiftBoxRequests)
      .values({ memberId: row.memberId, kind: row.kind, scent: row.scent, scentVariantId: row.scentVariantId, shipTo: row.shipTo, requestedFrom: row.requestedFrom })
      .onConflictDoNothing()
      .returning({ id: keyGiftBoxRequests.id });
    return inserted.length > 0;
  },
  async amend(memberId, kind, patch) {
    const set: Partial<typeof keyGiftBoxRequests.$inferInsert> = { shipTo: patch.shipTo, status: "requested" };
    if (patch.scent !== undefined) set.scent = patch.scent;
    if (patch.scentVariantId !== undefined) set.scentVariantId = patch.scentVariantId;
    if (patch.requestedFrom) set.requestedFrom = patch.requestedFrom;
    const changed = await db
      .update(keyGiftBoxRequests)
      .set(set)
      .where(and(eq(keyGiftBoxRequests.memberId, memberId), eq(keyGiftBoxRequests.kind, kind), inArray(keyGiftBoxRequests.status, ["requested", "cancelled"])))
      .returning({ id: keyGiftBoxRequests.id });
    return changed.length > 0;
  },
  lifetimeBottles: (memberId) => memberBottles(memberId),
};

/** A member's two ship requests (either can be missing). */
export async function getShipRequests(memberId: string): Promise<{ scent: KeyGiftBox | null; box: KeyGiftBox | null }> {
  const rows = await db.select().from(keyGiftBoxRequests).where(eq(keyGiftBoxRequests.memberId, memberId));
  return { scent: rows.find((r) => r.kind === "scent") ?? null, box: rows.find((r) => r.kind === "vip_box") ?? null };
}

/** Where a member stands on the path: their scent (only offered to new people), the box and the lifetime count it unlocks on. */
export async function getPath(member: { id: string; vip?: boolean } & ScentOfferMember): Promise<PathState & { lifetimeBottles: number }> {
  const memberId = member.id;
  const [ship, lifetimeBottles, videos] = await Promise.all([
    getShipRequests(memberId),
    memberBottles(memberId),
    // Their in-store video, if they sent one: approved wins over waiting; a declined one leaves the stop open.
    db.select({ status: keyInstoreVideos.status }).from(keyInstoreVideos).where(and(eq(keyInstoreVideos.memberId, memberId), inArray(keyInstoreVideos.status, ["requested", "approved"]))),
  ]);
  const video = videos.some((v) => v.status === "approved") ? "approved" : videos.length ? "in_review" : "open";
  return { ...pathState({ scent: ship.scent, box: ship.box, lifetimeBottles, video, scentOffered: scentOffered(member), vip: member.vip !== false }), lifetimeBottles };
}

/** The member's VIP box request, if any (kept under its old name for callers that only ask "is there a box?"). */
export async function getGiftBox(memberId: string): Promise<KeyGiftBox | null> {
  return (await getShipRequests(memberId)).box;
}

/**
 * "Pick your scent": one per member, from this month's list, for new people only
 * (scentOffered, decided here on the server). Once picked it cannot be changed from
 * the app. Also remembered on the member as their scent.
 */
export async function requestScent(member: KeyMember, scent: string | null, shipTo: ShipTo | null, from: "onboarding" | "card" | "path"): Promise<ScentRequestResult> {
  // The free scent is a gratis item: VIP List only (a trial member unlocks it with their first sale).
  const res = await requestScentWith(shipStore, { memberId: member.id, offered: scentOffered(member) && member.vip !== false, scent, menu: await getMonthScents(), shipTo, from });
  if (res.ok) {
    await db.update(keyMembers).set({ scentPick: res.scent }).where(eq(keyMembers.id, member.id));
    // The free draft order is made in the background, after the creator's screen has answered.
    autoDraftScent(member.id);
  }
  return res;
}

/** "Claim your VIP box": the unlock count and the one-per-member rule are both enforced here, on the server. */
export async function claimVipBox(member: KeyMember, shipTo: ShipTo | null, from: "card" | "path"): Promise<BoxClaimResult> {
  // VIP List only. A box that already exists is never taken away (claimVipBoxWith returns it first).
  if (member.vip === false && !(await getShipRequests(member.id)).box) return { ok: false, reason: "locked", bottles: await memberBottles(member.id), goal: KEY_CONFIG.path.vipBoxUnlockBottles };
  return claimVipBoxWith(shipStore, { memberId: member.id, shipTo, from });
}

/**
 * My Card saved a new address: anything still waiting to ship goes to the new one. A request
 * that already has a Shopify draft order gets that draft's address updated, in the background.
 */
export async function updateWaitingShipTo(memberId: string, shipTo: ShipTo): Promise<void> {
  const moved = await db
    .update(keyGiftBoxRequests)
    .set({ shipTo })
    .where(and(eq(keyGiftBoxRequests.memberId, memberId), eq(keyGiftBoxRequests.status, "requested")))
    .returning({ id: keyGiftBoxRequests.id, draftId: keyGiftBoxRequests.shopifyDraftOrderId });
  // A draft still being made is brought in step by createGiftBoxDraft itself once it is made.
  const drafted = moved.filter((r) => draftMade(r.draftId));
  if (!drafted.length) return;
  const work = async () => {
    for (const r of drafted) await syncGiftBoxDraft(r.id, "address").catch((e) => console.log(`[key] draft order address update failed: ${e instanceof Error ? e.message : e}`));
  };
  try {
    after(work);
  } catch {
    // No request to run after (a script or a test): do it now, so a draft is never left on the old address.
    await work();
  }
}

export async function listShipRequests(kind: ShipKind | null, status: "requested" | "sent") {
  const conds = [eq(keyGiftBoxRequests.status, status)];
  if (kind) conds.push(eq(keyGiftBoxRequests.kind, kind));
  return db
    .select({ g: keyGiftBoxRequests, tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo, email: keyMembers.email, name: keyMembers.name })
    .from(keyGiftBoxRequests)
    .innerJoin(keyMembers, eq(keyGiftBoxRequests.memberId, keyMembers.id))
    .where(and(...conds))
    .orderBy(status === "sent" ? desc(keyGiftBoxRequests.sentAt) : keyGiftBoxRequests.createdAt)
    .limit(300);
}

/** How many of each are waiting to ship. */
export async function shipCounts(): Promise<{ scents: number; boxes: number }> {
  const rows = await db
    .select({ kind: keyGiftBoxRequests.kind, c: sql<number>`count(*)` })
    .from(keyGiftBoxRequests)
    .where(eq(keyGiftBoxRequests.status, "requested"))
    .groupBy(keyGiftBoxRequests.kind);
  const of = (kind: string) => n(rows.find((r) => r.kind === kind)?.c);
  return { scents: of("scent"), boxes: of("vip_box") };
}

/** Everything waiting to ship (scents + VIP boxes), for the Command Center tile. */
export async function giftBoxCount(): Promise<number> {
  const c = await shipCounts();
  return c.scents + c.boxes;
}

/** Every member's VIP box row, by member id (Members & Keys shows how close each one is). */
export async function vipBoxByMember(): Promise<Map<string, string>> {
  const rows = await db.select({ memberId: keyGiftBoxRequests.memberId, status: keyGiftBoxRequests.status }).from(keyGiftBoxRequests).where(eq(keyGiftBoxRequests.kind, "vip_box"));
  return new Map(rows.map((r) => [r.memberId, r.status]));
}

/**
 * While a draft order is being made, shopify_draft_order_id holds "making:<when>" instead of a
 * Shopify id. That is the guard against two drafts for one request (a double tap, the automatic
 * draft and the button at once): only the call that sets it talks to Shopify. A mark older than
 * MAKING_STALE_MS (the call died) can be taken over, so the button comes back.
 */
const MAKING = "making:";
const MAKING_STALE_MS = 5 * 60_000;

/** True when the column holds a real Shopify draft order id (not empty, not "being made"). */
export function draftMade(id: string | null | undefined): id is string {
  return Boolean(id && !id.startsWith(MAKING));
}

/** True while a draft order is being made for this row (and the mark is not stale yet). */
export function draftBeingMade(id: string | null | undefined, now = new Date()): boolean {
  if (!id?.startsWith(MAKING)) return false;
  const at = Date.parse(id.slice(MAKING.length));
  return Number.isFinite(at) && now.getTime() - at < MAKING_STALE_MS;
}

/** The draft order input for a ship request and its member. */
function giftBoxInputFor(g: KeyGiftBox, m: KeyMember): GiftBoxInput {
  const scent = g.kind === "scent" ? { title: `${g.scent ?? "Scent"} (creator scent)`, variantId: g.scentVariantId } : null;
  return { email: m.email, shipTo: g.shipTo as ShipTo, memberNo: m.memberNo, handle: m.tiktokHandle ?? m.igHandle, ...(scent ? { item: scent } : {}) };
}

async function shipRowWithMember(id: string): Promise<{ g: KeyGiftBox; m: KeyMember } | null> {
  const [row] = await db
    .select({ g: keyGiftBoxRequests, m: keyMembers })
    .from(keyGiftBoxRequests)
    .innerJoin(keyMembers, eq(keyGiftBoxRequests.memberId, keyMembers.id))
    .where(eq(keyGiftBoxRequests.id, id))
    .limit(1);
  return row ?? null;
}

/**
 * Create the free Shopify draft order for a ship request (adapter; mock unless Shopify is live).
 * Used by the Ship list button and, for scents, automatically after the pick. Never makes a
 * second draft for the same request.
 */
export async function createGiftBoxDraft(id: string): Promise<{ ok: boolean; message: string }> {
  const row = await shipRowWithMember(id);
  if (!row) return { ok: false, message: "Request not found." };
  if (draftMade(row.g.shopifyDraftOrderId)) {
    if (isOrderName(row.g.shopifyDraftOrderName)) return { ok: true, message: `Order ${row.g.shopifyDraftOrderName} is already placed.` };
    // A draft that was made but not placed (Shopify refused, or it was made before Dec 12 2026): place it now.
    if (row.g.status !== "requested") return { ok: false, message: "This one isn't waiting to ship any more." };
    const placed = await placeGiftBoxOrder(id);
    if (placed.placed) return { ok: true, message: placed.message };
    return placed.message ? { ok: false, message: placed.message } : { ok: true, message: `Draft order ${row.g.shopifyDraftOrderName ?? ""} already exists.` };
  }
  // Claim the row (one guarded statement): no draft yet, or only a stale "being made" mark.
  const now = new Date();
  const mark = `${MAKING}${now.toISOString()}`;
  const staleBefore = `${MAKING}${new Date(now.getTime() - MAKING_STALE_MS).toISOString()}`;
  const [claimed] = await db
    .update(keyGiftBoxRequests)
    .set({ shopifyDraftOrderId: mark, shopifyDraftOrderName: null })
    .where(
      and(
        eq(keyGiftBoxRequests.id, id),
        eq(keyGiftBoxRequests.status, "requested"),
        or(isNull(keyGiftBoxRequests.shopifyDraftOrderId), and(like(keyGiftBoxRequests.shopifyDraftOrderId, `${MAKING}%`), lt(keyGiftBoxRequests.shopifyDraftOrderId, staleBefore))),
      ),
    )
    .returning();
  if (!claimed) {
    const again = await shipRowWithMember(id);
    if (again && draftMade(again.g.shopifyDraftOrderId)) return { ok: true, message: `Draft order ${again.g.shopifyDraftOrderName ?? ""} already exists.` };
    if (again && again.g.status !== "requested") return { ok: false, message: "This one isn't waiting to ship any more." };
    return { ok: false, message: "A draft order is being made for this one right now. Refresh in a minute." };
  }
  const sent = giftBoxInputFor(claimed, row.m);
  const res = await keyShopify().createGiftBoxDraftOrder(sent);
  if (res.ok && res.ref) {
    await db.update(keyGiftBoxRequests).set({ shopifyDraftOrderId: res.ref, shopifyDraftOrderName: res.name }).where(eq(keyGiftBoxRequests.id, id));
    // The team changed the scent or My Card the address while Shopify was making it: bring the new draft in step.
    const latest = await shipRowWithMember(id);
    if (latest && latest.g.status === "requested") {
      if ((latest.g.scent ?? null) !== (claimed.scent ?? null)) await syncGiftBoxDraft(id, "scent");
      else if (JSON.stringify(latest.g.shipTo) !== JSON.stringify(claimed.shipTo)) await syncGiftBoxDraft(id, "address");
    }
    // Straight into Orders: a creator's order never sits in Drafts (David, Dec 12 2026).
    const placed = await placeGiftBoxOrder(id);
    return placed.placed ? { ok: true, message: placed.message } : { ok: true, message: `Draft order ${res.name ?? ""} created in Shopify. ${placed.message}`.trim() };
  }
  // Nothing was made: let go of the claim so the Ship list button shows again.
  await db.update(keyGiftBoxRequests).set({ shopifyDraftOrderId: null }).where(and(eq(keyGiftBoxRequests.id, id), eq(keyGiftBoxRequests.shopifyDraftOrderId, mark)));
  return { ok: false, message: res.mock ? "Shopify isn't connected (mock mode) — ship this one by hand, then mark it sent." : `Shopify said: ${res.message}` };
}

/** The words that mark a "place that draft" note, so a later try that works can take it off. */
const NOT_PLACED_MARK = "could not place it as an order";

/**
 * Turn a request's draft order into a real Shopify order, so it shows in Orders for the warehouse
 * and never sits in Drafts. The order's name ("#49313") replaces the draft's name on the row; the
 * draft id stays as the guard against a second one. If Shopify can't, the draft is kept and the
 * row gets a clear note (the Ship list button tries again). Never throws.
 */
export async function placeGiftBoxOrder(id: string): Promise<{ placed: boolean; message: string }> {
  const row = await shipRowWithMember(id);
  if (!row || !draftMade(row.g.shopifyDraftOrderId)) return { placed: false, message: "No draft order to place." };
  if (isOrderName(row.g.shopifyDraftOrderName)) return { placed: true, message: `Order ${row.g.shopifyDraftOrderName} is already placed.` };
  const res = await keyShopify()
    .completeGiftBoxDraftOrder(row.g.shopifyDraftOrderId)
    .catch((e) => ({ ok: false, ref: null, name: null, message: e instanceof Error ? e.message : "Shopify call failed.", mock: false }));
  const others = (row.g.note ?? "").split(" · ").filter((p) => p.trim() && !p.includes(NOT_PLACED_MARK));
  if (res.ok && res.name) {
    await db.update(keyGiftBoxRequests).set({ shopifyDraftOrderName: res.name, note: others.length ? others.join(" · ").slice(0, 500) : null }).where(eq(keyGiftBoxRequests.id, id));
    return { placed: true, message: `Order ${res.name} placed in Shopify.` };
  }
  if (res.mock) return { placed: false, message: "" };
  const note = `Draft ${row.g.shopifyDraftOrderName ?? "order"} was made but Shopify ${NOT_PLACED_MARK}: tap Place order, or place it in Shopify.`;
  await db.update(keyGiftBoxRequests).set({ note: [note, ...others].join(" · ").slice(0, 500) }).where(eq(keyGiftBoxRequests.id, id));
  console.log(`[key] draft order ${row.g.shopifyDraftOrderName ?? row.g.shopifyDraftOrderId} not placed as an order: ${res.message}`);
  return { placed: false, message: `Shopify could not place it as an order: ${res.message}` };
}

/**
 * The free scent's draft order, made automatically after a pick (the Ship list button is the
 * fallback). Runs after the creator's screen has answered (Next's after()); never throws and
 * never slows or fails the pick. VIP boxes stay manual.
 */
export function autoDraftScent(memberId: string): void {
  try {
    after(async () => {
      const res = await draftScentFor(memberId).catch((e) => ({ ok: false, message: e instanceof Error ? e.message : "failed" }));
      if (!res.ok) console.log(`[key] automatic scent draft order not made (the Ship list button still works): ${res.message}`);
    });
  } catch {
    console.log("[key] automatic scent draft order could not be scheduled (the Ship list button still works)");
  }
}

/** The member's waiting scent request gets its draft order, unless it has one (or one is being made). */
export async function draftScentFor(memberId: string): Promise<{ ok: boolean; message: string }> {
  const [g] = await db
    .select({ id: keyGiftBoxRequests.id, draftId: keyGiftBoxRequests.shopifyDraftOrderId })
    .from(keyGiftBoxRequests)
    .where(and(eq(keyGiftBoxRequests.memberId, memberId), eq(keyGiftBoxRequests.kind, "scent"), eq(keyGiftBoxRequests.status, "requested")))
    .limit(1);
  if (!g) return { ok: false, message: "No scent waiting to ship." };
  if (draftMade(g.draftId) || draftBeingMade(g.draftId)) return { ok: true, message: "Draft order already exists." };
  return createGiftBoxDraft(g.id);
}

/** The words that mark a "fix that draft" note, so a later update that works can take it off. */
const STALE_DRAFT_MARK = "Shopify could not update it";

/** The note a row gets when its draft order could not be brought in step. */
export function staleDraftNote(change: DraftChange, draftName: string | null): string {
  return `${change === "scent" ? "Scent" : "Address"} changed after draft ${draftName ?? "order"} and ${STALE_DRAFT_MARK}: fix that draft in Shopify.`;
}

/** Notes are kept as " · "-joined parts; this adds one and drops older "fix that draft" parts. */
function noteWith(note: string | null, add: string | null): string | null {
  const parts = (note ?? "").split(" · ").filter((p) => p.trim() && !p.includes(STALE_DRAFT_MARK));
  if (add) parts.unshift(add);
  return parts.length ? parts.join(" · ").slice(0, 500) : null;
}

/**
 * The scent or the address changed on a request that already has a draft order: update that
 * draft in Shopify. If Shopify can't, the row gets a clear note on the Ship list. A second draft
 * is never made here (that could ship twice).
 */
export async function syncGiftBoxDraft(id: string, change: DraftChange): Promise<{ ok: boolean; updated: boolean; message: string }> {
  const row = await shipRowWithMember(id);
  if (!row || row.g.status !== "requested" || !draftMade(row.g.shopifyDraftOrderId)) return { ok: true, updated: false, message: "No draft order to update." };
  if (isOrderName(row.g.shopifyDraftOrderName)) {
    // Already a real order: a draft update would do nothing, so say plainly what to fix by hand.
    const note = `${change === "scent" ? "Scent" : "Address"} changed after order ${row.g.shopifyDraftOrderName} was placed and ${STALE_DRAFT_MARK}: edit that order in Shopify.`;
    await db.update(keyGiftBoxRequests).set({ note: noteWith(row.g.note, note) }).where(eq(keyGiftBoxRequests.id, id));
    return { ok: false, updated: false, message: note };
  }
  const res = await keyShopify().updateGiftBoxDraftOrder(row.g.shopifyDraftOrderId, giftBoxInputFor(row.g, row.m), change);
  if (res.ok) {
    const clean = noteWith(row.g.note, null);
    if (clean !== row.g.note) await db.update(keyGiftBoxRequests).set({ note: clean }).where(eq(keyGiftBoxRequests.id, id));
    return { ok: true, updated: true, message: `Draft order ${row.g.shopifyDraftOrderName ?? ""} updated in Shopify.` };
  }
  const note = staleDraftNote(change, row.g.shopifyDraftOrderName);
  await db.update(keyGiftBoxRequests).set({ note: noteWith(row.g.note, note) }).where(eq(keyGiftBoxRequests.id, id));
  console.log(`[key] draft order ${row.g.shopifyDraftOrderName ?? row.g.shopifyDraftOrderId} not updated (${change}): ${res.message}`);
  return { ok: false, updated: false, message: note };
}

/** Ship list → "Change scent": each method is one guarded statement. */
const scentChangeStore: ScentChangeStore = {
  async getById(rowId) {
    const [g] = await db.select({ kind: keyGiftBoxRequests.kind, scent: keyGiftBoxRequests.scent, status: keyGiftBoxRequests.status }).from(keyGiftBoxRequests).where(eq(keyGiftBoxRequests.id, rowId)).limit(1);
    return g ?? null;
  },
  async setScent(rowId, patch) {
    const changed = await db
      .update(keyGiftBoxRequests)
      .set({ scent: patch.scent, scentVariantId: patch.scentVariantId, note: patch.note })
      .where(and(eq(keyGiftBoxRequests.id, rowId), eq(keyGiftBoxRequests.kind, "scent"), eq(keyGiftBoxRequests.status, "requested")))
      .returning({ memberId: keyGiftBoxRequests.memberId });
    if (changed[0]) await db.update(keyMembers).set({ scentPick: patch.scent }).where(eq(keyMembers.id, changed[0].memberId));
    return changed.length > 0;
  },
};

/**
 * Team only: switch the scent on a request that has not been sent (the creator reached out in time).
 * A draft order that already exists is updated to the new scent (`draft` says how that went).
 */
export async function changeScentRequest(rowId: string, scent: string | null, by: string): Promise<ScentChangeResult & { draft?: { ok: boolean; updated: boolean; message: string } }> {
  const res = await changeScentWith(scentChangeStore, { rowId, scent, menu: await getMonthScents(), by, at: new Date() });
  if (!res.ok || !res.changed) return res;
  return { ...res, draft: await syncGiftBoxDraft(rowId, "scent") };
}

export async function markGiftBoxSent(id: string, by: string): Promise<void> {
  await db.update(keyGiftBoxRequests).set({ status: "sent", sentBy: by, sentAt: new Date() }).where(and(eq(keyGiftBoxRequests.id, id), eq(keyGiftBoxRequests.status, "requested")));
}
