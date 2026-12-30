/**
 * End cap photo refunds: the database side and the pay button (server only, Dec 30 2026).
 * Rules live in refunds.ts, PayPal in adapters/refund-payouts.ts.
 *
 * NOBODY IS PAID TWICE. Every step that matters is ONE guarded SQL statement (the Neon HTTP driver
 * has no open transactions), so two clicks, two tabs or a retry can't both win:
 *  1. Claim: the confirmed refunds move Ready → sending together with their batch row, all or none,
 *     and only if each one still has the exact amount and destination that was confirmed.
 *  2. PayPal is called once, only by whoever won the claim, with a batch id saved beforehand.
 *  3. The answer is saved. PayPal took it → sent. PayPal clearly said no → failed. Anything else
 *     (or a crash in between) → "check PayPal": it stays out of every later batch until a person
 *     links the PayPal batch, or says it is not there. Nothing ever goes back to Ready by itself.
 */
import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyRefundBatches, keyRefunds } from "@/db/schema";
import { REFUND_BATCH_HEADER, REFUND_NOTE, refundPayouts, type RefundPayoutAdapter, type RefundSendResult } from "./adapters/refund-payouts";
import { isRefundId, judgeRefundDetails, openStatus, parseRefundAmount, parseRefundDate, parseRefundPaste, peopleCount, refundMoney, REFUND_MAX_CENTS, REFUND_OPEN, REFUND_RELEASE_AFTER_MS, REFUND_STUCK_MS, type ConfirmedRefund, type NewRefund } from "./refunds";
import { keyIsoDay } from "./time";

export type KeyRefund = typeof keyRefunds.$inferSelect;
export type KeyRefundBatch = typeof keyRefundBatches.$inferSelect;
type Outcome = { ok: boolean; message: string };

/* ================================================================ reading */

export interface RefundBoard {
  ready: KeyRefund[];
  waiting: KeyRefund[];
  /** On its way, or the outcome is unknown. Grouped under their batch on the page. */
  inFlight: KeyRefund[];
  problems: KeyRefund[];
  paid: KeyRefund[];
  removed: KeyRefund[];
  batches: KeyRefundBatch[];
  readyCents: number;
}

/** True when a batch's outcome is not known: PayPal gave no clear answer, or the answer was never saved. */
export const batchNeedsCheck = (b: Pick<KeyRefundBatch, "status" | "approvedAt">, now: Date) => b.status === "check" || (b.status === "sending" && now.getTime() - b.approvedAt.getTime() > REFUND_STUCK_MS);

export async function refundBoard(): Promise<RefundBoard> {
  const [rows, batches] = await Promise.all([db.select().from(keyRefunds).orderBy(keyRefunds.createdAt, keyRefunds.name, keyRefunds.id), db.select().from(keyRefundBatches).orderBy(desc(keyRefundBatches.approvedAt))]);
  const live = rows.filter((r) => !r.archivedAt);
  const of = (...s: string[]) => live.filter((r) => s.includes(r.status));
  // Ready is judged again from the details, never only from the saved word.
  const ready = of("ready").filter((r) => openStatus(r) === "ready");
  return {
    ready,
    waiting: live.filter((r) => r.status === "waiting" || (r.status === "ready" && !ready.includes(r))),
    inFlight: of("sending", "check"),
    problems: of("failed", "returned"),
    paid: of("sent", "unclaimed", "paid_by_hand").sort((a, b) => (b.paidAt?.getTime() ?? 0) - (a.paidAt?.getTime() ?? 0)),
    removed: rows.filter((r) => r.archivedAt),
    batches,
    readyCents: ready.reduce((s, r) => s + r.amountCents, 0),
  };
}

/* ================================================================= adding */

/** The same form pressed twice makes the same id, so the second press adds nothing. */
export function refundRowId(formKey: string, line: number): string {
  const h = createHash("sha256").update(`key-refund:${formKey}:${line}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Add refunds. One already here (same email thread ID, removed ones included, or the same form again) is skipped, never changed. */
export async function addRefunds(rows: Array<{ line: number; refund: NewRefund }>, formKey: string, by: string): Promise<{ added: number; skippedLines: number[] }> {
  if (!rows.length) return { added: 0, skippedLines: [] };
  const values = rows.map(({ line, refund }) => ({ id: refundRowId(formKey, line), ...refund, status: openStatus(refund), addedBy: by }));
  const added = new Set((await db.insert(keyRefunds).values(values).onConflictDoNothing().returning({ id: keyRefunds.id })).map((r) => r.id));
  return { added: added.size, skippedLines: rows.filter(({ line }) => !added.has(refundRowId(formKey, line))).map((r) => r.line) };
}

export interface RefundPreview {
  rows: Array<{ line: number; refund: NewRefund; ready: boolean; note: "already" | "already_removed" | "lookalike" | null }>;
  bad: Array<{ line: number; raw: string; errors: string[] }>;
}

/** What a paste would add. Reads only. */
export async function previewRefunds(text: string, now: Date = new Date()): Promise<RefundPreview> {
  const { good, bad } = parseRefundPaste(text, keyIsoDay(now));
  if (!good.length) return { rows: [], bad };
  const here = await db.select({ name: keyRefunds.name, amountCents: keyRefunds.amountCents, externalId: keyRefunds.externalId, archivedAt: keyRefunds.archivedAt }).from(keyRefunds);
  const byThread = new Map(here.filter((h) => h.externalId).map((h) => [h.externalId!, h]));
  const alike = (n: string, c: number) => `${n.toLowerCase()}|${c}`;
  const known = new Set(here.filter((h) => !h.archivedAt).map((h) => alike(h.name, h.amountCents)));
  return {
    bad,
    rows: good.map(({ line, refund }) => {
      const same = refund.externalId ? byThread.get(refund.externalId) : undefined;
      const twin = known.has(alike(refund.name, refund.amountCents));
      known.add(alike(refund.name, refund.amountCents));
      return { line, refund, ready: openStatus(refund) === "ready", note: same ? (same.archivedAt ? "already_removed" : "already") : twin ? "lookalike" : null };
    }),
  };
}

/* ================================================================ one row */

const stamp = () => ({ updatedAt: new Date() });
/** The row as if it had never been in a batch (the batch keeps its own list of who was in it). */
const fresh = { batchId: null, providerRef: null, message: null, paidAt: null, approvedBy: null } as const;
const isOpen = (id: string) => and(eq(keyRefunds.id, id), inArray(keyRefunds.status, REFUND_OPEN), isNull(keyRefunds.archivedAt));
const MOVED: Outcome = { ok: false, message: "Nothing changed: this refund was already paid, sent or removed. Check the list below." };

/** Set or fix the amount, the PayPal/Venmo details and the photo date. A failed or returned refund goes back in line with it. */
export async function setRefundDetails(id: string, f: { amount: string | null; method: string | null; handle: string | null; photoApprovedOn: string | null }, now: Date = new Date()): Promise<Outcome> {
  const amountCents = parseRefundAmount(f.amount);
  if (amountCents === null || amountCents > REFUND_MAX_CENTS) return { ok: false, message: `Not saved: type an amount up to ${refundMoney(REFUND_MAX_CENTS)}, like 48.50.` };
  const photoApprovedOn = parseRefundDate(f.photoApprovedOn);
  if (photoApprovedOn === undefined || (photoApprovedOn && photoApprovedOn > keyIsoDay(now))) return { ok: false, message: "Not saved: the photo date is not right." };
  const d = judgeRefundDetails(f.method, f.handle);
  if (!d.ok) return { ok: false, message: `Not saved: ${d.error}` };
  const next = { amountCents, method: d.method, handle: d.handle, photoApprovedOn };
  const status = openStatus(next);
  const rows = isRefundId(id) ? await db.update(keyRefunds).set({ ...next, ...fresh, ...stamp(), status }).where(isOpen(id)).returning({ id: keyRefunds.id }) : [];
  if (!rows.length) return MOVED;
  return { ok: true, message: status === "ready" ? "Saved. It is ready to pay." : "Saved. It is still waiting: see what is missing below." };
}

/** Paid outside this page. It leaves the next batch at once. */
export async function markRefundPaidByHand(id: string, by: string, now: Date = new Date()): Promise<Outcome> {
  const rows = isRefundId(id) ? await db.update(keyRefunds).set({ status: "paid_by_hand", paidAt: now, approvedBy: by, message: null, ...stamp() }).where(isOpen(id)).returning({ id: keyRefunds.id }) : [];
  return rows.length ? { ok: true, message: "Marked as paid by hand. It will not be paid again." } : MOVED;
}

export async function undoRefundPaidByHand(id: string): Promise<Outcome> {
  const [r] = isRefundId(id) ? await db.select().from(keyRefunds).where(eq(keyRefunds.id, id)).limit(1) : [];
  if (!r) return MOVED;
  const status = openStatus(r);
  const rows = await db.update(keyRefunds).set({ status, ...fresh, ...stamp() }).where(and(eq(keyRefunds.id, id), eq(keyRefunds.status, "paid_by_hand"))).returning({ id: keyRefunds.id });
  if (!rows.length) return MOVED;
  return { ok: true, message: status === "ready" ? "Undone. It is back in Ready and will be paid with the next batch." : "Undone. It is back in Waiting." };
}

/** Remove = hide. Never deleted, and its email thread ID stays taken. */
export async function removeRefund(id: string): Promise<Outcome> {
  const rows = isRefundId(id) ? await db.update(keyRefunds).set({ archivedAt: new Date(), ...stamp() }).where(isOpen(id)).returning({ id: keyRefunds.id }) : [];
  return rows.length ? { ok: true, message: "Removed. You can put it back from the bottom of the page." } : MOVED;
}

export async function restoreRefund(id: string): Promise<Outcome> {
  const rows = isRefundId(id) ? await db.update(keyRefunds).set({ archivedAt: null, ...stamp() }).where(and(eq(keyRefunds.id, id), isNotNull(keyRefunds.archivedAt))).returning({ id: keyRefunds.id }) : [];
  return rows.length ? { ok: true, message: "Put back on the list." } : MOVED;
}

/* ================================================================= paying */

/**
 * Claim every confirmed refund, or none. One statement: it locks the rows, checks each is still
 * Ready with the confirmed amount and destination, writes the batch and moves the rows into it.
 * A second press waits on the lock, then finds them no longer Ready and claims nothing.
 */
async function claim(batchId: string, confirmed: ConfirmedRefund[], by: string, now: Date): Promise<number> {
  const list = JSON.stringify(confirmed.map((c) => ({ id: c.id, amount_cents: c.amountCents, method: c.method, handle: c.handle })));
  const total = confirmed.reduce((s, c) => s + c.amountCents, 0);
  const at = now.toISOString();
  const res = await db.execute(sql`
    with want as (
      select * from jsonb_to_recordset(${list}::jsonb) as x(id uuid, amount_cents integer, method text, handle text)
    ), mine as (
      select r.id from key_refunds r join want w on w.id = r.id
      where r.status = 'ready' and r.archived_at is null and r.batch_id is null and r.photo_approved_on is not null
        and r.amount_cents = w.amount_cents and r.method = w.method and r.handle = w.handle
      order by r.id
      for update of r
    ), batch as (
      insert into key_refund_batches (id, status, total_cents, item_count, sender_batch_id, items, approved_by, approved_at, updated_at)
      select ${batchId}::uuid, 'sending', ${total}::integer, ${confirmed.length}::integer, ${REFUND_BATCH_HEADER.senderBatchId(batchId)}::text, ${list}::jsonb, ${by}::text, ${at}::timestamptz, ${at}::timestamptz
      where (select count(*) from mine) = ${confirmed.length}::integer
      returning id
    )
    update key_refunds r set status = 'sending', batch_id = batch.id, approved_by = ${by}::text, message = null, updated_at = ${at}::timestamptz
    from batch, mine where r.id = mine.id
    returning r.id`);
  return res.rows.length;
}

const CHECK_WORDS = "We don't know if PayPal sent this one. Look in PayPal before anything else.";

export interface PayRefundsResult extends Outcome {
  batchId?: string;
}

/**
 * Pay exactly what was confirmed. Refuses (and sends nothing) if live payouts are off, or if any
 * confirmed refund changed, was paid, or is in another batch since the confirm step was shown.
 */
export async function payRefunds(confirmed: ConfirmedRefund[] | null, by: string, opts: { now?: Date; adapter?: RefundPayoutAdapter } = {}): Promise<PayRefundsResult> {
  const now = opts.now ?? new Date();
  const adapter = opts.adapter ?? refundPayouts();
  if (!confirmed?.length) return { ok: false, message: "Nothing was sent: there was nobody on the list." };
  if (!adapter.live) return { ok: false, message: "Nothing was sent: live payouts are off. Pay by hand and press “I paid this”." };
  const batchId = randomUUID();
  let claimed: number;
  try {
    claimed = await claim(batchId, confirmed, by, now);
  } catch {
    return { ok: false, message: "Nothing was sent: the list could not be locked. Look at the page, then try again." };
  }
  if (claimed === 0) return { ok: false, message: "Nothing was sent: the list changed, or was already paid, since you opened it. Look again, then confirm the new list." };
  if (claimed !== confirmed.length) return { ok: false, batchId, message: "Nothing was sent: only part of the list could be locked. It is waiting under “Check PayPal”." };

  let run: RefundSendResult;
  try {
    run = await adapter.send(batchId, confirmed.map((c) => ({ payoutId: c.id, method: c.method, handle: c.handle, cents: c.amountCents, note: REFUND_NOTE })));
  } catch {
    run = { outcome: "unknown", providerBatchId: null, providerStatus: null, message: "PayPal did not answer.", skipped: [] };
  }
  try {
    await saveOutcome(batchId, run, now);
  } catch {
    // Not saved: the rows are still "sending" in this batch, so they can't be paid again and the page shows them under Check PayPal.
    return { ok: false, batchId, message: "Check PayPal before you do anything else: the answer could not be saved. Nobody can be paid again until this is settled." };
  }
  const sent = confirmed.length - run.skipped.length;
  const total = confirmed.filter((c) => !run.skipped.some((k) => k.id === c.id)).reduce((s, c) => s + c.amountCents, 0);
  if (run.outcome === "accepted") return { ok: true, batchId, message: `Sent to PayPal: ${peopleCount(sent)} · ${refundMoney(total)}. Press “Refresh” in a few minutes to see who got it.${run.skipped.length ? ` ${run.skipped.length} left out: no usable details.` : ""}` };
  if (run.outcome === "refused") return { ok: false, batchId, message: `Nobody was paid. ${run.message}` };
  return { ok: false, batchId, message: `Check PayPal before you do anything else. ${run.message} It may or may not have gone out. Nobody can be paid again until this is settled.` };
}

/** Save PayPal's answer. The batch goes first: once its PayPal number is stored, a refresh can always finish the job. */
async function saveOutcome(batchId: string, run: RefundSendResult, now: Date): Promise<void> {
  const mine = and(eq(keyRefunds.batchId, batchId), eq(keyRefunds.status, "sending"));
  const status = run.outcome === "accepted" ? "sent" : run.outcome === "refused" ? "failed" : "check";
  await db.update(keyRefundBatches).set({ status, providerBatchId: run.providerBatchId, providerStatus: run.providerStatus, message: run.message, ...stamp() }).where(and(eq(keyRefundBatches.id, batchId), eq(keyRefundBatches.status, "sending")));
  for (const k of run.skipped) await db.update(keyRefunds).set({ ...fresh, status: "waiting", ...stamp() }).where(and(mine, eq(keyRefunds.id, k.id)));
  if (run.outcome === "accepted") await db.update(keyRefunds).set({ status: "sent", paidAt: now, message: "Sent to PayPal", ...stamp() }).where(mine);
  else if (run.outcome === "refused") await db.update(keyRefunds).set({ status: "failed", message: run.message, ...stamp() }).where(mine);
  else await db.update(keyRefunds).set({ status: "check", message: CHECK_WORDS, ...stamp() }).where(mine);
}

/* ============================================================== afterwards */

/**
 * Pull each person's result from PayPal. For a batch in "check PayPal", pass the PayPal batch number
 * David found: it is only accepted when PayPal says that batch is really this one.
 */
export async function refreshRefundBatch(batchId: string, typedNumber: string | null = null, opts: { now?: Date; adapter?: RefundPayoutAdapter } = {}): Promise<Outcome> {
  const now = opts.now ?? new Date();
  const [batch] = isRefundId(batchId) ? await db.select().from(keyRefundBatches).where(eq(keyRefundBatches.id, batchId)).limit(1) : [];
  if (!batch) return { ok: false, message: "Batch not found." };
  const number = batch.providerBatchId ?? (typedNumber ?? "").trim();
  if (!number) return { ok: false, message: "Type the PayPal batch number first." };
  if (!batch.providerBatchId && !["check", "sending"].includes(batch.status)) return { ok: false, message: "This batch was not sent through PayPal." };
  const report = await (opts.adapter ?? refundPayouts()).refresh(number);
  if (!report) return { ok: false, message: "PayPal could not be reached, has no batch with that number, or live payouts are off. Nothing changed." };
  if (report.senderBatchId !== batch.senderBatchId) return { ok: false, message: "That PayPal batch is a different one. Nothing changed." };
  const denied = report.batchStatus?.toUpperCase() === "DENIED";
  const linked = await db
    .update(keyRefundBatches)
    .set({ status: denied ? "failed" : "sent", providerBatchId: number, providerStatus: report.batchStatus, providerResult: report.items, message: denied ? "PayPal turned the whole batch down." : "Submitted to PayPal.", ...stamp() })
    .where(and(eq(keyRefundBatches.id, batchId), inArray(keyRefundBatches.status, ["sending", "check", "sent", "failed"])))
    .returning({ id: keyRefundBatches.id });
  if (!linked.length) return { ok: false, message: "This batch was put back in Ready. Nothing changed." };
  // PayPal has the batch, so nobody in it is a question mark any more.
  await db
    .update(keyRefunds)
    .set(denied ? { status: "failed", paidAt: null, message: "PayPal turned the whole batch down.", ...stamp() } : { status: "sent", paidAt: batch.approvedAt, message: "Sent to PayPal", ...stamp() })
    .where(and(eq(keyRefunds.batchId, batchId), inArray(keyRefunds.status, denied ? ["sending", "check", "sent"] : ["sending", "check"])));
  let updated = 0;
  for (const i of report.items) {
    if (!isRefundId(i.id)) continue;
    const back = i.status === "failed" || i.status === "returned";
    // A refund that was paid by hand, or moved on to another batch, is never touched by an old batch's news.
    const rows = await db
      .update(keyRefunds)
      .set({ status: i.status, providerRef: i.providerRef, message: i.message, paidAt: back ? null : sql`coalesce(${keyRefunds.paidAt}, ${batch.approvedAt.toISOString()}::timestamptz)`, updatedAt: now })
      .where(and(eq(keyRefunds.id, i.id), eq(keyRefunds.batchId, batchId), inArray(keyRefunds.status, ["sending", "check", "sent", "unclaimed", "returned", "failed"])))
      .returning({ id: keyRefunds.id });
    updated += rows.length;
  }
  return { ok: true, message: `PayPal says: ${(report.batchStatus ?? "unknown").toLowerCase()}. ${peopleCount(updated)} updated.` };
}

/**
 * Put a batch's people back in Ready, by hand only:
 *  - a batch PayPal clearly refused: any time;
 *  - a "check PayPal" batch: only after David ticked "I looked, it is not in PayPal", and not in the
 *    first minutes, when a slow request could still land. Never for a batch PayPal has a number for.
 */
export async function releaseRefundBatch(batchId: string, by: string, sawNothingInPaypal: boolean, now: Date = new Date()): Promise<Outcome> {
  const [batch] = isRefundId(batchId) ? await db.select().from(keyRefundBatches).where(eq(keyRefundBatches.id, batchId)).limit(1) : [];
  if (!batch) return { ok: false, message: "Batch not found." };
  const refused = batch.status === "failed";
  if (!refused) {
    if (!["check", "sending"].includes(batch.status) || batch.providerBatchId) return { ok: false, message: "This batch is settled. Nothing changed." };
    if (!sawNothingInPaypal) return { ok: false, message: "Tick the box first: look in PayPal and make sure it is not there." };
    if (now.getTime() - batch.approvedAt.getTime() < REFUND_RELEASE_AFTER_MS) return { ok: false, message: "Too soon. Wait 10 minutes after you pressed pay, look in PayPal again, then try." };
  }
  const words = `${refused ? "Put back in Ready" : "Not in PayPal, put back in Ready"} by ${by} ${keyIsoDay(now)}`;
  const res = await db.execute(sql`
    with b as (
      update key_refund_batches set status = 'released', message = coalesce(message, '') || ${` · ${words}`}::text, updated_at = now()
      where id = ${batchId}::uuid and status = ${batch.status}::text and (status = 'failed' or provider_batch_id is null)
      returning id
    )
    update key_refunds r set status = 'ready', batch_id = null, provider_ref = null, message = null, paid_at = null, approved_by = null, updated_at = now()
    from b where r.batch_id = b.id and r.archived_at is null and r.status in ('sending', 'check', 'failed')
    returning r.id`);
  const moved = res.rows.length;
  return moved ? { ok: true, message: `${peopleCount(moved)} back in Ready. Nothing was sent.` } : { ok: false, message: "Nothing changed: this batch was already settled." };
}
