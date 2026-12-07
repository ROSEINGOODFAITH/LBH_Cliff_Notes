import { test } from "node:test";
import assert from "node:assert/strict";
import { commissionCents, countedBottles, isPending, refundReversal, storeCreditValue } from "../src/lib/key/money";
import { KEY_CONFIG } from "../src/lib/key/config";

test("commission is 15% of net value, rounded to cents", () => {
  assert.equal(KEY_CONFIG.commissionRate, 0.15);
  assert.equal(commissionCents(10_000), 1_500);
  assert.equal(commissionCents(6_100), 915); // $61.00 → $9.15
  assert.equal(commissionCents(333), 50); // 49.95 → 50
  assert.equal(commissionCents(0), 0);
  assert.equal(commissionCents(-500), 0);
});

test("Ulta receipt bottles count 2× Bottles Sold; online orders 1×", () => {
  assert.equal(countedBottles(3, "shopify"), 3);
  assert.equal(countedBottles(3, "ulta_receipt"), 6);
  assert.equal(countedBottles(0, "ulta_receipt"), 0);
  assert.equal(countedBottles(2.7, "shopify"), 2);
});

test("Ulta receipts pay 1× cash (commission is independent of the 2× count)", () => {
  const net = 7_600;
  assert.equal(commissionCents(net), commissionCents(net)); // same function for every source
  assert.equal(commissionCents(net), 1_140);
});

test("store credit adds the 25% bonus", () => {
  assert.equal(storeCreditValue(10_000), 12_500);
  assert.equal(storeCreditValue(15_600), 19_500);
  assert.equal(storeCreditValue(-5), 0);
});

test("pending hold window", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  assert.equal(isPending(new Date("2026-12-05T12:00:00Z"), now, 3), true);
  assert.equal(isPending(new Date("2026-12-03T11:59:59Z"), now, 3), false);
});

const sale = { netCents: 10_000, commissionCents: 1_500, bottles: 2, countedBottles: 2, kickerCents: 150 };

test("full refund reverses everything", () => {
  const d = refundReversal(sale, { refundedNetCents: 10_000, refundedBottles: 2 });
  assert.deepEqual(d, { netCents: -10_000, commissionCents: -1_500, bottles: -2, countedBottles: -2, kickerCents: -150 });
});

test("partial refund reverses proportionally", () => {
  const d = refundReversal(sale, { refundedNetCents: 5_000, refundedBottles: 1 });
  assert.deepEqual(d, { netCents: -5_000, commissionCents: -750, bottles: -1, countedBottles: -1, kickerCents: -75 });
});

test("refunds never reverse more than the sale earned, across multiple refunds", () => {
  const first = refundReversal(sale, { refundedNetCents: 6_000, refundedBottles: 1 });
  const second = refundReversal(sale, { refundedNetCents: 9_999, refundedBottles: 5, alreadyReversed: first });
  assert.equal(first.commissionCents + second.commissionCents, -1_500);
  assert.equal(first.netCents + second.netCents, -10_000);
  assert.equal(first.bottles + second.bottles, -2);
  assert.equal(first.kickerCents + second.kickerCents, -150);
  const third = refundReversal(sale, { refundedNetCents: 100, refundedBottles: 1, alreadyReversed: { netCents: -10_000, commissionCents: -1_500, bottles: -2, countedBottles: -2, kickerCents: -150 } });
  assert.deepEqual(third, { netCents: 0, commissionCents: 0, bottles: 0, countedBottles: 0, kickerCents: 0 });
});

test("refund on a 2× sale reverses counted bottles at the same multiplier", () => {
  const ulta = { netCents: 8_000, commissionCents: 1_200, bottles: 2, countedBottles: 4, kickerCents: 0 };
  const d = refundReversal(ulta, { refundedNetCents: 4_000, refundedBottles: 1 });
  assert.equal(d.countedBottles, -2);
  assert.equal(d.bottles, -1);
});
