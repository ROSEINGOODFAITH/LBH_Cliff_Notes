/**
 * Pure math for THE BIG WIN: if Laurel Bath House is sold in whole or in part,
 * the army gets a share of that sale, split by each member's share of army
 * lifetime Bottles Sold. DISPLAY + LEDGER ONLY — nothing here ever pays.
 *
 * Creators see: locked/unlocked, bottles to go, their own bottles. The army
 * share percentage and the ladder are ADMIN-ONLY.
 * Unit tested in tests/key-bigwin.test.ts.
 */
import { KEY_CONFIG } from "./config";
import { roundCents } from "./money";

type Rung = { bottles: number; pct: number };

export interface BigWinStatus {
  unlocked: boolean;
  unlockBottles: number;
  /** Bottles the army still has to sell to unlock (0 once unlocked). */
  bottlesToUnlock: number;
  /** 0..1 progress toward the unlock. */
  progress: number;
  /** ADMIN-ONLY: the army's current share of a sale (0 while locked). Never above the hard cap. */
  armySharePct: number;
  /** ADMIN-ONLY: next rung of the ladder, or null at the top. */
  next: Rung | null;
  bottlesToNext: number | null;
}

export function bigWinStatus(
  armyLifetimeBottles: number,
  cfg: { unlockBottles: number; ladder: ReadonlyArray<Rung>; hardCapPct: number } = KEY_CONFIG.bigWin,
): BigWinStatus {
  const b = Math.max(0, Math.floor(armyLifetimeBottles));
  const unlocked = b >= cfg.unlockBottles;
  const sorted = [...cfg.ladder].sort((x, y) => x.bottles - y.bottles);
  let current: Rung | null = null;
  for (const rung of sorted) if (b >= rung.bottles) current = rung;
  const next = sorted.find((r) => r.bottles > b) ?? null;
  return {
    unlocked,
    unlockBottles: cfg.unlockBottles,
    bottlesToUnlock: Math.max(0, cfg.unlockBottles - b),
    progress: cfg.unlockBottles > 0 ? Math.min(1, b / cfg.unlockBottles) : 1,
    armySharePct: unlocked && current ? Math.min(current.pct, cfg.hardCapPct) : 0,
    next: next ? { bottles: next.bottles, pct: Math.min(next.pct, cfg.hardCapPct) } : null,
    bottlesToNext: next ? next.bottles - b : null,
  };
}

/** Member share of the army's cut = member lifetime bottles ÷ army lifetime bottles. */
export function bigWinMemberShare(memberLifetimeBottles: number, armyLifetimeBottles: number): number {
  if (armyLifetimeBottles <= 0 || memberLifetimeBottles <= 0) return 0;
  return Math.min(1, memberLifetimeBottles / armyLifetimeBottles);
}

export interface BigWinLedgerRow {
  memberId: string;
  bottles: number;
  /** Share of army lifetime bottles, 0..1. */
  share: number;
}

/** ADMIN ledger: every member with bottles, biggest first, with their share of the army's bottles. */
export function bigWinLedger(members: Array<{ memberId: string; bottles: number }>): { totalBottles: number; rows: BigWinLedgerRow[] } {
  const sellers = members.filter((m) => m.bottles > 0);
  const total = sellers.reduce((s, m) => s + m.bottles, 0);
  return {
    totalBottles: total,
    rows: sellers
      .sort((a, b) => b.bottles - a.bottles || a.memberId.localeCompare(b.memberId))
      .map((m) => ({ memberId: m.memberId, bottles: m.bottles, share: bigWinMemberShare(m.bottles, total) })),
  };
}

/**
 * What-if only (admin ledger + the example on /key/details): a sale of
 * `saleCents` with the army's share at `armyPct` gives the army
 * saleCents × armyPct; a member holding `memberShare` of army bottles gets
 * that × memberShare. The army share is clamped to the hard cap.
 */
export function bigWinWhatIf(saleCents: number, armyPct: number, memberShare: number, hardCap: number = KEY_CONFIG.bigWin.hardCapPct): { armyCents: number; memberCents: number } {
  const pct = Math.max(0, Math.min(armyPct, hardCap));
  const army = roundCents(Math.max(0, saleCents) * pct);
  return { armyCents: army, memberCents: roundCents(army * Math.max(0, Math.min(1, memberShare))) };
}

/** "$20M" / "$400K" / "$950" — compact dollars for the example line. */
export function compactDollars(cents: number): string {
  const d = cents / 100;
  if (d >= 1_000_000) return `$${trim(d / 1_000_000)}M`;
  if (d >= 1_000) return `$${trim(d / 1_000)}K`;
  return `$${Math.round(d)}`;
}
function trim(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}

export function pctLabel(fraction: number, digits = 0): string {
  return `${(fraction * 100).toFixed(digits)}%`;
}
