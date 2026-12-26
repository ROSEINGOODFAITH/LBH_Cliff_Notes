import assert from "node:assert/strict";
import { test } from "node:test";
import { adSource, checkProofs, hasHardProof } from "../src/lib/key/filter";

type P = { saleUrl: string | null; saleShot: string | null; lastSale: string | null; statsShot: string | null; skipSale: boolean; skipLastSale: boolean; skipStats: boolean };
const base: P = { saleUrl: null, saleShot: null, lastSale: null, statsShot: null, skipSale: true, skipLastSale: true, skipStats: true };
const proof = (v: Partial<P>) => {
  const c = checkProofs({ ...base, ...v });
  assert.ok(c.ok);
  return c.ok && hasHardProof(c.given);
};

test("real proof is a past sale or the 30-day stats; a typed answer alone is not", () => {
  assert.equal(proof({}), false);
  assert.equal(proof({ lastSale: "a lip oil, about 120" }), false);
  assert.equal(proof({ saleUrl: "https://www.tiktok.com/@a/video/1" }), true);
  assert.equal(proof({ saleShot: "x" }), true);
  assert.equal(proof({ statsShot: "x" }), true);
});

test("only our own paid tags are recorded, and only an ad id made of digits", () => {
  assert.equal(adSource({ source: "facebook", medium: "paid_social", ad: "120254952168380019" }), "Meta ad 120254952168380019");
  assert.equal(adSource({ source: "facebook", medium: "paid_social", ad: "<b>x</b>" }), "Meta ad");
  assert.equal(adSource({ source: "test_dev", medium: "qa", ad: "1" }), null);
  assert.equal(adSource({}), null);
});
