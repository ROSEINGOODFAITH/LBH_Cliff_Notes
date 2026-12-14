/**
 * Back Room → Members & Keys → "Approved · not signed up yet" → Approve (David, Dec 14 2026).
 *
 * Someone who was sent the trial (they skipped the proofs, or got "Not now") but is good enough to
 * be in the program: one tap approves them. They get the normal "You're approved" email with a
 * fresh Key (the Back Room approval path), their unused trial link stops working, and their unused
 * trial code is switched off in Shopify (a member gets the free scent instead). They join as a full
 * member, not a trial member. Only a trial that has NOT signed up yet: one who already made a trial
 * account is put in with "Add to VIP" on their row in the members table.
 */
import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { keyInvites, keyWaitlist } from "@/db/schema";
import { keyShopify, type ClerkInviteAdapter, type KeyEmailAdapter, type KeyShopifyAdapter } from "./adapters";
import { inviteFromWaitlist } from "./service";

export type TrialApproveResult =
  | { kind: "approved"; email: string; emailed: boolean; emailError: string | null; code: "off" | "mock" | "none" | "failed"; detail: string | null }
  | { kind: "not_trial" | "joined" | "not_found" | "changed"; email: string | null };

export async function approveFromTrial(
  waitlistId: string,
  deps: { origin: string; shopify?: KeyShopifyAdapter; mailer?: KeyEmailAdapter; clerk?: ClerkInviteAdapter; now?: Date },
): Promise<TrialApproveResult> {
  const [row] = await db.select().from(keyWaitlist).where(eq(keyWaitlist.id, waitlistId)).limit(1);
  if (!row) return { kind: "not_found", email: null };
  if (row.status !== "trial") return { kind: "not_trial", email: row.email };
  const used = await db
    .select({ id: keyInvites.id })
    .from(keyInvites)
    .where(and(eq(keyInvites.waitlistId, row.id), isNull(keyInvites.inviterId), or(eq(keyInvites.status, "used"), isNotNull(keyInvites.usedAt))))
    .limit(1);
  if (used.length) return { kind: "joined", email: row.email };

  // The approval path: a fresh Key, status → invited (guarded on the trial link, so a double tap approves once),
  // the trial link retired, the "You're approved" email sent.
  const res = await inviteFromWaitlist(row.id, row.inviteId ?? null, deps.origin, { mailer: deps.mailer, clerk: deps.clerk, now: deps.now ? () => deps.now! : undefined });
  if (!res.ok) return { kind: "not_found", email: row.email };
  const [after] = await db.select({ status: keyWaitlist.status, inviteId: keyWaitlist.inviteId }).from(keyWaitlist).where(eq(keyWaitlist.id, row.id)).limit(1);
  if (after?.status !== "invited" || after.inviteId === row.inviteId) return { kind: "changed", email: row.email };

  let code: "off" | "mock" | "none" | "failed" = "none";
  let detail: string | null = null;
  if (row.trialDiscountId && row.trialCode) {
    const off = await (deps.shopify ?? keyShopify()).deactivateDiscountCode(row.trialDiscountId).catch((e: unknown) => ({ ok: false, mock: false, message: e instanceof Error ? e.message : String(e) }));
    code = off.mock ? "mock" : off.ok ? "off" : "failed";
    detail = off.ok ? null : off.message;
  }
  const note = code === "failed" ? `Approved, but Shopify did not switch the trial code off: ${detail ?? "unknown"}`.slice(0, 300) : code === "mock" ? "Approved. Mock: trial code not switched off in Shopify." : "Approved into the program: trial code switched off.";
  await db.update(keyWaitlist).set({ trialCodeNote: note }).where(eq(keyWaitlist.id, row.id));
  return { kind: "approved", email: row.email, emailed: res.email === "sent", emailError: res.email === "sent" ? null : (res.emailError ?? null), code, detail };
}

/** The one line the Back Room shows after the tap. */
export function trialApproveMessage(r: TrialApproveResult): string {
  switch (r.kind) {
    case "approved": {
      const mail = r.emailed ? `${r.email} is approved. Their Key is emailed.` : `${r.email} is approved, but the Key email did not send${r.emailError ? `: ${r.emailError}` : ""}. Tap Resend on their row.`;
      const code = r.code === "failed" ? ` Shopify did not switch their trial code off (${r.detail ?? "unknown"}): switch it off in Shopify by hand.` : r.code === "off" ? " Their trial code is switched off." : "";
      return `${mail}${code}`;
    }
    case "joined":
      return `${r.email} already signed up on the trial. Tap "Add to VIP" on their row in the members table to put them in.`;
    case "not_trial":
      return "That one is not on the trial any more (already approved?).";
    case "changed":
      return "That application just changed. Refresh and try again.";
    default:
      return "Application not found.";
  }
}
