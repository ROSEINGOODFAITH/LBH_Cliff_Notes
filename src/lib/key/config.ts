/**
 * THE KEY — every program number lives here.
 *
 * ALL VALUES ARE PLACEHOLDERS until David signs off. Change a number here and
 * every screen, calculator and ledger picks it up. Money is integer cents;
 * rates are fractions (0.15 = 15%).
 */
export const KEY_CONFIG = {
  /** Display names (terminology is fixed by the design). */
  terms: {
    metric: "Bottles Sold",
    bigWinPool: "The Big Win Pool",
    armyPool: "Army Bonus Pool",
  },

  /** Commission: share of every sale's net value (subtotal after discounts, before tax + shipping). */
  commissionRate: 0.15, // PLACEHOLDER

  /** Ulta receipts pay 1× cash but count this many Bottles Sold per bottle (leaderboard + both pools). */
  ultaBottleMultiplier: 2, // PLACEHOLDER

  /** Shopper discount applied by every creator code. */
  shopperDiscountRate: 0.1, // PLACEHOLDER

  /** Days a sale stays "pending" (being checked) before it is payable. */
  pendingHoldDays: 3, // PLACEHOLDER

  armyPool: {
    /** Share of army-driven net sales that funds the quarterly pool. */
    rate: 0.05, // PLACEHOLDER
    /** Days after quarter end that the pool pays (admin approval still required). */
    payDaysAfterQuarterEnd: 15, // PLACEHOLDER
  },

  bigWinPool: {
    /** Army lifetime Bottles Sold ladder. Below the first rung the pool is locked. Never pays automatically. */
    ladder: [
      { bottles: 15_000, pct: 0.01 },
      { bottles: 40_000, pct: 0.02 },
      { bottles: 75_000, pct: 0.03 },
      { bottles: 125_000, pct: 0.04 },
      { bottles: 200_000, pct: 0.05 },
    ], // PLACEHOLDER
    hardCapPct: 0.05, // PLACEHOLDER
  },

  invites: {
    keysPerMember: 3, // PLACEHOLDER
    tokenBytes: 24,
    expiryDays: 7, // PLACEHOLDER
    /** Inviter earns this share of the invitee's commission (LBH pays it on top; one level only). */
    kickerRate: 0.1, // PLACEHOLDER
    kickerWindowDays: 90, // PLACEHOLDER
    kickerCapCents: 25_000, // $250 per invite — PLACEHOLDER
    /** Lifetime Bottles Sold milestones that grant fresh Keys. */
    freshKeyMilestones: [{ bottles: 40, keys: 3 }], // PLACEHOLDER
  },

  payouts: {
    methods: ["paypal", "venmo", "store_credit"] as const,
    /** Store credit is worth this much more than cash. */
    storeCreditBonus: 0.25, // PLACEHOLDER
    /** Members below this balance roll over to the next batch. */
    minPayoutCents: 100, // PLACEHOLDER
  },

  receipts: {
    /** Receipts at or under this total auto-approve (if not a duplicate). 0 disables auto-approve. */
    autoApproveMaxCents: 6_000, // PLACEHOLDER
    maxUploadBytes: 8 * 1024 * 1024,
    /** Minis a shopper can pick as the thank-you gift. */
    minis: ["Contact Sports", "E-Mochi", "Not Vanilla", "Rocket Man"], // PLACEHOLDER
    /** Fallback net value per bottle when a receipt total is unknown. */
    fallbackBottleNetCents: 3_800, // PLACEHOLDER
  },

  /** Scents offered at onboarding (the creator's own bottle). */
  scents: ["Contact Sports", "E-Mochi", "Not Vanilla", "Rocket Man"], // PLACEHOLDER

  /** Public storefront that resolves /[word] and /[word]/[n]. */
  storefrontHost: "laurelbathhouse.com",

  /** External community link ("The Lounge"). Override with KEY_LOUNGE_URL. */
  loungeUrl: process.env.KEY_LOUNGE_URL || "https://discord.com/", // PLACEHOLDER

  /** Shopify note/cart attribute keys the storefront writes when a vanity link is visited. */
  attributionAttributeKeys: ["lbh_key", "lbh_ref", "key_ref"],

  /** Line items that never count as a bottle (by SKU prefix or product title keyword). */
  nonBottleSkuPrefixes: ["GIFT", "SAMPLE", "SHIP"], // PLACEHOLDER
} as const;

export type PayoutMethod = (typeof KEY_CONFIG.payouts.methods)[number];
