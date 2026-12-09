-- The Key: the apply filter, the trial, the VIP List and "use it or lose it" (David's decisions, Dec 8 2026).
-- Additive and idempotent. New columns only, on key_members and key_waitlist. Nothing is dropped or renamed,
-- no existing row loses anything, and it is safe to run twice.
--   key_members.vip defaults to TRUE, so every existing member is on the VIP List and nothing changes for them.
--   Trial members are written with vip = false by the app. Every other new column is nullable.
ALTER TABLE "key_members" ADD COLUMN IF NOT EXISTS "vip" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "key_members" ADD COLUMN IF NOT EXISTS "vip_source" text;--> statement-breakpoint
ALTER TABLE "key_members" ADD COLUMN IF NOT EXISTS "vip_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_members" ADD COLUMN IF NOT EXISTS "trial_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_members" ADD COLUMN IF NOT EXISTS "trial_code" text;--> statement-breakpoint
ALTER TABLE "key_members" ADD COLUMN IF NOT EXISTS "paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_members" ADD COLUMN IF NOT EXISTS "pause_reason" text;--> statement-breakpoint
ALTER TABLE "key_members" ADD COLUMN IF NOT EXISTS "pause_emailed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_members" ADD COLUMN IF NOT EXISTS "unpaused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_waitlist" ADD COLUMN IF NOT EXISTS "agreed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_waitlist" ADD COLUMN IF NOT EXISTS "proof_sale_url" text;--> statement-breakpoint
ALTER TABLE "key_waitlist" ADD COLUMN IF NOT EXISTS "proof_sale_shot" text;--> statement-breakpoint
ALTER TABLE "key_waitlist" ADD COLUMN IF NOT EXISTS "proof_last_sale" text;--> statement-breakpoint
ALTER TABLE "key_waitlist" ADD COLUMN IF NOT EXISTS "proof_stats_shot" text;--> statement-breakpoint
ALTER TABLE "key_waitlist" ADD COLUMN IF NOT EXISTS "proof_count" integer;--> statement-breakpoint
ALTER TABLE "key_waitlist" ADD COLUMN IF NOT EXISTS "trial_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_waitlist" ADD COLUMN IF NOT EXISTS "trial_code" text;--> statement-breakpoint
ALTER TABLE "key_waitlist" ADD COLUMN IF NOT EXISTS "trial_discount_id" text;--> statement-breakpoint
ALTER TABLE "key_waitlist" ADD COLUMN IF NOT EXISTS "trial_code_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_waitlist" ADD COLUMN IF NOT EXISTS "trial_code_note" text;
