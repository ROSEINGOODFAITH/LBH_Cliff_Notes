-- The Key: scent-first onboarding and "Your path" (pick your scent, sell 5 bottles, VIP Ulta box).
-- Only key_* tables. No row is deleted or rewritten, no column is dropped, and every statement is
-- safe to run twice on a live database that already has rows.
--
-- 1. key_gift_box_requests learns what each request is for. Every row that exists today is a gift
--    box request, so it reads as kind 'vip_box' through the column default: anyone who already asked
--    for a box keeps it as a VIP box that is already theirs (still to send, or already sent).
ALTER TABLE "key_gift_box_requests" ADD COLUMN IF NOT EXISTS "kind" text DEFAULT 'vip_box' NOT NULL;--> statement-breakpoint
ALTER TABLE "key_gift_box_requests" ADD COLUMN IF NOT EXISTS "scent" text;--> statement-breakpoint
ALTER TABLE "key_gift_box_requests" ADD COLUMN IF NOT EXISTS "scent_variant_id" text;--> statement-breakpoint
-- 2. A member can now have one scent request AND one VIP box request, so "one row per member"
--    becomes "one row per member per kind". The new rule is created first; only then is the old,
--    narrower index (member alone) removed. An index holds no data: nothing is lost.
CREATE UNIQUE INDEX IF NOT EXISTS "key_gift_box_requests_member_kind_unique" ON "key_gift_box_requests" USING btree ("member_id","kind");--> statement-breakpoint
DROP INDEX IF EXISTS "key_gift_box_requests_member_unique";--> statement-breakpoint
-- 3. This month's scents (Back Room → Ship list → This month's scents). Starts empty: until David
--    saves his own list, the app shows the starting list in src/lib/key/config.ts (path.monthScents).
CREATE TABLE IF NOT EXISTS "key_month_scents" (
	"slot" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"image" text,
	"shopify_variant_id" text,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
