/**
 * PayPal for the end cap photo refunds (Dec 30 2026). Same PayPal client, destination rules and
 * KEY_PAYOUTS_LIVE gate as creator payouts (payouts.ts); different words in the email, a different
 * batch id prefix, and a stricter reading of what PayPal answers:
 *
 *   accepted → PayPal took the batch.
 *   refused  → PayPal said no, or its sign-in failed: certain that nothing was sent.
 *   unknown  → anything else (a timeout, a 5xx, a duplicate, an odd answer). Money MAY have moved,
 *              so the refunds wait in "check PayPal" and can't be paid again until that is settled.
 *
 * Tested with fixtures in tests/key-refunds.test.ts. The network is never tested.
 */
import { buildPaypalBatch, parsePaypalBatchCreate, payoutsLive, PaypalNotSentError, realPaypal, type PaypalBatchHeader, type PaypalClient, type PaypalPayable } from "./payouts";

export const REFUND_NOTE = "Laurel Bath House end cap refund";

export const REFUND_BATCH_HEADER: PaypalBatchHeader = {
  senderBatchId: (batchId) => `lbh-refund-${batchId}`,
  emailSubject: "Your refund from Laurel Bath House",
  emailMessage: "This is your Laurel Bath House end cap refund. Thank you for sending your photo.",
};

export type RefundSendResult = {
  outcome: "accepted" | "refused" | "unknown";
  providerBatchId: string | null;
  providerStatus: string | null;
  message: string;
  /** Never put in the request: no usable destination. */
  skipped: Array<{ id: string; reason: string }>;
};

/** Send one claimed batch, once. Never throws and never retries. */
export async function sendRefundBatch(batchId: string, items: PaypalPayable[], paypal: PaypalClient): Promise<RefundSendResult> {
  const { body, included, skipped: left } = buildPaypalBatch(batchId, items, REFUND_BATCH_HEADER);
  const skipped = left.map((x) => ({ id: x.item.payoutId, reason: x.reason }));
  const done = (outcome: RefundSendResult["outcome"], message: string, providerBatchId: string | null = null, providerStatus: string | null = null): RefundSendResult => ({ outcome, message, providerBatchId, providerStatus, skipped });
  if (!included.length) return done("refused", "Nobody in this batch had a usable destination.");
  let res: { status: number; json: unknown };
  try {
    res = await paypal.createBatch(body);
  } catch (e) {
    if (e instanceof PaypalNotSentError) return done("refused", `${e.message}. Nothing was sent.`);
    return done("unknown", `PayPal did not answer (${e instanceof Error ? e.message : "no reason given"}).`);
  }
  const parsed = parsePaypalBatchCreate(res.status, res.json);
  if (parsed.ok) return done("accepted", parsed.message, parsed.providerBatchId, parsed.batchStatus);
  if (parsed.duplicate) return done("unknown", "PayPal says it already has this batch.");
  // Only a clear "no" from PayPal itself counts as not sent: one of these codes, with PayPal's own error name.
  const named = Boolean((res.json as { name?: unknown } | null)?.name);
  if ([400, 401, 403, 422].includes(res.status) && named) return done("refused", `PayPal said no: ${parsed.message}`);
  return done("unknown", `PayPal gave an unclear answer (HTTP ${res.status}).`);
}

export type RefundItemStatus = "sent" | "unclaimed" | "returned" | "failed";

export interface RefundBatchReport {
  senderBatchId: string | null;
  batchStatus: string | null;
  items: Array<{ id: string; status: RefundItemStatus; providerRef: string | null; message: string }>;
}

/** What PayPal says about a batch, person by person (GET /v1/payments/payouts/{batch id}). */
export function parseRefundBatch(json: unknown): RefundBatchReport {
  const j = (json ?? {}) as {
    batch_header?: { batch_status?: string; sender_batch_header?: { sender_batch_id?: string } };
    items?: Array<{ payout_item_id?: string; transaction_status?: string; payout_item?: { sender_item_id?: string }; errors?: { message?: string } }>;
  };
  const items = (j.items ?? [])
    .filter((i) => i.payout_item?.sender_item_id)
    .map((i) => {
      const t = (i.transaction_status ?? "").toUpperCase();
      const status: RefundItemStatus = t === "UNCLAIMED" ? "unclaimed" : ["RETURNED", "REFUNDED", "REVERSED"].includes(t) ? "returned" : ["FAILED", "BLOCKED", "DENIED"].includes(t) ? "failed" : "sent";
      const words =
        t === "SUCCESS" ? "Paid" : status === "unclaimed" ? "They have not claimed it yet. PayPal sends it back after 30 days." : status === "returned" ? "The money came back to you." : status === "failed" ? "PayPal could not pay this one." : "PayPal is still working on it.";
      return { id: i.payout_item!.sender_item_id!, status, providerRef: i.payout_item_id ?? null, message: i.errors?.message ? `${words} ${i.errors.message}` : words };
    });
  return { senderBatchId: j.batch_header?.sender_batch_header?.sender_batch_id ?? null, batchStatus: j.batch_header?.batch_status ?? null, items };
}

export interface RefundPayoutAdapter {
  readonly live: boolean;
  send(batchId: string, items: PaypalPayable[]): Promise<RefundSendResult>;
  /** Null = PayPal could not be reached, or has no batch with that number. */
  refresh(providerBatchId: string): Promise<RefundBatchReport | null>;
}

export function refundPayouts(live: boolean = payoutsLive(), paypal: PaypalClient = realPaypal): RefundPayoutAdapter {
  return {
    live,
    async send(batchId, items) {
      if (!live) return { outcome: "refused", providerBatchId: null, providerStatus: null, message: "Live payouts are off. Nothing was sent.", skipped: [] };
      return sendRefundBatch(batchId, items, paypal);
    },
    async refresh(providerBatchId) {
      if (!live) return null;
      try {
        const res = await paypal.getBatch(providerBatchId);
        return res.status >= 200 && res.status < 300 ? parseRefundBatch(res.json) : null;
      } catch {
        return null;
      }
    },
  };
}
