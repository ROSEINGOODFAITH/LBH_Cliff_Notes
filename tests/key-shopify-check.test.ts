import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCheck, evaluateScopes, httpReason, isMockDiscountId, madeByTheKey, missingEnvReason, NEEDED_SCOPES, networkReason, parseShopCheck, pickLinksNeedingRealCodes } from "../src/lib/key/shopify-check";
import { discountByCodeRequest, mockShopify, parseDiscountByCode } from "../src/lib/key/adapters/shopify";

const ALL = ["write_discounts", "write_draft_orders", "read_customers", "write_customers", "write_store_credit_account_transactions"];
const byScope = (granted: string[]) => Object.fromEntries(evaluateScopes(granted).map((r) => [r.scope, r]));

test("evaluateScopes: every needed scope granted → all ✓, listed in order", () => {
  const r = evaluateScopes(ALL);
  assert.deepEqual(r.map((x) => x.scope), NEEDED_SCOPES.map((x) => x.scope));
  assert.ok(r.every((x) => x.ok && x.via === null));
});

test("evaluateScopes: write_customers satisfies read_customers", () => {
  const r = byScope(["write_discounts", "write_customers"]);
  assert.equal(r.read_customers.ok, true);
  assert.equal(r.read_customers.via, "write_customers");
  assert.equal(r.write_customers.ok, true);
  assert.equal(r.write_customers.via, null);
});

test("evaluateScopes: read never satisfies write, and missing scopes are ✗", () => {
  const r = byScope(["read_discounts", "read_customers", "read_draft_orders"]);
  assert.equal(r.write_discounts.ok, false);
  assert.equal(r.write_draft_orders.ok, false);
  assert.equal(r.write_customers.ok, false);
  assert.equal(r.read_customers.ok, true);
  assert.equal(r.read_customers.via, null);
  assert.equal(r.write_store_credit_account_transactions.ok, false);
});

test("evaluateScopes: empty and messy input", () => {
  assert.ok(evaluateScopes([]).every((x) => !x.ok));
  assert.equal(byScope([" WRITE_DISCOUNTS ", ""]).write_discounts.ok, true);
});

test("buildCheck: canMakeCodes needs a connection and write_discounts; not connected shows no scopes", () => {
  const base = { shopName: "Shop", shopDomain: "shop.myshopify.com", reason: null, testMode: true, webhookSecretSet: false, apiVersion: "2025-10" };
  const ok = buildCheck({ ...base, connected: true, scopes: ALL });
  assert.equal(ok.canMakeCodes, true);
  assert.equal(ok.allScopes, true);
  const noDiscounts = buildCheck({ ...base, connected: true, scopes: ["write_customers"] });
  assert.equal(noDiscounts.canMakeCodes, false);
  assert.equal(noDiscounts.allScopes, false);
  const down = buildCheck({ ...base, connected: false, scopes: ALL, reason: "nope" });
  assert.equal(down.canMakeCodes, false);
  assert.equal(down.reason, "nope");
  assert.ok(down.scopes.every((s) => !s.ok));
});

test("parseShopCheck: shop + scopes, GraphQL errors, empty answer", () => {
  const good = parseShopCheck({ data: { shop: { name: "Laurel", myshopifyDomain: "x.myshopify.com" }, currentAppInstallation: { accessScopes: [{ handle: "write_discounts" }, { handle: "write_customers" }] } } });
  assert.deepEqual(good, { connected: true, shopName: "Laurel", shopDomain: "x.myshopify.com", scopes: ["write_discounts", "write_customers"], reason: null });
  const err = parseShopCheck({ errors: [{ message: "Access denied" }] });
  assert.equal(err.connected, false);
  assert.match(err.reason!, /Access denied/);
  assert.equal(parseShopCheck(null).connected, false);
  assert.equal(parseShopCheck({ data: { shop: null } }).connected, false);
});

test("missingEnvReason / httpReason / networkReason: one plain line, never the token", () => {
  assert.equal(missingEnvReason({ domain: "x.myshopify.com", token: "shpat_secret" }), null);
  assert.equal(missingEnvReason({ domain: "x.myshopify.com", clientId: "id", clientSecret: "sec" }), null);
  assert.equal(missingEnvReason({ domain: "https://x.myshopify.com/", token: "t" }), null); // normalized, not refused
  assert.equal(missingEnvReason({ domain: "", token: "" }), "Shopify isn't set up in Vercel: add SHOPIFY_STORE_DOMAIN plus either SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET (new Dev Dashboard app) or SHOPIFY_ADMIN_TOKEN (old custom app).");
  assert.match(missingEnvReason({ domain: "x.myshopify.com", token: " " })!, /^Shopify isn't set up in Vercel/);
  assert.match(missingEnvReason({ domain: "x.myshopify.com", clientId: "id" })!, /^SHOPIFY_CLIENT_SECRET is not set in Vercel \(it goes with SHOPIFY_CLIENT_ID\)\.$/);
  assert.match(missingEnvReason({ domain: "", clientSecret: "sec" })!, /^SHOPIFY_CLIENT_ID is not set.*SHOPIFY_STORE_DOMAIN/);
  assert.match(missingEnvReason({ domain: "", clientId: "id", clientSecret: "sec" })!, /^SHOPIFY_STORE_DOMAIN is not set/);
  assert.ok(!String(missingEnvReason({ domain: "", token: "shpat_secret" })).includes("shpat_secret"));
  assert.ok(!String(missingEnvReason({ domain: "", clientId: "the-id", clientSecret: "the-secret" })).includes("the-secret"));
  assert.match(httpReason(401), /401/);
  assert.match(httpReason(404), /SHOPIFY_STORE_DOMAIN/);
  assert.match(httpReason(503), /503/);
  const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
  assert.equal(networkReason(abort, 8000), "Shopify did not answer within 8 seconds.");
  assert.match(networkReason(new Error("fetch failed"), 8000), /Could not reach Shopify \(fetch failed\)/);
});

test("isMockDiscountId matches what the mock adapter returns, not real ids", async () => {
  const res = await mockShopify.createDiscountCode({ code: "JULES", percentOff: 0.1, startsAt: new Date(), endsAt: null });
  assert.equal(isMockDiscountId(res.ref), true);
  assert.equal(isMockDiscountId("gid://shopify/DiscountCodeNode/123"), false);
  assert.equal(isMockDiscountId(null), false);
  assert.equal(isMockDiscountId(""), false);
});

test("pickLinksNeedingRealCodes: mock id + live + not carried", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const later = new Date("2026-12-20T00:00:00Z");
  const earlier = new Date("2026-12-01T00:00:00Z");
  const link = (id: string, over: Partial<{ code: string; shopifyDiscountId: string | null; carriedFrom: string | null; disabledAt: Date | null; expiresAt: Date | null }> = {}) => ({
    id,
    code: id.toUpperCase(),
    shopifyDiscountId: `mock-discount-${id.toUpperCase()}`,
    carriedFrom: null,
    disabledAt: null,
    expiresAt: null,
    ...over,
  });
  const picked = pickLinksNeedingRealCodes(
    [
      link("main"), // pretend, no end date → yes
      link("post", { expiresAt: later }), // pretend per-post code still live → yes
      link("missing", { shopifyDiscountId: null }), // never made it to Shopify → yes (missing)
      link("real", { shopifyDiscountId: "gid://shopify/DiscountCodeNode/9" }), // already real → no
      link("expired", { expiresAt: earlier }), // expired → no
      link("endsnow", { expiresAt: now }), // ends exactly now → no
      link("off", { disabledAt: earlier }), // switched off → no
      link("sa", { carriedFrom: "simple_affiliate", shopifyDiscountId: null }), // carried over → never
      link("sa2", { carriedFrom: "existing" }), // carried, even holding a mock id → never
    ],
    now,
  );
  assert.deepEqual(
    picked.map((l) => [l.id, l.need]),
    [
      ["main", "pretend"],
      ["post", "pretend"],
      ["missing", "missing"],
    ],
  );
});

test("discountByCodeRequest / parseDiscountByCode / madeByTheKey", () => {
  const req = discountByCodeRequest("JULES");
  assert.match(req.query, /codeDiscountNodeByCode\(code: \$code\)/);
  assert.deepEqual(req.variables, { code: "JULES" });
  assert.deepEqual(parseDiscountByCode({ data: { codeDiscountNodeByCode: { id: "gid://shopify/DiscountCodeNode/1", codeDiscount: { title: "The Key · JULES" } } } }), {
    ok: true,
    id: "gid://shopify/DiscountCodeNode/1",
    title: "The Key · JULES",
    message: "ok",
  });
  assert.deepEqual(parseDiscountByCode({ data: { codeDiscountNodeByCode: null } }), { ok: true, id: null, title: null, message: "Not in Shopify." });
  assert.equal(parseDiscountByCode({ errors: [{ message: "Throttled" }] }).ok, false);
  assert.equal(parseDiscountByCode({}).ok, false);
  assert.equal(madeByTheKey("The Key · JULES"), true);
  assert.equal(madeByTheKey("Simple Affiliate JULES"), false);
  assert.equal(madeByTheKey(null), false);
});
