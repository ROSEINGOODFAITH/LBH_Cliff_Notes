/**
 * Owner alerts — server wiring (env, Gmail). Text and flow: owner-alerts.ts.
 * Same recipient and the same on/off gate as the quarter-end alert, through the same plain-text
 * Gmail sender. Call these AFTER the database write, from `after()` (next/server), so the creator
 * never waits on an email and a mail problem can never undo or fail what they did.
 */
import { sendEmail } from "@/lib/gmail";
import { isEndcapStore } from "./endcap-doors";
import { buildInStoreVideoAlert, buildPassJoinAlert, runOwnerAlert, type OwnerAlertOutcome, type OwnerMail } from "./owner-alerts";
import { ownerAlertGate, publicOrigin } from "./quarter-alert-service";
import { handleOf, type KeyMember } from "./service";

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
