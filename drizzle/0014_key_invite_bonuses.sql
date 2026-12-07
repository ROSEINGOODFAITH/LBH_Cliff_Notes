-- The Key: limited-time invite bonus (one row per invited creator whose first sale qualifies).
-- Additive and idempotent: one new key_* table with its indexes, and one new nullable column on
-- key_attributed_orders. No existing row is changed, nothing is dropped, and it is safe to run twice.
CREATE TABLE IF NOT EXISTS "key_invite_bonuses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inviter_id" uuid NOT NULL,
	"invited_id" uuid NOT NULL,
	"sale_id" uuid,
	"bonus_cents" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"note" text,
	"payout_id" uuid,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "key_invite_bonuses_inviter_id_key_members_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."key_members"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "key_invite_bonuses_invited_id_key_members_id_fk" FOREIGN KEY ("invited_id") REFERENCES "public"."key_members"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "key_invite_bonuses_sale_id_key_attributed_orders_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."key_attributed_orders"("id") ON DELETE set null ON UPDATE no action,
	CONSTRAINT "key_invite_bonuses_payout_id_key_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."key_payouts"("id") ON DELETE set null ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "key_invite_bonuses_one_per_invited" ON "key_invite_bonuses" USING btree ("invited_id") WHERE "status" in ('pending', 'approved', 'declined');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "key_invite_bonuses_status_idx" ON "key_invite_bonuses" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "key_invite_bonuses_inviter_idx" ON "key_invite_bonuses" USING btree ("inviter_id");
--> statement-breakpoint
ALTER TABLE "key_attributed_orders" ADD COLUMN IF NOT EXISTS "buyer_flags" jsonb;
