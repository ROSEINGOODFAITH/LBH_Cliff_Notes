-- The Key: in-store video bonus requests (one waiting-or-approved request per creator).
-- Additive and idempotent: creates one new key_* table and its two indexes; no existing table or row is touched.
-- Safe to run more than once, and it does not depend on migrations 0011 or 0012.
CREATE TABLE IF NOT EXISTS "key_instore_videos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"post_id" uuid,
	"store_num" text NOT NULL,
	"store" text NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"bonus_cents" integer NOT NULL,
	"decline_reason" text,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "key_instore_videos_member_id_key_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."key_members"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "key_instore_videos_post_id_key_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."key_posts"("id") ON DELETE set null ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "key_instore_videos_one_live_per_member" ON "key_instore_videos" USING btree ("member_id") WHERE "status" in ('requested', 'approved');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "key_instore_videos_status_idx" ON "key_instore_videos" USING btree ("status");
