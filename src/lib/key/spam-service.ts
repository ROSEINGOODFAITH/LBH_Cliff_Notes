/**
 * THE KEY — the bot checks' DB side (server only). The rules are in spam.ts (pure, tested).
 *
 * No migration: every apply is logged in the existing `events` table (type "key.apply", jsonb payload
 * with the IP and email as keyed hashes, never raw), which is what the per-IP / per-email rate limits
 * count. Held applications use the waitlist's plain-text status: "spam" (Suspected spam, waiting for the
 * team) and "archived" (the team said spam: hidden, never deleted). Why each was held is in the event.
 */
import { and, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { events, keyInvites, keyWaitlist } from "@/db/schema";
import { keyShopify, type KeyEmailAdapter, type KeyShopifyAdapter } from "./adapters";
import { isUuid } from "./approval";
import { ARCHIVED_STATUS, SPAM_STATUS, trialFromWaitlist, type NotNowResult } from "./filter-service";
import { n } from "./service";
import { checkFormStamp, formSecret, hashFor, spamVerdict, turnstileKeys, verifyTurnstile, type RateCounts, type SpamVerdict } from "./spam";

export const APPLY_EVENT = "key.apply";
export const SPAM_EVENT = "key.spam";

const HOUR = 3_600_000;
const ipOf = sql`${events.payload}->>'ip'`;
const emailOf = sql`${events.payload}->>'email'`;
const outcomeOf = sql`${events.payload}->>'outcome'`;

/** Earlier applications from this IP / email (see RateCounts). Null when there is nothing to count by. */
export async function applyRateCounts(ipHash: string | null, emailHash: string | null, now: Date): Promise<RateCounts | null> {
  if (!ipHash && !emailHash) return null;
  const count = async (...where: SQL[]) => {
    const [row] = await db
      .select({ c: sql<number>`count(*)` })
      .from(events)
      .where(and(eq(events.type, APPLY_EVENT), ...where));
    return n(row?.c);
  };
  const hourAgo = new Date(now.getTime() - HOUR);
  const dayAgo = new Date(now.getTime() - 24 * HOUR);
  const [ipLastHour, ipTrialsLastDay, emailLastHour] = await Promise.all([
    ipHash ? count(sql`${ipOf} = ${ipHash}`, sql`${events.ts} >= ${hourAgo}`) : 0,
    ipHash ? count(sql`${ipOf} = ${ipHash}`, sql`${outcomeOf} = 'trial'`, sql`${events.ts} >= ${dayAgo}`) : 0,
    emailHash ? count(sql`${emailOf} = ${emailHash}`, sql`${events.ts} >= ${hourAgo}`) : 0,
  ]);
  return { ipLastHour, ipTrialsLastDay, emailLastHour };
}

export interface ScreenArgs {
  honeypot: string | null;
  stamp: string | null;
  turnstileToken: string | null;
  ip: string | null;
  handle: string | null;
  email: string | null;
  proofCount: number;
  now?: Date;
  /** Tests: the form secret (default: derived from CLERK_SECRET_KEY). */
  secret?: Buffer | null;
  /** Tests: the Turnstile secret (default: TURNSTILE_SECRET_KEY, only when the site key is set too). */
  turnstileSecret?: string | null;
  fetch?: typeof fetch;
}

/** Every bot check for one submit. Honeypot first and alone (no DB, no Cloudflare). */
export async function screenApplication(a: ScreenArgs): Promise<{ verdict: SpamVerdict; ipHash: string | null; emailHash: string | null }> {
  const now = a.now ?? new Date();
  const secret = a.secret === undefined ? formSecret() : a.secret;
  const ipHash = hashFor("ip", a.ip, secret);
  const emailHash = hashFor("email", a.email, secret);
  if (a.honeypot && a.honeypot.trim()) return { verdict: { kind: "honeypot", reasons: ["honeypot"] }, ipHash, emailHash };
  const tsSecret = a.turnstileSecret === undefined ? (turnstileKeys()?.secret ?? null) : a.turnstileSecret;
  const [rate, turnstile] = await Promise.all([
    applyRateCounts(ipHash, emailHash, now).catch(() => null), // a DB hiccup never holds a real person
    verifyTurnstile(a.turnstileToken, a.ip, { secret: tsSecret, fetch: a.fetch }),
  ]);
  const verdict = spamVerdict({ honeypot: null, stamp: checkFormStamp(a.stamp, now.getTime(), secret), rate, handle: a.handle, email: a.email, wouldTrial: a.proofCount === 0, turnstile });
  return { verdict, ipHash, emailHash };
}

/** One row per submit (what the rate limits count). Never throws. */
export async function logApply(e: { ipHash: string | null; emailHash: string | null; outcome: string; waitlistId: string | null; reasons: readonly string[] }, now: Date = new Date()): Promise<void> {
  try {
    await db.insert(events).values({ type: APPLY_EVENT, ts: now, payload: { ip: e.ipHash, email: e.emailHash, outcome: e.outcome, waitlistId: e.waitlistId, reasons: [...e.reasons] } });
  } catch {
    /* logging never breaks applying */
  }
}

/* ============================================================ Back Room */

export type SpamRow = typeof keyWaitlist.$inferSelect & { reasons: string[] };

/** Why each row was held: the newest "key.apply" / "key.spam" event that names it. */
async function reasonsFor(ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!ids.length) return out;
  const rows = await db
    .select({ payload: events.payload })
    .from(events)
    .where(and(inArray(events.type, [APPLY_EVENT, SPAM_EVENT]), inArray(sql<string>`${events.payload}->>'waitlistId'`, ids)))
    .orderBy(desc(events.ts));
  for (const r of rows) {
    const p = (r.payload ?? {}) as { waitlistId?: string; reasons?: unknown };
    const rs = Array.isArray(p.reasons) ? p.reasons.filter((x): x is string => typeof x === "string") : [];
    if (p.waitlistId && rs.length && !out.has(p.waitlistId)) out.set(p.waitlistId, rs);
  }
  return out;
}

/** Back Room → Waitlist → "Suspected spam": the held rows (newest first) and how many were archived. */
export async function listSuspectedSpam(limit = 200): Promise<{ rows: SpamRow[]; archived: number }> {
  const rows = await db.select().from(keyWaitlist).where(eq(keyWaitlist.status, SPAM_STATUS)).orderBy(desc(keyWaitlist.createdAt)).limit(limit);
  const [a] = await db.select({ c: sql<number>`count(*)` }).from(keyWaitlist).where(eq(keyWaitlist.status, ARCHIVED_STATUS));
  const why = await reasonsFor(rows.map((r) => r.id));
  return { rows: rows.map((r) => ({ ...r, reasons: why.get(r.id) ?? [] })), archived: n(a?.c) };
}

export type SpamActionResult = { ok: true; message: string } | { ok: false; message: string };

/** One guarded move out of "spam" (two taps at once: one wins). */
async function moveFromSpam(id: string, to: string, extra?: SQL): Promise<typeof keyWaitlist.$inferSelect | null> {
  if (!isUuid(id)) return null;
  const [row] = await db
    .update(keyWaitlist)
    .set({ status: to })
    .where(and(eq(keyWaitlist.id, id), eq(keyWaitlist.status, SPAM_STATUS), extra))
    .returning();
  return row ?? null;
}

/** "Not spam → waitlist": back in the normal line for Approve / Not now. Nothing is sent. */
export async function spamToWaitlist(id: string): Promise<SpamActionResult> {
  const row = await moveFromSpam(id, "new");
  return row ? { ok: true, message: `${row.email} is back in line.` } : { ok: false, message: "That one is not in Suspected spam any more." };
}

/** "Archive": hidden from the Waitlist for good (never deleted). Re-applying with that email changes nothing. */
export async function archiveSpam(id: string): Promise<SpamActionResult> {
  const row = await moveFromSpam(id, ARCHIVED_STATUS);
  return row ? { ok: true, message: `Archived ${row.email}.` } : { ok: false, message: "That one is not in Suspected spam any more." };
}

/**
 * "Not spam → trial": the normal trial path (the one-use code in Shopify, the trial link, the trial email),
 * as if they had passed the checks. Only for a held application that never had a trial (a trial the team
 * marked spam has had its code switched off; put it back in line instead).
 */
export async function spamToTrial(id: string, deps: { shopify?: KeyShopifyAdapter; mailer?: KeyEmailAdapter; origin: string; now?: Date }): Promise<NotNowResult | { kind: "not_spam"; email: null }> {
  const row = await moveFromSpam(id, "new", isNull(keyWaitlist.trialAt));
  if (!row) return { kind: "not_spam", email: null };
  return trialFromWaitlist(row.id, { ...deps, notNow: false });
}

export type MarkSpamResult =
  | { kind: "marked"; email: string; code: "off" | "mock" | "none" | "failed"; detail: string | null; joined: boolean }
  | { kind: "not_trial" | "not_found" };

/**
 * Back Room → a trial row → "Mark spam": switches its trial code off in Shopify, retires its unused trial
 * link (so no account can be made with it) and moves the row to Suspected spam. One guarded UPDATE
 * (trial → spam), so a double tap switches the code off once. Someone who already made an account keeps it
 * (pause them in Members if needed).
 */
export async function markTrialSpam(id: string, deps: { shopify?: KeyShopifyAdapter; by?: string | null; now?: Date } = {}): Promise<MarkSpamResult> {
  if (!isUuid(id)) return { kind: "not_found" };
  const now = deps.now ?? new Date();
  const [row] = await db
    .update(keyWaitlist)
    .set({ status: SPAM_STATUS })
    .where(and(eq(keyWaitlist.id, id), eq(keyWaitlist.status, "trial")))
    .returning();
  if (!row) {
    const [exists] = await db.select({ id: keyWaitlist.id }).from(keyWaitlist).where(eq(keyWaitlist.id, id)).limit(1);
    return { kind: exists ? "not_trial" : "not_found" };
  }
  // The unused trial link stops working (a used one means they already joined: left alone).
  const used = await db
    .select({ id: keyInvites.id })
    .from(keyInvites)
    .where(and(eq(keyInvites.waitlistId, id), isNull(keyInvites.inviterId), sql`(${keyInvites.status} = 'used' or ${keyInvites.usedAt} is not null)`))
    .limit(1);
  await db.update(keyInvites).set({ status: "revoked" }).where(and(eq(keyInvites.waitlistId, id), isNull(keyInvites.inviterId), eq(keyInvites.status, "open")));

  let code: "off" | "mock" | "none" | "failed" = "none";
  let detail: string | null = null;
  if (row.trialDiscountId && row.trialCode) {
    const res = await (deps.shopify ?? keyShopify()).deactivateDiscountCode(row.trialDiscountId).catch((e: unknown) => ({ ok: false, mock: false, message: e instanceof Error ? e.message : String(e) }));
    code = res.mock ? "mock" : res.ok ? "off" : "failed";
    detail = res.ok ? null : res.message;
  }
  const note = code === "off" ? "Marked spam: code switched off in Shopify." : code === "mock" ? "Marked spam. Mock: code not switched off in Shopify." : code === "failed" ? `Marked spam, but Shopify did not switch the code off: ${detail ?? "unknown"}`.slice(0, 300) : "Marked spam.";
  await db.update(keyWaitlist).set({ trialCodeNote: note }).where(eq(keyWaitlist.id, id));
  await db.insert(events).values({ type: SPAM_EVENT, ts: now, payload: { waitlistId: id, reasons: ["team"], by: deps.by ?? null, code } }).catch(() => null);
  return { kind: "marked", email: row.email, code, detail, joined: used.length > 0 };
}

/** The Back Room's one line after "Mark spam". */
export function markSpamMessage(r: MarkSpamResult): string {
  if (r.kind !== "marked") return r.kind === "not_found" ? "Couldn't find that application." : "That one is not a trial any more (already marked?).";
  const code = { off: "Their trial code is switched off in Shopify.", mock: "Test mode: no Shopify code to switch off.", none: "There was no Shopify code to switch off.", failed: `Shopify did not switch the code off (${r.detail ?? "unknown"}). Switch it off in Shopify by hand.` }[r.code];
  return `${r.email} moved to Suspected spam. ${code}${r.joined ? " They had already made an account: pause them in Members if needed." : ""}`;
}
