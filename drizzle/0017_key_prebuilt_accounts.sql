-- The Key: pre-built accounts ("Add a creator"), carried-over codes and a member's own commission rate.
-- Additive and idempotent, key_* tables only: one new table with its two indexes, two new nullable
-- columns on key_members and three on key_links. No existing row is changed, nothing is dropped or
-- renamed, no column is made required, and it is safe to run twice. Nobody is seeded here.
CREATE TABLE IF NOT EXISTS "key_prebuilds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"waitlist_id" uuid NOT NULL,
	"member_id" uuid,
	"preset_code" text,
	"preset_word" text,
	"shopify_discount_id" text,
	"discount_note" text,
	"discount_percent_bps" integer,
	"commission_rate_bps" integer,
	"ulta_receipt_rate_bps" integer,
	"moved_from" text,
	"moved_confirmed_by" text,
	"moved_confirmed_at" timestamp with time zone,
	"claim_note" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "key_prebuilds_waitlist_id_key_waitlist_id_fk" FOREIGN KEY ("waitlist_id") REFERENCES "public"."key_waitlist"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "key_prebuilds_member_id_key_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."key_members"("id") ON DELETE set null ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "key_prebuilds_waitlist_unique" ON "key_prebuilds" USING btree ("waitlist_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "key_prebuilds_member_idx" ON "key_prebuilds" USING btree ("member_id");
--> statement-breakpoint
ALTER TABLE "key_members" ADD COLUMN IF NOT EXISTS "commission_rate_bps" integer;
--> statement-breakpoint
ALTER TABLE "key_members" ADD COLUMN IF NOT EXISTS "ulta_receipt_rate_bps" integer;
--> statement-breakpoint
ALTER TABLE "key_links" ADD COLUMN IF NOT EXISTS "carried_from" text;
--> statement-breakpoint
ALTER TABLE "key_links" ADD COLUMN IF NOT EXISTS "carried_discount_id" text;
--> statement-breakpoint
ALTER TABLE "key_links" ADD COLUMN IF NOT EXISTS "carried_percent_bps" integer;
