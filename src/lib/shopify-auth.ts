/**
 * Shopify Admin API sign-in, shared by every Shopify call in the app (server only).
 *
 * Two ways to sign in, checked in this order:
 *  1. SHOPIFY_ADMIN_TOKEN: a permanent shpat_ token from an old admin-created
 *     custom app. Used as is.
 *  2. SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET: an app made in the Shopify Dev
 *     Dashboard and installed on the store. We trade them for a token with the
 *     client credentials grant (POST /admin/oauth/access_token). Tokens last
 *     about 24h, so one is kept in memory and swapped ~5 minutes before it ends.
 *
 * Both need SHOPIFY_STORE_DOMAIN ("laurelbathhouse.myshopify.com"; "laurelbathhouse"
 * or a pasted https:// address also works).
 *
 * Neither the secret nor any token is ever logged, returned in a message, or shown.
 * This file reads process.env directly (not getEnv) so it works in tests and at
 * build time without the rest of the env.
 */

type EnvLike = Record<string, string | undefined>;

export type ShopifyAuthMethod = "admin_token" | "client_credentials";

export class ShopifyAuthError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "ShopifyAuthError";
    this.status = status;
  }
}

const TOKEN_TIMEOUT_MS = 8_000;
/** Swap the token this long before Shopify says it ends. */
const REFRESH_EARLY_MS = 5 * 60_000;

// Trim, and drop wrapping quotes someone may paste in from a .env line.
const val = (env: EnvLike, name: string) => (env[name]?.trim() || "").replace(/^(['"])(.*)\1$/, "$2").trim();

/**
 * The store address as Shopify wants it: "your-store.myshopify.com".
 * Forgives https://, a trailing slash or path, capitals, and a bare handle ("your-store").
 */
export function normalizeShopDomain(raw: string | null | undefined): string | null {
  let d = (raw ?? "").trim().toLowerCase();
  if (!d) return null;
  d = d.replace(/^[a-z]+:\/\//, ""); // https:// or http://
  d = d.split(/[/?#]/)[0] ?? "";
  d = d.replace(/:\d+$/, "").replace(/\.+$/, "");
  if (!d) return null;
  if (!d.includes(".")) d = `${d}.myshopify.com`;
  return d;
}

/** SHOPIFY_STORE_DOMAIN, normalized (null when unset). */
export function shopifyStoreDomain(env: EnvLike = process.env): string | null {
  return normalizeShopDomain(env.SHOPIFY_STORE_DOMAIN);
}

/** Which sign-in is in use. The admin token wins when both are set. Null = no usable credentials. */
export function shopifyAuthMethod(env: EnvLike = process.env): ShopifyAuthMethod | null {
  if (val(env, "SHOPIFY_ADMIN_TOKEN")) return "admin_token";
  if (val(env, "SHOPIFY_CLIENT_ID") && val(env, "SHOPIFY_CLIENT_SECRET")) return "client_credentials";
  return null;
}

/** True when the store domain AND (an admin token OR a client ID + secret) are set. */
export function shopifyConfigured(env: EnvLike = process.env): boolean {
  return Boolean(shopifyStoreDomain(env) && shopifyAuthMethod(env));
}

/* ------------------------------------------------------------ token cache */

interface CachedToken {
  key: string; // domain + client id, so a changed env never reuses an old token
  token: string;
  expiresAt: number; // ms since epoch
}

let cached: CachedToken | null = null;
let inflight: { key: string; promise: Promise<string> } | null = null;

/** Swappable for tests: fetch and the clock. */
const deps = {
  fetch: (url: string, init: RequestInit) => globalThis.fetch(url, init),
  now: () => Date.now(),
};

/** Tests only: swap fetch / the clock. Pass nothing to restore the real ones. */
export function __setShopifyAuthDepsForTests(d: Partial<typeof deps> = {}) {
  deps.fetch = d.fetch ?? ((url, init) => globalThis.fetch(url, init));
  deps.now = d.now ?? (() => Date.now());
}

/** Forget the kept token (and any fetch in flight), so the next call gets a fresh one. */
export function clearShopifyTokenCache() {
  cached = null;
  inflight = null;
}

const DENIED = "Shopify turned down the client ID/secret, or the app isn't installed on the store.";

async function fetchClientCredentialsToken(domain: string, clientId: string, clientSecret: string): Promise<{ token: string; expiresInSec: number }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TOKEN_TIMEOUT_MS);
  let res: Response;
  try {
    res = await deps.fetch(`https://${domain}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret }).toString(),
      cache: "no-store",
      signal: ctl.signal,
    });
  } catch (e) {
    const name = (e as { name?: string } | null)?.name;
    if (name === "AbortError" || name === "TimeoutError") throw new ShopifyAuthError(`Shopify did not hand over a token within ${TOKEN_TIMEOUT_MS / 1000} seconds.`);
    throw new ShopifyAuthError("Could not reach Shopify to get a token. Check SHOPIFY_STORE_DOMAIN.");
  } finally {
    clearTimeout(timer);
  }

  // Only ever look at the body for a known error word; never echo it back.
  const text = await res.text().catch(() => "");
  if (!res.ok) {
    if (/shop_not_permitted/i.test(text)) {
      throw new ShopifyAuthError("Shopify says this app can't sign in to this store (shop_not_permitted): the app and the store must be in the same Dev Dashboard organization.", res.status);
    }
    if (/invalid client secret/i.test(text)) throw new ShopifyAuthError("Shopify says the client secret is wrong. Copy SHOPIFY_CLIENT_SECRET again from Dev Dashboard → your app → Settings, then redeploy.", res.status);
    if (/application_cannot_be_found/i.test(text)) throw new ShopifyAuthError("Shopify doesn't recognise the client ID. Copy SHOPIFY_CLIENT_ID again from Dev Dashboard → your app → Settings, then redeploy.", res.status);
    if (res.status === 400 || res.status === 401 || res.status === 403) throw new ShopifyAuthError(DENIED, res.status);
    if (res.status === 404) throw new ShopifyAuthError("Shopify could not find that store (404). Check SHOPIFY_STORE_DOMAIN.", res.status);
    if (res.status === 429) throw new ShopifyAuthError("Shopify is rate limiting token requests right now (429). Try again in a minute.", res.status);
    if (res.status >= 500) throw new ShopifyAuthError(`Shopify had a problem giving out a token (${res.status}). Try again in a minute.`, res.status);
    throw new ShopifyAuthError(`Shopify would not give out a token (${res.status}).`, res.status);
  }
  let json: { access_token?: unknown; expires_in?: unknown } | null = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  const token = typeof json?.access_token === "string" ? json.access_token.trim() : "";
  if (!token) throw new ShopifyAuthError("Shopify answered the token request but sent no token back.");
  const exp = Number(json?.expires_in);
  return { token, expiresInSec: Number.isFinite(exp) && exp > 0 ? exp : 86_399 };
}

/**
 * The token to send as X-Shopify-Access-Token.
 * Admin token set → that. Otherwise a client-credentials token, kept in memory
 * until ~5 min before it ends; calls made at the same time share one request.
 * `forceRefresh` skips the kept token (used after a 401, and by the Shopify check).
 */
export async function getShopifyAdminToken(opts: { forceRefresh?: boolean; env?: EnvLike } = {}): Promise<string> {
  const env = opts.env ?? process.env;
  const staticToken = val(env, "SHOPIFY_ADMIN_TOKEN");
  if (staticToken) return staticToken;

  const domain = shopifyStoreDomain(env);
  const clientId = val(env, "SHOPIFY_CLIENT_ID");
  const clientSecret = val(env, "SHOPIFY_CLIENT_SECRET");
  if (!domain || !clientId || !clientSecret) {
    throw new ShopifyAuthError("Shopify isn't set up: add SHOPIFY_STORE_DOMAIN plus either SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET, or SHOPIFY_ADMIN_TOKEN.");
  }
  const key = `${domain}|${clientId}`;

  if (!opts.forceRefresh) {
    if (cached && cached.key === key && deps.now() < cached.expiresAt - REFRESH_EARLY_MS) return cached.token;
    if (inflight && inflight.key === key) return inflight.promise;
  }

  const promise = (async () => {
    const { token, expiresInSec } = await fetchClientCredentialsToken(domain, clientId, clientSecret);
    cached = { key, token, expiresAt: deps.now() + expiresInSec * 1000 };
    return token;
  })();
  const mine = { key, promise };
  inflight = mine;
  try {
    return await promise;
  } finally {
    if (inflight === mine) inflight = null;
  }
}

/**
 * Run one Admin API call with the token. If it comes back 401 while signed in
 * with the Dev Dashboard app, drop the kept token, get a fresh one, and try once more.
 */
export async function withShopifyToken(call: (token: string) => Promise<Response>, opts: { forceRefresh?: boolean; env?: EnvLike } = {}): Promise<Response> {
  const env = opts.env ?? process.env;
  const res = await call(await getShopifyAdminToken({ env, forceRefresh: opts.forceRefresh }));
  if (res.status !== 401 || shopifyAuthMethod(env) !== "client_credentials") return res;
  clearShopifyTokenCache();
  return call(await getShopifyAdminToken({ env, forceRefresh: true }));
}

/** Plain-English name for the sign-in method (never a value). */
export function shopifyAuthLabel(method: ShopifyAuthMethod | null): string | null {
  if (method === "client_credentials") return "Signed in with the Dev Dashboard app";
  if (method === "admin_token") return "Signed in with an admin token";
  return null;
}
