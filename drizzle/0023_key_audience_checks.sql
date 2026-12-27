-- The Key: audience check ratings (Dec 26 2026). One row per creator handle from the daily Claude screening
-- for comment pods; the Waitlist shows it as a badge. Additive and idempotent: one new, empty table and its
-- unique index. Nothing else is touched, no existing row changes, and it is safe to run twice.
CREATE TABLE IF NOT EXISTS "key_audience_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform" text DEFAULT 'tiktok' NOT NULL,
	"handle" text NOT NULL,
	"rating" text NOT NULL,
	"reason" text NOT NULL,
	"details" jsonb,
	"source" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "key_audience_checks_rating_check" CHECK ("rating" in ('green', 'yellow', 'red', 'unknown'))
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "key_audience_checks_platform_handle_unique" ON "key_audience_checks" USING btree ("platform","handle");
