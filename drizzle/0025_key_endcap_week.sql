-- The Key: endcap week (Dec 28 2026). In-store videos can carry an uploaded file, the ad terms the
-- creator agreed to (text, version, time), their own link for ads, and the faster payout.
-- Additive and idempotent: six new, empty, nullable columns on key_instore_videos. No row is changed; safe to run twice.
ALTER TABLE "key_instore_videos" ADD COLUMN IF NOT EXISTS "video_path" text;
--> statement-breakpoint
ALTER TABLE "key_instore_videos" ADD COLUMN IF NOT EXISTS "ad_terms" text;
--> statement-breakpoint
ALTER TABLE "key_instore_videos" ADD COLUMN IF NOT EXISTS "ad_terms_version" text;
--> statement-breakpoint
ALTER TABLE "key_instore_videos" ADD COLUMN IF NOT EXISTS "ad_terms_accepted_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "key_instore_videos" ADD COLUMN IF NOT EXISTS "ad_link" text;
--> statement-breakpoint
ALTER TABLE "key_instore_videos" ADD COLUMN IF NOT EXISTS "pay_days_after_approval" integer;
