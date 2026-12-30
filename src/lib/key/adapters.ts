/**
 * External-service adapters for The Key. Each has a REAL implementation (used
 * only when its env vars are set) and a MOCK (default; always in tests and
 * when KEY_MOCK=1). See KEY_SETUP.md for the env vars per adapter.
 *
 *  storage  → Vercel Blob (BLOB_READ_WRITE_TOKEN)                    | in-memory mock
 *  shopify  → Admin GraphQL (SHOPIFY_STORE_DOMAIN + _CLIENT_ID/_SECRET or _ADMIN_TOKEN) | mock
 *  payouts  → PayPal Payouts (KEY_PAYOUTS_LIVE=true + PAYPAL_CLIENT_*) | "ready — pay by hand"
 *             End cap refunds (customers) use the same PayPal client and flag: adapters/refund-payouts.ts
 *  ocr      → Claude vision (ANTHROPIC_API_KEY)                      | manual fields
 *  adcheck  → TikTok oEmbed (public) / Instagram (token)             | manual
 *  email    → Gmail (GMAIL_CLIENT_ID + _SECRET + _REFRESH_TOKEN)      | "copy the link and send it yourself"
 *             The approval email is the one adapter KEY_MOCK does NOT hold back.
 *             Its own off switch is KEY_EMAIL=off (and the repo-wide MOCK=1).
 *  clerk-invite → Clerk invitation (CLERK_SECRET_KEY)                 | normal sign-up link (with a code)
 *             Rides on the approval email; also not held back by KEY_MOCK. Off switch: KEY_CLERK_INVITE=off.
 */
export * from "./adapters/mode";
export * from "./adapters/storage";
export * from "./adapters/shopify";
export * from "./adapters/payouts";
export * from "./adapters/refund-payouts";
export * from "./adapters/ocr";
export * from "./adapters/adcheck";
export * from "./adapters/email";
export * from "./adapters/clerk-invite";

import { envSet, keyMockMode } from "./adapters/mode";
import { payoutsLive } from "./adapters/payouts";
import { instagramCheckConfigured } from "./adapters/adcheck";
import { keyEmailLive } from "./adapters/email";
import { clerkInviteLive } from "./adapters/clerk-invite";
import { shopifyConfigured } from "../shopify-auth";

/** What is live right now — shown on the admin Command Center. */
export function adapterStatus() {
  const mock = keyMockMode();
  return {
    mock,
    storage: !mock && envSet("BLOB_READ_WRITE_TOKEN"),
    shopify: !mock && shopifyConfigured(),
    payouts: payoutsLive(),
    ocr: !mock && envSet("ANTHROPIC_API_KEY"),
    tiktokAdCheck: !mock && process.env.KEY_AD_CHECK !== "off",
    instagramAdCheck: !mock && instagramCheckConfigured(),
    webhook: envSet("SHOPIFY_WEBHOOK_SECRET"),
    /** The approval email. Not tied to KEY_MOCK — see adapters/email.ts. */
    email: keyEmailLive(),
    /** The no-code sign-up link (Clerk invitation behind the approval email). Also not tied to KEY_MOCK. */
    clerkInvite: clerkInviteLive(),
  };
}
