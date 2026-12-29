/**
 * The endcap fast pass (server only). Rules: endcap-pass.ts.
 *
 * enterWithPass: the creator opened their pass link and is signed in. If the signed-in email is
 * the pass's email they become an approved, active member right now, through the SAME code paths
 * as everyone else (nothing here inserts a member by itself):
 *   - they applied before (a waitlist row with this email) → the Back Room approval
 *     (inviteFromWaitlist), with a mailer that sends nothing and no Clerk invitation, then
 *     the Key is claimed as usual (claimKeyWithLink);
 *   - never applied → a house Key (createHouseInvite, the admin path) is made and claimed;
 *   - already a member still in onboarding → onboarding is completed for them.
 * Then their word (link + code) is made from their handle, and onboarding is skipped
 * (completeOnboarding). With no handle known yet, the pass page asks for one: their link is
 * how sales, and the ad's 15%, are credited to them.
 * No email is sent from here, ever.
 */
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyInvites, keyWaitlist } from "@/db/schema";
import type { ClerkInviteAdapter, KeyEmailAdapter } from "./adapters";
import { inviteValidity } from "./invites";
import { claimKeyWithLink, completeOnboarding, ensureMemberLink } from "./onboarding-service";
import { passEmailMatches, passSecret, verifyPass } from "./endcap-pass";
import { SCENT_FLOW_DONE_STEP } from "./path";
import { createHouseInvite, getMemberByClerkId, inviteFromWaitlist, updateMember, type KeyMember } from "./service";
import type { KeyUser } from "./session";

/** The note on a house Key made by a fast pass (shows in the Back Room's invite lists). */
export const PASS_INVITE_NOTE = "endcap-pass";

/** The approval path, without the email: the creator is already here, signed in. */
const NO_EMAIL: KeyEmailAdapter = { live: false, send: async () => ({ sent: false, reason: "Endcap fast pass: they signed in with their link. No email was sent." }) };
const NO_CLERK_INVITE: ClerkInviteAdapter = { live: false, create: async () => ({ ok: false, reason: "off", message: "fast pass" }) as never, revoke: async () => false };

export type PassEntry =
  /** `joined`: this visit is the one that made them an active member (the owner alert goes out once, not on every repeat visit). */
  | { kind: "in"; member: KeyMember; joined?: boolean }
  | { kind: "need_handle"; member: KeyMember }
  | { kind: "mismatch"; passEmail: string }
  | { kind: "unverified" }
  | { kind: "removed" }
  | { kind: "invalid"; reason: "malformed" | "bad_signature" | "wrong_purpose" | "expired" | "no_secret" }
  | { kind: "failed"; reason: string };

export interface PassDeps {
  getMember: (user: KeyUser) => Promise<KeyMember | null>;
  origin: string;
  now?: Date;
  secret?: Buffer | null;
}

const knowsHandle = (m: Pick<KeyMember, "tiktokHandle" | "igHandle">) => Boolean(m.tiktokHandle || m.igHandle);

/** A one-time Key for this email: their approved application's open Key, a fresh approval of it, or a house Key. */
async function keyTokenFor(email: string, origin: string): Promise<string> {
  const [w] = await db
    .select()
    .from(keyWaitlist)
    .where(sql`lower(${keyWaitlist.email}) = ${email}`)
    .limit(1);
  if (w) {
    const open = async (inviteId: string | null) => {
      if (!inviteId) return null;
      const [inv] = await db.select().from(keyInvites).where(eq(keyInvites.id, inviteId)).limit(1);
      return inv && inviteValidity(inv) === "ok" ? inv.token : null;
    };
    const already = await open(w.inviteId);
    if (already) return already;
    const res = await inviteFromWaitlist(w.id, w.inviteId ?? null, origin, { mailer: NO_EMAIL, clerk: NO_CLERK_INVITE });
    if (res.ok) {
      const token = await open(res.inviteId);
      if (token) return token;
    }
  }
  return (await createHouseInvite(PASS_INVITE_NOTE)).token;
}

/** Their member row in onboarding → done: word made (if a handle is known), onboarding skipped. */
async function finishFor(member: KeyMember): Promise<PassEntry> {
  if (member.status === "removed") return { kind: "removed" };
  if (member.status !== "onboarding") return { kind: "in", member };
  if (!knowsHandle(member)) return { kind: "need_handle", member };
  const linked = await ensureMemberLink(member);
  await completeOnboarding(member.id, Math.max(member.onboardingStep ?? 0, SCENT_FLOW_DONE_STEP));
  return { kind: "in", member: { ...linked, status: "active" }, joined: true };
}

export async function enterWithPass(token: string, user: KeyUser, deps: PassDeps): Promise<PassEntry> {
  const check = verifyPass(token, deps.secret === undefined ? passSecret() : deps.secret, deps.now ?? new Date());
  if (!check.ok) return { kind: "invalid", reason: check.reason };
  if (!passEmailMatches(check.email, user.email)) return { kind: "mismatch", passEmail: check.email };
  // Clerk's email-code sign-in verifies the address; a login whose email is not verified does not count.
  if (!user.emailVerified) return { kind: "unverified" };

  let member = await deps.getMember(user);
  if (!member) {
    const res = await claimKeyWithLink({ token: await keyTokenFor(check.email, deps.origin), clerkUserId: user.userId, email: user.email, name: user.name });
    if (!res.ok) {
      // A double tap: the first request made the member.
      member = await getMemberByClerkId(user.userId);
      if (!member) return { kind: "failed", reason: res.reason };
    } else member = res.member;
    // Their application's handle (if they applied) is seeded by the claim; a house Key has none.
  }
  return finishFor(member);
}

/** The one question a pass asks when we know no handle: TikTok or Instagram. Then straight in. */
export async function saveHandleAndEnter(member: KeyMember, h: { handle: string; platform: "tiktok" | "instagram" }): Promise<PassEntry> {
  if (member.status !== "onboarding" || knowsHandle(member)) return finishFor(member);
  const patch = h.platform === "instagram" ? { igHandle: h.handle } : { tiktokHandle: h.handle };
  await updateMember(member.id, patch);
  return finishFor({ ...member, ...patch });
}

/** Back Room: how many fast-pass Keys have been used (people who came in on a pass with no application). */
export async function passJoinCount(): Promise<number> {
  const [row] = await db
    .select({ c: sql<number>`count(*)` })
    .from(keyInvites)
    .where(and(eq(keyInvites.note, PASS_INVITE_NOTE), eq(keyInvites.status, "used")));
  return Number(row?.c ?? 0);
}
