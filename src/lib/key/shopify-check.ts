/**
 * The Back Room's "Shopify check" and "Make codes real" — the pure parts
 * (unit tested in tests/key-shopify-check.test.ts). The network and the
 * database live in shopify-check-service.ts.
 *
 *  - which Admin API scopes The Key needs, and whether a token has them
 *    (in Shopify a write_* scope includes its read_*)
 *  - turning the check's HTTP answer into one plain-English line
 *  - which links still carry a pretend (mock) code and need a real one
 */
import { linkNeedsShopifyCode } from "./prebuilt";

/** The scopes The Key's Shopify adapter uses, in the order the card lists them. */
export const NEEDED_SCOPES = [
  { scope: "write_discounts", does: "make and switch off creator discount codes" },
  { scope: "write_draft_orders", does: "make gift box draft orders" },
  { scope: "read_customers", does: "find a customer for store credit" },
  { scope: "write_customers", does: "add a new customer for store credit" },
  { scope: "write_store_credit_account_transactions", does: "pay in store credit" },
] as const;

export type NeededScope = (typeof NEEDED_SCOPES)[number]["scope"];

export interface ScopeResult {
  scope: NeededScope;
  does: string;
  ok: boolean;
  /** Set when the scope is covered by its write_* scope rather than granted by name. */
  via: string | null;
}

/** Scopes in → one ✓/✗ per needed scope. A write_X grant satisfies read_X. */
export function evaluateScopes(granted: readonly string[]): ScopeResult[] {
  const have = new Set(granted.map((g) => g.trim().toLowerCase()).filter(Boolean));
  return NEEDED_SCOPES.map(({ scope, does }) => {
    if (have.has(scope)) return { scope, does, ok: true, via: null };
    const write = scope.startsWith("read_") ? `write_${scope.slice("read_".length)}` : null;
    if (write && have.has(write)) return { scope, does, ok: true, via: write };
    return { scope, does, ok: false, via: null };
  });
}

/* ------------------------------------------------------------- the check */

export interface ShopifyCheck {
  /** The token reached the store and Shopify answered. */
  connected: boolean;
  /** Which sign-in is set: the Dev Dashboard app (client ID/secret) or an old admin token. Never a value. */
  authMethod: "client_credentials" | "admin_token" | null;
  shopName: string | null;
  shopDomain: string | null;
  /** One line, why it did not connect (null when connected). Never contains the token. */
  reason: string | null;
  scopes: ScopeResult[];
  /** Connected and every needed scope is there. */
  allScopes: boolean;
  /** Connected and write_discounts is there: enough to make codes real. */
  canMakeCodes: boolean;
  /** KEY_MOCK=1 (or tests): every adapter is pretend. */
  testMode: boolean;
  webhookSecretSet: boolean;
  apiVersion: string;
}

export const SHOP_CHECK_QUERY = `query KeyShopifyCheck { shop { name myshopifyDomain } currentAppInstallation { accessScopes { handle } } }`;

export const SHOPIFY_NOT_SET_UP = "Shopify isn't set up in Vercel: add SHOPIFY_STORE_DOMAIN plus either SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET (new Dev Dashboard app) or SHOPIFY_ADMIN_TOKEN (old custom app).";

/**
 * The env vars the check needs, in plain English (null when Shopify can sign in).
 * Needs the store domain plus either an admin token or a client ID + secret.
 * Values are only tested for being there: never put in the message.
 */
export function missingEnvReason(env: { domain?: string | null; token?: string | null; clientId?: string | null; clientSecret?: string | null }): string | null {
  const has = (v?: string | null) => Boolean(v?.trim());
  const creds = has(env.token) || (has(env.clientId) && has(env.clientSecret));
  if (has(env.domain) && creds) return null;
  // Half of the Dev Dashboard pair: name the missing half.
  if (!has(env.token) && has(env.clientId) !== has(env.clientSecret)) {
    const half = has(env.clientId) ? "SHOPIFY_CLIENT_SECRET" : "SHOPIFY_CLIENT_ID";
    const other = has(env.clientId) ? "SHOPIFY_CLIENT_ID" : "SHOPIFY_CLIENT_SECRET";
    return `${half} is not set in Vercel (it goes with ${other})${has(env.domain) ? "" : ", and neither is SHOPIFY_STORE_DOMAIN"}.`;
  }
  if (creds) return "SHOPIFY_STORE_DOMAIN is not set in Vercel (like laurelbathhouse.myshopify.com).";
  return SHOPIFY_NOT_SET_UP;
}

/** An HTTP status that is not 200 → one line. */
export function httpReason(status: number): string {
  if (status === 401) return "Shopify turned the token down (401): it is wrong, was rotated, or the app was uninstalled.";
  if (status === 403) return "Shopify blocked the token (403): the app is not allowed to read this store.";
  if (status === 404) return "Shopify could not find that store (404): check SHOPIFY_STORE_DOMAIN and SHOPIFY_API_VERSION.";
  if (status === 402) return "Shopify says the store is frozen or unpaid (402).";
  if (status === 423) return "Shopify says the store is locked (423).";
  if (status === 429) return "Shopify is rate limiting right now (429). Check again in a minute.";
  if (status >= 500) return `Shopify had a problem on its side (${status}). Check again in a minute.`;
  return `Shopify answered with an error (${status}).`;
}

const clip = (t: string, n = 180) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** Shopify's JSON for SHOP_CHECK_QUERY → connected or a reason, plus the granted scope handles. */
export function parseShopCheck(json: unknown): { connected: boolean; shopName: string | null; shopDomain: string | null; scopes: string[]; reason: string | null } {
  const fail = (reason: string) => ({ connected: false, shopName: null, shopDomain: null, scopes: [], reason });
  const errs = (json as { errors?: unknown } | null)?.errors;
  if (errs) {
    const msg = typeof errs === "string" ? errs : Array.isArray(errs) ? errs.map((e) => (e as { message?: string })?.message ?? "error").join("; ") : "error";
    return fail(`Shopify said: ${clip(msg)}`);
  }
  const data = (json as { data?: { shop?: { name?: string; myshopifyDomain?: string } | null; currentAppInstallation?: { accessScopes?: Array<{ handle?: string }> } | null } } | null)?.data;
  if (!data?.shop?.name) return fail("Shopify answered, but sent no store details back.");
  const scopes = (data.currentAppInstallation?.accessScopes ?? []).map((s) => s?.handle ?? "").filter(Boolean);
  return { connected: true, shopName: data.shop.name, shopDomain: data.shop.myshopifyDomain ?? null, scopes, reason: null };
}

/** A thrown fetch error → one line (a timeout reads as such). */
export function networkReason(e: unknown, timeoutMs: number): string {
  const name = (e as { name?: string } | null)?.name;
  if (name === "AbortError" || name === "TimeoutError") return `Shopify did not answer within ${Math.round(timeoutMs / 1000)} seconds.`;
  const msg = e instanceof Error ? e.message : "";
  return `Could not reach Shopify${msg ? ` (${clip(msg, 120)})` : ""}. Check SHOPIFY_STORE_DOMAIN.`;
}

/** Put the pieces together into what the card shows. */
export function buildCheck(p: { connected: boolean; shopName: string | null; shopDomain: string | null; scopes: string[]; reason: string | null; testMode: boolean; webhookSecretSet: boolean; apiVersion: string; authMethod?: ShopifyCheck["authMethod"] }): ShopifyCheck {
  const scopes = evaluateScopes(p.connected ? p.scopes : []);
  const ok = (s: NeededScope) => scopes.some((r) => r.scope === s && r.ok);
  return {
    connected: p.connected,
    authMethod: p.authMethod ?? null,
    shopName: p.shopName,
    shopDomain: p.shopDomain,
    reason: p.connected ? null : (p.reason ?? "Not connected."),
    scopes,
    allScopes: p.connected && scopes.every((r) => r.ok),
    canMakeCodes: p.connected && ok("write_discounts"),
    testMode: p.testMode,
    webhookSecretSet: p.webhookSecretSet,
    apiVersion: p.apiVersion,
  };
}

/* ----------------------------------------------------- make codes real */

/** The mock adapter's ids look like "mock-discount-JULES". Real ones are gid://shopify/DiscountCodeNode/…. */
export function isMockDiscountId(id: string | null | undefined): boolean {
  return Boolean(id && id.startsWith("mock-"));
}

export interface LinkForRealCode {
  id: string;
  code: string;
  shopifyDiscountId: string | null;
  carriedFrom: string | null;
  disabledAt: Date | null;
  expiresAt: Date | null;
}

/** Why a link is on the list: it holds a pretend id, or no id at all (a real create failed earlier). */
export type RealCodeNeed = "pretend" | "missing";

/**
 * Which links need a real Shopify code: live now (not switched off, not
 * expired), made by The Key (never a carried-over code: those already exist in
 * Shopify, made by someone else), and holding a pretend id or none.
 */
export function pickLinksNeedingRealCodes<T extends LinkForRealCode>(links: readonly T[], now: Date = new Date()): Array<T & { need: RealCodeNeed }> {
  const out: Array<T & { need: RealCodeNeed }> = [];
  for (const l of links) {
    if (l.disabledAt) continue;
    if (l.expiresAt && l.expiresAt.getTime() <= now.getTime()) continue;
    if (l.carriedFrom || !linkNeedsShopifyCode(l)) continue;
    if (isMockDiscountId(l.shopifyDiscountId)) out.push({ ...l, need: "pretend" });
    else if (!l.shopifyDiscountId?.trim()) out.push({ ...l, need: "missing" });
  }
  return out;
}

/** The Key titles every code it makes "The Key · CODE" (see discountCreateRequest). */
export function madeByTheKey(title: string | null | undefined): boolean {
  return Boolean(title && title.startsWith("The Key · "));
}
