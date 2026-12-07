import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { bottlesInOrder, extractAttribution, orderNetCents, refundTotals, verifyShopifyHmac } from "../src/lib/key/shopify-order";
import { codeFor, displayLink, slugFor, validatePostUrl, validateVanity, vanityCandidates } from "../src/lib/key/vanity";
import { qrSvg } from "../src/lib/key/qr";

test("Shopify HMAC verification", () => {
  const body = JSON.stringify({ id: 1 });
  const secret = "shpss_test";
  const good = createHmac("sha256", secret).update(body, "utf8").digest("base64");
  assert.equal(verifyShopifyHmac(body, good, secret), true);
  assert.equal(verifyShopifyHmac(body + " ", good, secret), false);
  assert.equal(verifyShopifyHmac(body, good, "other"), false);
  assert.equal(verifyShopifyHmac(body, null, secret), false);
  assert.equal(verifyShopifyHmac(body, good, undefined), false);
  assert.equal(verifyShopifyHmac(body, "bm90LWEtaG1hYw==", secret), false);
});

const order = {
  id: 555,
  subtotal_price: "61.00",
  discount_codes: [{ code: "jules3" }],
  note_attributes: [{ name: "lbh_key", value: "dani/2" }],
  line_items: [
    { quantity: 2, price: "34.00", sku: "LBH-CS-50" },
    { quantity: 1, price: "0.00", sku: "LBH-MINI" },
    { quantity: 1, price: "5.00", sku: "GIFT-WRAP" },
    { quantity: 1, price: "25.00", gift_card: true },
  ],
};

test("net value = subtotal after discounts; bottles skip free, gift card and non-bottle SKUs", () => {
  assert.equal(orderNetCents(order), 6_100);
  assert.equal(bottlesInOrder(order), 2);
});

test("attribution signals: discount code + vanity cookie attribute", () => {
  const s = extractAttribution(order);
  assert.deepEqual(s.codes, ["JULES3"]);
  assert.equal(s.vanity, "dani");
  assert.equal(s.postNumber, 2);
});

test("attribution falls back to ?ref= on the landing URL", () => {
  const s = extractAttribution({ id: 1, landing_site: "/products/x?ref=jules" });
  assert.deepEqual(s, { codes: [], vanity: "jules", postNumber: null, referrer: null, landingSite: "/products/x?ref=jules" });
  assert.deepEqual(extractAttribution({ id: 2 }), { codes: [], vanity: null, postNumber: null, referrer: null, landingSite: null });
  assert.equal(extractAttribution({ id: 4, referring_site: " https://www.retailmenot.com/x " }).referrer, "https://www.retailmenot.com/x");
  assert.equal(extractAttribution({ id: 3, note_attributes: [{ name: "lbh_key", value: "<script>" }] }).vanity, null);
});

test("refund totals", () => {
  const t = refundTotals({
    id: 9,
    order_id: 555,
    refund_line_items: [
      { quantity: 1, subtotal: "30.50", line_item: { quantity: 2, price: "34.00", sku: "LBH-CS-50" } },
      { quantity: 1, subtotal: 5, line_item: { quantity: 1, price: "5.00", sku: "GIFT-WRAP" } },
    ],
  });
  assert.deepEqual(t, { netCents: 3_550, bottles: 1 });
});

test("vanity words, codes and per-post links", () => {
  assert.deepEqual(validateVanity("@Jules"), { ok: true, word: "jules" });
  assert.equal(validateVanity("ab").ok, false);
  assert.equal(validateVanity("checkout").ok, false);
  assert.equal(validateVanity("9lives").ok, false);
  assert.equal(validateVanity("jules3").ok, false); // digits would collide with per-post codes
  assert.deepEqual(vanityCandidates(["jules.wears.it", "jules.park"], "Jules Park").slice(0, 4), ["jules", "juleswearsit", "julespark", "julesx"]);
  assert.equal(vanityCandidates(["__99__"], null)[0], "memberx");
  assert.equal(codeFor("jules"), "JULES");
  assert.equal(codeFor("jules", 3), "JULES3");
  assert.equal(slugFor("jules", 3), "jules/3");
  assert.equal(displayLink("jules"), "laurelbathhouse.com/jules");
});

test("post URL validation per platform", () => {
  assert.equal(validatePostUrl("tiktok", "tiktok.com/@jules/video/123"), true);
  assert.equal(validatePostUrl("tiktok", "https://instagram.com/reel/abc"), false);
  assert.equal(validatePostUrl("instagram", "https://www.instagram.com/reel/abc/"), true);
  assert.equal(validatePostUrl("instagram", "https://instagram.com/jules"), false);
  assert.equal(validatePostUrl("tiktok", "not a url"), false);
});

test("QR is generated server-side as SVG", async () => {
  const svg = await qrSvg("https://laurelbathhouse.com/jules");
  assert.match(svg, /^<svg/);
  assert.match(svg, /<path/);
});
