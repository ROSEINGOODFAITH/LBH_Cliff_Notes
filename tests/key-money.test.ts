import { test } from "node:test";
import assert from "node:assert/strict";
import { adjustmentStatus, bottlesSold, centsToDecimal, commissionCents, commissionRateFor, isPending, payableNow, receiptCommissionCents, refundReversal, settleMemberPayout, storeCreditValue, summarizeEarnings } from "../src/lib/key/money";
import { KEY_CONFIG } from "../src/lib/key/config";

test("commission is 15% of net value, rounded to cents", () => {
  assert.equal(KEY_CONFIG.commissionRate, 0.15);
  assert.equal(KEY_CONFIG.shopperDiscountRate, 0.1);
  assert.equal(commissionCents(10_000), 1_500);
  assert.equal(commissionCents(6_100), 915); // $61.00 → $9.15
  assert.equal(commissionCents(333), 50); // 49.95 → 50
  assert.equal(commissionCents(0), 0);
  assert.equal(commissionCents(-500), 0);
});

test("an approved Ulta receipt pays 25% of the receipt; link and code sales stay 15%", () => {
  assert.equal(KEY_CONFIG.ultaReceiptCommissionRate, 0.25);
  assert.equal(KEY_CONFIG.commissionRate, 0.15);
  // 25% applies only to Ulta receipts.
  assert.equal(commissionRateFor("ulta_receipt"), 0.25);
  assert.equal(commissionRateFor("shopify"), 0.15);
  assert.equal(commissionRateFor("adjustment"), 0.15);
  assert.equal(commissionRateFor("instore_video"), 0.15); // the in-store bonus is a flat amount, never a rate
  assert.equal(receiptCommissionCents(10_000), 2_500);
  assert.equal(receiptCommissionCents(3_800), 950); // one bottle at the fallback price
  assert.equal(receiptCommissionCents(6_100), 1_525);
  assert.equal(receiptCommissionCents(333), 83); // 83.25 → 83
  assert.equal(receiptCommissionCents(0), 0);
  assert.equal(receiptCommissionCents(-500), 0);
  // The same $61.00 through a link or code still earns 15%.
  assert.equal(commissionCents(6_100), 915);
  assert.equal(commissionCents(6_100, commissionRateFor("shopify")), 915);
  // A refund takes back what the sale actually earned, at whatever rate it was credited.
  const receiptSale = { netCents: 6_100, commissionCents: receiptCommissionCents(6_100), bottles: 2 };
  assert.deepEqual(refundReversal(receiptSale, { refundedNetCents: 6_100, refundedBottles: 2 }), { netCents: -6_100, commissionCents: -1_525, bottles: -2 });
});

test("every bottle counts once — online order or Ulta receipt alike", () => {
  assert.equal(bottlesSold(3), 3);
  assert.equal(bottlesSold(2.7), 2);
  assert.equal(bottlesSold(0), 0);
  assert.equal(bottlesSold(-4), 0);
  assert.equal(bottlesSold(Number.NaN), 0);
  // The old 2× Ulta rule is gone from config entirely.
  assert.equal("ultaBottleMultiplier" in KEY_CONFIG, false);
});

test("store credit adds the 25% bonus", () => {
  assert.equal(storeCreditValue(10_000), 12_500);
  assert.equal(storeCreditValue(15_600), 19_500);
  assert.equal(storeCreditValue(-5), 0);
  assert.equal(centsToDecimal(12_345), "123.45");
});

const sale = { netCents: 6_100, commissionCents: 915, bottles: 2 };

test("full refund reverses everything the sale earned", () => {
  assert.deepEqual(refundReversal(sale, { refundedNetCents: 6_100, refundedBottles: 2 }), { netCents: -6_100, commissionCents: -915, bottles: -2 });
});

test("partial refund reverses commission in proportion and bottles by quantity", () => {
  const r = refundReversal(sale, { refundedNetCents: 3_050, refundedBottles: 1 });
  assert.deepEqual(r, { netCents: -3_050, commissionCents: -458, bottles: -1 });
});

test("two partial refunds never reverse more than the sale earned", () => {
  const first = refundReversal(sale, { refundedNetCents: 3_050, refundedBottles: 1 });
  const second = refundReversal(sale, { refundedNetCents: 3_050, refundedBottles: 1, alreadyReversed: first });
  assert.equal(first.commissionCents + second.commissionCents, -915);
  assert.equal(first.bottles + second.bottles, -2);
  const third = refundReversal(sale, { refundedNetCents: 500, refundedBottles: 1, alreadyReversed: { netCents: -6_100, commissionCents: -915, bottles: -2 } });
  assert.deepEqual(third, { netCents: 0, commissionCents: 0, bottles: 0 });
});

test("over-refund is clamped to what is left", () => {
  const r = refundReversal(sale, { refundedNetCents: 99_999, refundedBottles: 9 });
  assert.deepEqual(r, { netCents: -6_100, commissionCents: -915, bottles: -2 });
});

test("a refund follows its sale: held stays held, rejected stays rejected", () => {
  assert.equal(adjustmentStatus("credited"), "credited");
  assert.equal(adjustmentStatus("held"), "held");
  assert.equal(adjustmentStatus("rejected"), "rejected");
});

const now = new Date("2026-12-10T00:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

test("earnings: pending inside the 3-day hold, payable after, held/rejected count for nothing", () => {
  const s = summarizeEarnings(
    [
      { commissionCents: 1_000, orderedAt: daysAgo(10), status: "credited", paid: true },
      { commissionCents: 900, orderedAt: daysAgo(5), status: "credited", paid: false },
      { commissionCents: 550, orderedAt: daysAgo(1), status: "credited", paid: false },
      { commissionCents: 4_000, orderedAt: daysAgo(6), status: "held", paid: false },
      { commissionCents: 7_000, orderedAt: daysAgo(6), status: "rejected", paid: false },
    ],
    now,
  );
  assert.deepEqual(s, { totalCents: 2_450, pendingCents: 550, payableCents: 900, paidCents: 1_000 });
  assert.equal(isPending(daysAgo(2), now), true);
  assert.equal(isPending(daysAgo(3), now), false);
});

test("refund AFTER payout: the reversal comes out of future earnings", () => {
  const paidSale = { commissionCents: 915, orderedAt: daysAgo(30), status: "credited", paid: true };
  const refund = { commissionCents: -915, orderedAt: daysAgo(30), status: "credited", paid: false }; // carries the sale's date
  // Nothing new earned yet → balance is negative, nothing goes out.
  const a = summarizeEarnings([paidSale, refund], now);
  assert.equal(a.payableCents, -915);
  assert.equal(a.totalCents, 0);
  assert.equal(payableNow(a.payableCents), 0);
  // New earnings first fill the hole, the rest is payable.
  const b = summarizeEarnings([paidSale, refund, { commissionCents: 1_500, orderedAt: daysAgo(5), status: "credited", paid: false }], now);
  assert.equal(b.payableCents, 585);
  assert.equal(payableNow(b.payableCents), 585);
});

test("refund of a sale still in its hold window shrinks what is pending — never a negative payable", () => {
  const saleRow = { commissionCents: 915, orderedAt: daysAgo(1), status: "credited", paid: false };
  const partial = { commissionCents: -458, orderedAt: daysAgo(1), status: "credited", paid: false };
  assert.deepEqual(summarizeEarnings([saleRow, partial], now), { totalCents: 457, pendingCents: 457, payableCents: 0, paidCents: 0 });
  // Three days on, the pair matures together.
  const later = new Date(now.getTime() + 3 * 86_400_000);
  assert.deepEqual(summarizeEarnings([saleRow, partial], later), { totalCents: 457, pendingCents: 0, payableCents: 457, paidCents: 0 });
});

test("refund of a HELD sale changes nothing until the sale is released", () => {
  const heldSale = { commissionCents: 915, orderedAt: daysAgo(5), status: "held", paid: false };
  const heldRefund = { commissionCents: -458, orderedAt: daysAgo(5), status: adjustmentStatus("held"), paid: false };
  assert.deepEqual(summarizeEarnings([heldSale, heldRefund], now), { totalCents: 0, pendingCents: 0, payableCents: 0, paidCents: 0 });
  // Admin approves → both rows flip to credited together → the member gets the net.
  const released = [heldSale, heldRefund].map((r) => ({ ...r, status: "credited" }));
  assert.equal(summarizeEarnings(released, now).payableCents, 457);
  // Admin rejects → both stay worth nothing.
  const rejected = [heldSale, heldRefund].map((r) => ({ ...r, status: "rejected" }));
  assert.equal(summarizeEarnings(rejected, now).totalCents, 0);
});

test("balances under the minimum roll over", () => {
  assert.equal(payableNow(99), 0);
  assert.equal(payableNow(100), 100);
  assert.equal(payableNow(-50), 0);
});

test("in a batch, refunds on already-paid sales come out of the quarterly bonus first", () => {
  assert.deepEqual(settleMemberPayout(1_500, [{ id: "q4", cents: 20_000 }]), { earningsCash: 1_500, bonus: [{ id: "q4", cents: 20_000 }] });
  assert.deepEqual(settleMemberPayout(-915, [{ id: "q4", cents: 20_000 }]), { earningsCash: 0, bonus: [{ id: "q4", cents: 19_085 }] });
  assert.deepEqual(settleMemberPayout(-25_000, [{ id: "q3", cents: 20_000 }, { id: "q4", cents: 10_000 }]), { earningsCash: 0, bonus: [{ id: "q3", cents: 0 }, { id: "q4", cents: 5_000 }] });
  assert.deepEqual(settleMemberPayout(-50_000, [{ id: "q4", cents: 10_000 }]), { earningsCash: 0, bonus: [{ id: "q4", cents: 0 }] });
  assert.deepEqual(settleMemberPayout(0, []), { earningsCash: 0, bonus: [] });
});
