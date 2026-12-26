import { z } from "zod";
import { shopifyConfigured } from "./shopify-auth";

/**
 * Server-only environment schema. NEVER import this into a client component.
 * Every value here is a secret or server config; none are NEXT_PUBLIC_.
 *
 * Optional integrations validate lazily so the app boots before every key exists.
 * Each feature checks `integrations.*()` and renders an empty state if its
 * integration is unconfigured — never a fake placeholder value.
 */
const envSchema = z.object({
  // ---- Core (required to boot) ----
  DATABASE_URL: z.string().url(),
  CLERK_SECRET_KEY: z.string().min(1),

  // ---- AI (required from P2) ----
  ANTHROPIC_API_KEY: z.string().min(1).optional(),

  // ---- Modash creator data (required from P1) ----
  MODASH_API_KEY: z.string().min(1).optional(),

  // ---- Shopify Admin ----
  SHOPIFY_STORE_DOMAIN: z.string().min(1).optional(),
  SHOPIFY_ADMIN_TOKEN: z.string().min(1).optional(), // old admin-created custom app (shpat_)
  SHOPIFY_CLIENT_ID: z.string().min(1).optional(), // Dev Dashboard app (client credentials grant)
  SHOPIFY_CLIENT_SECRET: z.string().min(1).optional(),
  SHOPIFY_API_VERSION: z.string().default("2025-10"),

  // ---- Email: Gmail API for send + receive (P2) ----
  GMAIL_CLIENT_ID: z.string().min(1).optional(),
  GMAIL_CLIENT_SECRET: z.string().min(1).optional(),
  GMAIL_REFRESH_TOKEN: z.string().min(1).optional(),
  GMAIL_SENDER: z.string().email().optional(),

  // ---- Inngest background jobs (P2+) ----
  INNGEST_EVENT_KEY: z.string().min(1).optional(),
  INNGEST_SIGNING_KEY: z.string().min(1).optional(),

  // ---- Tally onboarding webhook (P3) ----
  TALLY_SIGNING_SECRET: z.string().min(1).optional(),

  // ---- PULSE campaign module ----
  SMARTLEAD_API_KEY: z.string().min(1).optional(),
  SMARTLEAD_CAMPAIGN_TIER_A: z.string().min(1).optional(),
  SMARTLEAD_CAMPAIGN_TIER_B: z.string().min(1).optional(),
  SMARTLEAD_WEBHOOK_SECRET: z.string().min(1).optional(),
  PULSE_SEEDING_VARIANT_ID: z.string().min(1).optional(),
  TALLY_FORM_URL: z.string().url().optional(),
  CREATIVE_BRIEF_URL: z.string().url().optional(),
  MOCK: z.string().optional(),

  // ---- THE KEY (creator army) ----
  SHOPIFY_WEBHOOK_SECRET: z.string().min(1).optional(), // verifies orders/paid + refunds/create
  BLOB_READ_WRITE_TOKEN: z.string().min(1).optional(), // Vercel Blob for receipt photos
  KEY_MOCK: z.string().optional(), // "1" = every Key adapter stays a mock (never touches the network)
  KEY_PAYOUTS_LIVE: z.string().optional(), // must be exactly "true" for money to move
  PAYPAL_CLIENT_ID: z.string().min(1).optional(), // PayPal Payouts API (PayPal + Venmo)
  PAYPAL_CLIENT_SECRET: z.string().min(1).optional(),
  PAYPAL_ENV: z.string().optional(), // "sandbox" for testing; anything else = live
  KEY_GIFT_BOX_VARIANT_ID: z.string().min(1).optional(), // Shopify variant for LBH TRAVELER GIFT BOX draft orders
  KEY_INSTAGRAM_OEMBED_TOKEN: z.string().min(1).optional(), // Meta token for the Instagram #ad check
  KEY_AD_CHECK: z.string().optional(), // "off" disables the TikTok oEmbed #ad check
  KEY_OCR_MODEL: z.string().optional(), // Claude model for receipt reading
  KEY_APP_URL: z.string().url().optional(), // public URL of this app (for invite links)
  KEY_EMAIL: z.string().optional(), // "off" = never send the approval email (KEY_MOCK alone does not turn it off)
  KEY_CLERK_INVITE: z.string().optional(), // "off" = approval links use the normal sign-up (with a code) instead of a Clerk invitation
  KEY_AUDIENCE_TOKEN: z.string().optional(), // Bearer token for /api/key/audience-checks (the daily Claude run); unset = those routes answer 503
  KEY_ALERT_EMAIL: z.string().optional(), // where the quarter-end alert goes (owner only); unset = the first team email in brand.config.ts
  // Cloudflare Turnstile on /key/apply (optional; both set = on, either missing = off). The site key is public
  // by design (it is rendered into the page); the secret stays on the server. See spam.ts.
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().min(1).optional(),
  TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

export function getEnv(): Env {
  if (typeof window !== "undefined") {
    throw new Error("getEnv() is server-only and must not run in the browser.");
  }
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}

/** Is a given external integration fully configured? Drives empty states. */
export const integrations = {
  shopify(): boolean {
    return shopifyConfigured(getEnv());
  },
  modash(): boolean {
    return Boolean(getEnv().MODASH_API_KEY);
  },
  anthropic(): boolean {
    return Boolean(getEnv().ANTHROPIC_API_KEY);
  },
  gmail(): boolean {
    const e = getEnv();
    return Boolean(e.GMAIL_CLIENT_ID && e.GMAIL_CLIENT_SECRET && e.GMAIL_REFRESH_TOKEN);
  },
  inngest(): boolean {
    const e = getEnv();
    return Boolean(e.INNGEST_EVENT_KEY && e.INNGEST_SIGNING_KEY);
  },
  tally(): boolean {
    return Boolean(getEnv().TALLY_SIGNING_SECRET);
  },
};
