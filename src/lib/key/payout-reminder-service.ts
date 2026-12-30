/**
 * "One thing before we can pay you" — server wiring (DB, mailer, env). Words: payout-reminder-email.ts.
 *
 * Sent to each member "Approve & pay all" skipped, at most once per press and at most once per
 * 24 hours per member, with no new table and no migration: every try is a "key.payout_reminder_email"
 * row in the app's `events` activity log (member, amount, sent or not and why), and a sent one in the
 * last 24 hours stops the next. It goes out AFTER the batch is saved and never blocks, fails or undoes it.
 * Replies go to the owner: Reply-To is the owner-alert address (KEY_ALERT_EMAIL, else the first
 * team email). The mailer switches are the approval email's (KEY_EMAIL=off, MOCK=1, no Gmail, a test run).
 */
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { events } from "@/db/schema";
import { keyEmail, type KeyEmailAdapter } from "./adapters/email";
import { APP_ORIGIN, fixedAppUrl } from "./canonical-host";
import { PAYOUT_REMINDER_EVERY_MS, buildPayoutReminderEmail, type PayoutHoldWhy } from "./payout-reminder-email";
import { ownerAlertGate } from "./quarter-alert-service";

export const PAYOUT_REMINDER_EVENT = "key.payout_reminder_email";

export interface PayoutReminderDeps {
  mailer?: KeyEmailAdapter;
  /** Where replies go. Default: the owner-alert address(es). Null = no Reply-To. */
  replyTo?: string | null;
  origin?: string;
  log?: (line: string) => void;
}

export interface SkippedMember {
  memberId: string;
  email: string | null;
  waitingCents: number;
  why: PayoutHoldWhy;
  method: string;
}

export type ReminderOutcome = { sent: true } | { sent: false; reason: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function ownerReplyTo(): string | null {
  try {
    const g = ownerAlertGate();
    return g.ok && g.to.length ? g.to.join(", ") : null;
  } catch {
    return null;
  }
}

/** Per member: when the last reminder really went out (null = never). */
export async function lastPayoutReminders(memberIds: string[], since?: Date): Promise<Map<string, Date>> {
  const out = new Map<string, Date>();
  if (!memberIds.length) return out;
  const rows = await db
    .select({ memberId: sql<string>`${events.payload}->>'memberId'`, ts: sql<Date | string>`max(${events.ts})` })
    .from(events)
    .where(and(eq(events.type, PAYOUT_REMINDER_EVENT), sql`${events.payload}->>'sent' = 'true'`, inArray(sql`${events.payload}->>'memberId'`, memberIds), ...(since ? [gt(events.ts, since)] : [])))
    .groupBy(sql`${events.payload}->>'memberId'`);
  for (const r of rows) if (r.memberId && r.ts) out.set(r.memberId, new Date(r.ts));
  return out;
}

/** Email one skipped member, unless they were reminded in the last 24 hours. Never throws. */
export async function sendPayoutReminder(m: SkippedMember, batchId: string | null, now: Date = new Date(), deps: PayoutReminderDeps = {}): Promise<ReminderOutcome> {
  const log = (l: string) => {
    try {
      (deps.log ?? ((x: string) => console.log(x)))(l);
    } catch {
      /* a logger must not break anything */
    }
  };
  const finish = async (outcome: ReminderOutcome, record = true): Promise<ReminderOutcome> => {
    if (record) {
      try {
        await db.insert(events).values({ type: PAYOUT_REMINDER_EVENT, payload: { memberId: m.memberId, batchId, waitingCents: m.waitingCents, why: m.why, sent: outcome.sent, reason: outcome.sent ? null : outcome.reason }, ts: now });
      } catch {
        log("[key] payout reminder: the outcome could not be saved");
      }
    }
    // The log never carries an address or the message.
    log(outcome.sent ? "[key] payout reminder sent" : `[key] payout reminder not sent: ${outcome.reason}`);
    return outcome;
  };
  try {
    if (m.waitingCents <= 0) return { sent: false, reason: "Nothing waiting." };
    const to = (m.email ?? "").trim();
    if (!EMAIL_RE.test(to)) return await finish({ sent: false, reason: "No email on file for this creator." });
    const recent = await lastPayoutReminders([m.memberId], new Date(now.getTime() - PAYOUT_REMINDER_EVERY_MS));
    if (recent.has(m.memberId)) return await finish({ sent: false, reason: "Already reminded in the last 24 hours." }, false);
    const mail = buildPayoutReminderEmail({ waitingCents: m.waitingCents, why: m.why, method: m.method, origin: (deps.origin ?? fixedAppUrl() ?? APP_ORIGIN).replace(/\/+$/, "") });
    const replyTo = deps.replyTo === undefined ? ownerReplyTo() : deps.replyTo;
    const res = await (deps.mailer ?? keyEmail()).send({ to, ...mail, ...(replyTo ? { replyTo } : {}) });
    return await finish(res.sent ? { sent: true } : { sent: false, reason: res.reason });
  } catch {
    // The mailer's own error text is not kept: it could carry an address.
    return await finish({ sent: false, reason: "The email could not be sent." });
  }
}

/** Remind every skipped member, one after the other (each member once per call). Never throws. */
export async function sendPayoutReminders(skipped: SkippedMember[], batchId: string | null, now: Date = new Date(), deps: PayoutReminderDeps = {}): Promise<{ sent: number; notSent: number }> {
  let sent = 0;
  let notSent = 0;
  const seen = new Set<string>();
  for (const m of skipped) {
    if (seen.has(m.memberId)) continue;
    seen.add(m.memberId);
    const res = await sendPayoutReminder(m, batchId, now, deps).catch(() => ({ sent: false as const, reason: "The email could not be sent." }));
    if (res.sent) sent++;
    else notSent++;
  }
  return { sent, notSent };
}
