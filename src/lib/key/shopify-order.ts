/**
 * Pure Shopify webhook helpers for The Key: HMAC verification, attribution
 * signal extraction, and net value / bottle counting from an order or refund.
 * Unit tested in tests/key-attribution.test.ts.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { KEY_CONFIG } from "./config";

/** Verify X-Shopify-Hmac-Sha256 (base64 HMAC-SHA256 of the raw body). */
export function verifyShopifyHmac(rawBody: string, hmacHeader: string | null | undefined, secret: string | undefined): boolean {
  if (!secret || !hmacHeader) return false;
  const digest = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  let given: Buffer;
  try {
    given = Buffer.from(hmacHeader, "base64");
  } catch {
    return false;
  }
  return given.length === digest.length && timingSafeEqual(given, digest);
}

/* Minimal shapes of the parts of the Shopify REST webhook payloads we read. */
export interface ShopifyLineItem {
  id?: number | string;
  quantity: number;
  price?: string;
  sku?: string | null;
  title?: string;
  gift_card?: boolean;
  total_discount?: string;
  discount_allocations?: Array<{ amount: string }>;
}
export interface ShopifyOrderPayload {
  id: number | string;
  created_at?: string;
  processed_at?: string;
  subtotal_price?: string;
  current_subtotal_price?: string;
  currency?: string;
  discount_codes?: Array<{ code: string }>;
  note_attributes?: Array<{ name: string; value: string }>;
  landing_site?: string | null;
  referring_site?: string | null;
  line_items?: ShopifyLineItem[];
  email?: string | null;
  name?: string;
  test?: boolean;
  cancelled_at?: string | null;
  admin_graphql_api_id?: string;
  /**
   * Read only to compare the buyer with the credited creator and their inviter (see buyerOf), and to tell
   * whether this was the buyer's first order (orders_count / number_of_orders, when the payload carries
   * one; see newCustomerFromPayload in invite-bonus.ts). Never stored, only the yes/no.
   */
  customer?: { id?: number | string | null; email?: string | null; first_name?: string | null; last_name?: string | null; orders_count?: number | string | null; number_of_orders?: number | string | null } | null;
  shipping_address?: { name?: string | null; first_name?: string | null; last_name?: string | null; address1?: string | null; address2?: string | null; zip?: string | null } | null;
}

/** The buyer of an order, as far as the payload says: email, name and shipping address. */
export function buyerOf(order: ShopifyOrderPayload): { email: string | null; name: string | null; address: { address1?: string | null; address2?: string | null; zip?: string | null } | null } {
  const ship = order.shipping_address ?? null;
  const join = (a?: string | null, b?: string | null) => [a, b].filter(Boolean).join(" ") || null;
  return {
    email: order.email ?? order.customer?.email ?? null,
    name: ship?.name ?? join(ship?.first_name, ship?.last_name) ?? join(order.customer?.first_name, order.customer?.last_name),
    address: ship ? { address1: ship.address1, address2: ship.address2, zip: ship.zip } : null,
  };
}
export interface ShopifyRefundPayload {
  id: number | string;
  order_id: number | string;
  created_at?: string;
  refund_line_items?: Array<{
    quantity: number;
    subtotal?: number | string;
    line_item?: ShopifyLineItem;
  }>;
}

export function toCents(v: string | number | null | undefined): number {
  if (v == null || v === "") return 0;
  const n = typeof v === "number" ? v : Number.parseFloat(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export function isBottleLine(li: ShopifyLineItem): boolean {
  if (li.gift_card) return false;
  if (toCents(li.price) <= 0) return false;
  const sku = (li.sku ?? "").toUpperCase();
  return !KEY_CONFIG.nonBottleSkuPrefixes.some((p) => sku.startsWith(p));
}

export function bottlesInOrder(order: ShopifyOrderPayload): number {
  return (order.line_items ?? []).filter(isBottleLine).reduce((s, li) => s + Math.max(0, li.quantity || 0), 0);
}

/** Net value = subtotal after discounts, before shipping and tax. */
export function orderNetCents(order: ShopifyOrderPayload): number {
  return toCents(order.subtotal_price ?? order.current_subtotal_price);
}

export interface AttributionSignal {
  /** Discount codes used, uppercased. */
  codes: string[];
  /** Creator word from the link cookie / cart attribute (or ?ref= on the landing URL). */
  vanity: string | null;
  postNumber: number | null;
  /** Where the shopper came from — fed to the coupon-site check. */
  referrer: string | null;
  landingSite: string | null;
}

function parseVanityRef(raw: string): { vanity: string; postNumber: number | null } | null {
  const v = raw.trim().toLowerCase().replace(/^\/+|\/+$/g, "");
  const m = /^([a-z]{3,20})(?:\/(\d{1,4}))?$/.exec(v);
  return m ? { vanity: m[1], postNumber: m[2] ? Number(m[2]) : null } : null;
}

/**
 * Pull attribution signals from an order. Priority is decided by the caller
 * (see leak.ts): the LINK gives the credit, the code only gives the discount.
 * The storefront writes the visited creator link into a cart attribute
 * (lbh_key = "jules" or "jules/3"); we also accept `?ref=` / `?key=` on the
 * landing URL.
 */
export function extractAttribution(order: ShopifyOrderPayload): AttributionSignal {
  const codes = (order.discount_codes ?? []).map((d) => d.code.trim().toUpperCase()).filter(Boolean);
  let ref: { vanity: string; postNumber: number | null } | null = null;
  for (const a of order.note_attributes ?? []) {
    if ((KEY_CONFIG.attributionAttributeKeys as readonly string[]).includes(a.name.trim().toLowerCase())) {
      ref = parseVanityRef(String(a.value ?? ""));
      if (ref) break;
    }
  }
  if (!ref && order.landing_site) {
    try {
      const u = new URL(order.landing_site, "https://x.invalid");
      const q = u.searchParams.get("ref") ?? u.searchParams.get("key");
      if (q) ref = parseVanityRef(q);
    } catch {
      /* ignore malformed landing urls */
    }
  }
  return {
    codes,
    vanity: ref?.vanity ?? null,
    postNumber: ref?.postNumber ?? null,
    referrer: order.referring_site?.trim() || null,
    landingSite: order.landing_site?.trim() || null,
  };
}

/** Net value and bottles refunded in one refund webhook. */
export function refundTotals(refund: ShopifyRefundPayload): { netCents: number; bottles: number } {
  let net = 0;
  let bottles = 0;
  for (const r of refund.refund_line_items ?? []) {
    net += toCents(r.subtotal);
    if (!r.line_item || isBottleLine(r.line_item)) bottles += Math.max(0, r.quantity || 0);
  }
  return { netCents: net, bottles };
}
