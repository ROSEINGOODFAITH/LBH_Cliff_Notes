import { inngest } from "@/lib/inngest";
import { attributeShopifyOrder, reverseShopifyRefund, saveQuarterSnapshot } from "@/lib/key/service";
import { previousQuarter } from "@/lib/key/pools";
import type { ShopifyOrderPayload, ShopifyRefundPayload } from "@/lib/key/shopify-order";

/**
 * THE KEY — attribution jobs. The webhook route verifies the Shopify HMAC and
 * sends `key/shopify.webhook`; these functions do the DB work. Every write is
 * idempotent (unique source+external_id), so Inngest retries are safe.
 */
export const keyAttributeOrder = inngest.createFunction(
  { id: "key-attribute-order", concurrency: { limit: 5 } },
  { event: "key/shopify.webhook" },
  async ({ event, step }) => {
    const { topic, payload } = event.data as { topic: string; payload: unknown };
    if (topic === "refunds/create") {
      return step.run("reverse-refund", () => reverseShopifyRefund(payload as ShopifyRefundPayload));
    }
    return step.run("attribute-order", () => attributeShopifyOrder(payload as ShopifyOrderPayload));
  },
);

/**
 * Preview (never pay) the Army Bonus Pool for the quarter that just ended.
 * Runs on the 15th of Jan/Apr/Jul/Oct; David approves it in /key-admin.
 */
export const keyQuarterPoolPreview = inngest.createFunction(
  { id: "key-quarter-pool-preview" },
  { cron: "TZ=America/Los_Angeles 0 9 15 1,4,7,10 *" },
  async ({ step }) => {
    const q = previousQuarter(new Date());
    return step.run("snapshot", async () => {
      const p = await saveQuarterSnapshot(q);
      return { period: q.label, poolCents: p.poolCents, members: p.shares.length };
    });
  },
);
