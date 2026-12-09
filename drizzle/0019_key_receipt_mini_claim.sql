-- The Key: the "claim your free mini" flow for Ulta receipts.
-- An approved receipt now gets a $0 Shopify draft order for the shopper's mini and an email with its
-- checkout link (Shopify collects the address). These columns hold that draft order (one per receipt)
-- and when the email went out. Additive and idempotent, key_receipts only: five new nullable columns
-- and one unique index. No existing row is changed, nothing is dropped or renamed, no column is made
-- required, and it is safe to run twice. Older receipts that already carry a ship-to address keep
-- their hand-ship path (mini_status to_ship -> shipped).
ALTER TABLE "key_receipts" ADD COLUMN IF NOT EXISTS "mini_draft_order_id" text;--> statement-breakpoint
ALTER TABLE "key_receipts" ADD COLUMN IF NOT EXISTS "mini_draft_order_name" text;--> statement-breakpoint
ALTER TABLE "key_receipts" ADD COLUMN IF NOT EXISTS "mini_invoice_url" text;--> statement-breakpoint
ALTER TABLE "key_receipts" ADD COLUMN IF NOT EXISTS "mini_emailed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_receipts" ADD COLUMN IF NOT EXISTS "mini_note" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "key_receipts_mini_draft_unique" ON "key_receipts" USING btree ("mini_draft_order_id");
