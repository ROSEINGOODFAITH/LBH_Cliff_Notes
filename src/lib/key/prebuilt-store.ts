/**
 * Pre-built accounts — the database side (server only). It imports nothing
 * from service.ts, so service.ts can use it without a circular import.
 * The rules live in prebuilt.ts and rates.ts (pure, unit tested).
 *
 * Neon HTTP has no interactive transactions, so every race-sensitive step is a
 * single guarded statement.
 */
import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyInvites, keyLinks, keyMembers, keyPrebuilds, keyWaitlist } from "@/db/schema";
import { movedConfirmation, SIMPLE_AFFILIATE, type CarriedFrom, type PrebuiltInput, type PrebuiltOwner, type PrebuiltStore, type Preset } from "./prebuilt";
import type { MemberRateFields } from "./rates";

export type KeyPrebuild = typeof keyPrebuilds.$inferSelect;

const label = (m: { tiktokHandle?: string | null; igHandle?: string | null; vanity?: string | null; memberNo?: number | null }) => `@${m.tiktokHandle ?? m.igHandle ?? m.vanity ?? (m.memberNo ? `member${m.memberNo}` : "member")}`;
const rate = (bps: number | null) => (bps === null ? null : bps / 10_000);

/* ------------------------------------------------------------------ reads */

export async function prebuildForWaitlist(waitlistId: string): Promise<KeyPrebuild | null> {
  const [p] = await db.select().from(keyPrebuilds).where(eq(keyPrebuilds.waitlistId, waitlistId)).limit(1);
  return p ?? null;
}

export async function prebuildForMember(memberId: string): Promise<KeyPrebuild | null> {
  const [p] = await db.select().from(keyPrebuilds).where(eq(keyPrebuilds.memberId, memberId)).limit(1);
  return p ?? null;
}

/** What the approval email needs to know about a pre-built person (null = a normal application). */
export async function prebuiltEmailArgs(waitlistId: string): Promise<{ code: string | null; linkRate: number | null; ultaRate: number | null } | null> {
  const p = await prebuildForWaitlist(waitlistId);
  return p ? { code: p.presetCode, linkRate: rate(p.commissionRateBps), ultaRate: rate(p.ultaReceiptRateBps) } : null;
}

/** Every pre-built entry, by waitlist entry and by member, for the small tags in the Back Room lists. */
export async function prebuildMaps(): Promise<{ byWaitlist: Map<string, KeyPrebuild>; byMember: Map<string, KeyPrebuild> }> {
  const rows = await db.select().from(keyPrebuilds).limit(1000);
  return { byWaitlist: new Map(rows.map((p) => [p.waitlistId, p])), byMember: new Map(rows.filter((p) => p.memberId).map((p) => [p.memberId as string, p])) };
}

/** The pre-built entry behind one house invite, with the person it is for. For the "Add a creator" confirmation. */
export async function prebuildForInvite(inviteId: string): Promise<{ invite: typeof keyInvites.$inferSelect; entry: typeof keyWaitlist.$inferSelect; pre: KeyPrebuild } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(inviteId)) return null;
  const [row] = await db
    .select({ invite: keyInvites, entry: keyWaitlist, pre: keyPrebuilds })
    .from(keyInvites)
    .innerJoin(keyWaitlist, eq(keyInvites.waitlistId, keyWaitlist.id))
    .innerJoin(keyPrebuilds, eq(keyPrebuilds.waitlistId, keyWaitlist.id))
    .where(and(eq(keyInvites.id, inviteId), isNull(keyInvites.inviterId)))
    .limit(1);
  return row ?? null;
}

/* ------------------------------------------------- words and codes set aside */

/**
 * A pre-built entry still "holds" its code and word while the person has not
 * signed up, or has signed up but has not been given their word yet (they are
 * mid-onboarding). Entries that were withdrawn (waitlist status "declined")
 * hold nothing. Once the member has a word, their own link rows protect it.
 */
const holding = and(ne(keyWaitlist.status, "declined"), or(isNull(keyPrebuilds.memberId), isNull(keyMembers.vanity)));

/**
 * Is this word spoken for by a pre-built account, or would it run into a
 * carried-over code? True when, for someone other than `exceptMemberId`:
 *   - the word, or the code it makes, is set aside for a pre-built person who has not got their word yet;
 *   - a carried-over code (set aside, or already a member's) looks like one of
 *     this word's per-post codes (the word "glow" and the code GLOW25).
 * `word` must already be a valid vanity word (letters only).
 */
export async function wordSetAside(word: string, exceptMemberId: string | null): Promise<boolean> {
  if (!/^[a-z]{3,20}$/.test(word)) return false;
  const WORD = word.toUpperCase();
  const perPost = `^${WORD}[0-9]+$`;
  const [pending] = await db
    .select({ id: keyPrebuilds.id })
    .from(keyPrebuilds)
    .innerJoin(keyWaitlist, eq(keyPrebuilds.waitlistId, keyWaitlist.id))
    .leftJoin(keyMembers, eq(keyPrebuilds.memberId, keyMembers.id))
    .where(
      and(
        holding,
        exceptMemberId ? or(isNull(keyPrebuilds.memberId), ne(keyPrebuilds.memberId, exceptMemberId)) : undefined,
        or(eq(sql`lower(${keyPrebuilds.presetWord})`, word), eq(sql`upper(${keyPrebuilds.presetCode})`, WORD), sql`upper(${keyPrebuilds.presetCode}) ~ ${perPost}`),
      ),
    )
    .limit(1);
  if (pending) return true;
  const [carried] = await db
    .select({ id: keyLinks.id })
    .from(keyLinks)
    .where(and(sql`${keyLinks.carriedFrom} is not null`, sql`upper(${keyLinks.code}) ~ ${perPost}`, exceptMemberId ? ne(keyLinks.memberId, exceptMemberId) : undefined))
    .limit(1);
  return Boolean(carried);
}

/* ------------------------------------------------------------- at sign-up */

/**
 * A new member came in on a pre-built entry's Key: tie the entry to them and
 * give them the rates that were set. Returns the rate fields to merge into the
 * member, or null when the Key was not a pre-built one.
 */
export async function applyPrebuildToMember(inviteId: string, memberId: string): Promise<MemberRateFields | null> {
  const [row] = await db
    .select({ pre: keyPrebuilds })
    .from(keyInvites)
    .innerJoin(keyPrebuilds, eq(keyPrebuilds.waitlistId, keyInvites.waitlistId))
    .where(and(eq(keyInvites.id, inviteId), isNull(keyInvites.inviterId)))
    .limit(1);
  if (!row) return null;
  const [tied] = await db.update(keyPrebuilds).set({ memberId }).where(and(eq(keyPrebuilds.id, row.pre.id), isNull(keyPrebuilds.memberId))).returning({ id: keyPrebuilds.id });
  if (!tied) return null; // already tied to someone (cannot happen with a one-time Key; never hand a preset to a second person)
  const rates: MemberRateFields = { commissionRateBps: row.pre.commissionRateBps, ultaReceiptRateBps: row.pre.ultaReceiptRateBps };
  if (rates.commissionRateBps !== null || rates.ultaReceiptRateBps !== null) await db.update(keyMembers).set(rates).where(eq(keyMembers.id, memberId));
  return rates;
}

/** What was pre-set for this member's code and word (null = not pre-built, or nothing was pre-set). */
export async function presetForMember(memberId: string): Promise<(Preset & { prebuildId: string }) | null> {
  const p = await prebuildForMember(memberId);
  if (!p || (!p.presetCode && !p.presetWord)) return null;
  const carriedFrom: CarriedFrom | null = p.presetCode ? (p.movedFrom === SIMPLE_AFFILIATE ? "simple_affiliate" : "existing") : null;
  return { prebuildId: p.id, code: p.presetCode, word: p.presetWord, carriedFrom, discountId: p.shopifyDiscountId, percentBps: p.discountPercentBps };
}

export async function notePrebuild(prebuildId: string, text: string): Promise<void> {
  await db.update(keyPrebuilds).set({ claimNote: text.slice(0, 300) }).where(eq(keyPrebuilds.id, prebuildId));
}

/* ------------------------------------------------------ Back Room actions */

/** "Done in Simple Affiliate": records who confirmed and when. Only the first confirmation is kept. */
export async function confirmMoved(prebuildId: string, by: string, now = new Date()): Promise<{ ok: boolean; message: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(prebuildId)) return { ok: false, message: "Couldn't find that person." };
  const [pre] = await db.select().from(keyPrebuilds).where(eq(keyPrebuilds.id, prebuildId)).limit(1);
  const patch = movedConfirmation(pre, by, now);
  if (!pre) return { ok: false, message: "Couldn't find that person." };
  if (!patch) return { ok: false, message: pre.movedConfirmedAt ? "Already confirmed." : "Nothing to confirm for this person." };
  const done = await db.update(keyPrebuilds).set(patch).where(and(eq(keyPrebuilds.id, prebuildId), isNull(keyPrebuilds.movedConfirmedAt))).returning({ id: keyPrebuilds.id });
  return done.length ? { ok: true, message: "Noted: they are switched off in Simple Affiliate." } : { ok: false, message: "Already confirmed." };
}

/** Team only: set (or clear, with null) a member's own rates. Applies to new sales from this moment. */
export async function setMemberRates(memberId: string, rates: { commissionRateBps: number | null; ultaReceiptRateBps: number | null }): Promise<{ handle: string } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(memberId)) return null;
  const [m] = await db.update(keyMembers).set(rates).where(eq(keyMembers.id, memberId)).returning({ tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo });
  return m ? { handle: label(m) } : null;
}

/* -------------------------------------------------- "Add a creator" lookups */

export const prebuiltStore: PrebuiltStore = {
  async memberByEmail(email) {
    const [m] = await db
      .select({ tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo, status: keyMembers.status })
      .from(keyMembers)
      .where(eq(sql`lower(${keyMembers.email})`, email.toLowerCase()))
      .limit(1);
    return m ? { label: m.status === "removed" ? `${label(m)}, removed` : label(m) } : null;
  },
  async waitlistByEmail(email) {
    const [row] = await db
      .select({ id: keyWaitlist.id, status: keyWaitlist.status, inviteId: keyWaitlist.inviteId, inviteStatus: keyInvites.status, usedAt: keyInvites.usedAt })
      .from(keyWaitlist)
      .leftJoin(keyInvites, eq(keyWaitlist.inviteId, keyInvites.id))
      .where(eq(sql`lower(${keyWaitlist.email})`, email.toLowerCase()))
      .limit(1);
    return row ? { id: row.id, status: row.status, inviteId: row.inviteId, joined: row.inviteStatus === "used" || Boolean(row.usedAt) } : null;
  },
  async codeOwner(code, exceptEmail) {
    const CODE = code.toUpperCase();
    const [link] = await db
      .select({ tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo })
      .from(keyLinks)
      .innerJoin(keyMembers, eq(keyLinks.memberId, keyMembers.id))
      .where(eq(sql`upper(${keyLinks.code})`, CODE))
      .limit(1);
    if (link) return { label: label(link), pending: false };
    return pendingOwner(or(eq(sql`upper(${keyPrebuilds.presetCode})`, CODE), and(isNull(keyPrebuilds.presetCode), eq(sql`upper(${keyPrebuilds.presetWord})`, CODE))), exceptEmail);
  },
  async wordOwner(word, exceptEmail) {
    const w = word.toLowerCase();
    const WORD = w.toUpperCase();
    const perPost = `^${WORD}[0-9]+$`;
    const who = { tiktokHandle: keyMembers.tiktokHandle, igHandle: keyMembers.igHandle, vanity: keyMembers.vanity, memberNo: keyMembers.memberNo };
    const [m] = await db.select(who).from(keyMembers).where(eq(sql`lower(${keyMembers.vanity})`, w)).limit(1);
    if (m) return { label: label(m), pending: false };
    // The code the word makes, a link word someone had before, or a carried-over code that looks like one of the word's per-post codes.
    const [link] = await db
      .select(who)
      .from(keyLinks)
      .innerJoin(keyMembers, eq(keyLinks.memberId, keyMembers.id))
      .where(or(eq(sql`upper(${keyLinks.code})`, WORD), eq(keyLinks.slug, w), and(sql`${keyLinks.carriedFrom} is not null`, sql`upper(${keyLinks.code}) ~ ${perPost}`)))
      .limit(1);
    if (link) return { label: label(link), pending: false };
    return pendingOwner(or(eq(sql`lower(${keyPrebuilds.presetWord})`, w), eq(sql`upper(${keyPrebuilds.presetCode})`, WORD), sql`upper(${keyPrebuilds.presetCode}) ~ ${perPost}`), exceptEmail);
  },
  async save(entry, existingWaitlistId) {
    const handles = { name: entry.name, tiktokHandle: entry.tiktokHandle, igHandle: entry.igHandle };
    let waitlistId = existingWaitlistId;
    let inviteId: string | null = null;
    if (waitlistId) {
      // An application that was still waiting (or was passed over): keep it, with what the admin just typed on top.
      const [row] = await db
        .update(keyWaitlist)
        .set({ ...(entry.name ? { name: entry.name } : {}), ...(entry.tiktokHandle ? { tiktokHandle: entry.tiktokHandle } : {}), ...(entry.igHandle ? { igHandle: entry.igHandle } : {}), status: "new" })
        .where(and(eq(keyWaitlist.id, waitlistId), ne(keyWaitlist.status, "invited")))
        .returning({ id: keyWaitlist.id, inviteId: keyWaitlist.inviteId });
      inviteId = row?.inviteId ?? null;
    } else {
      const [row] = await db.insert(keyWaitlist).values({ ...handles, email: entry.email, why: null }).onConflictDoNothing().returning({ id: keyWaitlist.id });
      if (row) waitlistId = row.id;
      else {
        // Two taps at once: the other one made the entry. Use it.
        const [again] = await db.select({ id: keyWaitlist.id, inviteId: keyWaitlist.inviteId }).from(keyWaitlist).where(eq(sql`lower(${keyWaitlist.email})`, entry.email)).limit(1);
        waitlistId = again.id;
        inviteId = again.inviteId;
      }
    }
    const preset = presetColumns(entry);
    await db
      .insert(keyPrebuilds)
      .values({ waitlistId: waitlistId as string, ...preset, createdBy: entry.by })
      .onConflictDoUpdate({ target: keyPrebuilds.waitlistId, set: preset, setWhere: isNull(keyPrebuilds.memberId) });
    return { waitlistId: waitlistId as string, inviteId };
  },
};

function presetColumns(entry: PrebuiltInput) {
  return {
    presetCode: entry.code,
    presetWord: entry.word,
    shopifyDiscountId: entry.shopifyDiscountId,
    discountNote: entry.discountNote,
    discountPercentBps: entry.discountPercentBps,
    commissionRateBps: entry.commissionRateBps,
    ultaReceiptRateBps: entry.ultaReceiptRateBps,
    movedFrom: entry.fromSimpleAffiliate ? SIMPLE_AFFILIATE : null,
  };
}

/** Another person's pre-built entry that still holds its code and word, matching `match`. */
async function pendingOwner(match: ReturnType<typeof or>, exceptEmail: string): Promise<PrebuiltOwner | null> {
  const [p] = await db
    .select({ email: keyWaitlist.email, tiktokHandle: keyWaitlist.tiktokHandle, igHandle: keyWaitlist.igHandle })
    .from(keyPrebuilds)
    .innerJoin(keyWaitlist, eq(keyPrebuilds.waitlistId, keyWaitlist.id))
    .leftJoin(keyMembers, eq(keyPrebuilds.memberId, keyMembers.id))
    .where(and(holding, ne(sql`lower(${keyWaitlist.email})`, exceptEmail.toLowerCase()), match))
    .limit(1);
  return p ? { label: p.tiktokHandle || p.igHandle ? `@${p.tiktokHandle ?? p.igHandle}` : p.email, pending: true } : null;
}

/* ------------------------------------------------------------ withdrawing */

/**
 * Take back a pre-built Key before the person has joined (a typo in the code,
 * the wrong email): their open links stop working and the entry is archived
 * ("declined"), which frees the code and word. Nothing is deleted; adding the
 * same email again starts over on the same entry. Returns the Clerk
 * invitations behind the retired links so the caller can revoke them.
 */
export async function withdrawPrebuild(prebuildId: string): Promise<{ ok: boolean; message: string; clerkInvitationIds: string[] }> {
  const none = { ok: false, clerkInvitationIds: [] as string[] };
  if (!/^[0-9a-f-]{36}$/i.test(prebuildId)) return { ...none, message: "Couldn't find that person." };
  const [pre] = await db.select().from(keyPrebuilds).where(eq(keyPrebuilds.id, prebuildId)).limit(1);
  if (!pre) return { ...none, message: "Couldn't find that person." };
  if (pre.memberId) return { ...none, message: "They have already joined. Change their status in Members & Keys instead." };
  const retired = await db
    .update(keyInvites)
    .set({ status: "revoked" })
    .where(and(eq(keyInvites.waitlistId, pre.waitlistId), eq(keyInvites.status, "open"), isNull(keyInvites.inviterId)))
    .returning({ clerkInvitationId: keyInvites.clerkInvitationId });
  await db.update(keyWaitlist).set({ status: "declined" }).where(eq(keyWaitlist.id, pre.waitlistId));
  return { ok: true, message: "Withdrawn. Their Key no longer works, and their code and link word are free again.", clerkInvitationIds: retired.map((r) => r.clerkInvitationId).filter((v): v is string => Boolean(v)) };
}

/** Ids of the members in `ids` who have their own rate set (for the payout page note). */
export async function membersWithOwnRates(ids: string[]): Promise<Map<string, MemberRateFields>> {
  if (!ids.length) return new Map();
  const rows = await db
    .select({ id: keyMembers.id, commissionRateBps: keyMembers.commissionRateBps, ultaReceiptRateBps: keyMembers.ultaReceiptRateBps })
    .from(keyMembers)
    .where(and(inArray(keyMembers.id, ids), or(sql`${keyMembers.commissionRateBps} is not null`, sql`${keyMembers.ultaReceiptRateBps} is not null`)));
  return new Map(rows.map((r) => [r.id, { commissionRateBps: r.commissionRateBps, ultaReceiptRateBps: r.ultaReceiptRateBps }]));
}
