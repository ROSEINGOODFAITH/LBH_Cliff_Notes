/**
 * Payouts adapter: PayPal Payouts API batch (PayPal by email; Venmo via
 * recipient_wallet VENMO with a phone or @handle); store-credit items go
 * through the Shopify adapter.
 *
 * NOTHING SENDS unless BOTH are true:
 *   1. the admin pressed "Approve & pay all" (the only caller), and
 *   2. KEY_PAYOUTS_LIVE=true (plus PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET).
 * Otherwise every item is recorded as "ready — pay by hand".
 *
 * Request building and response parsing are pure and unit tested with
 * fixtures (tests/key-adapters.test.ts). The network is never tested.
 */
import { KEY_CONFIG, type PayoutMethod } from "../config";
import { centsToDecimal, formatMoney } from "../money";
import { envSet, keyMockMode, timedFetch } from "./mode";
import { keyShopify, type KeyShopifyAdapter } from "./shopify";

export interface PayoutItem {
  payoutId: string;
  memberId: string;
  method: PayoutMethod;
  /** PayPal email, or Venmo phone / @handle. */
  handle: string | null;
  /** Member email — where store credit goes. */
  email: string | null;
  name?: string | null;
  /** Cash value. */
  cents: number;
  /** Store-credit value incl. the bonus (store_credit items only). */
  creditCents: number;
  note: string;
}

export type PayoutItemStatus = "sent" | "ready" | "failed";

export interface PayoutItemResult {
  payoutId: string;
  status: PayoutItemStatus;
  providerRef: string | null;
  message: string;
}

export interface PayoutRun {
  live: boolean;
  senderBatchId: string;
  providerBatchId: string | null;
  results: PayoutItemResult[];
}

/* ------------------------------------------------------- pure: recipients */

export type Recipient =
  | { ok: true; recipient_type: "EMAIL" | "PHONE" | "USER_HANDLE"; receiver: string; recipient_wallet: "PAYPAL" | "VENMO" }
  | { ok: false; reason: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** PayPal pays to an email. Venmo pays to a US phone number or a Venmo @handle. */
export function recipientFor(method: PayoutMethod, handle: string | null | undefined): Recipient {
  const h = (handle ?? "").trim();
  if (method === "paypal") {
    return EMAIL_RE.test(h) ? { ok: true, recipient_type: "EMAIL", receiver: h.toLowerCase(), recipient_wallet: "PAYPAL" } : { ok: false, reason: "No PayPal email on file" };
  }
  if (method === "venmo") {
    if (!h) return { ok: false, reason: "No Venmo phone or handle on file" };
    const digits = h.replace(/[^0-9]/g, "");
    const looksLikePhone = /^[+()0-9.\s-]+$/.test(h);
    if (looksLikePhone) {
      if (digits.length === 10) return { ok: true, recipient_type: "PHONE", receiver: `+1${digits}`, recipient_wallet: "VENMO" };
      if (digits.length === 11 && digits.startsWith("1")) return { ok: true, recipient_type: "PHONE", receiver: `+${digits}`, recipient_wallet: "VENMO" };
      return { ok: false, reason: "Venmo phone number looks wrong" };
    }
    const user = h.replace(/^@/, "");
    return /^[A-Za-z0-9_-]{3,30}$/.test(user) ? { ok: true, recipient_type: "USER_HANDLE", receiver: user, recipient_wallet: "VENMO" } : { ok: false, reason: "Venmo handle looks wrong" };
  }
  return { ok: false, reason: "Store credit does not go through PayPal" };
}

/* ------------------------------------------------- pure: PayPal batch body */

/** Same batch → same id, so a retry can never pay twice (PayPal rejects a repeated sender_batch_id). */
export function senderBatchId(batchId: string): string {
  return `lbh-key-${batchId}`;
}

export interface PaypalBatchBody {
  sender_batch_header: { sender_batch_id: string; email_subject: string; email_message: string };
  items: Array<{
    recipient_type: "EMAIL" | "PHONE" | "USER_HANDLE";
    receiver: string;
    recipient_wallet: "PAYPAL" | "VENMO";
    amount: { value: string; currency: string };
    note: string;
    sender_item_id: string;
  }>;
}

/** What a PayPal line needs. Creator payouts pass a full PayoutItem; end cap refunds (refund-payouts.ts) have no member. */
export type PaypalPayable = Pick<PayoutItem, "payoutId" | "method" | "handle" | "cents" | "note">;

/** The words PayPal puts in its email, and the batch id prefix. The default is the creator payout. */
export interface PaypalBatchHeader {
  senderBatchId: (batchId: string) => string;
  emailSubject: string;
  emailMessage: string;
}

export const CREATOR_BATCH_HEADER: PaypalBatchHeader = {
  senderBatchId,
  emailSubject: "You got paid by Laurel Bath House",
  emailMessage: "Your creator army payout from Laurel Bath House. Thank you.",
};

/**
 * Build the PayPal Payouts request from an approved batch. Only cash items
 * with a usable destination and a positive amount go in; everything else is
 * returned in `skipped` with the reason, to be paid by hand.
 */
export function buildPaypalBatch<T extends PaypalPayable>(batchId: string, items: T[], header: PaypalBatchHeader = CREATOR_BATCH_HEADER): { body: PaypalBatchBody; included: T[]; skipped: Array<{ item: T; reason: string }> } {
  const included: T[] = [];
  const skipped: Array<{ item: T; reason: string }> = [];
  const out: PaypalBatchBody["items"] = [];
  for (const item of items) {
    if (item.method === "store_credit") continue; // handled by the Shopify adapter
    if (item.cents <= 0) {
      skipped.push({ item, reason: "Nothing to pay" });
      continue;
    }
    const r = recipientFor(item.method, item.handle);
    if (!r.ok) {
      skipped.push({ item, reason: r.reason });
      continue;
    }
    included.push(item);
    out.push({
      recipient_type: r.recipient_type,
      receiver: r.receiver,
      recipient_wallet: r.recipient_wallet,
      amount: { value: centsToDecimal(item.cents), currency: KEY_CONFIG.payouts.currency },
      note: item.note.slice(0, 4000),
      sender_item_id: item.payoutId,
    });
  }
  return {
    body: {
      sender_batch_header: {
        sender_batch_id: header.senderBatchId(batchId),
        email_subject: header.emailSubject,
        email_message: header.emailMessage,
      },
      items: out,
    },
    included,
    skipped,
  };
}

/* ------------------------------------------------ pure: PayPal responses */

export interface ParsedBatchCreate {
  ok: boolean;
  providerBatchId: string | null;
  batchStatus: string | null;
  /** PayPal already has this sender_batch_id — the batch went out on an earlier try. */
  duplicate: boolean;
  message: string;
}

export function parsePaypalBatchCreate(status: number, json: unknown): ParsedBatchCreate {
  const j = (json ?? {}) as { batch_header?: { payout_batch_id?: string; batch_status?: string }; name?: string; message?: string; details?: Array<{ issue?: string; description?: string }> };
  if (status >= 200 && status < 300 && j.batch_header?.payout_batch_id) {
    return { ok: true, providerBatchId: j.batch_header.payout_batch_id, batchStatus: j.batch_header.batch_status ?? null, duplicate: false, message: "Submitted to PayPal." };
  }
  const issues = (j.details ?? []).map((d) => d.issue ?? "").join(" ");
  const duplicate = /DUPLICATE|ALREADY/i.test(`${j.name ?? ""} ${issues} ${j.message ?? ""}`) && /BATCH|SENDER/i.test(`${issues} ${j.message ?? ""}`);
  return { ok: false, providerBatchId: null, batchStatus: null, duplicate, message: j.message ?? j.name ?? `PayPal HTTP ${status}` };
}

/** Per-item status from GET /v1/payments/payouts/{batch id}. */
export function parsePaypalBatchItems(json: unknown): { batchStatus: string | null; items: PayoutItemResult[] } {
  const j = (json ?? {}) as {
    batch_header?: { batch_status?: string };
    items?: Array<{ payout_item_id?: string; transaction_status?: string; payout_item?: { sender_item_id?: string }; errors?: { message?: string } }>;
  };
  const items = (j.items ?? [])
    .filter((i) => i.payout_item?.sender_item_id)
    .map((i) => {
      const s = (i.transaction_status ?? "").toUpperCase();
      const status: PayoutItemStatus = ["FAILED", "RETURNED", "BLOCKED", "REFUNDED", "REVERSED", "DENIED"].includes(s) ? "failed" : "sent";
      const note = s === "SUCCESS" ? "Paid" : s === "UNCLAIMED" ? "Sent — waiting for them to claim it" : s ? `PayPal: ${s.toLowerCase()}` : "Sent";
      return { payoutId: i.payout_item!.sender_item_id!, status, providerRef: i.payout_item_id ?? null, message: i.errors?.message ? `${note} · ${i.errors.message}` : note };
    });
  return { batchStatus: j.batch_header?.batch_status ?? null, items };
}

/* -------------------------------------------------------------- the gate */

/** Money can move only with the explicit env flag AND PayPal credentials, and never in mock mode. */
export function payoutsLive(): boolean {
  return !keyMockMode() && process.env.KEY_PAYOUTS_LIVE === "true" && envSet("PAYPAL_CLIENT_ID", "PAYPAL_CLIENT_SECRET");
}

const methodName = (m: PayoutMethod) => (m === "paypal" ? "PayPal" : m === "venmo" ? "Venmo" : "store credit");

/** "Ready — pay by hand: $12.34 via PayPal to a@b.co" */
export function payByHandMessage(item: PayoutItem, why?: string): string {
  const amount = item.method === "store_credit" ? `${formatMoney(item.creditCents)} store credit` : formatMoney(item.cents);
  const to = item.method === "store_credit" ? item.email : item.handle;
  return `Ready — pay by hand: ${amount}${item.method === "store_credit" ? "" : ` via ${methodName(item.method)}`}${to ? ` to ${to}` : ""}${why ? ` (${why})` : ""}`;
}

export interface PaypalClient {
  createBatch(body: PaypalBatchBody): Promise<{ status: number; json: unknown }>;
  getBatch(providerBatchId: string): Promise<{ status: number; json: unknown }>;
}

/**
 * Turn an approved batch into payments. Pure orchestration over injected
 * clients, so the whole decision table is unit tested without a network.
 */
export async function runPayoutBatch(
  batchId: string,
  items: PayoutItem[],
  deps: { live: boolean; paypal: PaypalClient | null; shopify: KeyShopifyAdapter },
): Promise<PayoutRun> {
  const sid = senderBatchId(batchId);
  if (!deps.live || !deps.paypal) {
    return { live: false, senderBatchId: sid, providerBatchId: null, results: items.map((i) => ({ payoutId: i.payoutId, status: "ready", providerRef: null, message: payByHandMessage(i) })) };
  }
  const results: PayoutItemResult[] = [];
  // Store credit → Shopify.
  for (const item of items.filter((i) => i.method === "store_credit")) {
    if (!item.email || item.creditCents <= 0 || !deps.shopify.live) {
      results.push({ payoutId: item.payoutId, status: "ready", providerRef: null, message: payByHandMessage(item, !item.email ? "no email on file" : "Shopify not connected") });
      continue;
    }
    const r = await deps.shopify.issueStoreCredit({ email: item.email, name: item.name, cents: item.creditCents });
    results.push(r.ok ? { payoutId: item.payoutId, status: "sent", providerRef: r.ref, message: `Store credit issued: ${formatMoney(item.creditCents)}` } : { payoutId: item.payoutId, status: "failed", providerRef: null, message: `Store credit failed: ${r.message}` });
  }
  // Cash → one PayPal Payouts batch.
  const { body, included, skipped } = buildPaypalBatch(batchId, items);
  for (const s of skipped) results.push({ payoutId: s.item.payoutId, status: "ready", providerRef: null, message: payByHandMessage(s.item, s.reason) });
  let providerBatchId: string | null = null;
  if (included.length) {
    let parsed: ParsedBatchCreate;
    try {
      const res = await deps.paypal.createBatch(body);
      parsed = parsePaypalBatchCreate(res.status, res.json);
    } catch (e) {
      parsed = { ok: false, providerBatchId: null, batchStatus: null, duplicate: false, message: e instanceof Error ? e.message : "PayPal call failed" };
    }
    providerBatchId = parsed.providerBatchId;
    for (const item of included) {
      if (parsed.ok) results.push({ payoutId: item.payoutId, status: "sent", providerRef: parsed.providerBatchId, message: `Submitted to PayPal (${methodName(item.method)})` });
      else if (parsed.duplicate) results.push({ payoutId: item.payoutId, status: "sent", providerRef: null, message: "Already submitted to PayPal on an earlier try — check the PayPal batch." });
      else results.push({ payoutId: item.payoutId, status: "failed", providerRef: null, message: `PayPal: ${parsed.message}` });
    }
  }
  return { live: true, senderBatchId: sid, providerBatchId, results };
}

/* ------------------------------------------------------- real PayPal client */

function paypalBase(): string {
  return process.env.PAYPAL_ENV === "sandbox" ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com";
}

async function paypalToken(): Promise<string> {
  const basic = Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString("base64");
  const res = await timedFetch(`${paypalBase()}/v1/oauth2/token`, {
    method: "POST",
    headers: { authorization: `Basic ${basic}`, "content-type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) throw new Error(`PayPal auth failed (HTTP ${res.status})`);
  const j = (await res.json()) as { access_token?: string };
  if (!j.access_token) throw new Error("PayPal auth returned no token");
  return j.access_token;
}

/** The PayPal sign-in failed, so the payment request itself was never made: certain that nothing was sent. */
export class PaypalNotSentError extends Error {}

export const realPaypal: PaypalClient = {
  async createBatch(body) {
    const token = await paypalToken().catch((e: unknown) => {
      throw new PaypalNotSentError(e instanceof Error ? e.message : "PayPal call failed");
    });
    const res = await timedFetch(`${paypalBase()}/v1/payments/payouts`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "paypal-request-id": body.sender_batch_header.sender_batch_id },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  },
  async getBatch(providerBatchId) {
    const token = await paypalToken();
    const res = await timedFetch(`${paypalBase()}/v1/payments/payouts/${encodeURIComponent(providerBatchId)}?page_size=1000&fields=items,batch_header`, {
      headers: { authorization: `Bearer ${token}` },
    });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  },
};

export interface PayoutAdapter {
  readonly live: boolean;
  send(batchId: string, items: PayoutItem[]): Promise<PayoutRun>;
  /** Pull per-item status for a batch already submitted to PayPal. */
  refresh(providerBatchId: string): Promise<{ batchStatus: string | null; items: PayoutItemResult[] } | null>;
}

export function payouts(): PayoutAdapter {
  const live = payoutsLive();
  return {
    live,
    send: (batchId, items) => runPayoutBatch(batchId, items, { live, paypal: live ? realPaypal : null, shopify: keyShopify() }),
    async refresh(providerBatchId) {
      if (!live) return null;
      const res = await realPaypal.getBatch(providerBatchId);
      return res.status >= 200 && res.status < 300 ? parsePaypalBatchItems(res.json) : null;
    },
  };
}
