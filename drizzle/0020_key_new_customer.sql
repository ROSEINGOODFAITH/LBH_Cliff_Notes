-- The Key: the invite bonus now counts only a sale to a brand-new Laurel Bath House customer (David's decision,
-- Dec 8 2026). Each Shopify sale on the ledger keeps one yes/no: was this the buyer's first order? Read from the
-- order webhook, or from Shopify when the webhook does not say. Additive and idempotent: one new nullable column
-- on key_attributed_orders. No existing row is changed (older rows read as "not known"), nothing is dropped or
-- renamed, nothing is made required, and it is safe to run twice.
ALTER TABLE "key_attributed_orders" ADD COLUMN IF NOT EXISTS "new_customer" boolean;
