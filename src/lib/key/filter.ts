/**
 * THE KEY — the door's filter (pure: no database, no network).
 *
 * DAVID'S DECISIONS (Dec 8 2026), pinned by tests/key-filter.test.ts:
 *   A. "I'm here to grow together, not just to post." must be ticked to apply
 *      (checked here on the server, not only by the browser).
 *   B. Three proofs: a past sale (post link or screenshot), the last product
 *      they got their audience to buy (≤300 chars), a last-30-days stats
 *      screenshot. Each one is either given or skipped on purpose.
 *   C. All three skipped → TRIAL member right away (buying is the filter).
 *      One or two given → the normal waitlist for David. All three → the
 *      waitlist too, with "proof: 3/3" on the row.
 *   D. Use it or lose it: no credited sale in the first 30 days → paused.
 *      Not retroactive (the clock never starts before the release), and an
 *      un-pause starts a fresh 30 days.
 *   E. The VIP List: trial members join it with a credited sale within 30
 *      days of joining.
 */
import { randomBytes } from "node:crypto";
import { KEY_CONFIG } from "./config";

const DAY = 86_400_000;

/* ------------------------------------------------------------ A · checkbox */

/** The "grow together" box: a checkbox posts "on" (or the value we gave it). Anything else is not ticked. */
export function growTogetherTicked(v: unknown): boolean {
  return typeof v === "string" && (v === "on" || v === "1" || v === "yes");
}

/* -------------------------------------------------------------- B · proofs */

export interface ProofInput {
  /** A pasted post link (proof of a past sale). */
  saleUrl: string | null;
  /** A stored screenshot of an affiliate dashboard / code sales. */
  saleShot: string | null;
  /** "What's the last product you got your audience to buy, and roughly how many?" */
  lastSale: string | null;
  /** A stored screenshot of their last-30-days stats. */
  statsShot: string | null;
  /** The "I don't have this" boxes. */
  skipSale: boolean;
  skipLastSale: boolean;
  skipStats: boolean;
}

export type ProofCheck = { ok: true; count: number; given: { sale: boolean; lastSale: boolean; stats: boolean } } | { ok: false; missing: "sale" | "lastSale" | "stats" | "lastSaleLong" | "saleUrl" };

/** An http(s) link with a host, nothing else. */
export function cleanProofUrl(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || !u.hostname.includes(".")) return null;
    return u.toString().slice(0, 500);
  } catch {
    return null;
  }
}

/**
 * Score the three proofs. A proof counts when it is given (a skip box ticked
 * next to a given proof is ignored: what they gave wins). A step left empty
 * without its skip box is sent back, so every skip is on purpose.
 */
export function checkProofs(p: ProofInput, maxChars: number = KEY_CONFIG.apply.proofs.lastSale.maxChars): ProofCheck {
  const lastSale = (p.lastSale ?? "").trim();
  if (lastSale.length > maxChars) return { ok: false, missing: "lastSaleLong" };
  const sale = Boolean(p.saleUrl || p.saleShot);
  const given = { sale, lastSale: lastSale.length > 0, stats: Boolean(p.statsShot) };
  if (!given.sale && !p.skipSale) return { ok: false, missing: "sale" };
  if (!given.lastSale && !p.skipLastSale) return { ok: false, missing: "lastSale" };
  if (!given.stats && !p.skipStats) return { ok: false, missing: "stats" };
  return { ok: true, count: Number(given.sale) + Number(given.lastSale) + Number(given.stats), given };
}

export type ApplyRoute = "trial" | "waitlist";

/** 0 of 3 → the trial (C). 1–3 of 3 → the waitlist, where David decides. */
export function routeForProofs(count: number): ApplyRoute {
  return count <= 0 ? "trial" : "waitlist";
}

/** "proof: 2/3" on the Waitlist row (null for applications made before the proofs existed). */
export function proofBadge(count: number | null | undefined): string | null {
  return count === null || count === undefined ? null : `proof: ${Math.max(0, Math.min(3, count))}/3`;
}

/**
 * May this application become a trial? Only a brand-new email (re-applying
 * never mints a second 50% code, and a "Not now" stays a "Not now"), only
 * with zero proofs, and only under the daily cap.
 */
export function trialAllowed(args: { proofCount: number; newApplication: boolean; trialsToday: number; maxPerDay?: number }): boolean {
  const cap = args.maxPerDay ?? KEY_CONFIG.trial.maxPerDay;
  if (routeForProofs(args.proofCount) !== "trial" || !args.newApplication) return false;
  return cap <= 0 || args.trialsToday < cap;
}

/* -------------------------------------------------------- C · the 50% code */

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I

/** TRIAL-7KQ2MX: random, so it cannot be guessed from a handle. */
export function trialCode(prefix: string = KEY_CONFIG.trial.codePrefix, bytes: Buffer = randomBytes(6)): string {
  let s = "";
  for (const b of bytes) s += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return `${prefix}-${s}`;
}

export function trialCodeEndsAt(from: Date, days: number = KEY_CONFIG.trial.codeDays): Date {
  return new Date(from.getTime() + days * DAY);
}

/** "Shop now": the storefront with the code already applied. */
export function trialShopUrl(code: string, host: string = KEY_CONFIG.storefrontHost, path: string = KEY_CONFIG.trial.shopPath): string {
  return `https://${host}/discount/${encodeURIComponent(code)}?redirect=${encodeURIComponent(path)}`;
}

export type TrialBottle = { name: string; variantId: string; priceCents: number };

const VARIANT_GID = "gid://shopify/ProductVariant/";

/** A variant's number: "gid://shopify/ProductVariant/123" or "123" → "123". Anything else → null. */
export function variantNumber(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  const n = t.startsWith(VARIANT_GID) ? t.slice(VARIANT_GID.length) : t;
  return /^\d{1,20}$/.test(n) ? n : null;
}

/**
 * "Buy now": straight to checkout with one bottle in the cart and the code
 * already on it. The storefront's cart permalink (/cart/<variant>:1) builds
 * the cart and sends them to checkout; ?discount= applies the code.
 */
export function trialBuyUrl(code: string, variantId: string, host: string = KEY_CONFIG.storefrontHost): string {
  const n = variantNumber(variantId);
  if (!n) throw new Error(`Not a product variant: ${variantId}`);
  return `https://${host}/cart/${n}:1?discount=${encodeURIComponent(code)}`;
}

/** The bottle on the hand-kept trial list for a variant (gid or number). Not on the list → null. */
export function trialBottle(v: string | null | undefined, bottles: readonly TrialBottle[] = KEY_CONFIG.trial.bottles): TrialBottle | null {
  const n = variantNumber(v);
  return n ? (bottles.find((b) => variantNumber(b.variantId) === n) ?? null) : null;
}

/** "$78", "$39", "$12.50": whole dollars without the cents. */
export function dollars(cents: number): string {
  const d = Math.max(0, cents) / 100;
  return `$${Number.isInteger(d) ? d.toString() : d.toFixed(2)}`;
}

/** The price after the trial code: never below $0. */
export function trialPriceCents(priceCents: number, amountOffCents: number = KEY_CONFIG.trial.amountOffCents): number {
  return Math.max(0, priceCents - amountOffCents);
}

/** Each bottle in the trial dropdown: its option text, both prices and its one-click checkout link. */
export function trialBuyOptions(code: string, bottles: readonly TrialBottle[] = KEY_CONFIG.trial.bottles, amountOffCents: number = KEY_CONFIG.trial.amountOffCents, host?: string) {
  return bottles.map((b): TrialBuyOption => ({
    name: b.name,
    variantId: b.variantId,
    label: `${b.name} — ${dollars(b.priceCents)}`,
    full: dollars(b.priceCents),
    now: dollars(trialPriceCents(b.priceCents, amountOffCents)),
    href: trialBuyUrl(code, b.variantId, host),
  }));
}

/** One row of the trial dropdown, ready to show (strings only, so the browser needs no money math). */
export type TrialBuyOption = { name: string; variantId: string; label: string; full: string; now: string; href: string };

/** The buyer's own 50% bottle is not a sale for them (it is their own purchase). */
export function usedOwnTrialCode(orderCodes: readonly string[], trialCodeValue: string | null | undefined): boolean {
  const c = (trialCodeValue ?? "").trim().toUpperCase();
  return Boolean(c) && orderCodes.some((x) => x.trim().toUpperCase() === c);
}

/* ------------------------------------------------------------ E · VIP List */

/**
 * A trial member joins the VIP List with a credited sale (≥1 Bottle Sold,
 * credited, net of refunds) ordered within saleWindowDays of joining.
 */
export function earnsVip(args: { vip: boolean; trialStartedAt: Date | null; bottlesInWindow: number }): boolean {
  return !args.vip && Boolean(args.trialStartedAt) && args.bottlesInWindow >= 1;
}

export function vipWindow(trialStartedAt: Date, days: number = KEY_CONFIG.trial.saleWindowDays): { from: Date; to: Date } {
  return { from: trialStartedAt, to: new Date(trialStartedAt.getTime() + days * DAY) };
}

/** Days a trial member has left to make the sale that puts them on the VIP List (never negative). */
export function daysLeftForVip(trialStartedAt: Date, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((vipWindow(trialStartedAt).to.getTime() - now.getTime()) / DAY));
}

/** Show "You're on the VIP List" for a while after a first sale put them there. */
export function showVipCelebration(m: { vip: boolean; vipSource?: string | null; vipChangedAt?: Date | null }, now: Date = new Date(), days: number = KEY_CONFIG.vip.celebrateDays): boolean {
  if (!m.vip || m.vipSource !== "first_sale" || !m.vipChangedAt) return false;
  return now.getTime() - m.vipChangedAt.getTime() < days * DAY;
}

/* -------------------------------------------------- D · use it or lose it */

export interface PauseMember {
  status: string;
  joinedAt: Date;
  unpausedAt?: Date | null;
}

/**
 * When the member's 30 days started: the latest of joining, the release
 * (not retroactive) and the last un-pause (a fresh 30 days).
 */
export function salesClockStart(m: PauseMember, releaseAt: string = KEY_CONFIG.useItOrLoseIt.startsAt): Date {
  const release = Date.parse(releaseAt);
  const times = [m.joinedAt.getTime(), Number.isFinite(release) ? release : 0, m.unpausedAt ? m.unpausedAt.getTime() : 0];
  return new Date(Math.max(...times));
}

/** The day the 30 days run out. */
export function pauseDueAt(m: PauseMember, days: number = KEY_CONFIG.useItOrLoseIt.days, releaseAt?: string): Date {
  return new Date(salesClockStart(m, releaseAt).getTime() + days * DAY);
}

/**
 * Pause now? Only an active member, only once their 30 days are over, and
 * only with no credited Bottle Sold at all (lifetime, net of refunds: a
 * member who has ever sold is never paused by this rule).
 */
export function shouldPause(m: PauseMember, lifetimeBottles: number, now: Date = new Date(), cfg: { enabled: boolean; days: number; startsAt: string } = KEY_CONFIG.useItOrLoseIt): boolean {
  if (!cfg.enabled || m.status !== "active") return false;
  if (lifetimeBottles >= 1) return false;
  return now.getTime() >= pauseDueAt(m, cfg.days, cfg.startsAt).getTime();
}

/** Days left on the clock (for Home: "Make your first sale in N days"). Never negative. */
export function daysLeftToSell(m: PauseMember, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((pauseDueAt(m).getTime() - now.getTime()) / DAY));
}

/* ------------------------------------------------------------- the email */

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The kind "you're paused" email. Plain words, one way back. */
export function buildPauseEmail(args: { name?: string | null; contact?: string }): { subject: string; text: string; html: string } {
  const contact = args.contact ?? KEY_CONFIG.contact.creatorEmail;
  const hi = (args.name ?? "").trim().split(/\s+/)[0] || "Hi";
  const lines = [
    `${hi},`,
    `Your Key is paused for now: we didn't see a sale in your first ${KEY_CONFIG.useItOrLoseIt.days} days.`,
    "No hard feelings. The Key is built for creators who sell, and we're a small, self-funded brand.",
    `If you're ready to go, reply to this email or write to ${contact} and we'll take a look. Any sale while you're paused is kept and counts once we turn you back on.`,
    "Laurel Bath House",
  ];
  return { subject: KEY_CONFIG.useItOrLoseIt.emailSubject, text: lines.join("\n\n"), html: lines.map((l) => `<p>${esc(l)}</p>`).join("") };
}

/** The trial email: their code, the shop link and the account link, so nothing is lost if they close the tab. */
export function buildTrialEmail(args: { code: string | null; shopUrl: string | null; accountUrl: string; codeEndsAt: Date | null }): { subject: string; text: string; html: string } {
  const t = KEY_CONFIG.apply.trial;
  const lines = [
    t.headline,
    t.stepsIntro,
    `Step 1: ${t.step1}. ` + (args.code ? `${t.codeTitle} Your code: ${args.code}${args.codeEndsAt ? ` (works once, for this email, until ${args.codeEndsAt.toISOString().slice(0, 10)})` : ""}.` : t.codeMissing),
    ...(args.shopUrl ? [`${t.shopButton}: ${args.shopUrl}`] : []),
    `Step 2: ${t.accountButton}. ${t.accountLine} ${args.accountUrl}`,
    `Step 3: ${t.step3}. ${t.step3Line} ${t.note}`,
    "Laurel Bath House",
  ];
  return { subject: "You're in the trial. $39 off your first bottle inside.", text: lines.join("\n\n"), html: lines.map((l) => `<p>${esc(l)}</p>`).join("") };
}
