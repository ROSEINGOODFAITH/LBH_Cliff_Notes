/**
 * Pure math for the LBH Funded Quarterly Bonus ("the pot"): calendar quarters,
 * the payout date, how the pot builds from army sales, who can share it, the
 * split among the top sellers, and leaderboard helpers.
 * Unit tested in tests/key-bonus.test.ts.
 */
import { KEY_CONFIG } from "./config";
import { roundCents } from "./money";
import { addDays, daysBetween, keyIsoDay, startOfKeyDay } from "./time";

/* ------------------------------------------------------------------ quarters */

/**
 * A calendar quarter in the business time zone (Pacific — David's decision,
 * Dec 2026). It starts at midnight in Los Angeles on the 1st and ends at
 * midnight there after its last day, so a sale at 11:59 pm Pacific on Dec 31
 * is a Q4 sale and one at 12:00 am is a Q1 sale. Daylight saving comes from
 * the real time zone (time.ts), so the boundary is 08:00 UTC in winter and
 * 07:00 UTC in summer.
 */
export interface Quarter {
  year: number;
  q: 1 | 2 | 3 | 4;
  /** "2026-Q4" */
  label: string;
  /** Inclusive start: midnight Pacific on the first day. */
  start: Date;
  /** Exclusive end: midnight Pacific after the last day (the next quarter's start). */
  end: Date;
  /** The last calendar day of the quarter, "2026-12-31". */
  lastDay: string;
  /** The pay day, "2027-01-03": last day + payDaysAfterQuarterEnd. */
  payDay: string;
  /** The first instant of the pay day (midnight Pacific). Admin approval is still required. */
  paysOn: Date;
}

const isoDay = (year: number, month: number, day: number) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

function quarterFor(year: number, q: 1 | 2 | 3 | 4, payDays: number = KEY_CONFIG.quarterlyBonus.payDaysAfterQuarterEnd): Quarter {
  const first = isoDay(year, (q - 1) * 3 + 1, 1);
  const nextFirst = q === 4 ? isoDay(year + 1, 1, 1) : isoDay(year, q * 3 + 1, 1);
  const lastDay = addDays(nextFirst, -1);
  const payDay = addDays(lastDay, payDays);
  return { year, q, label: `${year}-Q${q}`, start: startOfKeyDay(first), end: startOfKeyDay(nextFirst), lastDay, payDay, paysOn: startOfKeyDay(payDay) };
}

/** The quarter a moment belongs to, by the Pacific calendar. */
export function quarterOf(d: Date, payDays: number = KEY_CONFIG.quarterlyBonus.payDaysAfterQuarterEnd): Quarter {
  const [year, month] = keyIsoDay(d).split("-").map(Number);
  return quarterFor(year, (Math.floor((month - 1) / 3) + 1) as 1 | 2 | 3 | 4, payDays);
}

/**
 * The bonus pays N days after the quarter ends. `quarterEndExclusive` is the
 * first instant of the next quarter (midnight Pacific on Jan 1 for Q4), so the
 * last day of the quarter is the day before: Dec 31 + 3 days = Jan 3. Returns
 * the first instant of that pay day, Pacific.
 */
export function bonusPayDate(quarterEndExclusive: Date, payDays: number = KEY_CONFIG.quarterlyBonus.payDaysAfterQuarterEnd): Date {
  return startOfKeyDay(addDays(keyIsoDay(quarterEndExclusive), payDays - 1));
}

export function parseQuarter(label: string): Quarter | null {
  const m = /^(\d{4})-Q([1-4])$/.exec(label.trim());
  if (!m) return null;
  return quarterFor(Number(m[1]), Number(m[2]) as 1 | 2 | 3 | 4);
}

export function previousQuarter(d: Date): Quarter {
  const cur = quarterOf(d);
  return cur.q === 1 ? quarterFor(cur.year - 1, 4) : quarterFor(cur.year, (cur.q - 1) as 1 | 2 | 3);
}

/** Calendar days left in the quarter, counting today (Pacific): 1 on the last day, 2 the day before. */
export function daysLeftInQuarter(d: Date): number {
  return Math.max(0, daysBetween(keyIsoDay(d), quarterOf(d).lastDay) + 1);
}

/** A quarter's bonus can be approved once the quarter is over (midnight Pacific), and paid from the start of its pay day. */
export function bonusTiming(q: Quarter, now: Date = new Date()): { quarterOver: boolean; payable: boolean } {
  return { quarterOver: now.getTime() >= q.end.getTime(), payable: now.getTime() >= q.paysOn.getTime() };
}

/* ------------------------------------------------------- the top sellers */

export interface SellerBottles {
  memberId: string;
  /** Bottles Sold in the quarter (every bottle counts once). */
  bottles: number;
  /** Net sales in the quarter — tie-break only. */
  netCents?: number;
}

export interface RankedSeller extends SellerBottles {
  rank: number;
}

/**
 * Rank sellers by Bottles Sold. Ties break on net sales, then member id, so
 * the order (and who is 10th) is always the same for the same numbers.
 * Members with no bottles are not ranked.
 */
export function rankSellers(members: SellerBottles[]): RankedSeller[] {
  return members
    .filter((m) => m.bottles > 0)
    .sort((a, b) => b.bottles - a.bottles || (b.netCents ?? 0) - (a.netCents ?? 0) || a.memberId.localeCompare(b.memberId))
    .map((m, i) => ({ ...m, rank: i + 1 }));
}

export interface BonusAllocation {
  memberId: string;
  rank: number;
  bottles: number;
  /** Share of the top group's bottles, 0..1. */
  share: number;
  cents: number;
}

/**
 * Who can share the pot: members with at least `minBottles` Bottles Sold in
 * the quarter, ranked. A member with no sale never shares, however few
 * sellers there are.
 */
export function eligibleSellers(members: SellerBottles[], minBottles: number = KEY_CONFIG.quarterlyBonus.minBottlesToShare): RankedSeller[] {
  const min = Math.max(1, minBottles);
  return rankSellers(members.filter((m) => m.bottles >= min));
}

/**
 * Split the pot among the TOP N eligible sellers of the quarter, in proportion
 * to their Bottles Sold within that top group. Largest-remainder rounding, so
 * the allocations always add up to the pot exactly. Sellers outside the top N
 * get nothing; if fewer than N are eligible, only those split it all; if
 * nobody is eligible, nothing is allocated.
 */
export function splitTopSellers(
  poolCents: number,
  members: SellerBottles[],
  topN: number = KEY_CONFIG.quarterlyBonus.topN,
  minBottles: number = KEY_CONFIG.quarterlyBonus.minBottlesToShare,
): BonusAllocation[] {
  const top = eligibleSellers(members, minBottles).slice(0, Math.max(0, topN));
  const total = top.reduce((s, m) => s + m.bottles, 0);
  if (!top.length || total <= 0) return [];
  const pool = Math.max(0, Math.floor(poolCents));
  const raw = top.map((m) => {
    const exact = (pool * m.bottles) / total;
    return { m, floor: Math.floor(exact), rem: exact - Math.floor(exact) };
  });
  let left = pool - raw.reduce((s, r) => s + r.floor, 0);
  const extra = new Set<string>();
  for (const r of [...raw].sort((a, b) => b.rem - a.rem || a.m.rank - b.m.rank)) {
    if (left <= 0) break;
    extra.add(r.m.memberId);
    left--;
  }
  return raw.map((r) => ({
    memberId: r.m.memberId,
    rank: r.m.rank,
    bottles: r.m.bottles,
    share: r.m.bottles / total,
    cents: r.floor + (extra.has(r.m.memberId) ? 1 : 0),
  }));
}

/* ----------------------------------------------------------------- the pot */

/**
 * One line of the quarter's sales ledger, summed per member and status.
 * Refund reversals are negative rows that carry their sale's status and date,
 * so adding the rows up gives sales net of refunds.
 */
export interface LedgerGroup {
  memberId: string;
  /** credited | held | rejected */
  status: string;
  netCents: number;
  bottles: number;
}

/**
 * The base the pot (and commission) is built on: CREDITED rows only. Held and
 * rejected sales count for nothing; refunds are already netted in. Approved
 * Ulta receipts are credited rows like any other sale.
 */
export function creditedSellers(groups: LedgerGroup[]): { sellers: Array<Required<SellerBottles>>; armyNetCents: number } {
  const by = new Map<string, Required<SellerBottles>>();
  for (const g of groups) {
    if (g.status !== "credited") continue;
    const cur = by.get(g.memberId) ?? { memberId: g.memberId, bottles: 0, netCents: 0 };
    cur.bottles += g.bottles;
    cur.netCents += g.netCents;
    by.set(g.memberId, cur);
  }
  const sellers = [...by.values()];
  return { sellers, armyNetCents: sellers.reduce((s, m) => s + m.netCents, 0) };
}

/** The slice of army sales that goes into the pot (rate from config: David's decision). Never negative. */
export function potFromSalesCents(armyNetCents: number, rate: number = KEY_CONFIG.quarterlyBonus.potRateOfArmySales): number {
  if (!Number.isFinite(armyNetCents) || armyNetCents <= 0) return 0;
  // Integer math (rate in millionths) so a half cent always rounds the same way.
  return roundCents((Math.round(armyNetCents) * Math.round(rate * 1_000_000)) / 1_000_000);
}

export interface PotBreakdown {
  /** Army sales the pot is built on (credited, net of refunds). */
  armyNetCents: number;
  /** The slice of those sales in the pot. */
  salesCents: number;
  /** Extra dollars the admin added for the quarter. */
  topupCents: number;
  /** salesCents + topupCents: what creators see. */
  potCents: number;
}

/** The quarter's pot = the slice of army sales + the admin top-up (0 unless set). */
export function potBreakdown(armyNetCents: number, topupCents: number | null | undefined = 0, rate: number = KEY_CONFIG.quarterlyBonus.potRateOfArmySales): PotBreakdown {
  const salesCents = potFromSalesCents(armyNetCents, rate);
  const topup = typeof topupCents === "number" && Number.isFinite(topupCents) ? Math.max(0, Math.round(topupCents)) : 0;
  return { armyNetCents, salesCents, topupCents: topup, potCents: salesCents + topup };
}

/** The pot's rate as people read it: "5%" (or "2.5%"). Every screen and email shows the rate through this. */
export function potRateLabel(rate: number = KEY_CONFIG.quarterlyBonus.potRateOfArmySales): string {
  return `${Math.round(rate * 1000) / 10}%`;
}

/**
 * The one sentence that says what goes into the pot (David, Dec 2026): "Laurel Bath House adds 5% of
 * every sale to the pot." Every screen and email words the pot as a share of every SALE, never
 * "every bottle sold adds 5%" (the pot is built on sales dollars, not bottles).
 */
export function potSaleLine(rate: number = KEY_CONFIG.quarterlyBonus.potRateOfArmySales): string {
  return `Laurel Bath House adds ${potRateLabel(rate)} of every sale to the pot.`;
}

/** @deprecated The pot is no longer suggested, it is built: use potFromSalesCents. Kept so older callers still work. */
export function suggestedPoolCents(armyNetCents: number, rate: number = KEY_CONFIG.quarterlyBonus.potRateOfArmySales): number {
  return potFromSalesCents(armyNetCents, rate);
}

/** How full the pot drawing is: 0 (empty) up to the number of steps in config (overflowing). Display only. */
export function potFillLevel(potCents: number, steps: readonly number[] = KEY_CONFIG.quarterlyBonus.potFillStepsCents): number {
  return steps.filter((s) => potCents >= s).length;
}

/**
 * A member's place in the pot right now:
 *  - locked:  no Bottle Sold this quarter yet (they can't share until they sell);
 *  - chasing: selling, but outside the top N;
 *  - in:      in the top N, with their share of today's pot (an estimate until the quarter is approved).
 */
export type PotStanding =
  | { state: "locked"; bottles: number; bottlesToGetIn: number; bottlesToTop: number; topFull: boolean }
  | { state: "chasing"; bottles: number; rank: number; bottlesToTop: number }
  | { state: "in"; bottles: number; rank: number; estimateCents: number };

export function potStanding(
  potCents: number,
  members: SellerBottles[],
  myId: string,
  topN: number = KEY_CONFIG.quarterlyBonus.topN,
  minBottles: number = KEY_CONFIG.quarterlyBonus.minBottlesToShare,
): PotStanding {
  const ranked = eligibleSellers(members, minBottles);
  const me = ranked.find((r) => r.memberId === myId);
  if (!me) {
    const bottles = Math.max(0, members.find((m) => m.memberId === myId)?.bottles ?? 0);
    return { state: "locked", bottles, bottlesToGetIn: Math.max(1, Math.max(1, minBottles) - bottles), bottlesToTop: bottlesToTopN(bottles, ranked, myId, topN), topFull: ranked.length >= topN };
  }
  if (me.rank > topN) return { state: "chasing", bottles: me.bottles, rank: me.rank, bottlesToTop: bottlesToTopN(me.bottles, ranked, myId, topN) };
  const mine = splitTopSellers(potCents, members, topN, minBottles).find((a) => a.memberId === myId);
  return { state: "in", bottles: me.bottles, rank: me.rank, estimateCents: mine?.cents ?? 0 };
}

/**
 * Bottles a member still needs to break into the top N. 0 when already in.
 * They have to pass whoever holds the last spot (one more bottle than them);
 * when the top N isn't full yet, a single bottle gets a non-seller in.
 */
export function bottlesToTopN(myBottles: number, ranked: RankedSeller[], myId: string, topN: number = KEY_CONFIG.quarterlyBonus.topN): number {
  const me = ranked.find((r) => r.memberId === myId);
  if (me && me.rank <= topN) return 0;
  const last = ranked[topN - 1];
  if (!last) return Math.max(0, 1 - Math.max(0, myBottles));
  return Math.max(1, last.bottles - Math.max(0, myBottles) + 1);
}

/**
 * "Rising" tag on the leaderboard: a member whose pace over the last week
 * ranks at least `jump` places better than their standing for the period.
 */
export function risingMembers(period: RankedSeller[], lastWeek: RankedSeller[], jump = 2): Set<string> {
  const weekRank = new Map(lastWeek.map((r) => [r.memberId, r.rank]));
  const out = new Set<string>();
  for (const r of period) {
    const w = weekRank.get(r.memberId);
    if (w !== undefined && r.rank - w >= jump) out.add(r.memberId);
  }
  return out;
}
