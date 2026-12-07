/**
 * Pure math for the LBH Funded Quarterly Bonus: calendar quarters, the payout
 * date, the top-10 split, and leaderboard helpers.
 * Unit tested in tests/key-bonus.test.ts.
 */
import { KEY_CONFIG } from "./config";
import { roundCents } from "./money";

/* ------------------------------------------------------------------ quarters */

export interface Quarter {
  year: number;
  q: 1 | 2 | 3 | 4;
  /** "2026-Q4" */
  label: string;
  /** Inclusive start (UTC midnight). */
  start: Date;
  /** Exclusive end (UTC midnight of the next quarter). */
  end: Date;
  /** Payout date: quarter end + payDaysAfterQuarterEnd (Dec 31 → Jan 3). */
  paysOn: Date;
}

export function quarterOf(d: Date, payDays: number = KEY_CONFIG.quarterlyBonus.payDaysAfterQuarterEnd): Quarter {
  const year = d.getUTCFullYear();
  const q = (Math.floor(d.getUTCMonth() / 3) + 1) as 1 | 2 | 3 | 4;
  const start = new Date(Date.UTC(year, (q - 1) * 3, 1));
  const end = new Date(Date.UTC(year, q * 3, 1));
  return { year, q, label: `${year}-Q${q}`, start, end, paysOn: bonusPayDate(end, payDays) };
}

/**
 * The bonus pays N days after the quarter ends. `quarterEndExclusive` is the
 * first instant of the next quarter (Jan 1 00:00 UTC for Q4), so the last day
 * of the quarter is the day before: Dec 31 + 3 days = Jan 3.
 */
export function bonusPayDate(quarterEndExclusive: Date, payDays: number = KEY_CONFIG.quarterlyBonus.payDaysAfterQuarterEnd): Date {
  return new Date(quarterEndExclusive.getTime() + (payDays - 1) * 86_400_000);
}

export function parseQuarter(label: string): Quarter | null {
  const m = /^(\d{4})-Q([1-4])$/.exec(label.trim());
  if (!m) return null;
  return quarterOf(new Date(Date.UTC(Number(m[1]), (Number(m[2]) - 1) * 3, 1)));
}

export function previousQuarter(d: Date): Quarter {
  const cur = quarterOf(d);
  return quarterOf(new Date(cur.start.getTime() - 86_400_000));
}

export function daysLeftInQuarter(d: Date): number {
  const { end } = quarterOf(d);
  return Math.max(0, Math.ceil((end.getTime() - d.getTime()) / 86_400_000));
}

/** A quarter's bonus can be approved once the quarter is over, and paid from its pay date. */
export function bonusTiming(q: Quarter, now: Date = new Date()): { quarterOver: boolean; payable: boolean } {
  return { quarterOver: now.getTime() >= q.end.getTime(), payable: now.getTime() >= q.paysOn.getTime() };
}

/* ------------------------------------------------------------- the top 10 */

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
 * Split the admin-set pool among the TOP N sellers of the quarter, in
 * proportion to their Bottles Sold within that top group. Largest-remainder
 * rounding, so the allocations always add up to the pool exactly. Sellers
 * outside the top N get nothing; if fewer than N sold, they split it all.
 */
export function splitTopSellers(poolCents: number, members: SellerBottles[], topN: number = KEY_CONFIG.quarterlyBonus.topN): BonusAllocation[] {
  const top = rankSellers(members).slice(0, Math.max(0, topN));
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

/** ADMIN-ONLY: suggested pool amount = 5% (config) of army-driven net sales in the quarter. */
export function suggestedPoolCents(armyNetCents: number, rate: number = KEY_CONFIG.quarterlyBonus.suggestedRateOfArmyNet): number {
  return armyNetCents > 0 ? roundCents(armyNetCents * rate) : 0;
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

/** "Jan 3" */
export function shortDate(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
