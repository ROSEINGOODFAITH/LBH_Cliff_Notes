-- The Key: up to 5 paid in-store videos per creator (Dec 28 2026), instead of one.
-- Each waiting-or-approved video takes a numbered spot (1..5, set by the app); the database allows
-- one live video per creator per spot, so a double tap can never go past the limit. Rows from before
-- this have slot NULL and count as spot 1 (every creator had at most one live video then, so nothing collides).
-- The same uploaded file can't be sent twice while live.
-- Additive and idempotent: one new, empty, nullable column; new indexes; the old one-per-creator index is
-- dropped only after its replacement exists. No row is changed or removed; safe to run twice.
ALTER TABLE "key_instore_videos" ADD COLUMN IF NOT EXISTS "slot" integer;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "key_instore_videos_live_slot_per_member" ON "key_instore_videos" USING btree ("member_id", (coalesce("slot", 1))) WHERE "status" in ('requested', 'approved');
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "key_instore_videos_live_file_per_member" ON "key_instore_videos" USING btree ("member_id", "video_path") WHERE "status" in ('requested', 'approved') and "video_path" is not null;
--> statement-breakpoint
DROP INDEX IF EXISTS "key_instore_videos_one_live_per_member";
