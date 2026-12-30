/**
 * Owner alerts — server wiring (env, Gmail). Text and flow: owner-alerts.ts.
 * Same recipient and the same on/off gate as the quarter-end alert, through the same plain-text
 * Gmail sender. Call these AFTER the database write, from `after()` (next/server), so the creator
 * never waits on an email and a mail problem can never undo or fail what they did.
 */
import { sendEmail } from "@/lib/gmail";
import { isEndcapStore } from "./endcap-doors";
import { buildInStoreVideoAlert, buildPassJoinAlert, buildPayoutSetAlert, runOwnerAlert, type OwnerAlertOutcome, type OwnerMail } from "./owner-alerts";
import { ownerAlertGate, publicOrigin } from "./quarter-alert-service";
import { handleOf, type KeyMember } from "./service";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { keyMembers } from "@/db/schema";
import { KEY_CONFIG } from "./config";
import { formatMoney } from "./money";
import { maskPayoutHandle, payoutMethodName, payoutState } from "./payout-choice";
import { payoutPreview } from "./payout-service";
import type { AlertGate } from "./quarter-alert";

const send = (mail: OwnerMail): Promise<OwnerAlertOutcome> =>
  runOwnerAlert(
    {
      gate: ownerAlertGate,
      send: async ({ to, subject, body }) => {
        await sendEmail({ to: to.join(", "), subject, body });
      },
      log: (l) => console.log(l),
    },
    mail,
  );

/** Someone became a member through an endcap fast-pass link. */
export function alertPassJoined(member: Pick<KeyMember, "tiktokHandle" | "igHandle" | "vanity" | "memberNo" | "email">, at: Date = new Date()): Promise<OwnerAlertOutcome> {
  const origin = publicOrigin();
  return send(buildPassJoinAlert({ handle: handleOf(member), email: member.email ?? null, at, adminUrl: origin ? `${origin}/key-admin/members` : null }));
}

/** Someone sent an in-store video in (a file, a post link, or both). */
export function alertInStoreVideo(member: Pick<KeyMember, "tiktokHandle" | "igHandle" | "vanity" | "memberNo">, v: { store: string; storeNum: string | null; hasFile: boolean; postUrl: string | null; n: number; max: number; at?: Date }): Promise<OwnerAlertOutcome> {
  const origin = publicOrigin();
  return send(buildInStoreVideoAlert({ handle: handleOf(member), store: v.store, endcap: isEndcapStore(v.storeNum), hasFile: v.hasFile, postUrl: v.postUrl, n: v.n, max: v.max, at: v.at ?? new Date(), reviewUrl: origin ? `${origin}/key-admin/posts` : null }));
}

/**
 * A creator set or changed how they are paid (the payout page or My Card; never the Back Room form).
 * Reads the member and what is payable for them right now, then sends the one alert. Never throws.
 * `deps` is for tests (a fake gate and sender); the live path uses the owner-alert gate and Gmail.
 */
export async function alertPayoutSet(memberId: string, deps: { gate?: () => AlertGate; send?: (m: { to: string[] } & OwnerMail) => Promise<void>; now?: Date; origin?: string | null; log?: (line: string) => void } = {}): Promise<OwnerAlertOutcome> {
  try {
    const now = deps.now ?? new Date();
    const [m] = await db.select().from(keyMembers).where(eq(keyMembers.id, memberId)).limit(1);
    if (!m) return { sent: false, reason: "No such member." };
    const state = payoutState(m);
    const row = (await payoutPreview(now)).find((r) => r.memberId === memberId);
    const cents = row?.cashCents ?? 0;
    const credit = state.method === "store_credit";
    const waiting = cents > 0 ? `${formatMoney(cents)}${credit ? ` (${formatMoney(row?.creditCents ?? 0)} as store credit)` : ""}` : null;
    const destination = credit ? `Laurel Bath House store credit (+${Math.round(KEY_CONFIG.payouts.storeCreditBonus * 100)}%), to their account email` : maskPayoutHandle(state.handle) || null;
    const origin = deps.origin === undefined ? publicOrigin() : deps.origin;
    const mail = buildPayoutSetAlert({ handle: handleOf(m), methodName: payoutMethodName(state.method), destination, waiting, at: now, payUrl: origin ? `${origin.replace(/\/+$/, "")}/key-admin/payouts` : null });
    if (!deps.gate && !deps.send) return await send(mail);
    return await runOwnerAlert(
      {
        gate: deps.gate ?? ownerAlertGate,
        send:
          deps.send ??
          (async ({ to, subject, body }) => {
            await sendEmail({ to: to.join(", "), subject, body });
          }),
        log: deps.log ?? ((l) => console.log(l)),
      },
      mail,
    );
  } catch {
    return { sent: false, reason: "The alert could not be sent." };
  }
}
