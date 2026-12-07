/**
 * Pure pool math: the quarterly Army Bonus Pool and The Big Win Pool ladder.
 * Unit tested in tests/key-pools.test.ts.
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
  /** Payout date: quarter end + payDaysAfterQuarterEnd. */
  paysOn: Date;
}

export function quarterOf(d: Date, payDays: number = KEY_CONFIG.armyPool.payDaysAfterQuarterEnd): Quarter {
  const year = d.getUTCFullYear();
  const q = (Math.floor(d.getUTCMonth() / 3) + 1) as 1 | 2 | 3 | 4;
  const start = new Date(Date.UTC(year, (q - 1) * 3, 1));
  const end = new Date(Date.UTC(year, q * 3, 1));
  // "15 days after quarter end": Dec 31 end → Jan 15.
  const paysOn = new Date(end.getTime() + (payDays - 1) * 86_400_000);
  return { year, q, label: `${year}-Q${q}`, start, end, paysOn };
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

/* ---------------------------------------------------------- army bonus pool */

export function armyPoolCents(armyNetCents: number, rate: number = KEY_CONFIG.armyPool.rate): number {
  return armyNetCents > 0 ? roundCents(armyNetCents * rate) : 0;
}

export interface MemberBottles {
  memberId: string;
  bottles: number; // counted Bottles Sold in the period (Ulta 2× already applied)
}

export interface PoolShare {
  memberId: string;
  bottles: number;
  share: number; // 0..1
  cents: number;
}

/**
 * Split a pool by each member's share of the period's Bottles Sold. Uses the
 * largest-remainder method so the shares always add up to the pool exactly.
 * Members with zero or negative bottles get nothing.
 */
export function splitPool(poolCents: number, members: MemberBottles[]): PoolShare[] {
  const eligible = members.filter((m) => m.bottles > 0);
  const total = eligible.reduce((s, m) => s + m.bottles, 0);
  if (poolCents <= 0 || total <= 0) {
    return eligible.map((m) => ({ memberId: m.memberId, bottles: m.bottles, share: 0, cents: 0 }));
  }
  const raw = eligible.map((m) => {
    const exact = (poolCents * m.bottles) / total;
    return { m, floor: Math.floor(exact), rem: exact - Math.floor(exact) };
  });
  let left = poolCents - raw.reduce((s, r) => s + r.floor, 0);
  const order = [...raw].sort((a, b) => b.rem - a.rem || b.m.bottles - a.m.bottles || a.m.memberId.localeCompare(b.m.memberId));
  const bonus = new Map<string, number>();
  for (const r of order) {
    if (left <= 0) break;
    bonus.set(r.m.memberId, 1);
    left--;
  }
  return raw.map((r) => ({
    memberId: r.m.memberId,
    bottles: r.m.bottles,
    share: r.m.bottles / total,
    cents: r.floor + (bonus.get(r.m.memberId) ?? 0),
  }));
}

/* ------------------------------------------------------------ big win pool */

export interface BigWinStatus {
  locked: boolean;
  /** Current unlocked pool % (0 when locked). Capped at hardCapPct. */
  pct: number;
  /** Next rung, or null at the top. */
  next: { bottles: number; pct: number } | null;
  bottlesToNext: number | null;
  /** 0..1 progress from the current rung to the next. */
  progressToNext: number;
}

export function bigWinStatus(
  armyLifetimeBottles: number,
  ladder: ReadonlyArray<{ bottles: number; pct: number }> = KEY_CONFIG.bigWinPool.ladder,
  hardCap: number = KEY_CONFIG.bigWinPool.hardCapPct,
): BigWinStatus {
  const sorted = [...ladder].sort((a, b) => a.bottles - b.bottles);
  const b = Math.max(0, armyLifetimeBottles);
  let current: { bottles: number; pct: number } | null = null;
  for (const rung of sorted) if (b >= rung.bottles) current = rung;
  const next = sorted.find((r) => r.bottles > b) ?? null;
  const floor = current?.bottles ?? 0;
  return {
    locked: current === null,
    pct: current ? Math.min(current.pct, hardCap) : 0,
    next: next ? { bottles: next.bottles, pct: Math.min(next.pct, hardCap) } : null,
    bottlesToNext: next ? next.bottles - b : null,
    progressToNext: next ? (b - floor) / (next.bottles - floor) : 1,
  };
}

/** Member share of The Big Win Pool = member lifetime bottles ÷ army lifetime bottles. */
export function bigWinMemberShare(memberLifetimeBottles: number, armyLifetimeBottles: number): number {
  if (armyLifetimeBottles <= 0 || memberLifetimeBottles <= 0) return 0;
  return Math.min(1, memberLifetimeBottles / armyLifetimeBottles);
}

/** "1,600 bottles to unlock 1%" / "3,000 bottles to 3%" / "Top of the ladder". */
export function bigWinHeadline(s: BigWinStatus): string {
  if (!s.next || s.bottlesToNext === null) return `Top of the ladder · ${pctLabel(s.pct)}`;
  const n = s.bottlesToNext.toLocaleString("en-US");
  return s.locked ? `${n} bottles to unlock ${pctLabel(s.next.pct)}` : `${n} bottles to ${pctLabel(s.next.pct)}`;
}

export function pctLabel(fraction: number, digits = 0): string {
  return `${(fraction * 100).toFixed(digits)}%`;
}
