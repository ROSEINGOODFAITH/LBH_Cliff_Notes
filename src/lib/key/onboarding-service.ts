/**
 * THE KEY — link first (server only). The moment a Key is claimed and we know
 * a handle, the member gets their word, so their link and code work before
 * they tap anything. Rules for the screens: path.ts (onboardingSteps) and
 * onboarding.ts (pure, unit tested). DB tests: tests/key-onboarding-db.test.ts.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyInvites, keyMembers, keyWaitlist } from "@/db/schema";
import { KEY_CONFIG } from "./config";
import { assignPresetOrVanity } from "./prebuilt-service";
import { claimInviteAndCreateMember, type KeyMember } from "./service";

const knowsHandle = (m: Pick<KeyMember, "tiktokHandle" | "igHandle">) => Boolean(m.tiktokHandle || m.igHandle);

/**
 * Give an onboarding member their word (and so /word and code WORD) if they
 * do not have one yet and we know a handle to make it from. A pre-built member
 * gets what was set up for them. Never touches a member who already has a word
 * or has finished onboarding. Returns the member as it now is.
 */
export async function ensureMemberLink(member: KeyMember): Promise<KeyMember> {
  if (member.vanity || member.status !== "onboarding" || !knowsHandle(member)) return member;
  const word = await assignPresetOrVanity(member);
  return word ? { ...member, vanity: word } : member;
}

/** Claim the Key (one-time, see claimInviteAndCreateMember) and, link first, make the word right away. */
export async function claimKeyWithLink(args: { token: string; clerkUserId: string; email: string | null; name: string | null }): Promise<{ ok: true; member: KeyMember } | { ok: false; reason: string }> {
  const res = await claimInviteAndCreateMember(args);
  if (!res.ok) return res;
  return { ok: true, member: await ensureMemberLink(res.member) };
}

/**
 * "Enter the House": onboarding → active, guarded on still being in onboarding, so a member the
 * daily job (or the team) paused meanwhile stays paused. True = this call moved them in.
 */
export async function completeOnboarding(memberId: string, doneStep: number): Promise<boolean> {
  const [won] = await db
    .update(keyMembers)
    .set({ status: "active", onboardingStep: doneStep })
    .where(and(eq(keyMembers.id, memberId), eq(keyMembers.status, "onboarding")))
    .returning({ id: keyMembers.id });
  return Boolean(won);
}

/** When a trial member's one-time code stops: the application's own end date (it was made when they applied). */
export async function trialCodeEndsAt(member: Pick<KeyMember, "inviteId" | "trialCode">): Promise<Date | null> {
  if (!member.inviteId || !member.trialCode) return null;
  const [row] = await db
    .select({ endsAt: keyWaitlist.trialCodeEndsAt })
    .from(keyInvites)
    .innerJoin(keyWaitlist, eq(keyInvites.waitlistId, keyWaitlist.id))
    .where(and(eq(keyInvites.id, member.inviteId), isNull(keyInvites.inviterId)))
    .limit(1);
  return row?.endsAt ?? null;
}

/**
 * An order used a trial code: remember it on the member it belongs to, so
 * Home stops offering it. Case does not matter. Nothing else on the member changes.
 *
 * The order can come in BEFORE they claim their Key (buy first, then sign up): there
 * is no member yet, so the application's code end date is moved up to now as well (a
 * one-use code ends when it is used). Home reads that date, so the "$39 code" card
 * never shows a spent code, whichever came first.
 */
export async function noteTrialCodeUsed(codes: readonly string[], now: Date = new Date()): Promise<void> {
  const prefix = `${KEY_CONFIG.trial.codePrefix}-`.toUpperCase();
  const trial = codes.map((c) => c.trim().toUpperCase()).filter((c) => c.startsWith(prefix));
  for (const code of trial) {
    await db
      .update(keyMembers)
      .set({ verified: sql`coalesce(${keyMembers.verified}, '{}'::jsonb) || '{"trialCodeUsed": true}'::jsonb` })
      .where(sql`upper(${keyMembers.trialCode}) = ${code}`);
    await db
      .update(keyWaitlist)
      .set({ trialCodeEndsAt: now })
      .where(and(sql`upper(${keyWaitlist.trialCode}) = ${code}`, sql`(${keyWaitlist.trialCodeEndsAt} is null or ${keyWaitlist.trialCodeEndsAt} > ${now.toISOString()}::timestamptz)`));
  }
}
