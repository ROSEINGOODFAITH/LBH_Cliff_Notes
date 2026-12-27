-- The Key: buy ad rights to a creator's video (Dec 27 2026). One row per offer David makes on a post.
-- Additive and idempotent: one new, empty table and its three indexes. No existing table or row is touched; safe to run twice.
CREATE TABLE IF NOT EXISTS "key_ad_rights" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"status" text DEFAULT 'offered' NOT NULL,
	"price_cents" integer NOT NULL,
	"months" integer NOT NULL,
	"terms" text NOT NULL,
	"offered_by" text NOT NULL,
	"file_url" text,
	"file_note" text,
	"accepted_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"confirmed_by" text,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "key_ad_rights_member_id_key_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."key_members"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "key_ad_rights_post_id_key_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."key_posts"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "key_ad_rights_status_check" CHECK ("status" in ('offered', 'accepted', 'bought', 'declined', 'withdrawn'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "key_ad_rights_one_open_per_post" ON "key_ad_rights" USING btree ("post_id") WHERE "status" in ('offered', 'accepted');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "key_ad_rights_member_idx" ON "key_ad_rights" USING btree ("member_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "key_ad_rights_status_idx" ON "key_ad_rights" USING btree ("status");
