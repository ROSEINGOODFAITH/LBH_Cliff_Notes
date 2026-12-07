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
  potRateLabel,
  potStanding,
  previousQuarter,
  quarterOf,
  rankSellers,
  risingMembers,
  splitTopSellers,
  suggestedPoolCents,
  type LedgerGroup,
} from "../src/lib/key/bonus";
import { keyDay, keyIsoDay, pacificTime } from "../src/lib/key/time";
import { KEY_CONFIG } from "../src/lib/key/config";

test("quarters are Pacific: midnight in Los Angeles; the bonus pays 3 days after the quarter ends", () => {
  const q = quarterOf(new Date("2026-12-06T20:00:00Z"));
  assert.equal(q.label, "2026-Q4");
  assert.equal(q.start.toISOString(), "2026-10-01T07:00:00.000Z"); // midnight Oct 1 in Los Angeles (summer time, UTC-7)
  assert.equal(q.end.toISOString(), "2027-01-01T08:00:00.000Z"); // midnight Jan 1 in Los Angeles (winter time, UTC-8)
  assert.equal(q.lastDay, "2026-12-31");
  assert.equal(KEY_CONFIG.quarterlyBonus.payDaysAfterQuarterEnd, 3);
  assert.equal(q.payDay, "2027-01-03"); // Dec 31 + 3 days
  assert.equal(q.paysOn.toISOString(), "2027-01-03T08:00:00.000Z"); // the first minute of Jan 3, Pacific
  assert.equal(keyDay(q.paysOn), "Jan 3");
  assert.deepEqual(
    ["2026-02-10", "2026-05-10", "2026-08-10", "2026-11-10"].map((d) => quarterOf(new Date(`${d}T20:00:00Z`))).map((x) => [x.label, x.lastDay, x.payDay, keyDay(x.paysOn)]),
    [
      ["2026-Q1", "2026-03-31", "2026-04-03", "Apr 3"],
      ["2026-Q2", "2026-06-30", "2026-07-03", "Jul 3"],
      ["2026-Q3", "2026-09-30", "2026-10-03", "Oct 3"],
      ["2026-Q4", "2026-12-31", "2027-01-03", "Jan 3"],
    ],
  );
  assert.equal(keyDay(bonusPayDate(q.end, 5)), "Jan 5");
  assert.equal(bonusPayDate(q.end).getTime(), q.paysOn.getTime());
  assert.equal(previousQuarter(new Date("2027-01-03T20:00:00Z")).label, "2026-Q4");
  assert.equal(previousQuarter(new Date("2026-05-03T20:00:00Z")).label, "2026-Q1");
  assert.equal(parseQuarter("2026-Q2")?.start.toISOString(), "2026-04-01T07:00:00.000Z");
  assert.equal(parseQuarter("2026-Q1")?.start.toISOString(), "2026-01-01T08:00:00.000Z");
  assert.equal(parseQuarter("2026-Q5"), null);
  // Every quarter is exactly as long as its calendar days, give or take the daylight-saving hour.
  for (const label of ["2026-Q1", "2026-Q2", "2026-Q3", "2026-Q4", "2027-Q1"]) {
    const x = parseQuarter(label)!;
    assert.equal(keyIsoDay(x.start).slice(8), "01", label);
    assert.equal(keyIsoDay(new Date(x.end.getTime() - 1)), x.lastDay, label); // one millisecond before the end is still the last day
    assert.equal(quarterOf(x.start).label, label);
    assert.equal(quarterOf(new Date(x.end.getTime() - 1)).label, label);
  }
});

test("a sale at 11:59 pm Pacific on the last day is in the old quarter; 12:00 am is in the new one (all four quarter ends)", () => {
  const ends: Array<[string, string, string, string, string]> = [
    // last minute (Pacific wall clock), the same instant in UTC, old quarter, midnight in UTC, new quarter
    ["2026-03-31T23:59", "2026-04-01T06:59:00.000Z", "2026-Q1", "2026-04-01T07:00:00.000Z", "2026-Q2"], // summer time, UTC-7
    ["2026-06-30T23:59", "2026-07-01T06:59:00.000Z", "2026-Q2", "2026-07-01T07:00:00.000Z", "2026-Q3"],
    ["2026-09-30T23:59", "2026-10-01T06:59:00.000Z", "2026-Q3", "2026-10-01T07:00:00.000Z", "2026-Q4"],
    ["2026-12-31T23:59", "2027-01-01T07:59:00.000Z", "2026-Q4", "2027-01-01T08:00:00.000Z", "2027-Q1"], // winter time, UTC-8
  ];
  for (const [wall, lastMinuteUtc, oldQ, midnightUtc, newQ] of ends) {
    const lastMinute = pacificTime(wall)!;
    assert.equal(lastMinute.toISOString(), lastMinuteUtc, wall);
    assert.equal(quarterOf(lastMinute).label, oldQ, wall);
    assert.equal(quarterOf(new Date(midnightUtc)).label, newQ, wall);
    // The ledger query counts a sale when start <= orderedAt < end: check that exact rule on both sides of midnight.
    const inQuarter = (at: Date, label: string) => {
      const q = parseQuarter(label)!;
      return at.getTime() >= q.start.getTime() && at.getTime() < q.end.getTime();
    };
    assert.equal(inQuarter(lastMinute, oldQ), true, wall);
    assert.equal(inQuarter(lastMinute, newQ), false, wall);
    assert.equal(inQuarter(new Date(midnightUtc), oldQ), false, wall);
    assert.equal(inQuarter(new Date(midnightUtc), newQ), true, wall);
    assert.equal(inQuarter(new Date(Date.parse(midnightUtc) - 1), oldQ), true, wall); // 11:59:59.999 pm
    assert.equal(parseQuarter(oldQ)!.end.toISOString(), midnightUtc, wall);
    assert.equal(parseQuarter(newQ)!.start.toISOString(), midnightUtc, wall); // no gap and no overlap between quarters
  }
  // What changed: 5 pm Pacific on Dec 31 is already Jan 1 in UTC. It used to count in Q1; now it is still Q4.
  assert.equal(new Date("2027-01-01T01:00:00Z").getUTCFullYear(), 2027);
  assert.equal(quarterOf(new Date("2027-01-01T01:00:00Z")).label, "2026-Q4");
  // A refund carries its sale's date, so it lands in the same quarter as the sale on either side of the line.
  assert.equal(quarterOf(new Date("2027-01-01T07:59:59Z")).label, "2026-Q4");
  assert.equal(quarterOf(new Date("2027-01-01T08:00:00Z")).label, "2027-Q1");
});

test("days left and the pay date around the quarter line", () => {
  assert.equal(daysLeftInQuarter(pacificTime("2026-12-06T09:00")!), 26);
  assert.equal(daysLeftInQuarter(pacificTime("2026-12-30T09:00")!), 2); // the day before the last day
  assert.equal(daysLeftInQuarter(pacificTime("2026-12-31T00:00")!), 1); // the last day, all day
  assert.equal(daysLeftInQuarter(pacificTime("2026-12-31T17:00")!), 1); // 5 pm Pacific: already Jan 1 in UTC, still 1 day left
  assert.equal(daysLeftInQuarter(pacificTime("2026-12-31T23:59")!), 1);
  assert.equal(daysLeftInQuarter(pacificTime("2027-01-01T00:00")!), 90); // a new quarter: Jan 31 + Feb 28 + Mar 31
  assert.equal(daysLeftInQuarter(pacificTime("2026-03-31T23:59")!), 1); // across the March clock change
  assert.equal(daysLeftInQuarter(pacificTime("2026-04-01T00:00")!), 91);
  assert.equal(daysLeftInQuarter(pacificTime("2026-09-30T23:59")!), 1);
  assert.equal(daysLeftInQuarter(pacificTime("2026-10-01T00:00")!), 92); // includes the November clock change
  // The pay date belongs to the quarter, not to "now": on either side of midnight each quarter keeps its own.
  assert.equal(keyDay(quarterOf(pacificTime("2026-12-31T23:59")!).paysOn), "Jan 3");
  assert.equal(keyDay(quarterOf(pacificTime("2027-01-01T00:00")!).paysOn), "Apr 3");
  assert.equal(keyDay(previousQuarter(pacificTime("2027-01-01T00:05")!).paysOn), "Jan 3"); // "last quarter's pot pays Jan 3"
  // Pay dates in summer time are midnight Pacific too (07:00 UTC), and read as the same day.
  assert.equal(parseQuarter("2026-Q2")!.paysOn.toISOString(), "2026-07-03T07:00:00.000Z");
  assert.equal(keyDay(parseQuarter("2026-Q2")!.paysOn), "Jul 3");
});

test("Approve payout opens at midnight Pacific after the last day, and the bonus is payable from the start of the pay day", () => {
  const q = quarterOf(pacificTime("2026-12-06T09:00")!);
  assert.deepEqual(bonusTiming(q, pacificTime("2026-12-31T16:00")!), { quarterOver: false, payable: false }); // 4 pm Pacific: where the old UTC line was
  assert.deepEqual(bonusTiming(q, pacificTime("2026-12-31T17:00")!), { quarterOver: false, payable: false }); // 5 pm Pacific
  assert.deepEqual(bonusTiming(q, pacificTime("2026-12-31T23:59:59")!), { quarterOver: false, payable: false });
  assert.deepEqual(bonusTiming(q, pacificTime("2027-01-01T00:00")!), { quarterOver: true, payable: false });
  assert.deepEqual(bonusTiming(q, pacificTime("2027-01-02T23:59:59")!), { quarterOver: true, payable: false });
  assert.deepEqual(bonusTiming(q, pacificTime("2027-01-03T00:00")!), { quarterOver: true, payable: true });
  // A summer quarter: the line is 07:00 UTC, not 08:00.
  const q2 = parseQuarter("2026-Q2")!;
  assert.equal(bonusTiming(q2, new Date("2026-07-01T06:59:59Z")).quarterOver, false);
  assert.equal(bonusTiming(q2, new Date("2026-07-01T07:00:00Z")).quarterOver, true);
});

test("quarter answers do not depend on the clock zone of the machine", () => {
  const before = process.env.TZ;
  try {
    for (const zone of ["UTC", "Asia/Tokyo", "America/New_York", "America/Los_Angeles"]) {
      process.env.TZ = zone;
      const q = quarterOf(new Date("2027-01-01T07:59:00Z"));
      assert.equal(q.label, "2026-Q4", zone);
      assert.equal(q.end.toISOString(), "2027-01-01T08:00:00.000Z", zone);
      assert.equal(daysLeftInQuarter(new Date("2027-01-01T07:59:00Z")), 1, zone);
    }
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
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

const TOP = KEY_CONFIG.quarterlyBonus.topN;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

test("only the top sellers split the pot (five, David's decision), in proportion to their bottles within that group", () => {
  assert.equal(TOP, 5);
  const pool = 670_000; // a $6,700 pot
  const alloc = splitTopSellers(pool, board);
  assert.equal(alloc.length, TOP);
  assert.equal(sum(alloc.map((a) => a.cents)), pool); // adds up exactly
  assert.deepEqual(alloc.map((a) => a.memberId), ["lena", "dani", "maya", "theo", "rae"]);
  assert.deepEqual(alloc.map((a) => a.memberId), board.slice(0, TOP).map((m) => m.memberId));
  assert.equal(alloc.some((a) => ["kofi", "ivy", "eleven", "jules"].includes(a.memberId)), false); // 6th place and below get nothing
  const top5Bottles = 212 + 188 + 171 + 140 + 126; // 837 — rank 6+ is not in the base
  assert.equal(alloc[0].share, 212 / top5Bottles);
  assert.ok(Math.abs(alloc[0].cents - (pool * 212) / top5Bottles) < 1);
  assert.ok(alloc[0].cents > alloc[TOP - 1].cents);
  assert.deepEqual(alloc.map((a) => a.rank), [1, 2, 3, 4, 5]);
  assert.equal(sum(alloc.map((a) => a.share)).toFixed(9), "1.000000000");
  // The group size is one number: ask for ten and the same rule splits among ten.
  const ten = splitTopSellers(pool, board, 10);
  assert.equal(ten.length, 10);
  assert.equal(sum(ten.map((a) => a.cents)), pool);
  assert.deepEqual(ten.map((a) => a.memberId), ["lena", "dani", "maya", "theo", "rae", "kofi", "bea", "noor", "sam", "ivy"]);
  assert.equal(ten.some((a) => a.memberId === "eleven" || a.memberId === "jules"), false);
  const top10Bottles = top5Bottles + 109 + 97 + 88 + 80 + 74; // 1,285
  assert.equal(ten[0].share, 212 / top10Bottles);
  assert.deepEqual(ten.map((a) => a.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  // A smaller group means a bigger share for those in it.
  assert.ok(alloc[0].cents > ten[0].cents);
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

test("fewer sellers than seats split it all; nobody sold → nothing allocated; ties are stable", () => {
  const two = splitTopSellers(10_000, [
    { memberId: "a", bottles: 3 },
    { memberId: "b", bottles: 1 },
    { memberId: "z", bottles: 0 },
  ]);
  assert.deepEqual(two.map((a) => [a.memberId, a.cents]), [["a", 7_500], ["b", 2_500]]);
  assert.deepEqual(splitTopSellers(10_000, [{ memberId: "a", bottles: 0 }]), []);
  assert.deepEqual(splitTopSellers(0, [{ memberId: "a", bottles: 5 }]).map((a) => a.cents), [0]);
  // A tie for the last spot: higher net sales wins it, then member id.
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

test("bottles needed to reach the top group (five by default; any size when asked)", () => {
  const ranked = rankSellers(board);
  const last = ranked[TOP - 1]; // whoever holds the last seat
  assert.deepEqual([last.memberId, last.bottles], ["rae", 126]);
  assert.equal(bottlesToTopN(26, ranked, "jules"), last.bottles - 26 + 1); // pass the last seat by one bottle
  assert.equal(bottlesToTopN(26, ranked, "jules"), 101);
  assert.equal(bottlesToTopN(109, ranked, "kofi"), 18); // 6th place: 127 − 109
  assert.equal(bottlesToTopN(126, ranked, "rae"), 0); // already in
  assert.equal(bottlesToTopN(0, ranked, "nobody"), 127);
  // The same rule with ten seats: 10th has 74 → needs 75.
  assert.equal(bottlesToTopN(26, ranked, "jules", 10), 49);
  assert.equal(bottlesToTopN(74, ranked, "ivy", 10), 0);
  assert.equal(bottlesToTopN(0, ranked, "nobody", 10), 75);
  const short = rankSellers(board.slice(0, TOP - 1));
  assert.equal(bottlesToTopN(0, short, "new"), 1); // a seat is still empty: one bottle takes it
  assert.equal(bottlesToTopN(0, rankSellers(board.slice(0, TOP)), "new"), 127); // full: has to pass the last seat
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
  // Three members, one seller: the two who sold nothing get nothing even though the top group is far from full.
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

test("fewer eligible sellers than seats: only they split the whole pot; a tie for the last seat is settled the same way every time", () => {
  const four = splitTopSellers(142_000, [
    { memberId: "a", bottles: 40 },
    { memberId: "b", bottles: 30 },
    { memberId: "c", bottles: 20 },
    { memberId: "d", bottles: 10 },
    { memberId: "e", bottles: 0 },
  ]);
  assert.ok(4 < TOP);
  assert.deepEqual(four.map((a) => [a.memberId, a.cents]), [["a", 56_800], ["b", 42_600], ["c", 28_400], ["d", 14_200]]);
  // One more seller than seats, and the last seat is tied: two members both sold 5.
  // Higher net sales takes the last seat, then member id. Built for any group size, checked for 5 and for 10.
  const tied = (seats: number) => [...Array.from({ length: seats - 1 }, (_, i) => ({ memberId: `top${String(i).padStart(2, "0")}`, bottles: 40 - i, netCents: 0 })), { memberId: "tie-low", bottles: 5, netCents: 15_000 }, { memberId: "tie-high", bottles: 5, netCents: 17_100 }];
  for (const seats of [TOP, 5, 10]) {
    const field = tied(seats);
    assert.equal(field.length, seats + 1);
    const split = splitTopSellers(100_000, field, seats);
    assert.equal(split.length, seats);
    assert.equal(split[seats - 1].memberId, "tie-high");
    assert.equal(split.some((a) => a.memberId === "tie-low"), false);
    assert.equal(sum(split.map((a) => a.cents)), 100_000);
    assert.deepEqual(splitTopSellers(100_000, [...field].reverse(), seats).map((a) => a.memberId), split.map((a) => a.memberId)); // input order never matters
  }
  // With the default group size the config decides who is tied for the last seat.
  assert.equal(splitTopSellers(100_000, tied(TOP))[TOP - 1].memberId, "tie-high");
  // Same net sales too: member id settles it, the same way every time.
  const dead = splitTopSellers(900, [{ memberId: "b", bottles: 5, netCents: 100 }, { memberId: "a", bottles: 5, netCents: 100 }, { memberId: "top", bottles: 9, netCents: 0 }], 2);
  assert.deepEqual(dead.map((a) => a.memberId), ["top", "a"]);
  // Equal bottles inside the group get equal money (to the cent).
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
    const seats = run % 4 === 0 ? 10 : run % 4 === 1 ? 3 : TOP; // the config's group size, and two other sizes
    const alloc = run % 4 > 1 ? splitTopSellers(pot, sellers) : splitTopSellers(pot, sellers, seats);
    const eligible = sellers.filter((m) => m.bottles >= 1).length;
    assert.equal(alloc.length, Math.min(seats, eligible));
    if (!alloc.length) continue;
    assert.equal(alloc.reduce((s, a) => s + a.cents, 0), pot);
    const topBottles = alloc.reduce((s, a) => s + a.bottles, 0);
    for (const a of alloc) {
      assert.ok(Number.isInteger(a.cents) && a.cents >= 0);
      assert.ok(Math.abs(a.cents - (pot * a.bottles) / topBottles) < 1); // never more than a cent from the exact share
    }
  }
});

test("a member's place in the pot: locked until they sell, then their rank, then their estimated share", () => {
  const pot = potBreakdown(2_840_000).potCents; // $1,420
  const last = rankSellers(board)[TOP - 1]; // rae, 126 bottles, holds the last seat
  // Brand-new army: one member, nobody has sold. Locked — and no "1 bottle to reach the top" nonsense state.
  const alone = potStanding(0, [], "me");
  assert.deepEqual(alone, { state: "locked", bottles: 0, bottlesToGetIn: 1, bottlesToTop: 1, topFull: false });
  // Others have sold, I haven't; every seat is taken, so it takes more than one bottle to share.
  const zero = potStanding(pot, board, "nobody");
  assert.deepEqual(zero, { state: "locked", bottles: 0, bottlesToGetIn: 1, bottlesToTop: last.bottles + 1, topFull: true });
  assert.equal(zero.state === "locked" && zero.bottlesToTop, 127);
  // Seats still open (fewer sellers than seats): locked, but one bottle is all it takes.
  assert.deepEqual(potStanding(pot, board.slice(0, TOP - 1), "nobody"), { state: "locked", bottles: 0, bottlesToGetIn: 1, bottlesToTop: 1, topFull: false });
  // Selling, outside the group: 12th overall, and 6th place just outside it.
  assert.deepEqual(potStanding(pot, board, "jules"), { state: "chasing", bottles: 26, rank: 12, bottlesToTop: 101 });
  assert.deepEqual(potStanding(pot, board, "kofi"), { state: "chasing", bottles: 109, rank: TOP + 1, bottlesToTop: 18 });
  // In the group: my estimate is exactly my line of the split, and the estimates add up to the pot.
  const lena = potStanding(pot, board, "lena");
  assert.equal(lena.state, "in");
  const split = splitTopSellers(pot, board);
  assert.equal(split.length, TOP);
  assert.equal(lena.state === "in" && lena.estimateCents, split[0].cents);
  assert.deepEqual(potStanding(pot, board, last.memberId), { state: "in", bottles: 126, rank: TOP, estimateCents: split[TOP - 1].cents }); // the last seat is in
  const estimates = split.map((a) => potStanding(pot, board, a.memberId)).map((p) => (p.state === "in" ? p.estimateCents : Number.NaN));
  assert.equal(sum(estimates), pot);
  // With ten seats the same member in 6th place is in.
  assert.equal(potStanding(pot, board, "kofi", 10).state, "in");
  // The only seller takes the whole pot.
  assert.deepEqual(potStanding(171, [{ memberId: "me", bottles: 1 }, { memberId: "you", bottles: 0 }], "me"), { state: "in", bottles: 1, rank: 1, estimateCents: 171 });
});

/** $1,420.00 split by 212 / 188 / 171 / 140 / 126 bottles (837 in all), worked out by hand: floors 35,966 + 31,894 + 29,010 + 23,751 + 21,376 = 141,997, and the 3 cents left go to the largest remainders (dani .86, maya .75, lena .55). */
const WORKED = [35_967, 31_895, 29_011, 23_751, 21_376];

test("worked example: $28,400 of army sales in a quarter, split by the top 5", () => {
  const pot = potBreakdown(2_840_000);
  assert.equal(pot.potCents, 142_000); // 5% → $1,420.00
  const split = splitTopSellers(pot.potCents, board);
  assert.deepEqual(
    split.map((a) => [a.memberId, a.bottles, a.cents]),
    [
      ["lena", 212, WORKED[0]],
      ["dani", 188, WORKED[1]],
      ["maya", 171, WORKED[2]],
      ["theo", 140, WORKED[3]],
      ["rae", 126, WORKED[4]],
    ],
  );
  assert.equal(sum(split.map((a) => a.cents)), 142_000);
  assert.equal(split.some((a) => a.memberId === "kofi"), false); // 6th place, 109 bottles: $0
});

test("the rate creators and the owner read comes from config, as one label", () => {
  assert.equal(potRateLabel(), "5%");
  assert.equal(potRateLabel(KEY_CONFIG.quarterlyBonus.potRateOfArmySales), "5%");
  assert.equal(potRateLabel(0.025), "2.5%"); // a fractional rate is not rounded away
  assert.equal(potRateLabel(0.1), "10%");
  assert.equal(potRateLabel(0.075), "7.5%");
  // The Lounge shouts out moves into the same group that splits the pot.
  assert.equal(KEY_CONFIG.lounge.rankShoutoutTop, KEY_CONFIG.quarterlyBonus.topN);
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
