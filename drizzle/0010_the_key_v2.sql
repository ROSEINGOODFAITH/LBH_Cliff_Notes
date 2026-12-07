CREATE TABLE "key_bonus_pools" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period" text NOT NULL,
	"amount_cents" integer,
	"army_net_cents" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"allocations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"pays_on" timestamp with time zone,
	"set_by" text,
	"set_at" timestamp with time zone,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_gift_box_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"ship_to" jsonb NOT NULL,
	"requested_from" text DEFAULT 'onboarding' NOT NULL,
	"shopify_draft_order_id" text,
	"shopify_draft_order_name" text,
	"note" text,
	"sent_by" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_lounge_flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"reply_id" uuid,
	"reporter_id" uuid,
	"reason" text,
	"status" text DEFAULT 'open' NOT NULL,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_lounge_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid,
	"kind" text DEFAULT 'member' NOT NULL,
	"system_type" text,
	"system_key" text,
	"topic" text,
	"body" text DEFAULT '' NOT NULL,
	"image_url" text,
	"drop_id" uuid,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"is_alert" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'visible' NOT NULL,
	"flag_reason" text,
	"scheduled_for" timestamp with time zone,
	"published_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_lounge_reactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_lounge_replies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"member_id" uuid,
	"body" text NOT NULL,
	"status" text DEFAULT 'visible' NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "key_pool_snapshots" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "key_pool_snapshots" CASCADE;--> statement-breakpoint
ALTER TABLE "key_attributed_orders" DROP CONSTRAINT "key_attributed_orders_kicker_member_id_key_members_id_fk";
--> statement-breakpoint
ALTER TABLE "key_attributed_orders" DROP CONSTRAINT "key_attributed_orders_kicker_payout_id_key_payouts_id_fk";
--> statement-breakpoint
DROP INDEX "key_links_slug_unique";--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD COLUMN "link_id" uuid;--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD COLUMN "status" text DEFAULT 'credited' NOT NULL;--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD COLUMN "hold_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD COLUMN "referrer" text;--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD COLUMN "landing_site" text;--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD COLUMN "order_name" text;--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD COLUMN "reviewed_by" text;--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_drops" ADD COLUMN "number" integer;--> statement-breakpoint
ALTER TABLE "key_drops" ADD COLUMN "hooks" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "key_drops" ADD COLUMN "budget_cap_cents" integer;--> statement-breakpoint
ALTER TABLE "key_drops" ADD COLUMN "keys_to_release" integer;--> statement-breakpoint
ALTER TABLE "key_drops" ADD COLUMN "release_near" text;--> statement-breakpoint
ALTER TABLE "key_drops" ADD COLUMN "open_to" text;--> statement-breakpoint
ALTER TABLE "key_links" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_links" ADD COLUMN "disabled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_links" ADD COLUMN "disabled_reason" text;--> statement-breakpoint
ALTER TABLE "key_links" ADD COLUMN "rotated_from_id" uuid;--> statement-breakpoint
ALTER TABLE "key_members" ADD COLUMN "lounge_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_payout_batches" ADD COLUMN "live" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "key_payout_batches" ADD COLUMN "sender_batch_id" text;--> statement-breakpoint
ALTER TABLE "key_payout_batches" ADD COLUMN "provider_batch_id" text;--> statement-breakpoint
ALTER TABLE "key_payouts" ADD COLUMN "payable_on" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "key_posts" ADD COLUMN "ad_check" jsonb;--> statement-breakpoint
ALTER TABLE "key_receipts" ADD COLUMN "post_id" uuid;--> statement-breakpoint
ALTER TABLE "key_receipts" ADD COLUMN "mini_status" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "key_receipts" ADD COLUMN "person_key" text;--> statement-breakpoint
ALTER TABLE "key_receipts" ADD COLUMN "address_key" text;--> statement-breakpoint
ALTER TABLE "key_receipts" ADD COLUMN "review_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "key_gift_box_requests" ADD CONSTRAINT "key_gift_box_requests_member_id_key_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."key_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_lounge_flags" ADD CONSTRAINT "key_lounge_flags_post_id_key_lounge_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."key_lounge_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_lounge_flags" ADD CONSTRAINT "key_lounge_flags_reply_id_key_lounge_replies_id_fk" FOREIGN KEY ("reply_id") REFERENCES "public"."key_lounge_replies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_lounge_flags" ADD CONSTRAINT "key_lounge_flags_reporter_id_key_members_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."key_members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_lounge_posts" ADD CONSTRAINT "key_lounge_posts_member_id_key_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."key_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_lounge_posts" ADD CONSTRAINT "key_lounge_posts_drop_id_key_drops_id_fk" FOREIGN KEY ("drop_id") REFERENCES "public"."key_drops"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_lounge_reactions" ADD CONSTRAINT "key_lounge_reactions_post_id_key_lounge_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."key_lounge_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_lounge_reactions" ADD CONSTRAINT "key_lounge_reactions_member_id_key_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."key_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_lounge_replies" ADD CONSTRAINT "key_lounge_replies_post_id_key_lounge_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."key_lounge_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_lounge_replies" ADD CONSTRAINT "key_lounge_replies_member_id_key_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."key_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "key_bonus_pools_period_unique" ON "key_bonus_pools" USING btree ("period");--> statement-breakpoint
CREATE UNIQUE INDEX "key_gift_box_requests_member_unique" ON "key_gift_box_requests" USING btree ("member_id");--> statement-breakpoint
CREATE INDEX "key_gift_box_requests_status_idx" ON "key_gift_box_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "key_lounge_flags_post_idx" ON "key_lounge_flags" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "key_lounge_flags_status_idx" ON "key_lounge_flags" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "key_lounge_flags_post_reporter_unique" ON "key_lounge_flags" USING btree ("post_id","reporter_id");--> statement-breakpoint
CREATE UNIQUE INDEX "key_lounge_posts_system_key_unique" ON "key_lounge_posts" USING btree ("system_key");--> statement-breakpoint
CREATE INDEX "key_lounge_posts_feed_idx" ON "key_lounge_posts" USING btree ("status","published_at");--> statement-breakpoint
CREATE INDEX "key_lounge_posts_scheduled_idx" ON "key_lounge_posts" USING btree ("scheduled_for");--> statement-breakpoint
CREATE UNIQUE INDEX "key_lounge_reactions_post_member_unique" ON "key_lounge_reactions" USING btree ("post_id","member_id");--> statement-breakpoint
CREATE INDEX "key_lounge_replies_post_idx" ON "key_lounge_replies" USING btree ("post_id");--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD CONSTRAINT "key_attributed_orders_link_id_key_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."key_links"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_receipts" ADD CONSTRAINT "key_receipts_post_id_key_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."key_posts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "key_attributed_orders_status_idx" ON "key_attributed_orders" USING btree ("status");--> statement-breakpoint
CREATE INDEX "key_attributed_orders_code_idx" ON "key_attributed_orders" USING btree ("code");--> statement-breakpoint
CREATE INDEX "key_links_slug_idx" ON "key_links" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "key_receipts_person_idx" ON "key_receipts" USING btree ("person_key");--> statement-breakpoint
CREATE INDEX "key_receipts_address_idx" ON "key_receipts" USING btree ("address_key");--> statement-breakpoint
ALTER TABLE "key_attributed_orders" DROP COLUMN "counted_bottles";--> statement-breakpoint
ALTER TABLE "key_attributed_orders" DROP COLUMN "kicker_member_id";--> statement-breakpoint
ALTER TABLE "key_attributed_orders" DROP COLUMN "kicker_cents";--> statement-breakpoint
ALTER TABLE "key_attributed_orders" DROP COLUMN "kicker_payout_id";--> statement-breakpoint
ALTER TABLE "key_members" DROP COLUMN "key_milestones_granted";--> statement-breakpoint
-- Per-post codes expire 30 days after creation (KEY_CONFIG.codes.perPostExpiryDays).
UPDATE "key_links" SET "expires_at" = "created_at" + interval '30 days' WHERE "post_number" IS NOT NULL AND "expires_at" IS NULL;
