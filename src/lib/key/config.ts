/**
 * THE KEY — every program number lives here.
 *
 * ALL VALUES ARE PLACEHOLDERS until David signs off. Change a number here and
 * every screen, calculator and ledger picks it up. Money is integer cents;
 * rates are fractions (0.15 = 15%).
 *
 * The program has two parts:
 *   PART 1 · THE CREATOR ARMY  — commission on every attributed sale, plus the
 *            company-funded quarterly bonus split by the top sellers.
 *   PART 2 · THE BIG WIN       — if Laurel Bath House is sold, the army shares
 *            in that sale. Display + ledger only; nothing here ever pays.
 *
 * CREATOR-FACING RULE: percentages/formulas appear only on /key/details, the
 * "10% off" line on the code screen, and store credit "+25%" on My Card.
 * The pot is the exception (David's decision, Dec 2026): its rate
 * (quarterlyBonus.potRateOfArmySales) IS shown wherever the pot is explained,
 * always as something Laurel Bath House adds on top of what creators earn.
 * Screens read it through potRateLabel() in bonus.ts, never a typed "5%".
 * Also by David's request: the Submit tracker shows "You earn 15%" / "You
 * earn 25%". The path screens that replaced the gift box step of onboarding
 * ("Pick your scent", "Your path", the Home strip, My Card) show counts and
 * dollars only: "2 of 3" and the in-store video bonus, never a percentage.
 */
export const KEY_CONFIG = {
  /**
   * The business time zone. Every date and time shown to a person, and every
   * date typed into the Back Room, is in this zone (see time.ts). So are the
   * quarters: a quarter ends at midnight in this zone (David's decision, Dec
   * 2026; see bonus.ts). The other money cut-offs (monthly totals, the mini
   * budget month, the spike window days) are still computed in UTC.
   */
  timeZone: "America/Los_Angeles",

  /** Display names (terminology is fixed by the design). */
  terms: {
    metric: "Bottles Sold",
    quarterlyBonus: "LBH Funded Quarterly Bonus",
    bigWin: "The Big Win",
  },

  /**
   * Where every "Terms apply." in a creator email links (on the app's own address). It must open
   * for a signed-out person: /key/details ("The details", the fine print) is a public route
   * (src/middleware.ts).
   */
  termsPath: "/key/details",

  /* ------------------------------------------------ PART 1 · CREATOR ARMY */

  /** Creator earns this share of every attributed sale's net value (subtotal after discounts, before tax + shipping). */
  commissionRate: 0.15, // PLACEHOLDER

  /**
   * DAVID'S DECISION (Dec 2026): an approved Ulta receipt pays the creator this
   * share of the receipt amount. Link and code sales stay at commissionRate.
   * Applied at the moment a receipt is approved; receipts approved before the
   * change keep what they earned. A receipt bottle is still one Bottle Sold.
   */
  ultaReceiptCommissionRate: 0.25,

  /**
   * DAVID'S DECISION (Dec 2026): a member can have their own rate, set in the
   * Back Room (Members & Keys, or "Add a creator"). It replaces commissionRate
   * and/or ultaReceiptCommissionRate for that member's NEW sales only; a sale
   * keeps the rate it was credited at. A member's rate can never go above
   * maxRate. It is shown to that member and the team, never to other creators.
   * The pot and everything else are unaffected (see rates.ts).
   */
  memberRates: { maxRate: 0.5 },

  /** The creator's audience gets this much off with their link/code. */
  shopperDiscountRate: 0.1, // PLACEHOLDER

  /** Days a sale stays "pending" (being checked) before it is payable. */
  pendingHoldDays: 3, // PLACEHOLDER

  /**
   * LBH Funded Quarterly Bonus ("the pot"): brand funded. Every sale the army
   * makes adds a slice to that calendar quarter's pot (it is no longer an
   * amount typed in each quarter). The pot is split among the top sellers of
   * the quarter, proportional to their Bottles Sold within that top group.
   */
  quarterlyBonus: {
    /**
     * DAVID'S DECISION (Dec 6 2026): the pot is this share of the army's sales
     * in the quarter, on the same base commission is paid on (credited sales,
     * net of refunds). Creators DO see this rate (David's decision, Dec 2026, reversing
     * the earlier dollars-only rule), so it is undeniable that Laurel Bath House funds the
     * pot with a slice of every sale, on top of the creator's own commission.
     */
    potRateOfArmySales: 0.05,
    /** DAVID'S DECISION (Dec 6 2026): a member needs at least this many Bottles Sold in the quarter to share in the pot. */
    minBottlesToShare: 1,
    /** DAVID'S DECISION (Dec 2026): the top 5 sellers split the pot (was 10). */
    topN: 5,
    /** Pays this many days after the quarter ends (Dec 31 → Jan 3). Admin approval still required. */
    payDaysAfterQuarterEnd: 3, // PLACEHOLDER
    /** The Lounge post naming who split the pot goes out at this hour (Pacific, 24h clock) on the pay day. */
    resultsPostHour: 9, // PLACEHOLDER
    /** Display only: the pot drawing looks fuller each time the pot passes one of these amounts (cents). */
    potFillStepsCents: [1, 25_000, 100_000, 500_000], // PLACEHOLDER
  },

  payouts: {
    methods: ["paypal", "venmo", "store_credit"] as const,
    /** Store credit is worth this much more than cash. */
    storeCreditBonus: 0.25, // PLACEHOLDER
    /** Members below this balance roll over to the next batch. */
    minPayoutCents: 100, // PLACEHOLDER
    currency: "USD",
    /** W-9 reminder threshold on My Card (yearly paid cash). */
    taxFormThresholdCents: 60_000, // PLACEHOLDER
  },

  /* --------------------------------------------------- PART 2 · BIG WIN */

  /**
   * The Big Win: if Laurel Bath House is sold in whole or in part, the army
   * gets a share of that sale, split by each member's share of army lifetime
   * Bottles Sold. DISPLAY + LEDGER ONLY — nothing ever pays automatically.
   * The ladder is ADMIN-ONLY (creators never see percentages).
   */
  bigWin: {
    /** Unlocks once the army has sold this many bottles (lifetime). */
    unlockBottles: 15_000, // PLACEHOLDER
    /** Army share of a sale grows with army lifetime Bottles Sold. Admin ledger only. */
    ladder: [
      { bottles: 15_000, pct: 0.01 },
      { bottles: 40_000, pct: 0.02 },
      { bottles: 75_000, pct: 0.03 },
      { bottles: 125_000, pct: 0.04 },
      { bottles: 200_000, pct: 0.05 },
    ], // PLACEHOLDER
    /** The army's share can never exceed this share of the sale. */
    hardCapPct: 0.05, // PLACEHOLDER
    /** Worked example shown on /key/details only. */
    example: { saleCents: 2_000_000_000, armyPct: 0.02, memberShare: 0.1 }, // PLACEHOLDER
    /**
     * DAVID'S DECISION (Dec 8 2026): The Big Win is not live. Everywhere a
     * creator sees it (its screen, the Home row, the Army link, The details,
     * the Share Key and invite screens, the approval email, Lounge posts that
     * name it) it carries this stamp, word for word. Set it to null and every
     * stamp disappears at once (BigWinStamp in key-ui.tsx and the email read it).
     */
    stamp: "IN PROGRESS. NOT AVAILABLE YET" as string | null,
  },

  /* ------------------------------------------------------------- invites */

  invites: {
    /** Keys each member starts with. The admin can grant more. */
    keysPerMember: 3, // PLACEHOLDER
    tokenBytes: 24,
    /** One-time invite links expire after this many days. */
    expiryDays: 7, // PLACEHOLDER
    /**
     * DAVID'S DECISION (Dec 9 2026): a friend invited with a member's Key needs David's approval.
     * Opening the Key shows the same pitch; the button becomes "Request my Key": a short form
     * (handle + email) that puts them in line on the Waitlist, tied to the member who sent it.
     * The Key is used by the request. Approve sends the normal approval email; Not now, the trial.
     */
    request: {
      button: "Request my Key",
      sending: "Sending\u2026",
      intro: "Leave your handle and email. We look at every audience by hand.",
      /** Share Key, a Key used by a request (by status of their application). */
      waiting: "waiting for approval",
      inTrial: "in the trial",
      approved: "approved · not joined yet",
      notNow: "not this time",
      /** The "You're in line" screen after a request. */
      done: "Your Key request is in. If it's a fit, your Key lands in your inbox. Check spam too.",
    },
  },

  /* ------------------------------------------------------- invite bonus */

  /**
   * DAVID'S DECISIONS (Dec 2026; reworked Dec 8 2026): when a creator you
   * invited with one of your Keys is accepted and sells 1 bottle to a NEW
   * Laurel Bath House customer, you get a flat bonus. David approves each one
   * by hand (Back Room → Posts).
   *
   *  - CASH (Dec 8): it is added to the inviter's normal payout (PayPal/Venmo,
   *    or store credit for a member who chose that, with the same "+25%" as
   *    their commission), in the same batch and under the same rules. Bonuses
   *    approved earlier as store credit stay store credit.
   *  - NEW CUSTOMERS ONLY (Dec 8): the sale has to be a laurelbathhouse.com
   *    order by someone who had never bought from Laurel Bath House before
   *    (read from the Shopify order; see invite-bonus.ts). Ulta receipts do
   *    not qualify: a receipt says nothing about the buyer's history. The
   *    FIRST qualifying sale triggers it: if the invited creator's first sale
   *    went to a repeat customer, a later sale to a new customer still counts.
   *  - NO END DATE (Dec 8): `endsOn: null` keeps it on until `enabled` is
   *    switched off. A date here (YYYY-MM-DD, Pacific) would end it again.
   *
   * It is a bonus, not a sale: no Bottle Sold, no rank, nothing into the pot.
   * To stop the offer: set `enabled` to false (the banner, badge and copy
   * disappear and no new bonuses are created). Bonuses already earned are
   * still paid.
   */
  inviteBonus: {
    /** Master switch. */
    enabled: true,
    /** Flat bonus to the inviter, per invited creator, in cents. DAVID'S DECISION (Dec 6 2026): $50 (first set at $100). */
    bonusCents: 5_000,
    /** First day of the offer (a Pacific day, like every date in this file: see timeZone at the top). A qualifying sale before this day earns nothing: the offer is not retroactive. */
    startsOn: "2026-12-06",
    /** DAVID'S DECISION (Dec 8 2026): no end date. null = on until `enabled` is false. */
    endsOn: null as string | null,
    maxDeclineReasonChars: 300,
    /**
     * The words, the same everywhere (Home banner, onboarding, Share Key,
     * approval email, The details). "{amount}" is filled in from bonusCents.
     */
    copy: {
      headline: "Invite a creator. Get {amount}.",
      sub: "When they're accepted and sell 1 bottle to a new customer.",
      /** Share Key: the three steps, then the payoff. */
      steps: ["Invite", "They're accepted", "They sell 1 bottle to a new customer"] as readonly string[],
      payoff: "You get {amount} cash",
      terms: "Paid in cash with your payout after we approve it. New customers only. Terms apply.",
      /**
       * The same two lines for a member who gets paid in store credit (My Card): their bonus goes out as
       * store credit with the usual "+25%" ({credit} = $62.50 for a $50 bonus), so "cash" would be wrong for them.
       */
      payoffStoreCredit: "You get {credit} in store credit",
      termsStoreCredit: "Paid as store credit with your payout after we approve it. New customers only. Terms apply.",
      /** The button on the Home banner. */
      button: "Invite",
    },
    /**
     * DAVID'S DECISION (Dec 9 2026): when a NEW pending bonus is found (after a sale is credited,
     * in the daily job, or when a queue is opened), two emails go out once: one to the inviter,
     * one to David (the apply alert's address). "{amount}", "{invited}", "{inviter}" are filled in.
     */
    email: {
      subject: "You earned {amount}",
      headline: "You earned {amount}.",
      line: "{invited}, the creator you invited, made their first sale to a new customer.",
      paid: "It's paid with your next payout, once we approve it.",
      button: "Open The Key",
      adminSubject: "Invite bonus to approve: {inviter} \u2192 {invited}, {amount}",
      adminButton: "Review it in the Back Room",
    },
  },

  /* --------------------------------------------------------------- codes */

  codes: {
    /** Per-post codes (JULES3) stop earning this many days after they are created. */
    perPostExpiryDays: 30, // PLACEHOLDER
  },

  /**
   * LEAKED-CODE PROTECTION — "the code gives the discount, the link gives the credit."
   * Link orders are credited automatically. Code-only orders are credited unless
   * flagged; flagged orders are HELD for admin review.
   */
  leakProtection: {
    /** Referrer / landing-site fragments that mark a coupon site (lowercase, matched on host or utm_source). */
    couponSites: [
      "honey",
      "joinhoney",
      "retailmenot",
      "capitaloneshopping",
      "wikibuy",
      "coupert",
      "rakuten",
      "slickdeals",
      "couponfollow",
      "cently",
      "wethrift",
      "dealspotr",
      "knoji",
      "simplycodes",
      "couponbirds",
      "dontpayfull",
      "promocodes",
      "hotdeals",
      "couponcabin",
      "coupons.com",
      "offers.com",
      "savings.com",
      "groupon",
      "befrugal",
      "topcashback",
      "karmanow",
      "pouch",
      "dealmoon",
    ], // PLACEHOLDER
    /** Days of history used for a code's normal daily code-only use. */
    trailingDays: 14, // PLACEHOLDER
    /** A day is a spike when code-only uses exceed this multiple of the trailing daily average… */
    spikeMultiplier: 3, // PLACEHOLDER
    /** …and never below this many uses in one day (floor for quiet codes). */
    spikeMinDailyUses: 5, // PLACEHOLDER
  },

  /* ------------------------------------------------------------ receipts */

  receipts: {
    /** Receipts at or under this total auto-approve (if nothing else flags them). 0 disables auto-approve. */
    autoApproveMaxCents: 6_000, // PLACEHOLDER
    maxUploadBytes: 8 * 1024 * 1024,
    /** Minis a shopper can pick as the thank-you gift. */
    minis: ["Contact Sports", "E-Mochi", "Not Vanilla", "Rocket Man"], // PLACEHOLDER
    /** Fallback net value per bottle when a receipt total is unknown. */
    fallbackBottleNetCents: 3_800, // PLACEHOLDER
    /** Cost of one thank-you mini (product + postage) for the monthly budget. */
    miniCostCents: 700, // PLACEHOLDER
    /** Monthly cap on thank-you minis. Past it, receipts stop auto-approving. 0 = no cap. */
    monthlyMiniBudgetCents: 150_000, // PLACEHOLDER
    /**
     * OCR must be at least this sure to trust what it read. The shopper types
     * nothing now (photo, email, mini): an unsure read sends the receipt to the
     * Back Room for review instead of auto-approving.
     */
    ocrMinConfidence: 0.8, // PLACEHOLDER
    /**
     * The Shopify variant each mini ships as, in the $0 draft order an approved
     * receipt gets ("claim your free mini"). Looked up read-only in the store
     * admin on Dec 8 2026: each scent's "5ml Mini" variant ($18 retail).
     * null = no mini variant found: the draft order uses a custom $0 line with
     * the mini's name instead (no inventory is taken from Shopify for it).
     */
    miniVariants: {
      /** TODO(David): CONTACT SPORTS has only a 50ml Bottle variant in Shopify (plus a $12 "Contact Sports Sampler", LBH-SMP-CONTACT-2, size unknown). Add its 5ml mini variant GID here once it exists. */
      "Contact Sports": null,
      /** E-Mochi EDP · 5ml Mini · SKU EMOCH-Mini */
      "E-Mochi": "gid://shopify/ProductVariant/52936041759029",
      /** Not Vanilla EDP · 5ml Mini · SKU NOTVAN-mini */
      "Not Vanilla": "gid://shopify/ProductVariant/52936041464117",
      /** Rocket Man Eau de Parfum · 5ml Mini · SKU RKTMAN-Fine-Mini */
      "Rocket Man": "gid://shopify/ProductVariant/52937487188277",
    } as Record<string, string | null>,
    /**
     * Receipt links show on our own domain (laurelbathhouse.com/r/word), which
     * the storefront sends on to this app. Set false to show this app's own
     * address (appHost) instead, e.g. while the storefront redirect is not live.
     */
    useStorefrontLink: true,
    /** This app's public host: the fallback receipt link host, and where laurelbathhouse.com/r/... lands. */
    appHost: "key.laurelbathhouse.com",
    /** Tags on the $0 mini draft order, so the team can find them in Shopify. */
    miniDraftTags: ["the-key", "key-receipt-mini"],
  },

  /* ------------------------------------------------ in-store video bonus */

  /**
   * DAVID'S DECISION (terms he set in Nov 2026; up to 5 per creator from Dec 28 2026):
   * a flat bonus per video, filmed inside an Ulta store that carries Laurel Bath House. David
   * approves each one by hand in the Back Room (Posts). It is a bonus, not a
   * sale: no Bottle Sold, no rank, nothing into the quarterly pot. Nothing
   * pays automatically; it goes out with the normal payout batch.
   */
  inStoreVideo: {
    /** The bonus per paid video. DAVID'S DECISION (Dec 29 2026): stays $250 after the endcap week (was $200). */
    bonusCents: 25_000,
    /**
     * DAVID'S DECISION (Dec 27 2026): this week only, videos SENT IN before
     * `endsAt` earn this (the same $250 as after, since Dec 29), and the money also covers running the video
     * as an ad. Every screen reads it through inStoreOffer() in instore.ts and
     * goes back to bonusCents by itself. A request keeps the amount it was sent at.
     */
    week: {
      bonusCents: 25_000,
      /**
       * THE ONE END DATE for the endcap week (Ulta endcaps in 76 stores from Dec 27 2026):
       * the countdown, the $250, the ad terms, the fast-pass links (they stop working
       * `endcap.passGraceDays` after this) and the faster payout all read it. Change it
       * here and everything moves with it. After it, the normal terms come back (still $250).
       */
      endsAt: "2027-01-04T00:00:00-08:00",
      /** DAVID'S DECISION (Dec 28 2026): during the week, approved or declined within 24 hours… */
      approveWithinHours: 24,
      /** …and paid 1 day after approval (the bonus clears for the next payout batch then). */
      payDaysAfterApproval: 1,
      /** Saved with every week request, so a later wording change never rewrites an old deal. v2 (Dec 28 2026): ads run only after the video is approved. */
      termsVersion: "endcap-week-2026-12-v2",
    },
    /**
     * DAVID'S DECISION (Dec 28 2026): paid videos per creator, ever (was 1). Approved + waiting
     * count toward it; declined ones don't. Enforced on the server and in the database (one live
     * video per creator per spot 1..this, migration 0026). Raising it needs no migration.
     */
    maxPerCreator: 5,
    /** Stated rule: the video is at least this long. Checked by eye when approving. */
    minSeconds: 8,
    /** Laurel Bath House approves (or declines) within this many days. */
    approveWithinDays: 3,
    /** Paid within this many days of the creator sending it in, once approved: the bonus clears for the next payout batch on this day. */
    payDaysAfterRequest: 3,
    /** Where LBH may use the video. */
    usage: "social only",
    /**
     * Which stores count: the Ulta stores that carry Laurel Bath House, i.e. the
     * door list in src/lib/key/ulta-doors.ts (the same list as the website's
     * store locator). The creator picks from that list and the server refuses
     * any other store number. The app cannot see where a video was filmed, so
     * David's approval is still the check.
     */
    selectStores: "a Laurel Bath House Ulta store",
    /** Public store locator on the website ("Find your store"). */
    storeLocatorUrl: "https://www.laurelbathhouse.com/pages/ulta-locator",
    maxDeclineReasonChars: 300,
    /**
     * Uploading the video file instead of (or as well as) a post link. Stored in the PRIVATE
     * Vercel Blob store under key-instore/<member id>/; only the team can play it back.
     */
    upload: {
      maxBytes: 1024 * 1024 * 1024,
      /** What the phone picker offers. The server only accepts video/* content types. */
      accept: "video/mp4,video/quicktime,.mp4,.mov",
      extensions: ["mp4", "mov", "m4v"],
    },
  },

  /**
   * The endcap week (Dec 28 2026): Ulta set up Laurel Bath House endcaps in 76 stores
   * (list: src/lib/key/endcap-doors.ts). David emails creators a personal "fast pass" link
   * (/key/pass/<token>): they sign in with that email and are in straight away, no waitlist,
   * no onboarding. The week itself ends at inStoreVideo.week.endsAt.
   */
  endcap: {
    /** A fast-pass link keeps working this many days after the week ends. */
    passGraceDays: 3,
  },

  /**
   * Ad rights (David, Dec 27 2026): on any submitted post he can offer the
   * creator a set price to run that video as an ad. Rules: ad-rights.ts.
   */
  adRights: {
    /** What the price box starts at. He can type another amount per video. */
    defaultCents: 10_000,
    minCents: 100,
    maxCents: 500_000,
    /** How long the rights last, from the day he confirms the file. */
    months: 12,
  },

  /* ------------------------------------------------------------ gift box */

  giftBox: {
    productTitle: "LBH TRAVELER GIFT BOX",
    displayName: "The Traveler Gift Box",
    contents: "5 traveler sprays + 1 stick fragrance",
    image: "/key/gift-box.jpg",
  },

  /* ----------------------------------------------------------- your path */

  /**
   * "Your path": the three stops every new creator sees, the same way on
   * onboarding, Home, My Card and The details.
   *   1. Pick your scent. We send a 50ml bottle.
   *   2. Sell 3 bottles. Your VIP Ulta box unlocks.
   *   3. Film inside Ulta. Get paid for each approved video (open from day one).
   * The video bonus itself (amount, up to 5 per creator, minimum length) lives in
   * `inStoreVideo` above; the path reads it through pathFigures() in path.ts
   * and the fine print in instore.ts, so the words match Submit exactly.
   */
  path: {
    /**
     * DAVID'S DECISION (Dec 2026): the VIP Ulta box unlocks at this many
     * lifetime Bottles Sold. Same count the leaderboard uses: credited sales
     * only (held ones do not count), net of refunds, Ulta receipts included.
     * Enforced on the server when the box is claimed.
     */
    vipBoxUnlockBottles: 3, // DAVID'S DECISION (Dec 9 2026): 3 bottles (was 5)
    /** What the gift box (giftBox above) is called in this flow. */
    vipBoxName: "VIP Ulta box",
    /** How many scents the "Pick your scent" screen offers. */
    scentSlots: 4,
    /**
     * DAVID'S DECISION (Dec 2026): "Only offer it to new people." The moment the
     * scent pick went live (the commit time of a96297e, the merge that put it on
     * main). Members who joined on or after it, or had not finished onboarding by
     * then, are offered the free scent; see scentOffered() in path.ts. An exact
     * instant (Pacific offset written out), not a day.
     */
    scentOfferStartsAt: "2026-12-06T23:29:25-08:00",
    /**
     * DAVID'S DECISION (Dec 2026): this month's scents. This is the starting
     * list; David changes it in the Back Room (Ship list → This month's
     * scents) and what he saves there wins over this.
     */
    /** The free scent is a full 50ml bottle (David, Dec 9 2026). Default variants = each scent's 50ml bottle in Shopify (checked Dec 9 2026); the Back Room can change them. */
    monthScents: [
      { name: "Cannoli", image: "/key/scents/cannoli.webp", shopifyVariantId: "gid://shopify/ProductVariant/52936035959093" },
      { name: "E-Mochi", image: "/key/scents/e-mochi.webp", shopifyVariantId: "gid://shopify/ProductVariant/52936041726261" },
      { name: "Not Vanilla", image: "/key/scents/not-vanilla.webp", shopifyVariantId: "gid://shopify/ProductVariant/52936041431349" },
      { name: "Pulse", image: "/key/scents/pulse.webp", shopifyVariantId: "gid://shopify/ProductVariant/52823217733941" },
    ],
    /** Bottle shots the Back Room editor offers (files in /public/key). */
    scentImages: [
      { label: "Cannoli", image: "/key/scents/cannoli.webp" },
      { label: "E-Mochi", image: "/key/scents/e-mochi.webp" },
      { label: "Not Vanilla", image: "/key/scents/not-vanilla.webp" },
      { label: "Pulse", image: "/key/scents/pulse.webp" },
      { label: "Contact Sports", image: "/key/contact-sports.png" },
      { label: "Rocket Man", image: "/key/rocket-man.png" },
    ],
  },

  /* ------------------------------------------------- the door: apply filter */

  /**
   * DAVID'S DECISIONS (Dec 8 2026): the apply page filters for creators who
   * can sell. Every word on the apply page, the trial screen, the VIP List and
   * the 30-day pause lives here, so it is easy to edit. See filter.ts.
   */
  apply: {
    /** The "You're in line" screen promises an answer within this many days ("We reply within 3 days."). */
    replyDays: 3,
    /** DAVID'S DECISION (Dec 8 2026): the four "what you get" call-outs on the apply page. The Big Win one always shows the stamp. */
    calloutsTitle: "Creator army receives:",
    callouts: {
      sale: { big: "15%", small: "of every sale generated" },
      pot: { big: "Top 5", small: "split the bonus pot" },
      /** The amount on screen is read live from the in-store bonus (pathFigures), so a one-week change shows here too. */
      video: { big: "$250", small: "per in-store Ulta video" },
      bigWin: { big: "1–3%", small: "of future company sale" },
    },
    /** Laurel Bath House's Meta pixel. The apply page sends a page view, and "Lead" once per application sent. No email or handle. */
    metaPixelId: "417630670628804" as string | null,
    /** The block BEFORE the form. */
    longTerm: {
      headline: "For creators who sell.",
      line: "",
      yes: ["Your audience buys what you share", "You want a real partnership"] as readonly string[],
      no: ["Just here for free product", "UGC only"] as readonly string[],
      bold: "",
      /** Required to submit (checked on the server too). */
      checkbox: "I'm here to grow together, not just to post.",
    },
    /** The three proof steps. Each one has a clear "I don't have this" skip. */
    proofs: {
      skip: "I don't have this",
      /**
       * DAVID'S DECISION (Dec 25 2026): nobody applies without real proof. A past sale (link or screenshot)
       * or the 30-day stats screenshot is required; the typed answer alone is not enough. Checked on the server too.
       */
      requireOne: true as boolean,
      intro: "One real proof gets you in line: a post that sold, an affiliate screenshot, or your 30-day stats.",
      needOne: "Add at least one: a post that sold, an affiliate screenshot, or your 30-day stats.",
      /** DAVID'S DECISION (Dec 26 2026): a link to a fragrance post is required, on top of the proof. */
      fragrance: { title: "Link your best fragrance post", sub: "Required. One TikTok, Instagram or YouTube post about perfume, not your profile.", bad: "Add a link to one fragrance post on TikTok, Instagram or YouTube (the post, not your profile)." },
      submit: "Submit for approval",
      submitTrial: "Start my trial",
      sending: "Sending\u2026",
      /** Screenshots are shrunk in the browser first; the whole form must stay under this (Vercel takes ~4.5MB). */
      maxTotalUploadBytes: 3_500_000,
      tooBig: "Those screenshots are too big to send. Try smaller ones, or a cropped screenshot.",
      sale: { title: "Proof of a past sale", sub: "Paste a post link, or upload a screenshot of your affiliate dashboard or code sales.", linkLabel: "Post link", fileLabel: "Or a screenshot" },
      lastSale: { title: "What's the last product you got your audience to buy, and roughly how many?", placeholder: "e.g. a lip oil, about 120 sold in a month", maxChars: 300 },
      stats: { title: "Your page score", sub: "A screenshot of your last 30 days: TikTok or Instagram insights.", fileLabel: "Screenshot" },
    },
    /** All three skipped: the trial screen (C). */
    trial: {
      headline: "You're in the trial!",
      /** The trial screen is three numbered steps, in order (David, Dec 9 2026): buy first, then sell. */
      stepsIntro: "Three steps to prove you can sell.",
      step1: "Order your bottle",
      step1Why: "Know it before you sell it.",
      codeTitle: "$39 off your first bottle.",
      step2: "Start selling",
      step3: "Make a sale within 30 days",
      vipLine: "Make a sale within 30 days and you're on the VIP List — every future drop sent to you free.",
      step3Line: "Then you join the VIP List — every future drop sent to you free.",
      note: "No free scent or VIP box until your first sale.",
      shopButton: "Shop now",
      /** Step 1's one-click buy (David, Dec 9 2026): pick a scent, see the price crossed out, buy now. */
      pickLabel: "Pick your scent",
      buyButton: "Buy now",
      saveBadge: "Save",
      codeLine: "Your discount is applied at checkout.",
      browseLink: "Or browse all bottles",
      /** {rate} = the link and code rate (KEY_CONFIG.commissionRate: before an account exists, everyone is on the standard rate). */
      accountButton: "Get your commission link and code: earn {rate}",
      accountLine: "Your own link and code to share.",
      /**
       * The trial code could not be made in Shopify. Nothing retries it on its own today (the
       * Waitlist row shows Shopify's reason for the team), so the words never promise one.
       * codeRetrying is only for when an automatic retry exists (trialCodeMissingLine in filter.ts).
       */
      codeMissing: "Reply to this email and we'll send your code.",
      codeMissingScreen: "Reply to the email we sent you, or write to us, and we'll send your code.",
      codeRetrying: "We'll email your code shortly.",
      /** The trial email's buttons (David, Dec 9 2026): step 1 opens the trial screen's scent picker. */
      emailBuyButton: "Pick your bottle — save $39",
      emailSubject: "You're in the trial. $39 off your first bottle inside.",
      emailPreheader: "Three steps: pick your bottle, get your link, make a sale.",
      benefitsTitle: "What members get",
      /**
       * DAVID'S DECISION (Dec 9 2026): "Not now" on the Back Room Waitlist sends the same trial.
       * Its email opens with this one kind line, before the steps. Never "rejected".
       */
      notNowLine: "We're not approving straight in yet, but you can prove it in the trial.",
    },
  },

  /**
   * DAVID'S DECISION (Dec 8 2026): an applicant who skips all three proofs is a
   * TRIAL member right away. Buying is the filter: one full-size bottle at 50%
   * off (one-time code tied to their email), and a credited sale within 30 days
   * of joining puts them on the VIP List. Normal commission like any member;
   * no free scent, no gifts until they are on the VIP List.
   */
  trial: {
    percentOff: 0.5,
    /** DAVID'S DECISION (Dec 8 2026): $39 off ONE full-size bottle (half of $78), once per order. Wins over percentOff. */
    amountOffCents: 3_900,
    /** The 50% code stops working this many days after it is made. */
    codeDays: 30,
    /**
     * DAVID'S DECISION (Dec 14 2026): nobody is put in the trial automatically any more. Everyone who
     * applies, with or without proofs, waits on the Waitlist for his decision: Approve, or "Not now"
     * (which is what starts the trial). true = the old Dec 8 behaviour (all proofs skipped = trial at once).
     */
    autoStart: false as boolean,
    /** A credited sale within this many days of joining puts a trial member on the VIP List. */
    saleWindowDays: 30,
    codePrefix: "TRIAL",
    /**
     * Shopify collection the 50% code applies to (gid://shopify/Collection/…).
     * TODO(David): set it to the full-size bottles collection. null = the code
     * works on any product. Either way it is one use, for their email only.
     */
    bottleCollectionId: "gid://shopify/Collection/659958464821" as string | null, // "Full Size Bottles" (handle full-size-bottles), read Dec 8 2026
    /** Where "Shop now" lands, with the code already applied: laurelbathhouse.com/discount/CODE?redirect=… */
    shopPath: "/collections/full-size-bottles",
    /**
     * The trial screen's "pick a scent, buy in one click" dropdown (David, Dec 9 2026).
     * HAND-KEPT: the 50ml full-size variants and their prices, read from the live
     * store on Dec 9 2026. The trial screen and its no-JS buy route (/key/apply/buy)
     * only send people to checkout for a variant on this list, and the price line
     * ("$78 → $39, Save $39") is worked out from priceCents here, so a new scent,
     * a retired one or a price change on the store must be copied in by hand.
     * The first bottle is the dropdown's default.
     */
    bottles: [
      { name: "Banana Hammock", variantId: "gid://shopify/ProductVariant/52936040513845", priceCents: 7_800 },
      { name: "Apres Ski", variantId: "gid://shopify/ProductVariant/52936042316085", priceCents: 7_800 },
      { name: "E-Mochi", variantId: "gid://shopify/ProductVariant/52936041726261", priceCents: 7_800 },
      { name: "Cannoli", variantId: "gid://shopify/ProductVariant/52936035959093", priceCents: 7_800 },
      { name: "Cuffed", variantId: "gid://shopify/ProductVariant/52937487778101", priceCents: 7_800 },
      { name: "Not Vanilla", variantId: "gid://shopify/ProductVariant/52936041431349", priceCents: 7_800 },
      { name: "Nudie", variantId: "gid://shopify/ProductVariant/52323910418741", priceCents: 7_800 },
      { name: "Rocket Man", variantId: "gid://shopify/ProductVariant/52937487155509", priceCents: 12_000 },
      { name: "Mourning Wood", variantId: "gid://shopify/ProductVariant/52937484828981", priceCents: 12_000 },
      { name: "Araki 40", variantId: "gid://shopify/ProductVariant/52937486467381", priceCents: 12_000 },
    ] as ReadonlyArray<{ name: string; variantId: string; priceCents: number }>,
    /** Safety valve: at most this many trial codes a day (Pacific). Past it, all-skipped applicants join the normal waitlist. 0 = no cap. */
    maxPerDay: 25,
  },

  /**
   * DAVID'S DECISION (Dec 8 2026): the VIP List. VIP = gets gratis items (the
   * free scent pick, the VIP box, future drops). Existing members and everyone
   * approved through the waitlist are VIP from the start; trial members join
   * it with their first credited sale (or when David adds them).
   */
  vip: {
    badge: "VIP List",
    locked: "Unlock with your first sale",
    celebrate: "You're on the VIP List. Every future drop, sent to you free.",
    /** The celebration line stays on Home and in The Lounge this many days. */
    celebrateDays: 14,
    /**
     * DAVID'S DECISION (Dec 9 2026): "You made it". Home's banner (for celebrateDays after they join
     * the VIP List) and the one email sent when they join: their first sale, or the team adding them.
     */
    madeIt: "You made it. You're on the VIP List.",
    /** Added by the team (no sale behind it): the banner and the email say only this. */
    addedByTeam: "You're on the VIP List.",
    pickScentButton: "Pick your free scent",
    email: {
      subjectFirstSale: "You made it. You're on the VIP List.",
      subjectTeam: "You're on the VIP List.",
      preheader: "Every future drop, sent to you free. Pick your free scent now.",
      firstSaleLine: "You made your first sale.",
      dropsLine: "You're on the VIP List: every future drop, sent to you free.",
      scentLine: "Your free scent is ready to pick.",
      shareTitle: "Keep sharing",
      /** {rate} = THIS member's link and code rate (their own rate when the team set one, else the standard rate). */
      shareLine: "Your link and code still earn {rate} on every sale.",
      homeButton: "Open The Key",
    },
  },

  /**
   * DAVID'S DECISION (Dec 8 2026): use it or lose it. A member (trial or full)
   * with no credited sale in their first 30 days is paused automatically
   * (daily job). Not retroactive: for members who joined before `startsAt`,
   * the 30 days run from `startsAt`. Un-pausing in the Back Room gives a fresh
   * 30 days. Paused = sales through their link or code are HELD for David to
   * approve or reject (nothing is lost, nothing pays on its own).
   */
  useItOrLoseIt: {
    enabled: true,
    days: 30,
    /** The release moment (Pacific). TODO(David): move it to the day this goes live if that is later. */
    startsAt: "2026-12-09T00:00:00-08:00",
    note: "Your link is paused: no sale in your first 30 days. Sales still count once we turn it back on. Write to us and we'll take a look.",
    /** The same note when the team paused them by hand. */
    noteByTeam: "Your link is paused for now. Sales still count once we turn it back on. Write to us and we'll take a look.",
    emailSubject: "Your Key is paused for now",
    /**
     * DAVID'S DECISION (Dec 9 2026): one reminder on this day of a trial (counted from joining), when
     * there is still no sale and they are not on the VIP List or paused. Sent at most once per member.
     */
    reminderDay: 20,
    reminder: {
      /** {days} = days left to make the first sale. */
      subject: "{days} days left to make your first sale",
      preheader: "Your link and code, and one tip.",
      line: "Make one sale and you're on the VIP List: every future drop, sent to you free.",
      tipTitle: "One tip",
      tip: "No pitch. Show the moment.",
      button: "Copy your link",
    },
  },

  /** Onboarding, first screen. */
  onboardingCopy: {
    twoWay: "A two-way deal: we back you with product, pay and bonuses. You bring the sales.",
    trialLine: "Make your first sale in 30 days to join the VIP List.",
    /** Link first (Dec 9 2026): the scent step is optional, and this button moves on in one tap. */
    skipScent: "Skip for now",
    skipScentNote: "You can pick it later from My Card.",
    /** Home, trial members: their one-time code while it is unused and not expired. {amount} = the trial's amount off. */
    trialCodeTitle: "Your {amount} code",
    trialCodeButton: "Buy now",
  },

  /* ------------------------------------------------------------- contact */

  contact: {
    /**
     * Where a creator writes to Laurel Bath House about the program (the mailbox
     * David uses for creator program emails). My Card's "Your scent" row links
     * here: "Want a different one? Reach out before it ships."
     */
    creatorEmail: "davidt@laurelbathhouse.com",
  },

  /**
   * DAVID'S DECISION (Dec 9 2026): email David every time a creator applies at /key/apply.
   * Only a brand-new application alerts (in line on the Waitlist, or started as a trial);
   * applying again sends nothing. KEY_APPLY_ALERT_EMAIL (one address, or several separated by
   * commas) overrides `to`. Same off switches as every Key email: KEY_EMAIL=off, MOCK=1, tests,
   * Gmail not connected. See apply-alert.ts.
   */
  applyAlert: {
    enabled: true,
    to: "david@un8brands.com",
  },

  /* -------------------------------------------------------------- lounge */

  lounge: {
    topics: ["Hooks", "Ulta wins", "Shoutouts"], // PLACEHOLDER
    maxPostChars: 600,
    maxReplyChars: 400,
    /** Posts the thread opens with; each "Load earlier" adds this many more. */
    feedSize: 40,
    /** The most posts one screen will ever load. */
    feedMax: 400,
    /** A system post goes out every time the army crosses a multiple of this many bottles. */
    armyMilestoneEvery: 100, // PLACEHOLDER
    /** A rank-change system post goes out when a member moves into this top group. */
    rankShoutoutTop: 5, // keep equal to quarterlyBonus.topN (a test checks it)
    /** Phrases that auto-flag a post for review before the army sees it (lowercase). */
    autoFlagPhrases: ["trade receipt", "share receipt", "swap receipt", "fake receipt", "buy followers", "split the bonus with"], // PLACEHOLDER
  },

  /** Disclosure tags the #ad check looks for in a caption. */
  disclosureTags: ["#ad", "#sponsored", "#lbhpartner"],

  /** Scents (signature scent + Drop Builder products) and their bottle shots in /public/key. */
  scents: [
    { name: "Contact Sports", image: "/key/contact-sports.png" },
    { name: "E-Mochi", image: "/key/emochi.png" },
    { name: "Not Vanilla", image: "/key/not-vanilla.png" },
    { name: "Rocket Man", image: "/key/rocket-man.png" },
  ], // PLACEHOLDER

  /** Public storefront that resolves /[word] and /[word]/[n]. */
  storefrontHost: "laurelbathhouse.com",

  /** Shopify note/cart attribute keys the storefront writes when a creator link is visited. */
  attributionAttributeKeys: ["lbh_key", "lbh_ref", "key_ref"],

  /** Line items that never count as a bottle (by SKU prefix). */
  nonBottleSkuPrefixes: ["GIFT", "SAMPLE", "SHIP"], // PLACEHOLDER

  /**
   * DAVID'S DECISION (Dec 8 2026): gift cards never earn. A line that is a Shopify gift card
   * (gift_card: true) or whose SKU starts with one of these earns no commission and is never a
   * bottle; an order of only such lines is not a sale. An order PAID WITH a gift card is a normal
   * sale on its real products (paying with a gift card does not change the order's subtotal).
   */
  giftCardSkuPrefixes: ["GIFT"],
} as const;

export type PayoutMethod = (typeof KEY_CONFIG.payouts.methods)[number];

export function scentImage(name: string | null | undefined): string | null {
  const hit = KEY_CONFIG.scents.find((s) => s.name.toLowerCase() === (name ?? "").toLowerCase());
  return hit?.image ?? null;
}
