import { inngest } from "@/lib/inngest";
import { attributeShopifyOrder, reverseShopifyRefund } from "@/lib/key/sales-service";
import { publishDuePosts } from "@/lib/key/lounge-service";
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
 * THE LOUNGE — publish scheduled posts whose time has come (e.g. the
 * "Quarterly bonus results" post on the pay date). Runs hourly, on the hour,
 * so the database can sleep between runs; the
 * publish is a guarded UPDATE, so overlapping runs are harmless. Feeds also
 * call the same function on read, so the app works without Inngest.
 */
export const keyLoungePublish = inngest.createFunction(
  { id: "key-lounge-publish" },
  { cron: "0 * * * *" },
  async ({ step }) => step.run("publish-due-posts", async () => ({ published: await publishDuePosts() })),
);
