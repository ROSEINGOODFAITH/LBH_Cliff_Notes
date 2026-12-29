/**
 * The quarter-end alert — server wiring (DB, Gmail, env). The rules and the
 * email text are in quarter-alert.ts (pure, unit tested).
 *
 * Send-once: no new table. Two guards, both existing machinery:
 *  1. Inngest: the daily schedule emits ONE event per quarter with a fixed id
 *     (see src/inngest/functions/key-quarter-alert.ts), so a retried or
 *     repeated schedule run cannot start a second send.
 *  2. The app's `events` activity log: a "key.quarter_alert.sent" row per
 *     quarter is written after a successful send and checked before any send,
 *     so a later run (a replay, another environment on the same database)
 *     stops.
 *
 * Email goes out through the existing plain-text Gmail sender, unchanged.
 */
import { and, desc, eq, sql } from "drizzle-orm";
import { fixedAppUrl } from "./canonical-host";
import { db } from "@/db";
import { events } from "@/db/schema";
import { brandConfig } from "@/lib/brand";
import { integrations } from "@/lib/env";
import { gmailConfigured, sendEmail } from "@/lib/gmail";
import { KEY_CONFIG } from "./config";
import type { Quarter } from "./bonus";
import { adminLink, alertGate, runQuarterAlert, type AlertGate, type AlertOutcome, type QuarterAlertInput } from "./quarter-alert";
import { bonusPreview } from "./payout-service";
import { heldSalesCount, pendingReceiptCount } from "./sales-service";

const SENT = "key.quarter_alert.sent";

/** The send itself failed or could not be confirmed. Never retried (a retry could deliver the email twice). */
export class QuarterAlertSendError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuarterAlertSendError";
  }
}

/** Can an owner email go out, and to whom? Shared by the quarter-end alert and the owner alerts (owner-alerts-service.ts). */
export function ownerAlertGate(): AlertGate {
  return gate();
}

function gate(): AlertGate {
  return alertGate({
    mock: process.env.MOCK === "1",
    // David runs the live site with KEY_MOCK=1 (it holds back Shopify, PayPal and the receipt reader) and still
    // wants this email, like the approval email. So KEY_MOCK alone does not stop it; only a test run does.
    keyMock: process.env.NODE_ENV === "test",
    emailOff: process.env.KEY_EMAIL?.trim().toLowerCase() === "off",
    gmailConfigured: gmailConfigured(),
    alertEmail: process.env.KEY_ALERT_EMAIL,
    teamEmails: brandConfig.teamEmails,
  });
}

/** The app's public address for the Back Room link: KEY_APP_URL, else Vercel's production address, else what the caller knows. */
export function publicOrigin(fallback?: string | null): string | null {
  const fixed = fixedAppUrl();
  if (fixed) return fixed;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) return `https://${vercel}`;
  return fallback ?? null;
}

/** When this quarter's real alert went out (null = not yet). */
export async function quarterAlertSentAt(period: string): Promise<Date | null> {
  const [row] = await db
    .select({ ts: events.ts })
    .from(events)
    .where(and(eq(events.type, SENT), sql`${events.payload}->>'period' = ${period}`))
    .orderBy(desc(events.ts))
    .limit(1);
  return row?.ts ?? null;
}

/** The live numbers the email is built from: the pot, the split, and what is waiting on the owner. */
export async function loadQuarterAlert(quarter: Quarter, now: Date = new Date(), origin?: string | null): Promise<Omit<QuarterAlertInput, "test">> {
  const [pot, heldSales, receiptsToReview] = await Promise.all([bonusPreview(quarter, now), heldSalesCount(), pendingReceiptCount()]);
  return {
    quarter,
    rate: pot.rate,
    armyNetCents: pot.armyNetCents,
    salesCents: pot.salesCents,
    topupCents: pot.topupCents,
    potCents: pot.potCents,
    top: pot.allocations.slice(0, KEY_CONFIG.quarterlyBonus.topN).map((a) => ({ rank: a.rank, handle: a.handle, bottles: a.bottles, cents: a.cents })),
    eligibleCount: pot.eligibleCount,
    heldSales,
    receiptsToReview,
    adminUrl: adminLink(publicOrigin(origin)),
  };
}

/**
 * Send the alert. `test: false` is the scheduled run: it only sends on the day
 * before the quarter's last day (Pacific) and at most once per quarter.
 * `test: true` is the Back Room button: sends now, marked TEST, to the same
 * address. Either way nothing is sent in mock mode or without Gmail.
 */
export async function sendQuarterAlert(opts: { test?: boolean; now?: Date; origin?: string | null } = {}): Promise<AlertOutcome> {
  const now = opts.now ?? new Date();
  return runQuarterAlert({
    now,
    test: Boolean(opts.test),
    gate,
    alreadySent: async (period) => (await quarterAlertSentAt(period)) !== null,
    load: (quarter) => loadQuarterAlert(quarter, now, opts.origin),
    send: async ({ to, subject, body }) => {
      try {
        await sendEmail({ to: to.join(", "), subject, body });
      } catch (e) {
        // Past this point the email may or may not have left, so the caller must not try again.
        throw new QuarterAlertSendError(`Gmail did not confirm the quarter-end alert: ${e instanceof Error ? e.message : "unknown error"}`);
      }
    },
    record: async (period) => {
      try {
        await db.insert(events).values({ type: SENT, payload: { period } });
      } catch (e) {
        // The email is out. Failing here must not make anything retry and send it again.
        console.error(`[key] quarter-end alert for ${period} was sent, but the "sent" record could not be saved`, e instanceof Error ? e.message : e);
      }
    },
    log: (line) => console.log(line),
  });
}

export interface QuarterAlertStatus {
  /** Will the alert go out on its own? Needs email to be sendable AND the Inngest schedule to be connected. */
  on: boolean;
  /** Can a test be emailed right now? */
  canSend: boolean;
  /** Why it is off, in plain words with no address ("" when on). */
  reason: string;
  /** How many addresses it goes to (never the addresses themselves). */
  recipients: number;
}

/** For the Command Center "What's live" strip and the test button. */
export function quarterAlertStatus(): QuarterAlertStatus {
  const g = gate();
  let scheduled = false;
  try {
    scheduled = integrations.inngest();
  } catch {
    scheduled = false;
  }
  if (!g.ok) return { on: false, canSend: false, reason: g.reason, recipients: 0 };
  return { on: scheduled, canSend: true, reason: scheduled ? "" : "the Inngest schedule is not connected", recipients: g.to.length };
}
