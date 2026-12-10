/**
 * LEAKED-CODE PROTECTION — pure rules. "The code gives the discount, the link
 * gives the credit."
 *
 *  1. Order came through a creator LINK (lbh_key cart attribute / cookie)
 *     → credited automatically.
 *  2. CODE only, no link → credited UNLESS flagged. A flagged order is HELD
 *     for admin review (approve → credit, reject → no credit). Flags:
 *       a. the referrer / landing site is a coupon site (config list), or
 *       b. the code's code-only uses today spike past its trailing 14-day
 *          average (config multiple, with a minimum floor).
 *
 * Plus the life of a code: per-post codes expire 30 days after creation, and
 * a disabled or rotated code stops earning credit from that moment.
 * Unit tested in tests/key-leak.test.ts.
 */
import { KEY_CONFIG } from "./config";

type LeakCfg = { couponSites: ReadonlyArray<string>; trailingDays: number; spikeMultiplier: number; spikeMinDailyUses: number };
const CFG: LeakCfg = KEY_CONFIG.leakProtection;

/* ------------------------------------------------------------ coupon sites */

function hostOf(raw: string): string {
  const t = raw.trim().toLowerCase();
  if (!t) return "";
  try {
    return new URL(t.includes("://") ? t : `https://${t}`).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** utm_source / ref style params on a landing URL (relative or absolute). */
function sourceParams(raw: string): string[] {
  try {
    const u = new URL(raw.trim(), "https://x.invalid");
    return ["utm_source", "utm_medium", "utm_campaign", "source", "aff", "affiliate"].map((k) => (u.searchParams.get(k) ?? "").toLowerCase()).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Returns the coupon-site fragment that matched, or null. Matches the
 * referrer's host and the landing URL's host + utm/source params. A fragment
 * with a dot ("coupons.com") must match a whole host suffix; a bare word
 * ("honey") matches a whole label of the host or a whole source token, so
 * "honeybee-shop.com" is not a hit.
 */
export function couponSiteMatch(referrer: string | null | undefined, landingSite: string | null | undefined, sites: ReadonlyArray<string> = CFG.couponSites): string | null {
  const hosts = [hostOf(referrer ?? ""), /^https?:\/\//i.test(landingSite ?? "") ? hostOf(landingSite ?? "") : ""].filter(Boolean);
  const tokens = sourceParams(landingSite ?? "").flatMap((v) => v.split(/[^a-z0-9.]+/)).filter(Boolean);
  for (const site of sites) {
    const s = site.toLowerCase();
    if (s.includes(".")) {
      if (hosts.some((h) => h === s || h.endsWith(`.${s}`))) return site;
      if (tokens.includes(s)) return site;
    } else {
      if (hosts.some((h) => h.split(".").includes(s))) return site;
      if (tokens.includes(s)) return site;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ spikes */

/**
 * Daily code-only uses above this number are a spike: the larger of the
 * floor and (trailing daily average × multiple).
 */
export function spikeThreshold(trailingUses: number, cfg: LeakCfg = CFG): number {
  const avg = Math.max(0, trailingUses) / Math.max(1, cfg.trailingDays);
  return Math.max(cfg.spikeMinDailyUses, Math.ceil(avg * cfg.spikeMultiplier));
}

/**
 * Is this order part of a spike? `usesTodayIncludingThis` counts today's
 * code-only orders on the code INCLUDING the one being judged;
 * `trailingUses` is the total over the trailing window BEFORE today.
 */
export function isSpike(usesTodayIncludingThis: number, trailingUses: number, cfg: LeakCfg = CFG): boolean {
  return usesTodayIncludingThis > spikeThreshold(trailingUses, cfg);
}

export interface DayCount {
  /** YYYY-MM-DD (UTC). */
  day: string;
  uses: number;
}

/**
 * For the per-code usage view: walks a code's daily code-only uses in date
 * order and marks each day against the threshold built from the days before
 * it. `spikeStart` is the first day that went over.
 */
export function spikeTimeline(days: DayCount[], cfg: LeakCfg = CFG): { days: Array<DayCount & { threshold: number; spike: boolean }>; spikeStart: string | null } {
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
  const byDay = new Map(sorted.map((d) => [d.day, d.uses]));
  let spikeStart: string | null = null;
  const out = sorted.map((d) => {
    let trailing = 0;
    const t = Date.parse(`${d.day}T00:00:00Z`);
    for (let i = 1; i <= cfg.trailingDays; i++) trailing += byDay.get(new Date(t - i * 86_400_000).toISOString().slice(0, 10)) ?? 0;
    const threshold = spikeThreshold(trailing, cfg);
    const spike = d.uses > threshold;
    if (spike && !spikeStart) spikeStart = d.day;
    return { ...d, threshold, spike };
  });
  return { days: out, spikeStart };
}

/* ------------------------------------------------------------- the verdict */

export type HoldReason = { kind: "coupon_site"; site: string } | { kind: "spike"; usesToday: number; threshold: number } | { kind: "paused" } | { kind: "trial_self_purchase" };

export interface AttributionInput {
  /** A creator link was on the order (lbh_key cart attribute / cookie). */
  hasLink: boolean;
  /** A creator code that is still earning credit was used. */
  hasCode: boolean;
  referrer?: string | null;
  landingSite?: string | null;
  /** Today's code-only orders on this code, including this one. */
  codeOnlyUsesToday?: number;
  /** Code-only orders on this code over the trailing window before today. */
  trailingCodeOnlyUses?: number;
}

export type AttributionVerdict =
  | { credit: "credited"; matchedBy: "link" | "code"; reasons: [] }
  | { credit: "held"; matchedBy: "code"; reasons: HoldReason[] }
  | { credit: "none"; matchedBy: null; reasons: [] };

export function judgeAttribution(a: AttributionInput, cfg: LeakCfg = CFG): AttributionVerdict {
  if (a.hasLink) return { credit: "credited", matchedBy: "link", reasons: [] };
  if (!a.hasCode) return { credit: "none", matchedBy: null, reasons: [] };
  const reasons: HoldReason[] = [];
  const site = couponSiteMatch(a.referrer, a.landingSite, cfg.couponSites);
  if (site) reasons.push({ kind: "coupon_site", site });
  const today = a.codeOnlyUsesToday ?? 1;
  const trailing = a.trailingCodeOnlyUses ?? 0;
  if (isSpike(today, trailing, cfg)) reasons.push({ kind: "spike", usesToday: today, threshold: spikeThreshold(trailing, cfg) });
  return reasons.length ? { credit: "held", matchedBy: "code", reasons } : { credit: "credited", matchedBy: "code", reasons: [] };
}

export function holdReasonLabel(r: HoldReason): string {
  if (r.kind === "paused") return "The creator is paused (no sale in their first 30 days). Approve to credit it, and un-pause them in Members & Keys.";
  if (r.kind === "trial_self_purchase") return "A trial member's own purchase: the buyer looks like them (same email, name or address). A trial self-purchase does not count, so reject it, unless it is a real customer.";
  return r.kind === "coupon_site" ? `Came from a coupon site (${r.site})` : `Code spike: ${r.usesToday} code-only uses today (normal is up to ${r.threshold})`;
}

/**
 * What the CREATOR sees about their own held sales (David, Dec 2026): a count only, in neutral
 * words, never an amount or a reason: "1 sale being reviewed" / "2 sales being reviewed".
 * Null when nothing is held (nothing is shown).
 */
export function heldSalesLine(count: number): string | null {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  if (n <= 0) return null;
  return `${n.toLocaleString("en-US")} ${n === 1 ? "sale" : "sales"} being reviewed`;
}

/* ---------------------------------------------------------- life of a code */

export interface CodeLife {
  createdAt: Date;
  /** Set for per-post codes (createdAt + 30 days). Null = never expires. */
  expiresAt?: Date | null;
  /** Set when the admin disables or rotates the code. */
  disabledAt?: Date | null;
}

/** Per-post codes expire N days after they are created; the creator's main code never does. */
export function codeExpiry(createdAt: Date, postNumber: number | null | undefined, days: number = KEY_CONFIG.codes.perPostExpiryDays): Date | null {
  return postNumber ? new Date(createdAt.getTime() + days * 86_400_000) : null;
}

export type CodeState = "active" | "expired" | "disabled";

/**
 * Does a code earn credit for an order placed at `at`? Disabled/rotated codes
 * stop from the moment they were switched off (an order placed before that
 * still counts, even if its webhook arrives later). Expired codes stop at
 * their expiry.
 */
export function codeStateAt(code: CodeLife, at: Date): CodeState {
  if (code.disabledAt && at.getTime() >= code.disabledAt.getTime()) return "disabled";
  if (code.expiresAt && at.getTime() >= code.expiresAt.getTime()) return "expired";
  return "active";
}

export function codeEarnsCredit(code: CodeLife, at: Date): boolean {
  return codeStateAt(code, at) === "active";
}

const ROTATE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I/O — easy to read aloud

/**
 * A fresh code for a rotation: the old code's word (+ post number) with two
 * random letters in the middle — JULES → JULESQX, JULES3 → JULESQX3. Letters
 * only, so it can never collide with another member's per-post code.
 */
export function rotatedCode(word: string, postNumber: number | null | undefined, taken: ReadonlySet<string>, rand: () => number = Math.random): string {
  const base = word.toUpperCase().replace(/[^A-Z]/g, "");
  for (let i = 0; i < 200; i++) {
    const a = ROTATE_ALPHABET[Math.floor(rand() * ROTATE_ALPHABET.length) % ROTATE_ALPHABET.length];
    const b = ROTATE_ALPHABET[Math.floor(rand() * ROTATE_ALPHABET.length) % ROTATE_ALPHABET.length];
    const code = `${base}${a}${b}${postNumber ? postNumber : ""}`;
    if (!taken.has(code)) return code;
  }
  throw new Error("Could not find a free code.");
}
