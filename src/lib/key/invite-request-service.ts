/**
 * THE KEY — a member's Key now asks David first (David, Dec 9 2026). Server only.
 *
 * Opening a member's Key (/key/i/<token>, inviterId set) shows the same pitch, and the button is
 * "Request my Key": a short form (handle + email). The request
 *  1. uses the member's Key (one guarded UPDATE open → used: a Key makes one request, ever), and
 *  2. puts the friend in line on the Waitlist (key_waitlist, status "new"), and
 *  3. ties the two: the member's invite row gets `waitlist_id` = that waitlist row.
 *
 * No new column: the tie is the member's own invite row (key_invites.inviter_id = the member,
 * key_invites.waitlist_id = the request). Every house-invite query already filters
 * inviter_id IS NULL, so a member's Key is never mistaken for an approval link.
 *
 * From there the Waitlist works as usual: Approve → the normal approval email (a house link);
 * Not now → the trial. When the friend joins on that house link, claimInviteAndCreateMember
 * (service.ts) finds the member's Key tied to the same waitlist row and sets invitedById, so the
 * $50 invite bonus is credited to the member exactly as before.
 */
import { and, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyInvites, keyMembers, keyWaitlist } from "@/db/schema";
import { getInviteByToken, handleOf } from "./service";
import { inviteValidity } from "./invites";

export interface KeyRequestInput {
  token: string;
  email: string;
  name: string | null;
  tiktokHandle: string | null;
  igHandle: string | null;
}

/**
 * "added" = in line now, tied to the member. `fresh` = a brand-new application (the apply alert goes out).
 * "already" = this email is already in line / in the trial / approved: the Key is NOT used, nothing changes.
 * "joined" = this email is already a member: the Key is NOT used.
 * Anything else: the Key can't make a request (used, expired, not a member's Key…).
 */
export type KeyRequestOutcome =
  | { kind: "added"; waitlistId: string; inviterId: string; inviterHandle: string | null; fresh: boolean }
  | { kind: "already" | "joined" }
  | { kind: "invalid"; reason: string };

export async function requestKeyFromInvite(v: KeyRequestInput, now: Date = new Date()): Promise<KeyRequestOutcome> {
  const invite = await getInviteByToken(v.token);
  const validity = inviteValidity(invite, now);
  if (validity !== "ok" || !invite) return { kind: "invalid", reason: validity };
  if (!invite.inviterId) return { kind: "invalid", reason: "not_member_key" };
  const email = v.email.trim().toLowerCase();

  // Already a member, or already on the Waitlist past "new": the Key stays unused for someone else.
  const [member] = await db.select({ id: keyMembers.id }).from(keyMembers).where(sql`lower(trim(${keyMembers.email})) = ${email}`).limit(1);
  if (member) return { kind: "joined" };
  const [existing] = await db.select().from(keyWaitlist).where(eq(keyWaitlist.email, email)).limit(1);
  // "spam" (held by the apply form's bot checks, e.g. a bot used this email): a member's Key vouches, so back in line.
  if (existing && existing.status !== "new" && existing.status !== "declined" && existing.status !== "spam") return { kind: "already" };
  if (existing) {
    // Already tied to a member's Key: one inviter per application (the first Key wins).
    const [tied] = await db.select({ id: keyInvites.id }).from(keyInvites).where(and(eq(keyInvites.waitlistId, existing.id), isNotNull(keyInvites.inviterId))).limit(1);
    if (tied) return { kind: "already" };
  }

  // The Key makes one request: the same guard as a claim (open, unexpired → used).
  const [used] = await db
    .update(keyInvites)
    .set({ status: "used", usedAt: now })
    .where(and(eq(keyInvites.id, invite.id), eq(keyInvites.status, "open"), gte(keyInvites.expiresAt, now), isNull(keyInvites.waitlistId)))
    .returning({ id: keyInvites.id });
  if (!used) return { kind: "invalid", reason: "used" };

  let row = existing ?? null;
  if (!row) {
    const [inserted] = await db
      .insert(keyWaitlist)
      .values({ email, name: v.name, tiktokHandle: v.tiktokHandle, igHandle: v.igHandle })
      .onConflictDoNothing()
      .returning();
    row = inserted ?? (await db.select().from(keyWaitlist).where(eq(keyWaitlist.email, email)).limit(1))[0] ?? null;
  } else {
    // An earlier application by this email (in line, or an old "declined"): back in line, newest handle wins.
    const [updated] = await db
      .update(keyWaitlist)
      .set({ status: "new", tiktokHandle: v.tiktokHandle ?? row.tiktokHandle, igHandle: v.igHandle ?? row.igHandle, name: v.name ?? row.name })
      .where(and(eq(keyWaitlist.id, row.id), inArray(keyWaitlist.status, ["new", "declined", "spam"])))
      .returning();
    row = updated ?? row;
  }
  if (!row) {
    // Should not happen; give the Key back rather than lose it.
    await db.update(keyInvites).set({ status: "open", usedAt: null }).where(eq(keyInvites.id, invite.id));
    return { kind: "invalid", reason: "not_found" };
  }
  await db.update(keyInvites).set({ waitlistId: row.id }).where(eq(keyInvites.id, invite.id));
  return { kind: "added", waitlistId: row.id, inviterId: invite.inviterId, inviterHandle: invite.inviterHandle, fresh: !existing };
}

/** Waitlist rows → the member whose Key they came in on ("Invited by @handle" in the Back Room). */
export async function invitersForWaitlist(waitlistIds: string[]): Promise<Map<string, { inviterId: string; handle: string }>> {
  const out = new Map<string, { inviterId: string; handle: string }>();
  if (!waitlistIds.length) return out;
  const rows = await db
    .select({ waitlistId: keyInvites.waitlistId, inviterId: keyInvites.inviterId, tt: keyMembers.tiktokHandle, ig: keyMembers.igHandle, vanity: keyMembers.vanity, no: keyMembers.memberNo })
    .from(keyInvites)
    .innerJoin(keyMembers, eq(keyInvites.inviterId, keyMembers.id))
    .where(and(inArray(keyInvites.waitlistId, waitlistIds), isNotNull(keyInvites.inviterId)));
  for (const r of rows) if (r.waitlistId && r.inviterId && !out.has(r.waitlistId)) out.set(r.waitlistId, { inviterId: r.inviterId, handle: handleOf({ tiktokHandle: r.tt, igHandle: r.ig, vanity: r.vanity, memberNo: r.no }) });
  return out;
}

/** Share Key: a member's used Keys → who requested with them and where that request stands. */
export async function requestsForInvites(inviteIds: string[]): Promise<Map<string, { handle: string; status: string }>> {
  const out = new Map<string, { handle: string; status: string }>();
  if (!inviteIds.length) return out;
  const rows = await db
    .select({ inviteId: keyInvites.id, tt: keyWaitlist.tiktokHandle, ig: keyWaitlist.igHandle, status: keyWaitlist.status })
    .from(keyInvites)
    .innerJoin(keyWaitlist, eq(keyInvites.waitlistId, keyWaitlist.id))
    .where(and(inArray(keyInvites.id, inviteIds), isNotNull(keyInvites.inviterId)));
  for (const r of rows) out.set(r.inviteId, { handle: r.tt || r.ig ? `@${r.tt ?? r.ig}` : "A creator", status: r.status });
  return out;
}
