/**
 * Shopify request/response shapes added Dec 12 2026: placing a free draft as a real order, and
 * moving a trial code to a corrected email. Pure functions only; nothing is sent anywhere.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { draftOrderCompleteRequest, isOrderName, mockShopify, parseDraftOrderComplete, trialDiscountRetargetRequest } from "../src/lib/key/adapters/shopify";

test("draftOrderComplete: asks for the order's id and name; parses them (the order's, not the draft's)", () => {
  const req = draftOrderCompleteRequest("gid://shopify/DraftOrder/9");
  assert.match(req.query, /draftOrderComplete\(id: \$id\)/);
  assert.match(req.query, /order \{ id name \}/);
  assert.deepEqual(req.variables, { id: "gid://shopify/DraftOrder/9" });
  const ok = parseDraftOrderComplete({ data: { draftOrderComplete: { draftOrder: { id: "gid://shopify/DraftOrder/9", order: { id: "gid://shopify/Order/77", name: "#49400" } }, userErrors: [] } } });
  assert.deepEqual({ ok: ok.ok, id: ok.id, name: ok.name }, { ok: true, id: "gid://shopify/Order/77", name: "#49400" });
  assert.equal(isOrderName(ok.name), true);
  const refused = parseDraftOrderComplete({ data: { draftOrderComplete: { draftOrder: null, userErrors: [{ field: ["id"], message: "Draft order has already been completed" }] } } });
  assert.equal(refused.ok, false);
  assert.match(refused.message, /already been completed/);
  assert.equal(parseDraftOrderComplete({ data: { draftOrderComplete: { draftOrder: { id: "x", order: null }, userErrors: [] } } }).ok, false);
  assert.equal(parseDraftOrderComplete({ errors: [{ message: "Access denied" }] }).ok, false);
});

test("mock Shopify never claims an order was placed or a code moved in Shopify", async () => {
  const placed = await mockShopify.completeGiftBoxDraftOrder("gid://shopify/DraftOrder/9");
  assert.equal(placed.ok, false);
  assert.equal(placed.mock, true);
  const moved = await mockShopify.retargetTrialDiscount({ discountId: "d1", code: "TRIAL-AAAAAA", oldEmail: "a@x.comt", newEmail: "a@x.com" });
  assert.equal(moved.mock, true);
});

test("trial code retarget: same discount, new title, the right customer added and the wrong one removed", () => {
  const req = trialDiscountRetargetRequest("gid://shopify/DiscountCodeNode/5", "TRIAL-AAAAAA", "a@x.com", "gid://shopify/Customer/2", "gid://shopify/Customer/1");
  assert.match(req.query, /discountCodeBasicUpdate\(id: \$id/);
  const v = req.variables as { id: string; basicCodeDiscount: { title: string; code?: string; usageLimit?: number; customerSelection: { customers: { add: string[]; remove?: string[] } } } };
  assert.equal(v.id, "gid://shopify/DiscountCodeNode/5");
  assert.equal(v.basicCodeDiscount.title, "The Key trial · TRIAL-AAAAAA · a@x.com");
  assert.deepEqual(v.basicCodeDiscount.customerSelection, { customers: { add: ["gid://shopify/Customer/2"], remove: ["gid://shopify/Customer/1"] } });
  assert.equal(v.basicCodeDiscount.code, undefined, "the code itself is not touched");
  assert.equal(v.basicCodeDiscount.usageLimit, undefined, "its one use is not touched");
  const same = trialDiscountRetargetRequest("d", "TRIAL-B", "b@x.com", "gid://shopify/Customer/2", "gid://shopify/Customer/2").variables as typeof v;
  assert.deepEqual(same.basicCodeDiscount.customerSelection, { customers: { add: ["gid://shopify/Customer/2"] } });
  const none = trialDiscountRetargetRequest("d", "TRIAL-B", "b@x.com", "gid://shopify/Customer/2", null).variables as typeof v;
  assert.deepEqual(none.basicCodeDiscount.customerSelection, { customers: { add: ["gid://shopify/Customer/2"] } });
});
