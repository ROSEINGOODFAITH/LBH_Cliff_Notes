import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bonusPayDate,
  bonusTiming,
  bottlesToTopN,
  creditedSellers,
  daysLeftInQuarter,
  eligibleSellers,
  parseQuarter,
  potBreakdown,
  potFillLevel,
  potFromSalesCents,
  potStanding,
  previousQuarter,
  quarterOf,
  rankSellers,
  risingMembers,
  splitTopSellers,
  suggestedPoolCents,
  type LedgerGroup,
} from "../src/lib/key/bonus";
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
  const pool = 670_000; // a $6,700 pot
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

test("the old suggestedPoolCents name still works and now returns the slice of sales", () => {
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

/* ------------------------------------------------------------------ the pot */

test("the pot is 5% of army sales (David's decision), rounded to the cent, never negative", () => {
  assert.equal(KEY_CONFIG.quarterlyBonus.potRateOfArmySales, 0.05);
  assert.equal(potFromSalesCents(2_840_000), 142_000); // $28,400 of army sales → $1,420
  assert.equal(potFromSalesCents(3_420), 171); // one $34.20 bottle adds $1.71
  assert.equal(potFromSalesCents(10), 1); // half a cent rounds up
  assert.equal(potFromSalesCents(9), 0);
  assert.equal(potFromSalesCents(30), 2); // 1.5 cents rounds up, with no float drift
  assert.equal(potFromSalesCents(0), 0);
  assert.equal(potFromSalesCents(-5_000), 0); // refunds outweigh sales → empty, not negative
  assert.equal(potFromSalesCents(Number.NaN), 0);
  assert.equal(potFromSalesCents(100_000, 0.1), 10_000); // the rate is one number in config
});

const ledger: LedgerGroup[] = [
  { memberId: "ana", status: "credited", netCents: 34_200, bottles: 10 }, // link orders + approved Ulta receipts
  { memberId: "ana", status: "held", netCents: 17_100, bottles: 5 }, // held for review: counts nowhere
  { memberId: "ben", status: "credited", netCents: 6_840 - 3_420, bottles: 2 - 1 }, // two bottles, one refunded (the reversal is a negative credited row)
  { memberId: "cy", status: "rejected", netCents: 34_200, bottles: 10 }, // rejected coupon-site sale
  { memberId: "dee", status: "held", netCents: 3_420 - 3_420, bottles: 0 }, // held sale + its refund, both held
  { memberId: "eve", status: "credited", netCents: 3_420 - 3_420, bottles: 1 - 1 }, // sold one, fully refunded
];

test("the pot is built on the commission base: credited sales only, net of refunds; held and rejected sales add nothing", () => {
  const { sellers, armyNetCents } = creditedSellers(ledger);
  assert.equal(armyNetCents, 34_200 + 3_420); // ana's credited sales + ben's one kept bottle
  assert.deepEqual(sellers.find((x) => x.memberId === "ana"), { memberId: "ana", bottles: 10, netCents: 34_200 });
  assert.deepEqual(sellers.find((x) => x.memberId === "ben"), { memberId: "ben", bottles: 1, netCents: 3_420 });
  assert.equal(sellers.some((x) => x.memberId === "cy" || x.memberId === "dee"), false);
  assert.equal(potBreakdown(armyNetCents).potCents, 1_881); // 5% of $376.20
  // Releasing the held sale later would add its slice; until then it is not in the pot.
  const released = creditedSellers(ledger.map((g) => (g.status === "held" ? { ...g, status: "credited" } : g)));
  assert.equal(potBreakdown(released.armyNetCents).potCents, 1_881 + 855);
});

test("the admin top-up is added on top of the slice of sales and defaults to $0", () => {
  assert.deepEqual(potBreakdown(2_840_000), { armyNetCents: 2_840_000, salesCents: 142_000, topupCents: 0, potCents: 142_000 });
  assert.deepEqual(potBreakdown(2_840_000, null), { armyNetCents: 2_840_000, salesCents: 142_000, topupCents: 0, potCents: 142_000 }); // never set
  assert.equal(potBreakdown(2_840_000, 50_000).potCents, 192_000); // + $500
  assert.equal(potBreakdown(0, 50_000).potCents, 50_000); // a top-up alone still makes a pot
  assert.equal(potBreakdown(-9_000, 50_000).potCents, 50_000); // refunds can't eat the top-up
  assert.equal(potBreakdown(2_840_000, -50_000).potCents, 142_000); // a top-up can't be negative
});

test("eligibility: only members with a Bottle Sold in the quarter can share; a zero-sale member never does", () => {
  assert.equal(KEY_CONFIG.quarterlyBonus.minBottlesToShare, 1);
  const { sellers } = creditedSellers(ledger);
  assert.deepEqual(eligibleSellers(sellers).map((x) => x.memberId), ["ana", "ben"]); // eve's only bottle was refunded
  // Three members, one seller: the two who sold nothing get nothing even though the top 10 is far from full.
  const lonely = splitTopSellers(142_000, [
    { memberId: "seller", bottles: 1 },
    { memberId: "zero-a", bottles: 0 },
    { memberId: "zero-b", bottles: 0 },
  ]);
  assert.deepEqual(lonely.map((a) => [a.memberId, a.cents]), [["seller", 142_000]]);
  // Nobody sold: nothing is allocated, whatever the pot (a top-up alone is not paid to anyone).
  assert.deepEqual(splitTopSellers(50_000, [{ memberId: "zero-a", bottles: 0 }, { memberId: "zero-b", bottles: 0 }]), []);
  assert.deepEqual(splitTopSellers(50_000, []), []);
  // A higher bar (if the rule ever changes) drops members below it out of the split entirely.
  assert.deepEqual(splitTopSellers(900, [{ memberId: "a", bottles: 5 }, { memberId: "b", bottles: 1 }], 10, 2).map((a) => [a.memberId, a.cents]), [["a", 900]]);
});

test("fewer than 10 eligible: only they split the whole pot; a tie for 10th place is settled the same way every time", () => {
  const four = splitTopSellers(142_000, [
    { memberId: "a", bottles: 40 },
    { memberId: "b", bottles: 30 },
    { memberId: "c", bottles: 20 },
    { memberId: "d", bottles: 10 },
    { memberId: "e", bottles: 0 },
  ]);
  assert.deepEqual(four.map((a) => [a.memberId, a.cents]), [["a", 56_800], ["b", 42_600], ["c", 28_400], ["d", 14_200]]);
  // Eleven sellers; 10th and 11th both sold 5. Higher net sales takes the last spot, then member id.
  const eleven = [...Array.from({ length: 9 }, (_, i) => ({ memberId: `top${i}`, bottles: 20 - i, netCents: 0 })), { memberId: "tie-low", bottles: 5, netCents: 15_000 }, { memberId: "tie-high", bottles: 5, netCents: 17_100 }];
  const split = splitTopSellers(100_000, eleven);
  assert.equal(split.length, 10);
  assert.equal(split[9].memberId, "tie-high");
  assert.equal(split.some((a) => a.memberId === "tie-low"), false);
  assert.deepEqual(splitTopSellers(100_000, [...eleven].reverse()).map((a) => a.memberId), split.map((a) => a.memberId)); // input order never matters
  // Equal bottles inside the top 10 get equal money (to the cent).
  const even = splitTopSellers(1_001, [{ memberId: "x", bottles: 7 }, { memberId: "y", bottles: 7 }]);
  assert.deepEqual(even.map((a) => a.cents).sort(), [500, 501]);
});

test("rounding to cents: the shares always add up to the pot — nothing lost, nothing created", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  for (let run = 0; run < 400; run++) {
    const sellers = Array.from({ length: 1 + Math.floor(rnd() * 14) }, (_, i) => ({ memberId: `m${i}`, bottles: Math.floor(rnd() * 60), netCents: Math.floor(rnd() * 200_000) }));
    const armyNet = sellers.reduce((s, m) => s + m.netCents, 0);
    const pot = potBreakdown(armyNet, run % 3 ? 0 : Math.floor(rnd() * 100_000)).potCents;
    const alloc = splitTopSellers(pot, sellers);
    const eligible = sellers.filter((m) => m.bottles >= 1).length;
    assert.equal(alloc.length, Math.min(10, eligible));
    if (!alloc.length) continue;
    assert.equal(alloc.reduce((s, a) => s + a.cents, 0), pot);
    const topBottles = alloc.reduce((s, a) => s + a.bottles, 0);
    for (const a of alloc) {
      assert.ok(Number.isInteger(a.cents) && a.cents >= 0);
      assert.ok(Math.abs(a.cents - (pot * a.bottles) / topBottles) < 1); // never more than a cent from the exact share
    }
  }
});

test("quarter boundaries: a sale belongs to the quarter its timestamp falls in (UTC), start inclusive, end exclusive", () => {
  const inQuarter = (at: string, label: string) => {
    const q = parseQuarter(label)!;
    const t = new Date(at).getTime();
    return t >= q.start.getTime() && t < q.end.getTime(); // the same test the ledger query uses
  };
  assert.equal(inQuarter("2026-10-01T00:00:00.000Z", "2026-Q4"), true);
  assert.equal(inQuarter("2026-09-30T23:59:59.999Z", "2026-Q4"), false);
  assert.equal(inQuarter("2026-12-31T23:59:59.999Z", "2026-Q4"), true);
  assert.equal(inQuarter("2027-01-01T00:00:00.000Z", "2026-Q4"), false);
  assert.equal(inQuarter("2027-01-01T00:00:00.000Z", "2027-Q1"), true);
  assert.equal(quarterOf(new Date("2026-12-31T23:59:59.999Z")).label, "2026-Q4");
  assert.equal(quarterOf(new Date("2027-01-01T00:00:00.000Z")).label, "2027-Q1");
});

test("a member's place in the pot: locked until they sell, then their rank, then their estimated share", () => {
  const pot = potBreakdown(2_840_000).potCents; // $1,420
  // Brand-new army: one member, nobody has sold. Locked — and no "1 bottle to reach the top 10" nonsense state.
  const alone = potStanding(0, [], "me");
  assert.deepEqual(alone, { state: "locked", bottles: 0, bottlesToGetIn: 1, bottlesToTop: 1, topFull: false });
  // Others have sold, I haven't; the top 10 is full, so it takes more than one bottle to share.
  const zero = potStanding(pot, board, "nobody");
  assert.deepEqual(zero, { state: "locked", bottles: 0, bottlesToGetIn: 1, bottlesToTop: 75, topFull: true });
  // Selling, outside the top 10.
  assert.deepEqual(potStanding(pot, board, "jules"), { state: "chasing", bottles: 26, rank: 12, bottlesToTop: 49 });
  // In the top 10: my estimate is exactly my line of the split, and the ten estimates add up to the pot.
  const lena = potStanding(pot, board, "lena");
  assert.equal(lena.state, "in");
  const split = splitTopSellers(pot, board);
  assert.equal(lena.state === "in" && lena.estimateCents, split[0].cents);
  const estimates = split.map((a) => potStanding(pot, board, a.memberId)).map((p) => (p.state === "in" ? p.estimateCents : Number.NaN));
  assert.equal(estimates.reduce((s, c) => s + c, 0), pot);
  // The only seller takes the whole pot.
  assert.deepEqual(potStanding(171, [{ memberId: "me", bottles: 1 }, { memberId: "you", bottles: 0 }], "me"), { state: "in", bottles: 1, rank: 1, estimateCents: 171 });
});

test("worked example: $28,400 of army sales in a quarter", () => {
  const sellers = [
    { memberId: "lena", bottles: 212 },
    { memberId: "theo", bottles: 140 },
    { memberId: "ivy", bottles: 74 },
    { memberId: "others", bottles: 404 }, // the other seven of the top 10, lumped for the example
  ];
  const pot = potBreakdown(2_840_000);
  assert.equal(pot.potCents, 142_000); // $1,420.00
  const split = splitTopSellers(pot.potCents, sellers);
  const cents = Object.fromEntries(split.map((a) => [a.memberId, a.cents]));
  assert.equal(cents.lena, 36_270); // 212 of 830 bottles → $362.70
  assert.equal(cents.theo, 23_952); // $239.52
  assert.equal(cents.ivy, 12_660); // $126.60
  assert.equal(split.reduce((s, a) => s + a.cents, 0), 142_000);
});

test("the pot drawing gets fuller as the pot grows", () => {
  assert.equal(potFillLevel(0), 0); // empty
  assert.equal(potFillLevel(1), 1);
  assert.equal(potFillLevel(24_999), 1);
  assert.equal(potFillLevel(25_000), 2);
  assert.equal(potFillLevel(142_000), 3);
  assert.equal(potFillLevel(500_000), 4);
  assert.equal(potFillLevel(9_999_999), KEY_CONFIG.quarterlyBonus.potFillStepsCents.length);
});
