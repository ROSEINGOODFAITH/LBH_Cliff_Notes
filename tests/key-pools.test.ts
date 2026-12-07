import { test } from "node:test";
import assert from "node:assert/strict";
import { armyPoolCents, bigWinHeadline, bigWinMemberShare, bigWinStatus, daysLeftInQuarter, parseQuarter, previousQuarter, quarterOf, splitPool } from "../src/lib/key/pools";

test("quarter boundaries and payout date (~15 days after quarter end)", () => {
  const q = quarterOf(new Date("2026-12-06T00:00:00Z"));
  assert.equal(q.label, "2026-Q4");
  assert.equal(q.start.toISOString(), "2026-10-01T00:00:00.000Z");
  assert.equal(q.end.toISOString(), "2027-01-01T00:00:00.000Z");
  assert.equal(q.paysOn.toISOString().slice(0, 10), "2027-01-15");
  assert.equal(previousQuarter(new Date("2027-01-15T00:00:00Z")).label, "2026-Q4");
  assert.equal(parseQuarter("2026-Q2")?.start.toISOString(), "2026-04-01T00:00:00.000Z");
  assert.equal(parseQuarter("2026-Q5"), null);
  assert.equal(daysLeftInQuarter(new Date("2026-12-31T00:00:00Z")), 1);
});

test("army pool = 5% of army-driven net sales", () => {
  assert.equal(armyPoolCents(13_400_000), 670_000); // $134,000 → $6,700
  assert.equal(armyPoolCents(0), 0);
  assert.equal(armyPoolCents(-100), 0);
});

test("pool split by share of Bottles Sold, sums exactly to the pool", () => {
  const shares = splitPool(1_000, [
    { memberId: "a", bottles: 1 },
    { memberId: "b", bottles: 1 },
    { memberId: "c", bottles: 1 },
  ]);
  assert.equal(shares.reduce((s, x) => s + x.cents, 0), 1_000);
  assert.deepEqual(shares.map((s) => s.cents).sort(), [333, 333, 334].sort());

  const weighted = splitPool(670_000, [
    { memberId: "big", bottles: 300 },
    { memberId: "mid", bottles: 100 },
    { memberId: "zero", bottles: 0 },
    { memberId: "neg", bottles: -4 },
  ]);
  assert.equal(weighted.length, 2);
  assert.equal(weighted.find((s) => s.memberId === "big")!.cents, 502_500);
  assert.equal(weighted.find((s) => s.memberId === "mid")!.cents, 167_500);
  assert.equal(weighted.find((s) => s.memberId === "big")!.share, 0.75);
});

test("empty / zero pool splits to nothing", () => {
  assert.deepEqual(splitPool(500, []), []);
  assert.equal(splitPool(0, [{ memberId: "a", bottles: 4 }])[0].cents, 0);
});

test("Big Win ladder: locked under 15,000, rungs at 15k/40k/75k/125k/200k, capped at 5%", () => {
  const locked = bigWinStatus(13_400);
  assert.equal(locked.locked, true);
  assert.equal(locked.pct, 0);
  assert.equal(locked.bottlesToNext, 1_600);
  assert.equal(bigWinHeadline(locked), "1,600 bottles to unlock 1%");

  assert.equal(bigWinStatus(15_000).pct, 0.01);
  assert.equal(bigWinStatus(39_999).pct, 0.01);
  assert.equal(bigWinStatus(40_000).pct, 0.02);
  assert.equal(bigWinStatus(75_000).pct, 0.03);
  assert.equal(bigWinStatus(125_000).pct, 0.04);
  const top = bigWinStatus(10_000_000);
  assert.equal(top.pct, 0.05);
  assert.equal(top.next, null);
  assert.equal(bigWinHeadline(top), "Top of the ladder · 5%");
  assert.equal(bigWinStatus(50_000, [{ bottles: 1, pct: 0.09 }], 0.05).pct, 0.05);
  assert.equal(bigWinHeadline(bigWinStatus(37_000)), "3,000 bottles to 2%");
});

test("Big Win member share = member lifetime ÷ army lifetime", () => {
  assert.equal(bigWinMemberShare(1_240, 13_400).toFixed(4), "0.0925");
  assert.equal(bigWinMemberShare(5, 0), 0);
  assert.equal(bigWinMemberShare(0, 100), 0);
  assert.equal(bigWinMemberShare(200, 100), 1);
});
