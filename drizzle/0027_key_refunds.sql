-- The Key: end cap photo refunds (Dec 30 2026). Customers (not Key members) who sent a photo of the Ulta end cap
-- and are refunded by PayPal or Venmo. Kept apart from creator payouts: own batches, own rows, no link to members.
-- Additive and idempotent: two new, empty tables and their indexes. No existing table or row is touched; safe to run twice.
CREATE TABLE IF NOT EXISTS "key_refund_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" text DEFAULT 'sending' NOT NULL,
	"total_cents" integer NOT NULL,
	"item_count" integer NOT NULL,
	"sender_batch_id" text NOT NULL,
	"provider_batch_id" text,
	"provider_status" text,
	"items" jsonb NOT NULL,
	"provider_result" jsonb,
	"message" text,
	"approved_by" text NOT NULL,
	"approved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "key_refund_batches_status_check" CHECK ("status" in ('sending', 'sent', 'check', 'failed', 'released'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "key_refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"items" text,
	"store" text,
	"received_on" date,
	"external_id" text,
	"photo_approved_on" date,
	"method" text,
	"handle" text,
	"status" text DEFAULT 'waiting' NOT NULL,
	"batch_id" uuid,
	"provider_ref" text,
	"message" text,
	"paid_at" timestamp with time zone,
	"approved_by" text,
	"added_by" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "key_refunds_batch_id_key_refund_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."key_refund_batches"("id") ON DELETE no action ON UPDATE no action,
	CONSTRAINT "key_refunds_amount_check" CHECK ("amount_cents" > 0),
	CONSTRAINT "key_refunds_method_check" CHECK ("method" is null or "method" in ('paypal', 'venmo')),
	CONSTRAINT "key_refunds_status_check" CHECK ("status" in ('waiting', 'ready', 'sending', 'check', 'sent', 'unclaimed', 'returned', 'failed', 'paid_by_hand')),
	CONSTRAINT "key_refunds_in_flight_has_batch" CHECK ("status" not in ('sending', 'check', 'sent', 'unclaimed') or "batch_id" is not null)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "key_refund_batches_sender_unique" ON "key_refund_batches" USING btree ("sender_batch_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "key_refunds_external_id_unique" ON "key_refunds" USING btree ("external_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "key_refunds_status_idx" ON "key_refunds" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "key_refunds_batch_idx" ON "key_refunds" USING btree ("batch_id");
