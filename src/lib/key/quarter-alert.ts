/**
 * THE KEY — the quarter-end alert: one plain-text email to the owner on the
 * day before a quarter's last day (Pacific), so there is a full day to clear
 * held sales and receipts before the pot closes at midnight.
 *
 * This file is pure (no DB, no network): when the alert is due, who gets it,
 * what it says, and the send-once flow with everything outside injected.
 * The DB / Gmail / Inngest wiring lives in quarter-alert-service.ts and
 * src/inngest/functions/key-quarter-alert.ts.
 * Unit tested in tests/key-quarter-alert.test.ts.
 *
 * OWNER ONLY: this email shows the pot's rate and every seller's estimated
 * share. It must never go to a creator.
 */
import { KEY_CONFIG } from "./config";
import { potRateLabel, quarterOf, type Quarter } from "./bonus";
import { formatMoney } from "./money";
import { addDays, keyDay, keyIsoDay } from "./time";

/* ------------------------------------------------------------------ when */

/** True all day (Pacific) on the day before the quarter's last day: Dec 30 for Q4, Mar 30, Jun 29, Sep 29. */
export function isDayBeforeQuarterEnd(now: Date): boolean {
  return keyIsoDay(now) === addDays(quarterOf(now).lastDay, -1);
}

/** The Inngest schedule: every morning at this hour, Pacific (the function itself decides whether today is the day). */
export const QUARTER_ALERT_HOUR = 8;
export const QUARTER_ALERT_CRON = `TZ=${KEY_CONFIG.timeZone} 0 ${QUARTER_ALERT_HOUR} * * *`;

/** One alert per quarter: this key names it (Inngest event id + the "sent" log row). */
export function quarterAlertKey(period: string): string {
  return `key-quarter-alert-${period}`;
}

/* ------------------------------------------------------------------- who */

const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

/**
 * Who gets the alert: KEY_ALERT_EMAIL (one address, or several separated by
 * commas); if that is not set, the FIRST address on the team list in
 * brand.config.ts. The first one only, because that list is the sign-in
 * allowlist: it can grow to include teammates, and today both entries are the
 * owner, who should get one copy, not two.
 */
export function alertRecipients(setting: string | null | undefined, teamEmails: readonly string[]): { to: string[]; from: "setting" | "team" | "none"; invalid?: string } {
  const typed = (setting ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (typed.length) {
    const bad = typed.find((x) => !EMAIL.test(x));
    return bad ? { to: [], from: "setting", invalid: bad } : { to: [...new Set(typed)], from: "setting" };
  }
  const first = teamEmails.map((x) => x.trim()).find((x) => EMAIL.test(x));
  return first ? { to: [first], from: "team" } : { to: [], from: "none" };
}

export interface AlertSwitches {
  /** Global MOCK flag (MOCK=1): nothing in the app talks to the outside world. */
  mock: boolean;
  /** KEY_MOCK=1 (or a test run): every Key integration stays a mock. */
  keyMock: boolean;
  /** KEY_EMAIL=off: The Key sends no email at all. */
  emailOff: boolean;
  gmailConfigured: boolean;
  /** KEY_ALERT_EMAIL as typed (may be empty). */
  alertEmail: string | null | undefined;
  teamEmails: readonly string[];
}

export type AlertGate = { ok: true; to: string[] } | { ok: false; reason: string };

/** Can the alert be emailed at all? The reason never contains an address (it is logged and shown on screen). */
export function alertGate(s: AlertSwitches): AlertGate {
  if (s.mock) return { ok: false, reason: "mock mode is on (MOCK=1)" };
  if (s.keyMock) return { ok: false, reason: "The Key is in mock mode (KEY_MOCK=1)" };
  if (s.emailOff) return { ok: false, reason: "Key email is switched off (KEY_EMAIL=off)" };
  if (!s.gmailConfigured) return { ok: false, reason: "Gmail is not configured" };
  const who = alertRecipients(s.alertEmail, s.teamEmails);
  if (who.invalid) return { ok: false, reason: "KEY_ALERT_EMAIL is not a valid email address" };
  if (!who.to.length) return { ok: false, reason: "no address to send to (set KEY_ALERT_EMAIL)" };
  return { ok: true, to: who.to };
}

/* ------------------------------------------------------------------ what */

export interface QuarterAlertInput {
  quarter: Quarter;
  /** ADMIN-ONLY rate, 0.05. */
  rate: number;
  armyNetCents: number;
  salesCents: number;
  topupCents: number;
  potCents: number;
  /** The live split: the top N members who sold at least one bottle, best first. */
  top: Array<{ rank: number; handle: string; bottles: number; cents: number }>;
  /** Members who sold at least one bottle this quarter. */
  eligibleCount: number;
  heldSales: number;
  receiptsToReview: number;
  /** Full link to the Back Room, or null when the app's public address is not known. */
  adminUrl: string | null;
  test?: boolean;
}

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const weekday = (d: Date) => new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: KEY_CONFIG.timeZone }).format(d);

/** The alert email, plain text. Short lines, no table (mail apps do not keep columns lined up). */
export function buildQuarterAlert(input: QuarterAlertInput): { subject: string; body: string } {
  const q = input.quarter;
  const topN = KEY_CONFIG.quarterlyBonus.topN;
  const name = q.label.replace("-", " ");
  const next = quarterOf(q.end).label.replace("-", " ");
  const lastDay = new Date(q.end.getTime() - 1);
  const lines: string[] = [];
  if (input.test) lines.push("THIS IS A TEST. It is the same email you will get the day before the quarter ends, with today's numbers.", "");
  lines.push(`${name} ends tomorrow, ${weekday(lastDay)} ${keyDay(lastDay)}, at midnight Pacific.`, "");

  lines.push(`THE POT RIGHT NOW: ${formatMoney(input.potCents)}`);
  lines.push(`- Army sales this quarter: ${formatMoney(input.armyNetCents)}`);
  lines.push(`- ${potRateLabel(input.rate)} of those sales: ${formatMoney(input.salesCents)}`);
  lines.push(`- Your top-up: ${formatMoney(input.topupCents)}`, "");

  if (input.top.length) {
    lines.push(`TOP ${Math.min(topN, input.top.length)} RIGHT NOW (Bottles Sold, estimated share)`);
    for (const m of input.top) lines.push(`${m.rank}. ${m.handle} · ${count(m.bottles, "bottle")} · ${formatMoney(m.cents)}`);
    if (input.eligibleCount < topN) {
      lines.push(`Only ${count(input.eligibleCount, "member has", "members have")} sold a bottle this quarter, so only ${input.eligibleCount === 1 ? "that one shares" : `those ${input.eligibleCount} share`} the pot.`);
    } else if (input.eligibleCount === topN) {
      lines.push(`${count(input.eligibleCount, "member has", "members have")} sold a bottle this quarter. All ${topN} share the pot.`);
    } else {
      lines.push(`${count(input.eligibleCount, "member has", "members have")} sold a bottle this quarter. Only the top ${topN} share the pot.`);
    }
  } else {
    lines.push("NOBODY HAS SOLD A BOTTLE THIS QUARTER YET");
    lines.push("If that holds until midnight tomorrow, nothing is paid and the pot does not carry over.");
  }
  lines.push("");

  lines.push("WAITING ON YOU (these can change the result)");
  if (input.heldSales || input.receiptsToReview) {
    lines.push(`- ${count(input.heldSales, "held sale")}`);
    lines.push(`- ${count(input.receiptsToReview, "receipt")} to review`);
    lines.push("Clear them before the close if you can, and in any case before you approve the payout. They are not in the pot or the ranking until you do.");
  } else {
    lines.push("Nothing. No held sales and no receipts to review.");
  }
  lines.push("");

  lines.push("WHAT HAPPENS NEXT");
  lines.push(`1. The quarter closes at midnight Pacific tomorrow night. Sales after that count toward ${next}.`);
  lines.push('2. After the close, open the Back Room and tap "Approve payout". That locks the pot and the split.');
  lines.push(`3. It pays ${keyDay(q.paysOn)}, ${KEY_CONFIG.quarterlyBonus.payDaysAfterQuarterEnd} days after the quarter ends. Nothing is sent until you tap "Approve & pay all".`);
  lines.push("");
  lines.push(input.adminUrl ? `Back Room: ${input.adminUrl}` : "Back Room: open the app and go to /key-admin");
  lines.push("");
  lines.push("These numbers are live and will move until the close. The shares are estimates.");
  lines.push("Sent by The Key the day before each quarter ends. Only you get this email.");

  const subject = `${input.test ? "TEST: " : ""}${name} ends tomorrow at midnight Pacific. The pot is ${formatMoney(input.potCents)}`;
  return { subject, body: lines.join("\n") };
}

/** The Back Room link for the email: the app's public address + /key-admin (null when the address is unknown). */
export function adminLink(origin: string | null | undefined): string | null {
  const base = (origin ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\/[^\s/]+/.test(base) ? `${base}/key-admin` : null;
}

/* ------------------------------------------------------------- send once */

export interface AlertDeps {
  now: Date;
  /** true = the "Send me a test alert" button: sends now, marked TEST, and does not use up the quarter's one real alert. */
  test: boolean;
  gate(): AlertGate;
  /** Has this quarter's real alert already gone out? */
  alreadySent(period: string): Promise<boolean>;
  /** Read the live numbers (everything except `test`). */
  load(quarter: Quarter): Promise<Omit<QuarterAlertInput, "test">>;
  send(message: { to: string[]; subject: string; body: string }): Promise<void>;
  /** Remember that this quarter's real alert went out. */
  record(period: string): Promise<void>;
  /** One plain line per run. Never given an address. */
  log(line: string): void;
}

export type AlertOutcome =
  | { status: "sent"; period: string; recipients: number; subject: string }
  | { status: "not_due"; period: string }
  | { status: "already_sent"; period: string }
  | { status: "skipped"; period: string; reason: string };

/**
 * The whole flow, in order: is today the day → can email go out at all → has
 * this quarter's alert already been sent → build → send → record.
 * A real run sends AT MOST ONCE per quarter: a second run finds the record and
 * stops. When email cannot go out (mock mode, Gmail not set, no address) it
 * does nothing except log one line with no address in it.
 */
export async function runQuarterAlert(deps: AlertDeps): Promise<AlertOutcome> {
  const quarter = quarterOf(deps.now);
  const period = quarter.label;
  if (!deps.test && !isDayBeforeQuarterEnd(deps.now)) return { status: "not_due", period };
  const gate = deps.gate();
  if (!gate.ok) {
    deps.log(`[key] quarter-end alert for ${period} not sent: ${gate.reason}`);
    return { status: "skipped", period, reason: gate.reason };
  }
  if (!deps.test && (await deps.alreadySent(period))) {
    deps.log(`[key] quarter-end alert for ${period} was already sent; not sending again`);
    return { status: "already_sent", period };
  }
  const message = buildQuarterAlert({ ...(await deps.load(quarter)), test: deps.test });
  await deps.send({ to: gate.to, ...message });
  if (!deps.test) await deps.record(period);
  deps.log(`[key] quarter-end alert for ${period} sent${deps.test ? " (test)" : ""} to ${count(gate.to.length, "address", "addresses")}`);
  return { status: "sent", period, recipients: gate.to.length, subject: message.subject };
}
