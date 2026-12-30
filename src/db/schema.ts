import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  date,
  numeric,
  real,
  jsonb,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

/* ===========================================================================
 * Enums
 * ========================================================================= */
export const platformEnum = pgEnum("platform", ["instagram", "tiktok", "youtube"]);
export const creatorSourceEnum = pgEnum("creator_source", [
  "modash",
  "first_party",
  "manual",
  "competitor_mention",
]);
export const creatorStatusEnum = pgEnum("creator_status", [
  "prospect",
  "contacted",
  "replied",
  "negotiating",
  "active",
  "declined",
  "dormant",
]);
/** PULSE campaign pipeline stage (module-owned; coexists with `status`). */
export const creatorStageEnum = pgEnum("creator_stage", [
  "sourced",
  "review",
  "contacted",
  "replied",
  "onboarded",
  "shipped",
  "posted",
  "paid",
  "rejected",
  "churned",
]);
export const campaignObjectiveEnum = pgEnum("campaign_objective", ["gifting", "affiliate", "paid"]);
export const campaignStatusEnum = pgEnum("campaign_status", ["draft", "active", "paused", "completed"]);
export const outreachChannelEnum = pgEnum("outreach_channel", ["email"]);
export const outreachStatusEnum = pgEnum("outreach_status", [
  "draft",
  "queued",
  "sent",
  "awaiting_reply",
  "replied",
  "closed",
]);
export const aiInterestLabelEnum = pgEnum("ai_interest_label", [
  "interested",
  "maybe",
  "not_interested",
  "needs_follow_up",
  "ooo",
]);
export const messageDirectionEnum = pgEnum("message_direction", ["outbound", "inbound"]);
export const affiliateStatusEnum = pgEnum("affiliate_status", ["pending", "active", "paused", "revoked"]);
export const postTypeEnum = pgEnum("post_type", ["story", "post", "reel", "tiktok", "short"]);

/* ===========================================================================
 * creators — master record (one row per creator, deduped across sources)
 * ========================================================================= */
export const creators = pgTable(
  "creators",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    handle: text("handle").notNull(),
    displayName: text("display_name"),
    email: text("email"),
    igHandle: text("ig_handle"), // nullable — self-reported IG handle (Tally onboarding)
    primaryPlatform: platformEnum("primary_platform"),
    followerCount: integer("follower_count"),
    engagementRate: real("engagement_rate"), // 0..1 (e.g. 0.034 = 3.4%)
    nicheTags: text("niche_tags").array(),
    audienceGeo: jsonb("audience_geo"), // { US: 0.62, GB: 0.1, ... }
    audienceAge: jsonb("audience_age"), // { "18-24": 0.41, ... }
    avatarUrl: text("avatar_url"),
    source: creatorSourceEnum("source").notNull().default("manual"),
    modashId: text("modash_id"),
    modashLastEnrichedAt: timestamp("modash_last_enriched_at", { withTimezone: true }),
    /**
     * DEPRECATED legacy CRM status. `stage` is the sole authoritative lifecycle
     * field (see lib/lifecycle.ts). Retained as a nullable, non-authoritative
     * column for one release so a rollback can still read historical values;
     * physical removal of the column + `creator_status` enum is a documented
     * follow-up, blocked only by `campaign_creators.stage` (mistyped with the
     * same enum). No code reads or writes this for lifecycle decisions.
     */
    status: creatorStatusEnum("status"),
    notes: text("notes"),
    // ---- PULSE campaign module (sourcing → HITL tiering → outreach → fulfillment) ----
    avgViews: integer("avg_views"),
    fakeFollowerPct: real("fake_follower_pct"), // 0..100
    geo: text("geo"),
    niche: text("niche"), // single primary niche (PULSE); `nicheTags` remains the multi-tag field
    aestheticScore: integer("aesthetic_score"), // 0..100, Claude brand-fit
    fitScore: integer("fit_score").default(50),
    /** PULSE explainable fit rubric (0..100) + component breakdown; see lib/pulse-fit.ts. */
    pulseFit: jsonb("pulse_fit"), // { score, components, spamRisk, tags, rationale, missing }
    /** PULSE operational ring: signal | editorial | advocate (see lib/pulse-rings.ts). */
    ring: text("ring"),
    /**
     * Relationship strength: COLD | WARM | FAM (see lib/relationship.ts). Nullable
     * so existing rows default to unknown (least-risky backfill — never rewrites
     * stage). Orthogonal to both `stage` and `ring`.
     */
    relationshipTier: text("relationship_tier"),
    stage: creatorStageEnum("stage").notNull().default("sourced"),
    tier: text("tier"), // A | B
    discountCode: text("discount_code"),
    rateUsd: integer("rate_usd"),
    shopifyDraftOrderId: text("shopify_draft_order_id"),
    trackingNumber: text("tracking_number"),
    postUrl: text("post_url"),
    postVerifiedAt: timestamp("post_verified_at", { withTimezone: true }),
    disclosureOk: boolean("disclosure_ok"),
    rawModash: jsonb("raw_modash"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => ({
    statusIdx: index("creators_status_idx").on(t.status),
    sourceIdx: index("creators_source_idx").on(t.source),
    handleIdx: index("creators_handle_idx").on(t.handle),
    modashIdUnique: uniqueIndex("creators_modash_id_unique").on(t.modashId),
    stageIdx: index("creators_stage_idx").on(t.stage),
    fitIdx: index("creators_fit_idx").on(t.fitScore),
    ringIdx: index("creators_ring_idx").on(t.ring),
    relationshipTierIdx: index("creators_relationship_tier_idx").on(t.relationshipTier),
    discountCodeUnique: uniqueIndex("creators_discount_code_unique").on(t.discountCode),
  }),
);

/* ===========================================================================
 * flow_steps — persisted PULSE action-flow configuration (single active flow).
 * Orchestrates the actions AROUND the canonical lifecycle; it never owns the
 * stage. One row per step; `position` gives execution order and `next_step_key`
 * threads the sequence. See lib/pulse-flow.ts for validation/semantics.
 * ========================================================================= */
export const flowSteps = pgTable(
  "flow_steps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    actionType: text("action_type").notNull(),
    /** Canonical stage this action orbits (nullable = internal/no stage). */
    stage: text("stage"),
    /** Applicable relationship tiers (COLD/WARM/FAM). */
    tiers: text("tiers").array().notNull(),
    templateKey: text("template_key"),
    delayMinutes: integer("delay_minutes"),
    approvalRequired: boolean("approval_required").notNull().default(true),
    autoSendsExternal: boolean("auto_sends_external").notNull().default(false),
    enabled: boolean("enabled").notNull().default(true),
    nextStepKey: text("next_step_key"),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => ({
    keyUnique: uniqueIndex("flow_steps_key_unique").on(t.key),
    positionIdx: index("flow_steps_position_idx").on(t.position),
  }),
);

/* ===========================================================================
 * flow_runs — per-creator progress through a flow step. `unique(creator, step)`
 * is the idempotency key: a scheduled/completed run is never duplicated. Status
 * tracks the operator-facing lifecycle of one action (waiting/approval/etc.).
 * ========================================================================= */
export const flowRuns = pgTable(
  "flow_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id, { onDelete: "cascade" }),
    stepKey: text("step_key").notNull(),
    status: text("status").notNull().default("pending"),
    threadId: uuid("thread_id").references(() => outreachThreads.id, { onDelete: "set null" }),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => ({
    creatorStepUnique: uniqueIndex("flow_runs_creator_step_unique").on(t.creatorId, t.stepKey),
    creatorIdx: index("flow_runs_creator_idx").on(t.creatorId),
    statusIdx: index("flow_runs_status_idx").on(t.status),
  }),
);

export const flowRunsRelations = relations(flowRuns, ({ one }) => ({
  creator: one(creators, { fields: [flowRuns.creatorId], references: [creators.id] }),
  thread: one(outreachThreads, { fields: [flowRuns.threadId], references: [outreachThreads.id] }),
}));

/* ===========================================================================
 * creator_socials — per-platform handles for a creator
 * ========================================================================= */
export const creatorSocials = pgTable(
  "creator_socials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id, { onDelete: "cascade" }),
    platform: platformEnum("platform").notNull(),
    handle: text("handle").notNull(),
    url: text("url"),
    followers: integer("followers"),
    lastSynced: timestamp("last_synced", { withTimezone: true }),
  },
  (t) => ({
    creatorPlatformUnique: uniqueIndex("creator_socials_creator_platform_unique").on(
      t.creatorId,
      t.platform,
    ),
  }),
);

/* ===========================================================================
 * campaigns
 * ========================================================================= */
export const campaigns = pgTable("campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  objective: campaignObjectiveEnum("objective").notNull().default("gifting"),
  productSkus: text("product_skus").array(),
  status: campaignStatusEnum("status").notNull().default("draft"),
  startDate: date("start_date"),
  endDate: date("end_date"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/* ===========================================================================
 * campaign_creators — join (which creators are in which campaign + their stage)
 * ========================================================================= */
export const campaignCreators = pgTable(
  "campaign_creators",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id, { onDelete: "cascade" }),
    stage: creatorStatusEnum("stage").notNull().default("prospect"),
    owner: text("owner"), // team member email
    lastTouch: timestamp("last_touch", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    campaignCreatorUnique: uniqueIndex("campaign_creators_unique").on(t.campaignId, t.creatorId),
  }),
);

/* ===========================================================================
 * outreach_threads — one conversation per creator (per campaign) over email
 * ========================================================================= */
export const outreachThreads = pgTable(
  "outreach_threads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
    channel: outreachChannelEnum("channel").notNull().default("email"),
    subject: text("subject"),
    status: outreachStatusEnum("status").notNull().default("draft"),
    aiInterestLabel: aiInterestLabelEnum("ai_interest_label"),
    gmailThreadId: text("gmail_thread_id"), // for reply-sync matching (P2)
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => ({
    creatorIdx: index("outreach_threads_creator_idx").on(t.creatorId),
    labelIdx: index("outreach_threads_label_idx").on(t.aiInterestLabel),
    gmailThreadUnique: uniqueIndex("outreach_threads_gmail_thread_unique").on(t.gmailThreadId),
  }),
);

/* ===========================================================================
 * messages — every inbound/outbound message in a thread
 * ========================================================================= */
export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => outreachThreads.id, { onDelete: "cascade" }),
    direction: messageDirectionEnum("direction").notNull(),
    body: text("body").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    aiGenerated: boolean("ai_generated").notNull().default(false),
    classificationJson: jsonb("classification_json"),
    gmailMessageId: text("gmail_message_id"), // idempotent reply-sync key (P2)
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    threadIdx: index("messages_thread_idx").on(t.threadId),
    gmailMessageUnique: uniqueIndex("messages_gmail_message_unique").on(t.gmailMessageId),
  }),
);

/* ===========================================================================
 * affiliates — one per creator; owns the Shopify discount code
 * ========================================================================= */
export const affiliates = pgTable(
  "affiliates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id, { onDelete: "cascade" }),
    discountCode: text("discount_code").notNull(),
    affiliateLink: text("affiliate_link"),
    commissionPct: numeric("commission_pct", { precision: 5, scale: 2 }),
    shopifyPriceRuleId: text("shopify_price_rule_id"),
    shopifyDiscountId: text("shopify_discount_id"),
    status: affiliateStatusEnum("status").notNull().default("pending"),
    signedUpAt: timestamp("signed_up_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => ({
    creatorUnique: uniqueIndex("affiliates_creator_unique").on(t.creatorId),
    discountCodeUnique: uniqueIndex("affiliates_discount_code_unique").on(t.discountCode),
  }),
);

/* ===========================================================================
 * orders_attributed — Shopify orders attributed to an affiliate code (idempotent)
 * ========================================================================= */
export const ordersAttributed = pgTable(
  "orders_attributed",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shopifyOrderId: text("shopify_order_id").notNull(),
    affiliateId: uuid("affiliate_id").references(() => affiliates.id, { onDelete: "set null" }),
    discountCode: text("discount_code"),
    subtotalCents: integer("subtotal_cents"),
    currency: text("currency").notNull().default("USD"),
    orderDate: timestamp("order_date", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    shopifyOrderUnique: uniqueIndex("orders_attributed_shopify_order_unique").on(t.shopifyOrderId),
    affiliateIdx: index("orders_attributed_affiliate_idx").on(t.affiliateId),
  }),
);

/* ===========================================================================
 * content_mentions — brand-mentioning posts by tracked creators (idempotent)
 * ========================================================================= */
export const contentMentions = pgTable(
  "content_mentions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id, { onDelete: "cascade" }),
    platform: platformEnum("platform").notNull(),
    postUrl: text("post_url").notNull(),
    postType: postTypeEnum("post_type"),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    caption: text("caption"),
    mediaUrl: text("media_url"),
    detectedAt: timestamp("detected_at", { withTimezone: true }).notNull().defaultNow(),
    metricsJson: jsonb("metrics_json"), // { likes, comments, views, ... }
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    postUrlUnique: uniqueIndex("content_mentions_post_url_unique").on(t.postUrl),
    creatorIdx: index("content_mentions_creator_idx").on(t.creatorId),
  }),
);

/* ===========================================================================
 * events — generic funnel activity log
 * ========================================================================= */
export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id").references(() => creators.id, { onDelete: "set null" }),
    type: text("type").notNull(),
    payload: jsonb("payload"),
    ts: timestamp("ts", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    typeIdx: index("events_type_idx").on(t.type),
    creatorIdx: index("events_creator_idx").on(t.creatorId),
  }),
);

/* ===========================================================================
 * Relations
 * ========================================================================= */
export const creatorsRelations = relations(creators, ({ many }) => ({
  socials: many(creatorSocials),
  campaignLinks: many(campaignCreators),
  threads: many(outreachThreads),
  affiliate: many(affiliates),
  mentions: many(contentMentions),
  events: many(events),
}));

export const creatorSocialsRelations = relations(creatorSocials, ({ one }) => ({
  creator: one(creators, { fields: [creatorSocials.creatorId], references: [creators.id] }),
}));

export const campaignsRelations = relations(campaigns, ({ many }) => ({
  creatorLinks: many(campaignCreators),
  threads: many(outreachThreads),
}));

export const campaignCreatorsRelations = relations(campaignCreators, ({ one }) => ({
  campaign: one(campaigns, { fields: [campaignCreators.campaignId], references: [campaigns.id] }),
  creator: one(creators, { fields: [campaignCreators.creatorId], references: [creators.id] }),
}));

export const outreachThreadsRelations = relations(outreachThreads, ({ one, many }) => ({
  creator: one(creators, { fields: [outreachThreads.creatorId], references: [creators.id] }),
  campaign: one(campaigns, { fields: [outreachThreads.campaignId], references: [campaigns.id] }),
  messages: many(messages),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  thread: one(outreachThreads, { fields: [messages.threadId], references: [outreachThreads.id] }),
}));

export const affiliatesRelations = relations(affiliates, ({ one, many }) => ({
  creator: one(creators, { fields: [affiliates.creatorId], references: [creators.id] }),
  orders: many(ordersAttributed),
}));

export const ordersAttributedRelations = relations(ordersAttributed, ({ one }) => ({
  affiliate: one(affiliates, { fields: [ordersAttributed.affiliateId], references: [affiliates.id] }),
}));

export const contentMentionsRelations = relations(contentMentions, ({ one }) => ({
  creator: one(creators, { fields: [contentMentions.creatorId], references: [creators.id] }),
}));

export const eventsRelations = relations(events, ({ one }) => ({
  creator: one(creators, { fields: [events.creatorId], references: [creators.id] }),
}));

/* ===========================================================================
 * discovery_candidates — competitor-discovery review queue (P1, Module A)
 * Surfaced from Modash collaboration / lookalike lookups; deduped, then either
 * approved into `creators` or dismissed. Never auto-promoted.
 * ========================================================================= */
export const discoveryCandidateStatusEnum = pgEnum("discovery_candidate_status", [
  "new",
  "approved",
  "dismissed",
]);

export const discoveryCandidates = pgTable(
  "discovery_candidates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    platform: platformEnum("platform").notNull(),
    modashUserId: text("modash_user_id"),
    handle: text("handle").notNull(),
    displayName: text("display_name"),
    url: text("url"),
    avatarUrl: text("avatar_url"),
    followers: integer("followers"),
    engagementRate: real("engagement_rate"),
    sourceCompetitor: text("source_competitor"), // which competitor brand surfaced them
    collaborationType: text("collaboration_type"), // Paid | Gifted | Ambassador | Affiliate | ...
    samplePostUrl: text("sample_post_url"),
    raw: jsonb("raw"),
    status: discoveryCandidateStatusEnum("status").notNull().default("new"),
    creatorId: uuid("creator_id").references(() => creators.id, { onDelete: "set null" }),
    detectedAt: timestamp("detected_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    platformUserUnique: uniqueIndex("discovery_candidates_platform_user_unique").on(
      t.platform,
      t.modashUserId,
    ),
    statusIdx: index("discovery_candidates_status_idx").on(t.status),
    handleIdx: index("discovery_candidates_handle_idx").on(t.handle),
  }),
);

export const discoveryCandidatesRelations = relations(discoveryCandidates, ({ one }) => ({
  creator: one(creators, { fields: [discoveryCandidates.creatorId], references: [creators.id] }),
}));

/* ===========================================================================
 * PULSE campaign module — HITL tiering decisions, learned model weights,
 * outreach event log, payout approvals.
 * ========================================================================= */
export const decisions = pgTable("decisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  creatorId: uuid("creator_id")
    .notNull()
    .references(() => creators.id),
  action: text("action").notNull(), // tier_a | tier_b | reject
  features: jsonb("features").notNull(),
  decidedAt: timestamp("decided_at", { withTimezone: true }).notNull().defaultNow(),
});

export const modelWeights = pgTable("model_weights", {
  id: integer("id").primaryKey().default(1),
  weights: jsonb("weights").notNull().default({}),
  decisionCount: integer("decision_count").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const outreachEvents = pgTable(
  "outreach_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id),
    type: text("type").notNull(), // pushed|sent|opened|replied|bounced|unsubscribed|nudge_sent
    classification: text("classification"), // interested|negotiating|later|no
    payload: jsonb("payload"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    creatorTimeIdx: index("outreach_creator_time_idx").on(t.creatorId, t.occurredAt),
  }),
);

export const payouts = pgTable("payouts", {
  id: uuid("id").primaryKey().defaultRandom(),
  creatorId: uuid("creator_id")
    .notNull()
    .references(() => creators.id),
  half: text("half").notNull(), // signing | completion
  amountUsd: integer("amount_usd").notNull(),
  status: text("status").notNull().default("pending"), // pending|approved|paid
  approvedBy: text("approved_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ===========================================================================
 * provisioning_claims — database-level mutual exclusion for gift provisioning.
 *
 * Shopify draft-order create has no native idempotency key, and Inngest delivers
 * `creator.tiered` / `tally/intake.submitted` at-least-once. The `note_attributes`
 * / tags marker (`pulse-gift-<creatorId>`) is defense-in-depth only. This table
 * is the authoritative guard: a worker atomically INSERTs a claim
 * (creatorId + giftKey unique) BEFORE any Shopify side effect. `ON CONFLICT DO
 * NOTHING` means exactly one concurrent worker wins the row; losers see zero
 * rows returned and abort. A `failed` claim can be retried (attempts++), while a
 * `completed` claim is terminal — the gift shipped once.
 * ========================================================================= */
export const provisioningClaims = pgTable(
  "provisioning_claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id, { onDelete: "cascade" }),
    giftKey: text("gift_key").notNull(), // e.g. pulse-gift-<creatorId>
    status: text("status").notNull().default("claimed"), // claimed | completed | failed
    attempts: integer("attempts").notNull().default(1),
    draftOrderId: text("draft_order_id"),
    discountCode: text("discount_code"),
    lastError: text("last_error"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => ({
    creatorGiftUnique: uniqueIndex("provisioning_claims_creator_gift_unique").on(
      t.creatorId,
      t.giftKey,
    ),
  }),
);

export const provisioningClaimsRelations = relations(provisioningClaims, ({ one }) => ({
  creator: one(creators, { fields: [provisioningClaims.creatorId], references: [creators.id] }),
}));

/* ===========================================================================
 * THE KEY — creator army (additive; nothing above is changed).
 * A key_member optionally links to an existing CRM `creators` row. All money is
 * integer cents. Every sale (Shopify order, approved Ulta receipt, refund
 * reversal) is ONE ledger row in key_attributed_orders; every bottle counts 1×.
 * ========================================================================= */
export const keyMembers = pgTable(
  "key_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id").references(() => creators.id, { onDelete: "set null" }),
    clerkUserId: text("clerk_user_id"),
    memberNo: integer("member_no").notNull(),
    name: text("name"),
    email: text("email"),
    tiktokHandle: text("tiktok_handle"),
    igHandle: text("ig_handle"),
    vanity: text("vanity"),
    scentPick: text("scent_pick"),
    shipTo: jsonb("ship_to"), // { name, address1, address2, city, province, zip, country }
    payoutMethod: text("payout_method").notNull().default("store_credit"), // paypal | venmo | store_credit
    payoutHandle: text("payout_handle"), // PayPal email | Venmo phone or @handle
    commissionRateBps: integer("commission_rate_bps"), // this member's own link/code rate in basis points (3500 = 35%); null = KEY_CONFIG.commissionRate
    ultaReceiptRateBps: integer("ulta_receipt_rate_bps"), // this member's own Ulta receipt rate in basis points; null = KEY_CONFIG.ultaReceiptCommissionRate
    status: text("status").notNull().default("onboarding"), // onboarding | active | paused | removed
    onboardingStep: integer("onboarding_step").notNull().default(1),
    invitedById: uuid("invited_by_id"),
    inviteId: uuid("invite_id"),
    keysAvailable: integer("keys_available").notNull().default(3),
    verified: jsonb("verified").notNull().default({}), // { tiktok, instagram, email, w9 }
    loungeSeenAt: timestamp("lounge_seen_at", { withTimezone: true }),
    // The VIP List (Dec 8 2026): VIP = gets gratis items (free scent, VIP box, future drops). Everyone before the trial is VIP.
    vip: boolean("vip").notNull().default(true),
    vipSource: text("vip_source"), // null = VIP from the start | first_sale | team | team_removed
    vipChangedAt: timestamp("vip_changed_at", { withTimezone: true }),
    // A trial member (skipped all three proofs): their one-time 50% code. trialStartedAt null = not a trial member.
    trialStartedAt: timestamp("trial_started_at", { withTimezone: true }),
    trialCode: text("trial_code"),
    // Use it or lose it: when (and why) the member was paused, and the last un-pause (a fresh 30 days).
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    pauseReason: text("pause_reason"), // no_sale_30d | team
    pauseEmailedAt: timestamp("pause_emailed_at", { withTimezone: true }),
    unpausedAt: timestamp("unpaused_at", { withTimezone: true }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => ({
    clerkUnique: uniqueIndex("key_members_clerk_unique").on(t.clerkUserId),
    memberNoUnique: uniqueIndex("key_members_member_no_unique").on(t.memberNo),
    vanityUnique: uniqueIndex("key_members_vanity_unique").on(t.vanity),
    creatorUnique: uniqueIndex("key_members_creator_unique").on(t.creatorId),
    invitedByIdx: index("key_members_invited_by_idx").on(t.invitedById),
  }),
);

export const keyInvites = pgTable(
  "key_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    inviterId: uuid("inviter_id").references(() => keyMembers.id, { onDelete: "cascade" }), // null = house invite
    token: text("token").notNull(),
    status: text("status").notNull().default("open"), // open | used | revoked
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedById: uuid("used_by_id").references(() => keyMembers.id, { onDelete: "set null" }),
    usedAt: timestamp("used_at", { withTimezone: true }),
    note: text("note"),
    waitlistId: uuid("waitlist_id"), // the key_waitlist entry this house invite was approved from (null = member invite)
    emailStatus: text("email_status"), // approval email: null = never tried | sending | sent | failed
    emailError: text("email_error"), // why the approval email did not go, in plain words
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    linkKind: text("link_kind"), // what the emailed link does at sign-up: ticket (Clerk invitation, no code) | plain (normal sign-up) | null = older link
    linkNote: text("link_note"), // why the link is plain, in plain words (only when it matters)
    clerkInvitationId: text("clerk_invitation_id"), // Clerk invitation behind a ticket link (revoked on Resend)
    clerkInvitationUrl: text("clerk_invitation_url"), // where a ticket link sends them: Clerk's own accept URL
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    tokenUnique: uniqueIndex("key_invites_token_unique").on(t.token),
    inviterIdx: index("key_invites_inviter_idx").on(t.inviterId),
    waitlistIdx: index("key_invites_waitlist_idx").on(t.waitlistId),
  }),
);

export const keyWaitlist = pgTable(
  "key_waitlist",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name"),
    email: text("email").notNull(),
    tiktokHandle: text("tiktok_handle"),
    igHandle: text("ig_handle"),
    why: text("why"),
    status: text("status").notNull().default("new"), // new | invited | declined | trial
    // The filter (Dec 8 2026): "grow together" ticked, the three proofs, and how many were given (null = applied before the proofs).
    agreedAt: timestamp("agreed_at", { withTimezone: true }),
    /** Their best fragrance post (required since Dec 26 2026; null = applied before). */
    fragrancePostUrl: text("fragrance_post_url"),
    proofSaleUrl: text("proof_sale_url"),
    proofSaleShot: text("proof_sale_shot"),
    proofLastSale: text("proof_last_sale"),
    proofStatsShot: text("proof_stats_shot"),
    proofCount: integer("proof_count"),
    // All three skipped: the trial and its one-time 50% code (made once per application, never again).
    trialAt: timestamp("trial_at", { withTimezone: true }),
    trialCode: text("trial_code"),
    trialDiscountId: text("trial_discount_id"),
    trialCodeEndsAt: timestamp("trial_code_ends_at", { withTimezone: true }),
    trialCodeNote: text("trial_code_note"),
    inviteId: uuid("invite_id").references(() => keyInvites.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ emailUnique: uniqueIndex("key_waitlist_email_unique").on(t.email) }),
);

/**
 * Codes + links. One row per code ever issued: the member's main link (/jules,
 * JULES) and one per post (/jules/3, JULES3). Per-post codes expire 30 days
 * after creation. Disabling stops credit from `disabled_at`; rotating disables
 * the old row and issues a new one (`rotated_from_id`) on the same slug, so a
 * slug can have several rows but only one that is not disabled.
 */
export const keyLinks = pgTable(
  "key_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => keyMembers.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    code: text("code").notNull(),
    postNumber: integer("post_number"),
    shopifyDiscountId: text("shopify_discount_id"),
    // Carried-over code: one the creator already used before The Key (it already exists in Shopify).
    // null = a code The Key made. The Key never creates, changes or switches off a carried-over code in Shopify.
    carriedFrom: text("carried_from"), // simple_affiliate | existing
    carriedDiscountId: text("carried_discount_id"), // the Shopify discount it lives in, if the admin entered it (reference only)
    carriedPercentBps: integer("carried_percent_bps"), // what it gives shoppers, if known (2500 = 25% off)
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    disabledReason: text("disabled_reason"), // disabled | rotated
    rotatedFromId: uuid("rotated_from_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    codeUnique: uniqueIndex("key_links_code_unique").on(t.code),
    slugIdx: index("key_links_slug_idx").on(t.slug),
    memberIdx: index("key_links_member_idx").on(t.memberId),
  }),
);

/**
 * Pre-built accounts ("Add a creator" in the Back Room). One row per waitlist
 * entry the admin added by hand: the code they already use, their link word,
 * their own rates, and whether they are moving over from Simple Affiliate
 * (with who confirmed they were switched off there, and when). `member_id` is
 * filled in when they sign up.
 */
export const keyPrebuilds = pgTable(
  "key_prebuilds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    waitlistId: uuid("waitlist_id")
      .notNull()
      .references(() => keyWaitlist.id, { onDelete: "cascade" }),
    memberId: uuid("member_id").references(() => keyMembers.id, { onDelete: "set null" }),
    presetCode: text("preset_code"), // the code they already use, uppercase (null = a new code is made at sign-up)
    presetWord: text("preset_word"), // their link word, lowercase letters (null = picked at sign-up)
    shopifyDiscountId: text("shopify_discount_id"), // the Shopify discount the code lives in, if entered
    discountNote: text("discount_note"), // what the code gives shoppers, in the admin's words
    discountPercentBps: integer("discount_percent_bps"), // the same as a number, when the note is a plain percent
    commissionRateBps: integer("commission_rate_bps"), // their own link/code rate (copied to the member at sign-up)
    ultaReceiptRateBps: integer("ulta_receipt_rate_bps"), // their own Ulta receipt rate (copied to the member at sign-up)
    movedFrom: text("moved_from"), // simple_affiliate | null
    movedConfirmedBy: text("moved_confirmed_by"), // who ticked "Done in Simple Affiliate"
    movedConfirmedAt: timestamp("moved_confirmed_at", { withTimezone: true }),
    claimNote: text("claim_note"), // set only if the code or word could not be given at sign-up, in plain words
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    waitlistUnique: uniqueIndex("key_prebuilds_waitlist_unique").on(t.waitlistId),
    memberIdx: index("key_prebuilds_member_idx").on(t.memberId),
  }),
);

export const keyDrops = pgTable("key_drops", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: integer("number"),
  name: text("name").notNull(),
  product: text("product").notNull(),
  ultaOnly: boolean("ulta_only").notNull().default(false),
  brief: text("brief"),
  hooks: jsonb("hooks").notNull().default([]), // string[] (up to 3)
  budgetCapCents: integer("budget_cap_cents"),
  keysToRelease: integer("keys_to_release"),
  releaseNear: text("release_near"),
  openTo: text("open_to"),
  closesAt: timestamp("closes_at", { withTimezone: true }),
  status: text("status").notNull().default("open"), // draft | open | closed
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const keyPosts = pgTable(
  "key_posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => keyMembers.id, { onDelete: "cascade" }),
    linkId: uuid("link_id").references(() => keyLinks.id, { onDelete: "set null" }),
    dropId: uuid("drop_id").references(() => keyDrops.id, { onDelete: "set null" }),
    postNumber: integer("post_number").notNull(),
    tiktokUrl: text("tiktok_url"),
    igUrl: text("ig_url"),
    tiktokLocked: boolean("tiktok_locked").notNull().default(false),
    igLocked: boolean("ig_locked").notNull().default(false),
    adFlag: boolean("ad_flag"), // #ad disclosure seen (null = not checked yet)
    adCheck: jsonb("ad_check"), // { tiktok?: { caption, tags, source, checkedAt }, instagram?: {...} }
    status: text("status").notNull().default("draft"), // draft | submitted | approved | rejected
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    memberPostUnique: uniqueIndex("key_posts_member_post_unique").on(t.memberId, t.postNumber),
    statusIdx: index("key_posts_status_idx").on(t.status),
  }),
);

export const keyPayoutBatches = pgTable("key_payout_batches", {
  id: uuid("id").primaryKey().defaultRandom(),
  status: text("status").notNull().default("approved"), // approved | sent | partial | manual | failed
  totalCashCents: integer("total_cash_cents").notNull().default(0),
  totalCreditCents: integer("total_credit_cents").notNull().default(0),
  itemCount: integer("item_count").notNull().default(0),
  live: boolean("live").notNull().default(false), // true only when KEY_PAYOUTS_LIVE=true at approval
  senderBatchId: text("sender_batch_id"), // idempotency key sent to PayPal
  providerBatchId: text("provider_batch_id"),
  approvedBy: text("approved_by"),
  approvedAt: timestamp("approved_at", { withTimezone: true }).notNull().defaultNow(),
  providerResult: jsonb("provider_result"),
});

export const keyPayouts = pgTable(
  "key_payouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id").references(() => keyPayoutBatches.id, { onDelete: "set null" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => keyMembers.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // earnings | quarterly_bonus | invite_bonus (flat store credit to the inviter)
    period: text("period"), // batch id for earnings, 2026-Q4 for quarterly_bonus, the invited creator's id for invite_bonus
    method: text("method").notNull(),
    handle: text("handle"),
    cashCents: integer("cash_cents").notNull(),
    creditCents: integer("credit_cents").notNull().default(0), // store-credit value incl. bonus
    // pending (bonus waiting for a batch) | approved | ready (pay by hand) | sent | failed
    status: text("status").notNull().default("pending"),
    payableOn: timestamp("payable_on", { withTimezone: true }), // quarterly bonus: quarter end + 3 days
    providerRef: text("provider_ref"),
    message: text("message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    memberIdx: index("key_payouts_member_idx").on(t.memberId),
    batchIdx: index("key_payouts_batch_idx").on(t.batchId),
    kindPeriodUnique: uniqueIndex("key_payouts_pool_unique").on(t.memberId, t.kind, t.period),
  }),
);

/**
 * End cap photo refunds (Dec 30 2026): customers, NOT Key members, refunded by PayPal or Venmo.
 * Separate from creator payouts on purpose: own batches, own rows, nothing here points at a member.
 */
export const keyRefundBatches = pgTable(
  "key_refund_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    status: text("status").notNull().default("sending"), // sending | sent | check (outcome unknown) | failed (PayPal refused it) | released (put back in Ready)
    totalCents: integer("total_cents").notNull(),
    itemCount: integer("item_count").notNull(),
    senderBatchId: text("sender_batch_id").notNull(), // idempotency key sent to PayPal: lbh-refund-<id>
    providerBatchId: text("provider_batch_id"),
    providerStatus: text("provider_status"),
    items: jsonb("items").notNull(), // what was confirmed: id, amount, method, handle
    providerResult: jsonb("provider_result"),
    message: text("message"),
    approvedBy: text("approved_by").notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    senderUnique: uniqueIndex("key_refund_batches_sender_unique").on(t.senderBatchId),
    statusCheck: check("key_refund_batches_status_check", sql`${t.status} in ('sending', 'sent', 'check', 'failed', 'released')`),
  }),
);

export const keyRefunds = pgTable(
  "key_refunds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    amountCents: integer("amount_cents").notNull(), // as typed in; no tax math anywhere
    items: text("items"),
    store: text("store"),
    receivedOn: date("received_on"), // YYYY-MM-DD
    externalId: text("external_id"), // the email thread: unique, so the same refund can't be added twice
    photoApprovedOn: date("photo_approved_on"),
    method: text("method"), // paypal | venmo | null
    handle: text("handle"),
    // waiting | ready | sending | check (ask PayPal; can't be paid again) | sent | unclaimed | returned | failed | paid_by_hand
    status: text("status").notNull().default("waiting"),
    batchId: uuid("batch_id").references(() => keyRefundBatches.id),
    providerRef: text("provider_ref"),
    message: text("message"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    approvedBy: text("approved_by"), // who pressed pay (or paid by hand)
    addedBy: text("added_by"),
    archivedAt: timestamp("archived_at", { withTimezone: true }), // "removed": hidden, never deleted
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    externalUnique: uniqueIndex("key_refunds_external_id_unique").on(t.externalId),
    statusIdx: index("key_refunds_status_idx").on(t.status),
    batchIdx: index("key_refunds_batch_idx").on(t.batchId),
    amountCheck: check("key_refunds_amount_check", sql`${t.amountCents} > 0`),
    methodCheck: check("key_refunds_method_check", sql`${t.method} is null or ${t.method} in ('paypal', 'venmo')`),
    statusCheck: check("key_refunds_status_check", sql`${t.status} in ('waiting', 'ready', 'sending', 'check', 'sent', 'unclaimed', 'returned', 'failed', 'paid_by_hand')`),
    inFlightHasBatch: check("key_refunds_in_flight_has_batch", sql`${t.status} not in ('sending', 'check', 'sent', 'unclaimed') or ${t.batchId} is not null`),
  }),
);

export const keyReceipts = pgTable(
  "key_receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => keyMembers.id, { onDelete: "cascade" }),
    postId: uuid("post_id").references(() => keyPosts.id, { onDelete: "set null" }),
    imageUrl: text("image_url").notNull(),
    receiptNumber: text("receipt_number"),
    storeNumber: text("store_number"),
    purchaseDate: text("purchase_date"), // YYYY-MM-DD
    totalCents: integer("total_cents"),
    bottles: integer("bottles").notNull().default(1),
    dedupeKey: text("dedupe_key"),
    miniPick: text("mini_pick"),
    miniStatus: text("mini_status").notNull().default("none"), // none | to_ship | invited (claim link made) | shipped
    /** The $0 Shopify draft order for the shopper's mini (one per receipt), its name (#D12) and checkout link. */
    miniDraftOrderId: text("mini_draft_order_id"),
    miniDraftOrderName: text("mini_draft_order_name"),
    miniInvoiceUrl: text("mini_invoice_url"),
    /** When the "claim your free mini" email went out (null = not sent). */
    miniEmailedAt: timestamp("mini_emailed_at", { withTimezone: true }),
    /** The last thing that went wrong (or the mock note) making the claim link or sending its email. */
    miniNote: text("mini_note"),
    shopperEmail: text("shopper_email").notNull(),
    personKey: text("person_key"), // normalized email — one mini per person
    addressKey: text("address_key"), // normalized street + zip — one mini per address
    shipTo: jsonb("ship_to"),
    ocr: jsonb("ocr"),
    reviewReasons: jsonb("review_reasons").notNull().default([]),
    status: text("status").notNull().default("pending"), // pending | approved | rejected | duplicate
    autoApproved: boolean("auto_approved").notNull().default(false),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    // Partial semantics enforced in code: only non-duplicate rows carry dedupe_key.
    dedupeUnique: uniqueIndex("key_receipts_dedupe_unique").on(t.dedupeKey),
    statusIdx: index("key_receipts_status_idx").on(t.status),
    memberIdx: index("key_receipts_member_idx").on(t.memberId),
    personIdx: index("key_receipts_person_idx").on(t.personKey),
    addressIdx: index("key_receipts_address_idx").on(t.addressKey),
    miniDraftUnique: uniqueIndex("key_receipts_mini_draft_unique").on(t.miniDraftOrderId),
  }),
);

export const keyAttributedOrders = pgTable(
  "key_attributed_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: text("source").notNull(), // shopify | ulta_receipt | adjustment | instore_video (the $200 bonus: no net, no bottles) | ad_rights (the price of a video: no net, no bottles)
    externalId: text("external_id").notNull(), // shopify order id | receipt id | order:refund:<id> | in-store video id (in-store bonus; older rows: member id)
    shopifyOrderId: text("shopify_order_id"),
    memberId: uuid("member_id")
      .notNull()
      .references(() => keyMembers.id, { onDelete: "cascade" }),
    postId: uuid("post_id").references(() => keyPosts.id, { onDelete: "set null" }),
    linkId: uuid("link_id").references(() => keyLinks.id, { onDelete: "set null" }),
    receiptId: uuid("receipt_id").references(() => keyReceipts.id, { onDelete: "set null" }),
    matchedBy: text("matched_by"), // link | code | receipt | refund
    code: text("code"),
    // credited = counts everywhere · held = waiting for admin review (counts nowhere) · rejected = no credit
    status: text("status").notNull().default("credited"),
    holdReasons: jsonb("hold_reasons").notNull().default([]), // HoldReason[] from leak.ts
    referrer: text("referrer"),
    landingSite: text("landing_site"),
    orderName: text("order_name"),
    // BuyerFlag[] from invite-bonus.ts: did the buyer look like the credited creator or their inviter? Flags only; null = never compared.
    buyerFlags: jsonb("buyer_flags"),
    // Shopify orders: was the buyer a brand-new Laurel Bath House customer (their first order)? Only the yes/no is kept.
    // null = not known (Ulta receipts, rows from before Dec 8 2026, Shopify not asked yet). Read by the invite bonus (invite-bonus.ts).
    newCustomer: boolean("new_customer"),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    netCents: integer("net_cents").notNull(),
    bottles: integer("bottles").notNull(),
    commissionCents: integer("commission_cents").notNull(),
    payoutId: uuid("payout_id").references(() => keyPayouts.id, { onDelete: "set null" }),
    orderedAt: timestamp("ordered_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    sourceExternalUnique: uniqueIndex("key_attributed_orders_source_external_unique").on(t.source, t.externalId),
    memberIdx: index("key_attributed_orders_member_idx").on(t.memberId),
    orderedIdx: index("key_attributed_orders_ordered_idx").on(t.orderedAt),
    shopifyOrderIdx: index("key_attributed_orders_shopify_order_idx").on(t.shopifyOrderId),
    statusIdx: index("key_attributed_orders_status_idx").on(t.status),
    codeIdx: index("key_attributed_orders_code_idx").on(t.code),
  }),
);

/** LBH Funded Quarterly Bonus ("the pot"): one row per calendar quarter, created on a top-up or at approval. The pot itself is computed from the sales ledger; the top sellers (config: topN) split it. */
export const keyBonusPools = pgTable(
  "key_bonus_pools",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    period: text("period").notNull(), // 2026-Q4
    amountCents: integer("amount_cents"), // admin TOP-UP added on top of the slice of army sales; null = 0 (was the whole admin-set pool before Dec 2026)
    armyNetCents: integer("army_net_cents").notNull().default(0), // snapshot at approval (admin-only)
    status: text("status").notNull().default("open"), // open | approved
    allocations: jsonb("allocations").notNull().default([]), // BonusAllocation[] frozen at approval
    paysOn: timestamp("pays_on", { withTimezone: true }),
    setBy: text("set_by"),
    setAt: timestamp("set_at", { withTimezone: true }),
    approvedBy: text("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ periodUnique: uniqueIndex("key_bonus_pools_period_unique").on(t.period) }),
);

/**
 * The ship list: things Laurel Bath House sends a member, one row per request.
 *   kind 'scent'   → the scent they picked at onboarding (or later from My Card): `scent` says which.
 *   kind 'vip_box' → the VIP Ulta box (LBH TRAVELER GIFT BOX), claimed once they have sold enough bottles.
 * One of each per member (unique on member + kind). Rows from before Dec 2026 had no kind: they were
 * gift box requests and read as 'vip_box' (the column default), so nobody loses a box they asked for.
 */
export const keyGiftBoxRequests = pgTable(
  "key_gift_box_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => keyMembers.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("vip_box"), // scent | vip_box
    scent: text("scent"), // kind 'scent': the scent's name when they picked it
    scentVariantId: text("scent_variant_id"), // kind 'scent': the Shopify variant on file for that scent when they picked it (optional)
    status: text("status").notNull().default("requested"), // requested | sent | cancelled
    shipTo: jsonb("ship_to").notNull(),
    requestedFrom: text("requested_from").notNull().default("onboarding"), // onboarding | card | path
    shopifyDraftOrderId: text("shopify_draft_order_id"),
    shopifyDraftOrderName: text("shopify_draft_order_name"),
    note: text("note"),
    sentBy: text("sent_by"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    memberKindUnique: uniqueIndex("key_gift_box_requests_member_kind_unique").on(t.memberId, t.kind),
    statusIdx: index("key_gift_box_requests_status_idx").on(t.status),
  }),
);

/**
 * This month's scents: the (up to four) scents the "Pick your scent" screen offers, set by David in
 * the Back Room. One row per slot. While the table is empty the app shows the starting list in
 * config.ts (path.monthScents).
 */
export const keyMonthScents = pgTable("key_month_scents", {
  slot: integer("slot").primaryKey(), // 1..4, the order on the screen
  name: text("name").notNull(),
  image: text("image"), // a file under /public (e.g. /key/scents/cannoli.webp) or an https address
  shopifyVariantId: text("shopify_variant_id"), // optional: used for the draft order when Shopify is live
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * In-store video bonus: a creator marks a post "Filmed inside Ulta" and picks
 * the store from the door list; David approves or declines it by hand. Approving writes ONE
 * bonus row to key_attributed_orders (source instore_video). The partial
 * unique index allows one waiting-or-approved request per creator, so a
 * double tap cannot create two; declined requests stay as history.
 */
export const keyInstoreVideos = pgTable(
  "key_instore_videos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => keyMembers.id, { onDelete: "cascade" }),
    postId: uuid("post_id").references(() => keyPosts.id, { onDelete: "set null" }),
    storeNum: text("store_num").notNull(), // Ulta store number, from the door list in src/lib/key/ulta-doors.ts
    store: text("store").notNull(), // "Ulta #33 · Scottsdale, AZ" as it read when the request was sent
    status: text("status").notNull().default("requested"), // requested | approved | declined
    bonusCents: integer("bonus_cents").notNull(), // the amount on offer when it was sent in
    // Endcap week (Dec 28 2026, migration 0025):
    videoPath: text("video_path"), // the uploaded file in the PRIVATE blob store (key-instore/<member id>/…), played back at /key/video/<path>
    adTerms: text("ad_terms"), // the exact ad terms the creator agreed to (week requests only)
    adTermsVersion: text("ad_terms_version"),
    adTermsAcceptedAt: timestamp("ad_terms_accepted_at", { withTimezone: true }),
    adLink: text("ad_link"), // the creator's own link when they sent it in: ads built from this video point here, so sales credit them
    payDaysAfterApproval: integer("pay_days_after_approval"), // week: paid this many days after approval; null = the normal timing
    // Up to 5 per creator (Dec 28 2026, migration 0026): the spot (1..maxPerCreator) this live video takes; null = from before, counts as 1.
    slot: integer("slot"),
    declineReason: text("decline_reason"),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    // One live (waiting or approved) video per creator per spot, so a creator can't go past the limit.
    liveSlotPerMember: uniqueIndex("key_instore_videos_live_slot_per_member")
      .on(t.memberId, sql`(coalesce(${t.slot}, 1))`)
      .where(sql`${t.status} in ('requested', 'approved')`),
    // The same uploaded file can't be sent in twice while live.
    liveFilePerMember: uniqueIndex("key_instore_videos_live_file_per_member")
      .on(t.memberId, t.videoPath)
      .where(sql`${t.status} in ('requested', 'approved') and ${t.videoPath} is not null`),
    statusIdx: index("key_instore_videos_status_idx").on(t.status),
  }),
);

/**
 * Ad rights: David offers a set price for one post's video; the creator
 * accepts and sends the file; confirming it writes ONE row to
 * key_attributed_orders (source ad_rights, external id = this id). `terms` is
 * the exact text the creator agreed to. One open offer per post.
 */
export const keyAdRights = pgTable(
  "key_ad_rights",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => keyMembers.id, { onDelete: "cascade" }),
    postId: uuid("post_id")
      .notNull()
      .references(() => keyPosts.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("offered"), // offered | accepted | bought | declined | withdrawn
    priceCents: integer("price_cents").notNull(),
    months: integer("months").notNull(),
    terms: text("terms").notNull(),
    offeredBy: text("offered_by").notNull(),
    fileUrl: text("file_url"),
    fileNote: text("file_note"), // why a new file is needed
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }), // declined or withdrawn
    confirmedBy: text("confirmed_by"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    oneOpenPerPost: uniqueIndex("key_ad_rights_one_open_per_post")
      .on(t.postId)
      .where(sql`${t.status} in ('offered', 'accepted')`),
    memberIdx: index("key_ad_rights_member_idx").on(t.memberId),
    statusIdx: index("key_ad_rights_status_idx").on(t.status),
  }),
);

/**
 * Limited-time invite bonus: one row when an invited creator's first Bottle
 * Sold qualifies. David approves or declines it by hand; approving creates
 * one store-credit payout row for the inviter (kind invite_bonus). The
 * partial unique index allows one pending / approved / declined row per
 * invited creator, so retries cannot create two. `void` (the sale was
 * refunded before approval) does not block the next sale that counts.
 */
export const keyInviteBonuses = pgTable(
  "key_invite_bonuses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    inviterId: uuid("inviter_id")
      .notNull()
      .references(() => keyMembers.id, { onDelete: "cascade" }),
    invitedId: uuid("invited_id")
      .notNull()
      .references(() => keyMembers.id, { onDelete: "cascade" }),
    saleId: uuid("sale_id").references(() => keyAttributedOrders.id, { onDelete: "set null" }), // the qualifying sale
    bonusCents: integer("bonus_cents").notNull(), // the amount on offer when it was earned
    status: text("status").notNull().default("pending"), // pending | approved | declined | void
    note: text("note"), // why it was declined, or why it was voided
    payoutId: uuid("payout_id").references(() => keyPayouts.id, { onDelete: "set null" }), // set on approval
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    onePerInvited: uniqueIndex("key_invite_bonuses_one_per_invited")
      .on(t.invitedId)
      .where(sql`${t.status} in ('pending', 'approved', 'declined')`),
    statusIdx: index("key_invite_bonuses_status_idx").on(t.status),
    inviterIdx: index("key_invite_bonuses_inviter_idx").on(t.inviterId),
  }),
);

/**
 * Audience check (Dec 26 2026): one rating per creator handle from the daily Claude screening for
 * comment pods, posted to /api/key/audience-checks. Keyed by platform + normalized handle (lowercase,
 * no @; see normalizeHandle in src/lib/key/audience.ts), not by applicant, so outreach prospects can be
 * rated too. The Waitlist looks it up by the applicant's TikTok handle.
 */
export const keyAudienceChecks = pgTable(
  "key_audience_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    platform: text("platform").notNull().default("tiktok"),
    handle: text("handle").notNull(),
    rating: text("rating").notNull(), // green (Real) | yellow (Mixed) | red (Likely pod) | unknown (Couldn't check)
    reason: text("reason").notNull(), // short, e.g. "6 of 10 commenters UGC"
    details: jsonb("details"), // free-form: videosChecked, commentersSampled, ugcCommenterShare, repeatCommenters, notes
    source: text("source"), // outreach | applicant
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    platformHandleUnique: uniqueIndex("key_audience_checks_platform_handle_unique").on(t.platform, t.handle),
  }),
);

/* ------------------------------------------------------------ THE LOUNGE */

/** A feed post. member_id null = Laurel Bath House (kind lbh) or the system (kind system). */
export const keyLoungePosts = pgTable(
  "key_lounge_posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    memberId: uuid("member_id").references(() => keyMembers.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("member"), // member | lbh | system
    systemType: text("system_type"), // milestone | rank_change | drop | bonus
    systemKey: text("system_key"), // idempotency for system posts
    topic: text("topic"), // Hooks | Ulta wins | Shoutouts
    body: text("body").notNull().default(""),
    imageUrl: text("image_url"),
    dropId: uuid("drop_id").references(() => keyDrops.id, { onDelete: "set null" }),
    meta: jsonb("meta").notNull().default({}), // { rank, memberId, handle, bottles, label }
    pinned: boolean("pinned").notNull().default(false),
    isAlert: boolean("is_alert").notNull().default(false),
    status: text("status").notNull().default("visible"), // visible | flagged | hidden | removed | scheduled
    flagReason: text("flag_reason"),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdBy: text("created_by"), // admin email for lbh posts
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    systemKeyUnique: uniqueIndex("key_lounge_posts_system_key_unique").on(t.systemKey),
    feedIdx: index("key_lounge_posts_feed_idx").on(t.status, t.publishedAt),
    scheduledIdx: index("key_lounge_posts_scheduled_idx").on(t.scheduledFor),
  }),
);

/** One level of replies. member_id null = reply as Laurel Bath House. */
export const keyLoungeReplies = pgTable(
  "key_lounge_replies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => keyLoungePosts.id, { onDelete: "cascade" }),
    memberId: uuid("member_id").references(() => keyMembers.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    status: text("status").notNull().default("visible"), // visible | flagged | removed
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ postIdx: index("key_lounge_replies_post_idx").on(t.postId) }),
);

/** The key reaction: one per member per post. */
export const keyLoungeReactions = pgTable(
  "key_lounge_reactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => keyLoungePosts.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => keyMembers.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ onePerMember: uniqueIndex("key_lounge_reactions_post_member_unique").on(t.postId, t.memberId) }),
);

/** Reports. reporter_id null = flagged automatically by the watch list. */
export const keyLoungeFlags = pgTable(
  "key_lounge_flags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => keyLoungePosts.id, { onDelete: "cascade" }),
    replyId: uuid("reply_id").references(() => keyLoungeReplies.id, { onDelete: "cascade" }),
    reporterId: uuid("reporter_id").references(() => keyMembers.id, { onDelete: "set null" }),
    reason: text("reason"),
    status: text("status").notNull().default("open"), // open | approved | removed
    resolvedBy: text("resolved_by"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    postIdx: index("key_lounge_flags_post_idx").on(t.postId),
    statusIdx: index("key_lounge_flags_status_idx").on(t.status),
    onePerReporter: uniqueIndex("key_lounge_flags_post_reporter_unique").on(t.postId, t.reporterId),
  }),
);

export const keyMembersRelations = relations(keyMembers, ({ one, many }) => ({
  creator: one(creators, { fields: [keyMembers.creatorId], references: [creators.id] }),
  links: many(keyLinks),
  posts: many(keyPosts),
}));
export const keyLinksRelations = relations(keyLinks, ({ one }) => ({
  member: one(keyMembers, { fields: [keyLinks.memberId], references: [keyMembers.id] }),
}));
export const keyPostsRelations = relations(keyPosts, ({ one }) => ({
  member: one(keyMembers, { fields: [keyPosts.memberId], references: [keyMembers.id] }),
  link: one(keyLinks, { fields: [keyPosts.linkId], references: [keyLinks.id] }),
  drop: one(keyDrops, { fields: [keyPosts.dropId], references: [keyDrops.id] }),
}));
