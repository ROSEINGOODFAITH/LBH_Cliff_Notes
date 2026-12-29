/**
 * "Your Ulta video is approved" — server wiring (DB, mailer, env). Words and flow: instore-approved-email.ts.
 *
 * Sent once per video, with no new table and no migration. Two guards, both existing machinery:
 *  1. it is only started by the ONE approval call that flipped the video to approved
 *     (reviewInStoreVideo's `approvedNow`), so pressing Approve twice or "Add the bonus line"
 *     never starts a second send;
 *  2. a "key.instore_approved_email" row in the app's `events` activity log is written after each
 *     try (sent or not, and why) and a sent one is checked before any send.
 * The email goes out AFTER the approval is saved and never blocks, fails or undoes it.
 * Replies go to the owner: Reply-To is the owner-alert address (KEY_ALERT_EMAIL, else the first
 * team email), the same recipient rule as the owner alerts.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { events, keyAttributedOrders, keyInstoreVideos, keyMembers } from "@/db/schema";
import { keyEmail, keyEmailOffReason, type KeyEmailAdapter } from "./adapters/email";
import { APP_ORIGIN, fixedAppUrl } from "./canonical-host";
import { KEY_CONFIG } from "./config";
import { IN_STORE_SOURCE, firstApprovedByMember, inStoreBonusFor, inStoreUsed } from "./instore";
import { buildInStoreApprovedEmail, runInStoreApprovedEmail, type ApprovedEmailOutcome } from "./instore-approved-email";
import { reviewInStoreVideo } from "./instore-service";
import { ownerAlertGate } from "./quarter-alert-service";

export const APPROVED_EMAIL_EVENT = "key.instore_approved_email";

export interface ApprovedEmailDeps {
  mailer?: KeyEmailAdapter;
  /** Where replies go. Default: the owner-alert address(es). Null = no Reply-To. */
  replyTo?: string | null;
  origin?: string;
  now?: Date;
  log?: (line: string) => void;
}

/** The owner's address for replies, by the owner alerts' own rule. Null when there is none (the email still goes). */
function ownerReplyTo(): string | null {
  try {
    const g = ownerAlertGate();
    return g.ok && g.to.length ? g.to.join(", ") : null;
  } catch {
    return null;
  }
}

/** Email the creator that this approved video is approved, with the payout options. Never throws. */
export async function sendInStoreApprovedEmail(videoId: string, deps: ApprovedEmailDeps = {}): Promise<ApprovedEmailOutcome> {
  try {
    const now = deps.now ?? new Date();
    const [row] = await db
      .select({ v: keyInstoreVideos, email: keyMembers.email, payoutMethod: keyMembers.payoutMethod, payoutHandle: keyMembers.payoutHandle, verified: keyMembers.verified })
      .from(keyInstoreVideos)
      .innerJoin(keyMembers, eq(keyInstoreVideos.memberId, keyMembers.id))
      .where(eq(keyInstoreVideos.id, videoId))
      .limit(1);
    if (!row || row.v.status !== "approved") return { sent: false, reason: "That video is not approved." };
    const mine = await db.select({ id: keyInstoreVideos.id, memberId: keyInstoreVideos.memberId, status: keyInstoreVideos.status, reviewedAt: keyInstoreVideos.reviewedAt, createdAt: keyInstoreVideos.createdAt }).from(keyInstoreVideos).where(eq(keyInstoreVideos.memberId, row.v.memberId));
    const bonuses = await db
      .select({ externalId: keyAttributedOrders.externalId, orderedAt: keyAttributedOrders.orderedAt })
      .from(keyAttributedOrders)
      .where(and(eq(keyAttributedOrders.source, IN_STORE_SOURCE), inArray(keyAttributedOrders.externalId, [row.v.id, row.v.memberId])));
    const bonus = inStoreBonusFor(row.v, firstApprovedByMember(mine).get(row.v.memberId), bonuses);
    const mail = buildInStoreApprovedEmail({
      store: row.v.store,
      bonusCents: row.v.bonusCents,
      payDaysAfterApproval: row.v.payDaysAfterApproval,
      payableOn: bonus ? new Date(bonus.orderedAt.getTime() + KEY_CONFIG.pendingHoldDays * 86_400_000) : null,
      now,
      member: row,
      used: inStoreUsed(mine),
      max: KEY_CONFIG.inStoreVideo.maxPerCreator,
      origin: (deps.origin ?? fixedAppUrl() ?? APP_ORIGIN).replace(/\/+$/, ""),
    });
    const mailer = deps.mailer ?? keyEmail();
    return await runInStoreApprovedEmail(
      {
        to: row.email,
        replyTo: deps.replyTo === undefined ? ownerReplyTo() : deps.replyTo,
        alreadySent: async () => {
          const [e] = await db
            .select({ id: events.id })
            .from(events)
            .where(and(eq(events.type, APPROVED_EMAIL_EVENT), sql`${events.payload}->>'videoId' = ${videoId}`, sql`${events.payload}->>'sent' = 'true'`))
            .limit(1);
          return Boolean(e);
        },
        send: (msg) => mailer.send(msg),
        record: async (outcome) => {
          await db.insert(events).values({ type: APPROVED_EMAIL_EVENT, payload: { videoId, memberId: row.v.memberId, sent: outcome.sent, reason: outcome.sent ? null : outcome.reason } });
        },
        log: deps.log ?? ((l) => console.log(l)),
      },
      mail,
    );
  } catch {
    return { sent: false, reason: "The email could not be sent." };
  }
}

/** Per video: the latest try at the approval email (for the Back Room row). */
export async function approvedEmailStatus(videoIds: string[]): Promise<Map<string, { sent: boolean; reason: string | null; at: Date }>> {
  const out = new Map<string, { sent: boolean; reason: string | null; at: Date }>();
  if (!videoIds.length) return out;
  const rows = await db
    .select({ payload: events.payload, ts: events.ts })
    .from(events)
    .where(and(eq(events.type, APPROVED_EMAIL_EVENT), inArray(sql`${events.payload}->>'videoId'`, videoIds)))
    .orderBy(events.ts);
  for (const r of rows) {
    const p = (r.payload ?? {}) as { videoId?: string; sent?: boolean; reason?: string | null };
    if (!p.videoId) continue;
    // A sent one wins over any later "already sent" style row; otherwise the latest try is shown.
    if (out.get(p.videoId)?.sent) continue;
    out.set(p.videoId, { sent: p.sent === true, reason: p.reason ?? null, at: r.ts });
  }
  return out;
}

/**
 * What the Back Room's Approve / Decline buttons call: decide the video, then (only on the one
 * call that approved it) email the creator. The email runs through `defer` AFTER the decision is
 * saved: the action passes next/server's after(), so David's click never waits on Gmail. A mail
 * problem can't fail or undo the approval.
 */
export async function reviewInStoreVideoAndEmail(
  id: string,
  approve: boolean,
  by: string,
  reason: string | null,
  opts: ApprovedEmailDeps & { defer?: (task: () => Promise<unknown>) => void } = {},
): Promise<{ ok: boolean; message: string; emailed: boolean }> {
  const res = await reviewInStoreVideo(id, approve, by, reason, opts.now ?? new Date());
  if (!res.approvedNow) return { ok: res.ok, message: res.message, emailed: false };
  const task = () => sendInStoreApprovedEmail(id, opts).catch(() => ({ sent: false as const, reason: "The email could not be sent." }));
  let started = true;
  try {
    (opts.defer ?? ((t) => void t()))(task);
  } catch {
    started = false; // nowhere to run it: the approval still stands
  }
  // What David reads right after the click. Whether email can go at all is known now; the send itself comes after.
  let off: string | null = null;
  try {
    off = opts.mailer ? (opts.mailer.live ? null : "email is off") : keyEmailOffReason();
  } catch {
    off = null;
  }
  const note = !started || off ? " No email went to the creator (email is off here): tell them yourself." : " They're being emailed now, with their payout options.";
  return { ok: res.ok, message: `${res.message}${note}`, emailed: started && !off };
}
