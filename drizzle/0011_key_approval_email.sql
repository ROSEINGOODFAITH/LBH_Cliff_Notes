-- The Key: approving on the waitlist emails the Key, and the application carries into onboarding.
-- Only key_invites changes. Every statement is additive and safe to run on a live database
-- that already has rows (and safe to run twice): new nullable columns, one index, and a
-- backfill that fills waitlist_id only where it is still empty.
-- (Second round, before this file was ever deployed: four more nullable columns for the
-- no-code sign-up link — link_kind, link_note, clerk_invitation_id, clerk_invitation_url.)
ALTER TABLE "key_invites" ADD COLUMN IF NOT EXISTS "waitlist_id" uuid;--> statement-breakpoint
ALTER TABLE "key_invites" ADD COLUMN IF NOT EXISTS "email_status" text;--> statement-breakpoint
ALTER TABLE "key_invites" ADD COLUMN IF NOT EXISTS "email_error" text;--> statement-breakpoint
ALTER TABLE "key_invites" ADD COLUMN IF NOT EXISTS "emailed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_invites" ADD COLUMN IF NOT EXISTS "link_kind" text;--> statement-breakpoint
ALTER TABLE "key_invites" ADD COLUMN IF NOT EXISTS "link_note" text;--> statement-breakpoint
ALTER TABLE "key_invites" ADD COLUMN IF NOT EXISTS "clerk_invitation_id" text;--> statement-breakpoint
ALTER TABLE "key_invites" ADD COLUMN IF NOT EXISTS "clerk_invitation_url" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "key_invites_waitlist_idx" ON "key_invites" USING btree ("waitlist_id");--> statement-breakpoint
-- Invites already made from the waitlist learn which application they came from: the
-- waitlist row's current invite, plus older links for the same person (note = 'waitlist:<email>').
UPDATE "key_invites" AS i
SET "waitlist_id" = w."id"
FROM "key_waitlist" AS w
WHERE i."waitlist_id" IS NULL
  AND i."inviter_id" IS NULL
  AND (w."invite_id" = i."id" OR i."note" = 'waitlist:' || w."email");
