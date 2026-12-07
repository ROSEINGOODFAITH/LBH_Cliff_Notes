import { test } from "node:test";
import assert from "node:assert/strict";
import { bonusPayDate, bonusTiming, bottlesToTopN, daysLeftInQuarter, parseQuarter, previousQuarter, quarterOf, rankSellers, risingMembers, splitTopSellers, suggestedPoolCents } from "../src/lib/key/bonus";
import { ruleDay } from "../src/lib/key/time";
import { KEY_CONFIG } from "../src/lib/key/config";

test("quarter boundaries; the bonus pays 3 days after the quarter ends", () => {
  const q = quarterOf(new Date("2026-12-06T00:00:00Z"));
  assert.equal(q.label, "2026-Q4");
  assert.equal(q.start.toISOString(), "2026-10-01T00:00:00.000Z");
  assert.equal(q.end.toISOString(), "2027-01-01T00:00:00.000Z");
  assert.equal(KEY_CONFIG.quarterlyBonus.payDaysAfterQuarterEnd, 3);
  assert.equal(q.paysOn.toISOString().slice(0, 10), "2027-01-03"); // Dec 31 + 3 days
  assert.equal(ruleDay(q.paysOn), "Jan 3");
  assert.equal(quarterOf(new Date("2026-02-10T00:00:00Z")).paysOn.toISOString().slice(0, 10), "2026-04-03");
  assert.equal(quarterOf(new Date("2026-05-10T00:00:00Z")).paysOn.toISOString().slice(0, 10), "2026-07-03");
  assert.equal(quarterOf(new Date("2026-08-10T00:00:00Z")).paysOn.toISOString().slice(0, 10), "2026-10-03");
  assert.equal(bonusPayDate(new Date("2027-01-01T00:00:00Z"), 5).toISOString().slice(0, 10), "2027-01-05");
  assert.equal(previousQuarter(new Date("2027-01-03T00:00:00Z")).label, "2026-Q4");
  assert.equal(parseQuarter("2026-Q2")?.start.toISOString(), "2026-04-01T00:00:00.000Z");
  assert.equal(parseQuarter("2026-Q5"), null);
  assert.equal(daysLeftInQuarter(new Date("2026-12-31T00:00:00Z")), 1);
});

test("a quarter can be approved once it is over and paid from its pay date", () => {
  const q = quarterOf(new Date("2026-12-06T00:00:00Z"));
  assert.deepEqual(bonusTiming(q, new Date("2026-12-31T23:59:59Z")), { quarterOver: false, payable: false });
  assert.deepEqual(bonusTiming(q, new Date("2027-01-01T00:00:00Z")), { quarterOver: true, payable: false });
  assert.deepEqual(bonusTiming(q, new Date("2027-01-03T00:00:00Z")), { quarterOver: true, payable: true });
});

const board = [
  { memberId: "lena", bottles: 212 },
  { memberId: "dani", bottles: 188 },
  { memberId: "maya", bottles: 171 },
  { memberId: "theo", bottles: 140 },
  { memberId: "rae", bottles: 126 },
  { memberId: "kofi", bottles: 109 },
  { memberId: "bea", bottles: 97 },
  { memberId: "noor", bottles: 88 },
  { memberId: "sam", bottles: 80 },
  { memberId: "ivy", bottles: 74 },
  { memberId: "eleven", bottles: 60 },
  { memberId: "jules", bottles: 26 },
  { memberId: "nobody", bottles: 0 },
];

test("only the top 10 split the pool, in proportion to their bottles within the top 10", () => {
  assert.equal(KEY_CONFIG.quarterlyBonus.topN, 10);
  const pool = 670_000; // $6,700 set by the admin
  const alloc = splitTopSellers(pool, board);
  assert.equal(alloc.length, 10);
  assert.equal(alloc.reduce((s, a) => s + a.cents, 0), pool); // adds up exactly
  assert.deepEqual(alloc.map((a) => a.memberId), ["lena", "dani", "maya", "theo", "rae", "kofi", "bea", "noor", "sam", "ivy"]);
  assert.equal(alloc.some((a) => a.memberId === "eleven" || a.memberId === "jules"), false);
  const top10Bottles = 212 + 188 + 171 + 140 + 126 + 109 + 97 + 88 + 80 + 74; // 1,285 — rank 11+ is not in the base
  assert.equal(alloc[0].share, 212 / top10Bottles);
  assert.ok(Math.abs(alloc[0].cents - (pool * 212) / top10Bottles) < 1);
  assert.ok(alloc[0].cents > alloc[9].cents);
  assert.deepEqual(alloc.map((a) => a.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test("largest-remainder rounding: an uneven pool still sums to the cent", () => {
  const alloc = splitTopSellers(1_000, [
    { memberId: "a", bottles: 1 },
    { memberId: "b", bottles: 1 },
    { memberId: "c", bottles: 1 },
  ]);
  assert.equal(alloc.reduce((s, a) => s + a.cents, 0), 1_000);
  assert.deepEqual(alloc.map((a) => a.cents).sort(), [333, 333, 334]);
});

test("fewer than 10 sellers split it all; nobody sold → nothing allocated; ties are stable", () => {
  const two = splitTopSellers(10_000, [
    { memberId: "a", bottles: 3 },
    { memberId: "b", bottles: 1 },
    { memberId: "z", bottles: 0 },
  ]);
  assert.deepEqual(two.map((a) => [a.memberId, a.cents]), [["a", 7_500], ["b", 2_500]]);
  assert.deepEqual(splitTopSellers(10_000, [{ memberId: "a", bottles: 0 }]), []);
  assert.deepEqual(splitTopSellers(0, [{ memberId: "a", bottles: 5 }]).map((a) => a.cents), [0]);
  // 10th place tie: higher net sales wins the last spot, then member id.
  const tie = rankSellers([
    { memberId: "b", bottles: 5, netCents: 100 },
    { memberId: "a", bottles: 5, netCents: 100 },
    { memberId: "c", bottles: 5, netCents: 900 },
  ]);
  assert.deepEqual(tie.map((t) => t.memberId), ["c", "a", "b"]);
  const top1 = splitTopSellers(900, [{ memberId: "x", bottles: 9 }, { memberId: "y", bottles: 8 }], 1);
  assert.deepEqual(top1.map((a) => [a.memberId, a.cents]), [["x", 900]]);
});

test("suggested pool (admin-only) is 5% of army-driven net sales", () => {
  assert.equal(suggestedPoolCents(13_400_000), 670_000); // $134,000 → $6,700
  assert.equal(suggestedPoolCents(0), 0);
  assert.equal(suggestedPoolCents(-100), 0);
});

test("bottles needed to reach the top 10", () => {
  const ranked = rankSellers(board);
  assert.equal(bottlesToTopN(26, ranked, "jules"), 49); // 10th has 74 → needs 75
  assert.equal(bottlesToTopN(74, ranked, "ivy"), 0); // already in
  assert.equal(bottlesToTopN(0, ranked, "nobody"), 75);
  const short = rankSellers(board.slice(0, 4));
  assert.equal(bottlesToTopN(0, short, "new"), 1); // board not full yet
});

test("rising = last week's pace ranks well above the period standing", () => {
  const period = rankSellers(board);
  const week = rankSellers([
    { memberId: "kofi", bottles: 40 },
    { memberId: "lena", bottles: 30 },
    { memberId: "sam", bottles: 25 },
  ]);
  const rising = risingMembers(period, week);
  assert.equal(rising.has("kofi"), true); // 6th overall, 1st this week
  assert.equal(rising.has("sam"), true); // 9th overall, 3rd this week
  assert.equal(rising.has("lena"), false);
});
