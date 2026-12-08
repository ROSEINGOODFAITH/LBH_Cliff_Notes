/**
 * The Back Room's Shopify check and "Make codes real" (server only).
 *
 * The check is read-only and runs even in test mode (KEY_MOCK=1): it asks
 * Shopify who the token belongs to and which scopes it has. The token (an admin
 * token, or one traded for the Dev Dashboard app's client ID/secret — see
 * src/lib/shopify-auth.ts) is only ever sent to Shopify in the request header —
 * never logged, returned or shown.
 *
 * "Make codes real" creates the real Shopify discount for every live link that
 * still holds a pretend (mock) id or none, through the real adapter with the
 * same settings a new link gets. It refuses to run in test mode. Shopify keeps
 * codes unique, so it never makes a duplicate: a code that is already there is
 * adopted when The Key made it ("The Key · CODE") and left alone otherwise.
 */
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { keyLinks } from "@/db/schema";
import { KEY_CONFIG } from "./config";
import { adminGraphqlUrl, envSet, findDiscountByCode, keyMockMode, keyShopify, shopifyApiVersion } from "./adapters";
import { buildCheck, httpReason, madeByTheKey, missingEnvReason, networkReason, parseShopCheck, pickLinksNeedingRealCodes, SHOP_CHECK_QUERY, SHOPIFY_NOT_SET_UP, type RealCodeNeed, type ShopifyCheck } from "./shopify-check";
import { ShopifyAuthError, shopifyAuthMethod, shopifyStoreDomain, withShopifyToken } from "../shopify-auth";

const CHECK_TIMEOUT_MS = 8_000;

export async function runShopifyCheck(): Promise<ShopifyCheck> {
  const authMethod = shopifyAuthMethod();
  const base = { testMode: keyMockMode(), webhookSecretSet: envSet("SHOPIFY_WEBHOOK_SECRET"), apiVersion: shopifyApiVersion(), authMethod };
  const fail = (reason: string) => buildCheck({ ...base, connected: false, shopName: null, shopDomain: null, scopes: [], reason });
  const missing = missingEnvReason({
    domain: process.env.SHOPIFY_STORE_DOMAIN,
    token: process.env.SHOPIFY_ADMIN_TOKEN,
    clientId: process.env.SHOPIFY_CLIENT_ID,
    clientSecret: process.env.SHOPIFY_CLIENT_SECRET,
  });
  const domain = shopifyStoreDomain();
  if (missing || !domain) return fail(missing ?? SHOPIFY_NOT_SET_UP);

  try {
    // Fresh token each check, so scopes changed in Shopify show up right away.
    const res = await withShopifyToken(
      async (token) => {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), CHECK_TIMEOUT_MS);
        try {
          return await fetch(adminGraphqlUrl(domain), {
            method: "POST",
            headers: { "content-type": "application/json", "x-shopify-access-token": token },
            body: JSON.stringify({ query: SHOP_CHECK_QUERY }),
            cache: "no-store",
            signal: ctl.signal,
          });
        } finally {
          clearTimeout(timer);
        }
      },
      { forceRefresh: authMethod === "client_credentials" },
    );
    if (!res.ok) return fail(httpReason(res.status));
    const json: unknown = await res.json().catch(() => null);
    return buildCheck({ ...base, ...parseShopCheck(json) });
  } catch (e) {
    // Token-request failures already read as one plain line, without the secret.
    if (e instanceof ShopifyAuthError) return fail(e.message);
    return fail(networkReason(e, CHECK_TIMEOUT_MS));
  }
}

/* ----------------------------------------------------- make codes real */

/** Live links made by The Key that still hold a pretend id or none. */
export async function linksNeedingRealCodes(now = new Date()) {
  const rows = await db
    .select({ id: keyLinks.id, code: keyLinks.code, shopifyDiscountId: keyLinks.shopifyDiscountId, carriedFrom: keyLinks.carriedFrom, disabledAt: keyLinks.disabledAt, expiresAt: keyLinks.expiresAt })
    .from(keyLinks)
    .where(and(isNull(keyLinks.disabledAt), isNull(keyLinks.carriedFrom)));
  return pickLinksNeedingRealCodes(rows, now);
}

export async function pretendCodeCount(now = new Date()): Promise<{ total: number; pretend: number; missing: number }> {
  const list = await linksNeedingRealCodes(now);
  const pretend = list.filter((l) => l.need === "pretend").length;
  return { total: list.length, pretend, missing: list.length - pretend };
}

export interface MakeRealOutcome {
  code: string;
  need: RealCodeNeed;
  result: "made" | "adopted" | "skipped" | "failed";
  message: string;
}

export interface MakeRealResult {
  ok: boolean;
  /** Set when nothing ran (test mode, Shopify not ready). */
  refused: string | null;
  outcomes: MakeRealOutcome[];
  /** Codes not tried this time (the per-press limit); press again. */
  left: number;
}

/** Per press: keep each press well inside a server action's time limit. */
const MAX_PER_RUN = 40;
const TIME_BUDGET_MS = 45_000;

export async function makeCodesReal(now = new Date()): Promise<MakeRealResult> {
  const refuse = (refused: string): MakeRealResult => ({ ok: false, refused, outcomes: [], left: 0 });
  if (keyMockMode()) return refuse("Test mode is on, so codes stay pretend. Turn KEY_MOCK off in Vercel first.");
  const shopify = keyShopify();
  if (!shopify.live) return refuse(SHOPIFY_NOT_SET_UP);
  const check = await runShopifyCheck();
  if (!check.canMakeCodes) return refuse(check.connected ? "The Shopify app is missing write_discounts." : `Shopify check failed: ${check.reason}`);

  const list = await linksNeedingRealCodes(now);
  const started = Date.now();
  const outcomes: MakeRealOutcome[] = [];
  let tried = 0;
  for (const link of list) {
    if (tried >= MAX_PER_RUN || Date.now() - started > TIME_BUDGET_MS) break;
    tried++;
    const out = (result: MakeRealOutcome["result"], message: string) => outcomes.push({ code: link.code, need: link.need, result, message });
    // Only overwrite the id the row held when we read it, so two presses at once cannot fight.
    const save = async (realId: string) => {
      const sameAsRead = link.shopifyDiscountId === null ? isNull(keyLinks.shopifyDiscountId) : eq(keyLinks.shopifyDiscountId, link.shopifyDiscountId);
      const [row] = await db
        .update(keyLinks)
        .set({ shopifyDiscountId: realId })
        .where(and(eq(keyLinks.id, link.id), isNull(keyLinks.carriedFrom), sameAsRead))
        .returning({ id: keyLinks.id });
      return Boolean(row);
    };
    try {
      // Same settings a new link gets (see shopifyCodeForNewLink): shopper discount, starts now, the link's own end date.
      const res = await shopify.createDiscountCode({ code: link.code, percentOff: KEY_CONFIG.shopperDiscountRate, startsAt: now, endsAt: link.expiresAt });
      if (!res.ok) {
        out("failed", res.message || "Shopify did not make the code.");
        continue;
      }
      if (res.ref) {
        const saved = await save(res.ref);
        out(saved ? "made" : "skipped", saved ? "Made in Shopify." : "Made in Shopify, but this code changed here meanwhile, so the id was not saved.");
        continue;
      }
      // The code already exists in Shopify (made by an earlier press, or by someone else). Never make a second one.
      const found = await findDiscountByCode(link.code);
      if (!found.ok) out("failed", `Already exists in Shopify, but its id could not be looked up: ${found.message}`);
      else if (!found.id) out("failed", "Shopify said the code exists but could not find it.");
      else if (!madeByTheKey(found.title)) out("skipped", `Already exists in Shopify and was not made by The Key${found.title ? ` (“${found.title}”)` : ""}, so it was left alone.`);
      else out((await save(found.id)) ? "adopted" : "skipped", "Already in Shopify from an earlier run; saved its id.");
    } catch (e) {
      out("failed", e instanceof Error ? e.message : "Something went wrong.");
    }
  }
  return { ok: outcomes.every((o) => o.result !== "failed"), refused: null, outcomes, left: list.length - tried };
}

/** The result in one line for the page banner. */
export function makeRealSummary(r: MakeRealResult): string {
  if (r.refused) return `Nothing changed. ${r.refused}`;
  if (!r.outcomes.length) return "Every live code is already real. Nothing to do.";
  const count = (k: MakeRealOutcome["result"]) => r.outcomes.filter((o) => o.result === k).length;
  const made = count("made") + count("adopted");
  const parts = [`${made} made real`, `${count("skipped")} skipped`, `${count("failed")} failed`];
  const detail = r.outcomes
    .filter((o) => o.result !== "made")
    .slice(0, 8)
    .map((o) => `${o.code}: ${o.message}`)
    .join(" · ");
  return `${parts.join(" · ")}.${r.left ? ` ${r.left} still to go — press again.` : ""}${detail ? ` ${detail}` : ""}`;
}
