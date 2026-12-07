-- THE KEY (creator army) — additive only. Creates key_* tables; touches nothing else.
-- Note: drizzle-kit also emitted flow_* / creators.relationship_tier statements because the
-- 0007 snapshot is missing from drizzle/meta; those already exist via 0007 and were removed here.
CREATE TABLE "key_attributed_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"shopify_order_id" text,
	"member_id" uuid NOT NULL,
	"post_id" uuid,
	"receipt_id" uuid,
	"matched_by" text,
	"code" text,
	"net_cents" integer NOT NULL,
	"bottles" integer NOT NULL,
	"counted_bottles" integer NOT NULL,
	"commission_cents" integer NOT NULL,
	"kicker_member_id" uuid,
	"kicker_cents" integer DEFAULT 0 NOT NULL,
	"payout_id" uuid,
	"kicker_payout_id" uuid,
	"ordered_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_drops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"product" text NOT NULL,
	"ulta_only" boolean DEFAULT false NOT NULL,
	"brief" text,
	"closes_at" timestamp with time zone,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inviter_id" uuid,
	"token" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_by_id" uuid,
	"used_at" timestamp with time zone,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"code" text NOT NULL,
	"post_number" integer,
	"shopify_discount_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid,
	"clerk_user_id" text,
	"member_no" integer NOT NULL,
	"name" text,
	"email" text,
	"tiktok_handle" text,
	"ig_handle" text,
	"vanity" text,
	"scent_pick" text,
	"ship_to" jsonb,
	"payout_method" text DEFAULT 'store_credit' NOT NULL,
	"payout_handle" text,
	"status" text DEFAULT 'onboarding' NOT NULL,
	"onboarding_step" integer DEFAULT 1 NOT NULL,
	"invited_by_id" uuid,
	"invite_id" uuid,
	"keys_available" integer DEFAULT 3 NOT NULL,
	"key_milestones_granted" integer[] DEFAULT '{}' NOT NULL,
	"verified" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_payout_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" text DEFAULT 'approved' NOT NULL,
	"total_cash_cents" integer DEFAULT 0 NOT NULL,
	"total_credit_cents" integer DEFAULT 0 NOT NULL,
	"item_count" integer DEFAULT 0 NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider_result" jsonb
);
--> statement-breakpoint
CREATE TABLE "key_payouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid,
	"member_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"period" text,
	"method" text NOT NULL,
	"handle" text,
	"cash_cents" integer NOT NULL,
	"credit_cents" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"provider_ref" text,
	"message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_pool_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"period" text NOT NULL,
	"army_net_cents" integer DEFAULT 0 NOT NULL,
	"pool_cents" integer DEFAULT 0 NOT NULL,
	"total_bottles" integer DEFAULT 0 NOT NULL,
	"tier_pct" real DEFAULT 0 NOT NULL,
	"shares" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'preview' NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"link_id" uuid,
	"drop_id" uuid,
	"post_number" integer NOT NULL,
	"tiktok_url" text,
	"ig_url" text,
	"tiktok_locked" boolean DEFAULT false NOT NULL,
	"ig_locked" boolean DEFAULT false NOT NULL,
	"ad_flag" boolean,
	"status" text DEFAULT 'draft' NOT NULL,
	"submitted_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"image_url" text NOT NULL,
	"receipt_number" text,
	"store_number" text,
	"purchase_date" text,
	"total_cents" integer,
	"bottles" integer DEFAULT 1 NOT NULL,
	"dedupe_key" text,
	"mini_pick" text,
	"shopper_email" text NOT NULL,
	"ship_to" jsonb,
	"ocr" jsonb,
	"status" text DEFAULT 'pending' NOT NULL,
	"auto_approved" boolean DEFAULT false NOT NULL,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_waitlist" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text,
	"email" text NOT NULL,
	"tiktok_handle" text,
	"ig_handle" text,
	"why" text,
	"status" text DEFAULT 'new' NOT NULL,
	"invite_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD CONSTRAINT "key_attributed_orders_member_id_key_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."key_members"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD CONSTRAINT "key_attributed_orders_post_id_key_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."key_posts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD CONSTRAINT "key_attributed_orders_receipt_id_key_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."key_receipts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD CONSTRAINT "key_attributed_orders_kicker_member_id_key_members_id_fk" FOREIGN KEY ("kicker_member_id") REFERENCES "public"."key_members"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD CONSTRAINT "key_attributed_orders_payout_id_key_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."key_payouts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD CONSTRAINT "key_attributed_orders_kicker_payout_id_key_payouts_id_fk" FOREIGN KEY ("kicker_payout_id") REFERENCES "public"."key_payouts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_invites" ADD CONSTRAINT "key_invites_inviter_id_key_members_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."key_members"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_invites" ADD CONSTRAINT "key_invites_used_by_id_key_members_id_fk" FOREIGN KEY ("used_by_id") REFERENCES "public"."key_members"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_links" ADD CONSTRAINT "key_links_member_id_key_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."key_members"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_members" ADD CONSTRAINT "key_members_creator_id_creators_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creators"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_payouts" ADD CONSTRAINT "key_payouts_batch_id_key_payout_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."key_payout_batches"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_payouts" ADD CONSTRAINT "key_payouts_member_id_key_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."key_members"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_posts" ADD CONSTRAINT "key_posts_member_id_key_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."key_members"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_posts" ADD CONSTRAINT "key_posts_link_id_key_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."key_links"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_posts" ADD CONSTRAINT "key_posts_drop_id_key_drops_id_fk" FOREIGN KEY ("drop_id") REFERENCES "public"."key_drops"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_receipts" ADD CONSTRAINT "key_receipts_member_id_key_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."key_members"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "key_waitlist" ADD CONSTRAINT "key_waitlist_invite_id_key_invites_id_fk" FOREIGN KEY ("invite_id") REFERENCES "public"."key_invites"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "key_attributed_orders_source_external_unique" ON "key_attributed_orders" USING btree ("source","external_id");
--> statement-breakpoint
CREATE INDEX "key_attributed_orders_member_idx" ON "key_attributed_orders" USING btree ("member_id");
--> statement-breakpoint
CREATE INDEX "key_attributed_orders_ordered_idx" ON "key_attributed_orders" USING btree ("ordered_at");
--> statement-breakpoint
CREATE INDEX "key_attributed_orders_shopify_order_idx" ON "key_attributed_orders" USING btree ("shopify_order_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "key_invites_token_unique" ON "key_invites" USING btree ("token");
--> statement-breakpoint
CREATE INDEX "key_invites_inviter_idx" ON "key_invites" USING btree ("inviter_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "key_links_slug_unique" ON "key_links" USING btree ("slug");
--> statement-breakpoint
CREATE UNIQUE INDEX "key_links_code_unique" ON "key_links" USING btree ("code");
--> statement-breakpoint
CREATE INDEX "key_links_member_idx" ON "key_links" USING btree ("member_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "key_members_clerk_unique" ON "key_members" USING btree ("clerk_user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "key_members_member_no_unique" ON "key_members" USING btree ("member_no");
--> statement-breakpoint
CREATE UNIQUE INDEX "key_members_vanity_unique" ON "key_members" USING btree ("vanity");
--> statement-breakpoint
CREATE UNIQUE INDEX "key_members_creator_unique" ON "key_members" USING btree ("creator_id");
--> statement-breakpoint
CREATE INDEX "key_members_invited_by_idx" ON "key_members" USING btree ("invited_by_id");
--> statement-breakpoint
CREATE INDEX "key_payouts_member_idx" ON "key_payouts" USING btree ("member_id");
--> statement-breakpoint
CREATE INDEX "key_payouts_batch_idx" ON "key_payouts" USING btree ("batch_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "key_payouts_pool_unique" ON "key_payouts" USING btree ("member_id","kind","period");
--> statement-breakpoint
CREATE UNIQUE INDEX "key_pool_snapshots_kind_period_unique" ON "key_pool_snapshots" USING btree ("kind","period");
--> statement-breakpoint
CREATE UNIQUE INDEX "key_posts_member_post_unique" ON "key_posts" USING btree ("member_id","post_number");
--> statement-breakpoint
CREATE INDEX "key_posts_status_idx" ON "key_posts" USING btree ("status");
--> statement-breakpoint
CREATE UNIQUE INDEX "key_receipts_dedupe_unique" ON "key_receipts" USING btree ("dedupe_key");
--> statement-breakpoint
CREATE INDEX "key_receipts_status_idx" ON "key_receipts" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "key_receipts_member_idx" ON "key_receipts" USING btree ("member_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "key_waitlist_email_unique" ON "key_waitlist" USING btree ("email");
