/**
 * Saving a creator's payout choice (server only). Rules: payout-choice.ts.
 * Every save, by the creator (My Card, /key/payout) or by the team (Back Room), goes through
 * savePayoutChoice, which also stamps verified.payoutChosenAt so "store credit" can be told apart
 * from "never chose".
 */
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyMembers } from "@/db/schema";
import type { PayoutMethod } from "./config";
import { PAYOUT_CHOICE_ERROR, PAYOUT_CHOSEN_KEY, judgePayoutChoice, payoutAdminLabel } from "./payout-choice";

/** One guarded write: the method, the handle, and the "chosen" stamp (merged into the JSON, nothing else in it is touched). */
export async function savePayoutChoice(memberId: string, choice: { method: PayoutMethod; handle: string | null }, now: Date = new Date()): Promise<void> {
  const stamp = JSON.stringify({ [PAYOUT_CHOSEN_KEY]: now.toISOString() });
  await db
    .update(keyMembers)
    .set({ payoutMethod: choice.method, payoutHandle: choice.handle, verified: sql`coalesce(${keyMembers.verified}, '{}'::jsonb) || ${stamp}::jsonb` })
    .where(eq(keyMembers.id, memberId));
}

/**
 * Back Room: set a creator's payout method and handle for them (they replied to the approval
 * email with it). Same rules as the creator's own form; PayPal or Venmo needs a usable destination.
 */
export async function setMemberPayoutByTeam(memberId: string, method: string | null, handle: string | null, now: Date = new Date()): Promise<{ ok: boolean; message: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(memberId)) return { ok: false, message: "Missing member." };
  const [m] = await db.select({ payoutMethod: keyMembers.payoutMethod, payoutHandle: keyMembers.payoutHandle }).from(keyMembers).where(eq(keyMembers.id, memberId)).limit(1);
  if (!m) return { ok: false, message: "Missing member." };
  if (!method) return { ok: false, message: "Pick PayPal, Venmo or store credit." };
  const verdict = judgePayoutChoice({ method, handle, current: m, requireHandle: true });
  if (!verdict.ok) return { ok: false, message: `Not saved. ${PAYOUT_CHOICE_ERROR[verdict.error]}` };
  await savePayoutChoice(memberId, verdict, now);
  return { ok: true, message: `Saved. They are paid by ${payoutAdminLabel({ payoutMethod: verdict.method, payoutHandle: verdict.handle, verified: { [PAYOUT_CHOSEN_KEY]: true } }).text}.` };
}
