import { NextResponse } from "next/server";
import { inngest } from "@/lib/inngest";
import { verifyShopifyHmac, type ShopifyOrderPayload, type ShopifyRefundPayload } from "@/lib/key/shopify-order";
import { attributeShopifyOrder, reverseShopifyRefund } from "@/lib/key/sales-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TOPICS = new Set(["orders/paid", "orders/create", "refunds/create"]);

/**
 * THE KEY — Shopify webhook (orders/paid + refunds/create). Public route
 * (under /api/webhooks), verified by X-Shopify-Hmac-Sha256 against
 * SHOPIFY_WEBHOOK_SECRET. Hands off to Inngest when configured; otherwise
 * processes inline. Writes are idempotent so Shopify retries are safe.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  const secret = process.env.SHOPIFY_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "SHOPIFY_WEBHOOK_SECRET not set" }, { status: 503 });
  if (!verifyShopifyHmac(raw, req.headers.get("x-shopify-hmac-sha256"), secret)) {
    return NextResponse.json({ ok: false, error: "Invalid HMAC" }, { status: 401 });
  }
  const topic = req.headers.get("x-shopify-topic") ?? "";
  if (!TOPICS.has(topic)) return NextResponse.json({ ok: true, ignored: topic });

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false, error: "Malformed JSON" }, { status: 400 });
  }

  if (process.env.INNGEST_EVENT_KEY) {
    const webhookId = req.headers.get("x-shopify-webhook-id");
    await inngest.send({ name: "key/shopify.webhook", data: { topic, payload }, ...(webhookId ? { id: `key-${webhookId}` } : {}) });
    return NextResponse.json({ ok: true, queued: true });
  }
  const result = topic === "refunds/create" ? await reverseShopifyRefund(payload as ShopifyRefundPayload) : await attributeShopifyOrder(payload as ShopifyOrderPayload);
  return NextResponse.json({ ok: true, result });
}
