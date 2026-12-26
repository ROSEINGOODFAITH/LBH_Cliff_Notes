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
import { rateLabel } from "./rates";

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

const POST_HOSTS = ["tiktok.com", "instagram.com", "youtube.com", "youtu.be"];
/** A link to one post on TikTok, Instagram or YouTube. A bare site, or a profile page, is not a post. */
export function cleanPostUrl(v: string | null | undefined): string | null {
  const t = cleanProofUrl(v);
  if (!t) return null;
  const u = new URL(t);
  const host = u.hostname.toLowerCase();
  if (!POST_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return null;
  const parts = u.pathname.split("/").filter(Boolean);
  if (parts.length === 0) return null;
  if (host.endsWith("youtube.com")) return u.searchParams.get("v") || ["shorts", "live"].includes(parts[0]) && parts[1] ? t : null;
  if (host.endsWith("instagram.com")) return parts.some((p, i) => ["p", "reel", "reels", "tv", "share"].includes(p) && Boolean(parts[i + 1])) ? t : null;
  // tiktok.com/@you is a profile; /@you/video/… , /t/… and vm.tiktok.com/… are posts.
  if (host.endsWith("tiktok.com") && parts.length === 1 && parts[0].startsWith("@")) return null;
  return t;
}

/** Does this application carry real proof: a past sale or the 30-day stats? The typed answer alone is not proof. */
export function hasHardProof(given: { sale: boolean; stats: boolean }): boolean {
  return given.sale || given.stats;
}

/** Where an application came from, in plain words for the Back Room ("Meta ad 1202…"). Only our own ad tags count; anything else is null. */
export function adSource(p: { source?: string | null; medium?: string | null; ad?: string | null }): string | null {
  if (p.source !== "facebook" || p.medium !== "paid_social") return null;
  return /^\d{6,25}$/.test(p.ad ?? "") ? `Meta ad ${p.ad}` : "Meta ad";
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
  return `https://${host}/cart/${n}:1?discount=${encodeURIComponent(code)}&only=1`; // only=1: a fresh cart with just this bottle (the storefront keeps the old cart)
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
    label: b.name,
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

/** What the trial clock reads: when the trial started (the Key was claimed) and the last un-pause. */
export interface TrialClockMember {
  trialStartedAt: Date | null;
  unpausedAt?: Date | null;
}

/**
 * When a trial member's current 30 days started (Dec 9 2026): the trial start, or the last
 * un-pause when later (the team's un-pause, or approving a sale held while paused, gives a
 * fresh 30 days). Null = not a trial member. Never depends on finishing onboarding.
 */
export function trialClockStart(m: TrialClockMember): Date | null {
  if (!m.trialStartedAt) return null;
  const un = m.unpausedAt?.getTime() ?? 0;
  return un > m.trialStartedAt.getTime() ? new Date(un) : m.trialStartedAt;
}

/**
 * The sales that can put a trial member on the VIP List: credited, ordered from the trial start
 * up to 30 days after the clock (re)started. After an un-pause it runs to the new deadline, so a
 * sale made while paused counts once the team approves it (it was held until then).
 */
export function trialVipWindow(m: TrialClockMember, days: number = KEY_CONFIG.trial.saleWindowDays): { from: Date; to: Date } | null {
  const start = trialClockStart(m);
  if (!start || !m.trialStartedAt) return null;
  return { from: m.trialStartedAt, to: new Date(start.getTime() + days * DAY) };
}

/** Days a trial member has left to make the sale that puts them on the VIP List (never negative). */
export function daysLeftForVip(m: Date | TrialClockMember, now: Date = new Date()): number {
  const w = m instanceof Date ? vipWindow(m) : trialVipWindow(m);
  if (!w) return 0;
  return Math.max(0, Math.ceil((w.to.getTime() - now.getTime()) / DAY));
}

/** Show "You're on the VIP List" for a while after a first sale put them there. */
export function showVipCelebration(m: { vip: boolean; vipSource?: string | null; vipChangedAt?: Date | null }, now: Date = new Date(), days: number = KEY_CONFIG.vip.celebrateDays): boolean {
  // A first sale or the team put them there (not "VIP from the start", and not a removal).
  if (!m.vip || (m.vipSource !== "first_sale" && m.vipSource !== "team") || !m.vipChangedAt) return false;
  return now.getTime() - m.vipChangedAt.getTime() < days * DAY;
}

/* -------------------------------------------------- D · use it or lose it */

export interface PauseMember {
  status: string;
  joinedAt: Date;
  unpausedAt?: Date | null;
  /** With vipSource: a member who EARNED (first_sale) or was GIVEN (team) the VIP List is never paused by this rule. */
  vip?: boolean | null;
  vipSource?: string | null;
  /** A trial member: their clock runs from the claim, whether or not they finished onboarding. */
  trialStartedAt?: Date | null;
}

/**
 * When the member's 30 days started: the latest of joining, the trial start,
 * the release (not retroactive) and the last un-pause (a fresh 30 days).
 */
export function salesClockStart(m: PauseMember, releaseAt: string = KEY_CONFIG.useItOrLoseIt.startsAt): Date {
  const release = Date.parse(releaseAt);
  const times = [m.joinedAt.getTime(), m.trialStartedAt ? m.trialStartedAt.getTime() : 0, Number.isFinite(release) ? release : 0, m.unpausedAt ? m.unpausedAt.getTime() : 0];
  return new Date(Math.max(...times));
}

/** The VIP sources that protect from the pause. The column default (vip = true, vipSource null) does not. */
export const PAUSE_PROOF_VIP_SOURCES = ["first_sale", "team"] as const;

/**
 * On the VIP List because they earned it (a first sale) or the team gave it (owner decision, Dec 9 2026):
 * never auto-paused, even if a refund leaves them with no sale. A member who is VIP only by the column
 * default (everyone approved before the trial) follows the normal 30-day rule.
 */
export function earnedOrGivenVip(m: { vip?: boolean | null; vipSource?: string | null }): boolean {
  return Boolean(m.vip) && (PAUSE_PROOF_VIP_SOURCES as readonly string[]).includes(m.vipSource ?? "");
}

/**
 * Is this member's clock running? An active member, or a trial member who claimed their Key but
 * never tapped "Enter the House" (still "onboarding": their link already earns, so the clock runs).
 */
export function pauseClockRuns(m: Pick<PauseMember, "status" | "trialStartedAt">): boolean {
  return m.status === "active" || (m.status === "onboarding" && Boolean(m.trialStartedAt));
}

/** The day the 30 days run out. */
export function pauseDueAt(m: PauseMember, days: number = KEY_CONFIG.useItOrLoseIt.days, releaseAt?: string): Date {
  return new Date(salesClockStart(m, releaseAt).getTime() + days * DAY);
}

/**
 * Pause now? Never a member who earned or was given the VIP List (even one a refund left with no
 * sale); a VIP only by the column default is treated like everyone else. Only a member whose clock runs
 * (active, or a trial member still in onboarding), only once their 30 days are over, and only
 * with no credited Bottle Sold at all (lifetime, net of refunds: a member who has ever sold is
 * never paused by this rule).
 */
export function shouldPause(m: PauseMember, lifetimeBottles: number, now: Date = new Date(), cfg: { enabled: boolean; days: number; startsAt: string } = KEY_CONFIG.useItOrLoseIt): boolean {
  if (!cfg.enabled || earnedOrGivenVip(m) || !pauseClockRuns(m)) return false;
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

/* ------------------------------------------------- the trial link's screen */

/** What a trial link's token says about its link (a token that is not a trial's = not_found). */
export type TrialLinkState = "ok" | "used" | "revoked" | "expired" | "not_found";

export type TrialLinkView = { show: "buy" } | { show: "redirect"; to: "/key" | "/key/sign-in" } | { show: "already" };

/**
 * /key/apply?done=trial&t=… (Dec 9 2026):
 *  - the link still works → the trial screen (buy, then sign up);
 *  - the link was USED (they made their account) → into The Key: /key when signed in, else sign in;
 *  - revoked, expired or unknown → the neutral "already in" screen. Never the waitlist's "You're in line".
 */
export function trialLinkView(state: TrialLinkState, signedIn: boolean): TrialLinkView {
  if (state === "ok") return { show: "buy" };
  if (state === "used") return { show: "redirect", to: signedIn ? "/key" : "/key/sign-in" };
  return { show: "already" };
}

/** The trial screen's own link (step 1's scent picker), the one the trial email's first button opens. */
export function trialScreenUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/key/apply?done=trial&t=${encodeURIComponent(token)}`;
}

/**
 * The trial code could not be made: what to say instead of the code. Only promise an email
 * when something will really send it (a retry); today nothing does, so they are asked to write.
 */
export function trialCodeMissingLine(where: "email" | "screen", retry: boolean = false): string {
  const t = KEY_CONFIG.apply.trial;
  if (retry) return t.codeRetrying;
  return where === "email" ? t.codeMissing : t.codeMissingScreen;
}

/** The "You're in line" screen's promise: "We reply within 3 days." (KEY_CONFIG.apply.replyDays). */
export function replyLine(days: number = KEY_CONFIG.apply.replyDays): string {
  const d = Math.max(1, Math.round(days));
  return `We reply within ${d} day${d === 1 ? "" : "s"}.`;
}

/**
 * The Back Room's one-line result after "Not now → trial" (see trialFromWaitlist in filter-service.ts).
 * Honest about the email: "Sent the trial to …" only when it really went out.
 */
export function notNowMessage(r: { kind: string; email: string | null; emailed?: boolean; emailError?: string | null }): string {
  const who = r.email ?? "them";
  switch (r.kind) {
    case "trial":
      return r.emailed ? `Sent the trial to ${who}.` : `Trial made for ${who}, but the email didn't go out${r.emailError ? `: ${r.emailError.replace(/[.\s]+$/, "")}` : ""}. Their code and link are on their row.`;
    case "already_trial":
      return `${who} is already in the trial. Nothing sent again.`;
    case "joined":
      return `${who} already joined. Nothing changed.`;
    case "not_new":
      return `${who} isn't in line any more. Nothing changed.`;
    default:
      return "Couldn't find that person on the waitlist.";
  }
}

/* ------------------------------------------------------- rates in emails */

/**
 * Fill {rate} in an email or screen line with a link and code rate ("35%"). An email to a member
 * passes THEIR rate (memberRate: their own rate, else the standard one); anything sent before an
 * account exists (the trial email, the trial screen) uses the standard rate, KEY_CONFIG.commissionRate.
 */
export function withRate(text: string, rate: number | null | undefined = KEY_CONFIG.commissionRate): string {
  const r = typeof rate === "number" && Number.isFinite(rate) && rate >= 0 ? rate : KEY_CONFIG.commissionRate;
  return text.replace(/\{rate\}/g, rateLabel(r));
}

/* ------------------------------------------------------- the trial email */

/** "Saturday, January 9", on the House's clock. */
function longDay(d: Date): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: KEY_CONFIG.timeZone }).format(d);
}

/**
 * The trial email (Dec 9 2026): the same three steps as the trial screen, with real buttons.
 *  1. Order your bottle: the code (shown once), "Pick your bottle — save $39" → the trial screen's
 *     scent picker (trialUrl), and a small "Or browse all bottles" link (the shop, code applied).
 *  2. Start selling: "Get your commission link and code: earn 15%" (the standard rate: no account
 *     exists yet, so no own rate either) → their account link.
 *  3. Make a sale within 30 days: then the VIP List.
 * Inline styles and tables only (Gmail, iPhone Mail); the plain-text version says the same.
 */
export function buildTrialEmail(args: { code: string | null; shopUrl: string | null; accountUrl: string; trialUrl: string; codeEndsAt: Date | null; codeRetry?: boolean; intro?: string | null }): { subject: string; text: string; html: string } {
  const t = { ...KEY_CONFIG.apply.trial, accountButton: withRate(KEY_CONFIG.apply.trial.accountButton) };
  // One extra opening line before the steps (the Back Room's "Not now": KEY_CONFIG.apply.trial.notNowLine).
  const intro = (args.intro ?? "").trim();
  const until = args.code && args.codeEndsAt ? ` (works once, for this email, until ${longDay(args.codeEndsAt)})` : "";
  const missing = trialCodeMissingLine("email", args.codeRetry ?? false);
  const text = [
    "LAUREL BATH HOUSE · THE TRIAL",
    "",
    t.headline,
    ...(intro ? [intro] : []),
    t.stepsIntro,
    "",
    `1. ${t.step1.toUpperCase()}`,
    ...(args.code ? [`${t.codeTitle} Your code: ${args.code}${until}.`, "", `${t.emailBuyButton}:`, args.trialUrl, ...(args.shopUrl ? ["", `${t.browseLink}: ${args.shopUrl}`] : [])] : [`${t.codeTitle} ${missing}`]),
    "",
    `2. ${t.step2.toUpperCase()}`,
    `${t.accountButton}:`,
    args.accountUrl,
    t.accountLine,
    "",
    `3. ${t.step3.toUpperCase()}`,
    t.step3Line,
    t.note,
    "",
    "Laurel Bath House",
    "",
  ].join("\n");

  const ty = (v: string) => esc(v).replace(/'/g, "&rsquo;");
  const serif = "Georgia, 'Times New Roman', serif";
  const sans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
  const mono = "'SFMono-Regular', Menlo, Consolas, 'Courier New', monospace";
  const head = (n: number, title: string, dark: boolean) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px;"><tr><td width="30" height="30" align="center" valign="middle" style="width:30px;height:30px;border:1.5px solid #b08a3e;border-radius:30px;font-family:${serif};font-style:italic;font-size:19px;line-height:28px;color:#b08a3e;">${n}</td><td style="padding:0 0 0 10px;font-family:${sans};font-size:13px;line-height:18px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${dark ? "#f2e8d5" : "#1a1714"};">${ty(title)}</td></tr></table>`;
  const button = (href: string, label: string, gold: boolean) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 0;"><tr><td align="center" bgcolor="${gold ? "#e6c780" : "#0b0a09"}" style="border-radius:999px;background:${gold ? "#e6c780" : "#0b0a09"};"><a href="${esc(href)}" style="display:block;padding:16px 18px;font-family:${sans};font-size:16px;font-weight:700;line-height:21px;color:${gold ? "#0b0a09" : "#e6c780"};text-decoration:none;border-radius:999px;">${ty(label)}</a></td></tr></table>`;
  const p = (v: string, style: string) => `<p style="margin:0;font-family:${sans};${style}">${ty(v)}</p>`;
  const step1 = args.code
    ? [
        p(t.codeTitle, "font-size:17px;line-height:23px;font-weight:600;color:#f2e8d5;margin:0 0 10px;"),
        `<p style="margin:0 0 14px;font-family:${sans};font-size:14px;line-height:20px;color:#cfc5b4;">Your code: <span style="font-family:${mono};font-size:16px;letter-spacing:1px;color:#e6c780;">${esc(args.code)}</span>${ty(until)}</p>`,
        button(args.trialUrl, t.emailBuyButton, true),
        ...(args.shopUrl ? [`<p style="margin:12px 0 0;text-align:center;font-family:${sans};font-size:14px;line-height:20px;"><a href="${esc(args.shopUrl)}" style="color:#cfc5b4;text-decoration:underline;">${ty(t.browseLink)}</a></p>`] : []),
      ].join("\n")
    : [p(t.codeTitle, "font-size:17px;line-height:23px;font-weight:600;color:#f2e8d5;margin:0 0 8px;"), p(missing, "font-size:14px;line-height:20px;color:#cfc5b4;")].join("\n");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${esc(t.emailSubject)}</title>
</head>
<body style="margin:0;padding:0;background:#0b0a09;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#0b0a09;">${ty(t.emailPreheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0b0a09;">
<tr><td align="center" style="padding:24px 14px 34px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
<tr><td align="center" style="padding:0 0 14px;font-family:${sans};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#b3a998;">Laurel Bath House &nbsp;&middot;&nbsp; The Trial</td></tr>
<tr><td align="center" style="padding:6px 0 6px;font-family:${serif};font-size:38px;line-height:42px;color:#f2e8d5;">You&rsquo;re in <i style="color:#e6c780;">the trial!</i></td></tr>
${intro ? `<tr><td align="center" style="padding:4px 6px 10px;font-family:${sans};font-size:15px;line-height:21px;color:#f2e8d5;">${ty(intro)}</td></tr>\n` : ""}<tr><td align="center" style="padding:0 0 18px;font-family:${sans};font-size:15px;line-height:21px;color:#cfc5b4;">${ty(t.stepsIntro)}</td></tr>
<tr><td style="background:#0b0a09;border:1.5px solid #5a4a2c;border-radius:20px;padding:18px 18px 20px;">
${head(1, t.step1, true)}
${step1}
</td></tr>
<tr><td style="height:12px;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="background:#f5f1ea;border-radius:20px;padding:18px 18px 20px;">
${head(2, t.step2, false)}
${button(args.accountUrl, t.accountButton, false)}
${p(t.accountLine, "font-size:14px;line-height:20px;color:#4f4840;margin:10px 0 0;text-align:center;")}
</td></tr>
<tr><td style="height:12px;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="background:#f5f1ea;border-radius:20px;padding:18px 18px 20px;">
${head(3, t.step3, false)}
${p(t.step3Line, "font-size:15px;line-height:21px;font-weight:600;color:#1a1714;margin:0 0 8px;")}
${p(t.note, "font-size:13px;line-height:18px;color:#4f4840;")}
</td></tr>
<tr><td align="center" style="padding:24px 10px 6px;font-family:${serif};font-style:italic;font-size:22px;line-height:28px;color:#e6c780;">Grow it together.<br>Split it together.</td></tr>
<tr><td align="center" style="padding:14px 10px 0;font-family:${sans};font-size:12px;line-height:18px;color:#8f8576;">Laurel Bath House<br>If you didn&rsquo;t ask to join, you can ignore this email.</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
  return { subject: t.emailSubject, text, html };
}

/* ------------------------------------------- the VIP and reminder emails */

/** The branded shell the trial email uses (dark page, gold, cards), for the shorter emails below. */
function brandedEmail(args: { title: string; preheader: string; kicker: string; headline: string; cards: string[] }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${esc(args.title)}</title>
</head>
<body style="margin:0;padding:0;background:#0b0a09;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#0b0a09;">${typo(args.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0b0a09;">
<tr><td align="center" style="padding:24px 14px 34px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
<tr><td align="center" style="padding:0 0 14px;font-family:${SANS};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#b3a998;">Laurel Bath House &nbsp;&middot;&nbsp; ${typo(args.kicker)}</td></tr>
<tr><td align="center" style="padding:6px 0 18px;font-family:${SERIF};font-size:34px;line-height:40px;color:#f2e8d5;">${args.headline}</td></tr>
${args.cards.join('\n<tr><td style="height:12px;font-size:0;line-height:0;">&nbsp;</td></tr>\n')}
<tr><td align="center" style="padding:24px 10px 6px;font-family:${SERIF};font-style:italic;font-size:22px;line-height:28px;color:#e6c780;">Grow it together.<br>Split it together.</td></tr>
<tr><td align="center" style="padding:14px 10px 0;font-family:${SANS};font-size:12px;line-height:18px;color:#8f8576;">Laurel Bath House</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "'SFMono-Regular', Menlo, Consolas, 'Courier New', monospace";
const typo = (v: string) => esc(v).replace(/'/g, "&rsquo;");
const darkCard = (inner: string) => `<tr><td style="background:#0b0a09;border:1.5px solid #5a4a2c;border-radius:20px;padding:18px 18px 20px;">\n${inner}\n</td></tr>`;
const lightCard = (inner: string) => `<tr><td style="background:#f5f1ea;border-radius:20px;padding:18px 18px 20px;">\n${inner}\n</td></tr>`;
const para = (v: string, style: string) => `<p style="margin:0;font-family:${SANS};${style}">${typo(v)}</p>`;
const pill = (href: string, label: string, gold: boolean) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0 0;"><tr><td align="center" bgcolor="${gold ? "#e6c780" : "#0b0a09"}" style="border-radius:999px;background:${gold ? "#e6c780" : "#0b0a09"};"><a href="${esc(href)}" style="display:block;padding:16px 18px;font-family:${SANS};font-size:16px;font-weight:700;line-height:21px;color:${gold ? "#0b0a09" : "#e6c780"};text-decoration:none;border-radius:999px;">${typo(label)}</a></td></tr></table>`;
/** Their link and code, as the email shows them (light card). Nothing when they have no word yet. */
function linkAndCode(link: string | null, code: string | null): string {
  const rows: string[] = [];
  if (link) rows.push(`<p style="margin:0 0 6px;font-family:${SANS};font-size:14px;line-height:20px;color:#4f4840;">Your link: <a href="https://${esc(link)}" style="font-family:${MONO};font-size:15px;color:#1a1714;text-decoration:underline;">${esc(link)}</a></p>`);
  if (code) rows.push(`<p style="margin:0;font-family:${SANS};font-size:14px;line-height:20px;color:#4f4840;">Your code: <span style="font-family:${MONO};font-size:15px;letter-spacing:1px;color:#1a1714;font-weight:700;">${esc(code)}</span></p>`);
  return rows.join("\n");
}

/**
 * "You made it" (Dec 9 2026): the one email a member gets when they join the VIP List.
 * `why` = first_sale (their first sale did it) or team (added in the Back Room: no "You made it").
 * `scentUrl` = where the free scent is picked, or null when there is nothing to pick (already picked).
 * `link` = laurelbathhouse.com/word (no https), `code` = their main code; either may be missing.
 * `linkRate` = the member's link and code rate (memberRate), so a member on their own rate reads it.
 */
export function buildVipEmail(args: { why: "first_sale" | "team"; name?: string | null; link: string | null; code: string | null; scentUrl: string | null; homeUrl: string; linkRate?: number | null }): { subject: string; text: string; html: string } {
  const v = KEY_CONFIG.vip;
  // "Your link and code still earn 35% on every sale": the member's own link rate (standard when not given).
  const e = { ...v.email, shareLine: withRate(v.email.shareLine, args.linkRate) };
  const first = args.why === "first_sale";
  const hi = (args.name ?? "").trim().split(/\s+/)[0];
  const subject = first ? e.subjectFirstSale : e.subjectTeam;
  const text = [
    "LAUREL BATH HOUSE · THE VIP LIST",
    "",
    first ? v.madeIt : v.addedByTeam,
    "",
    ...(hi ? [`${hi},`, ""] : []),
    ...(first ? [e.firstSaleLine] : []),
    e.dropsLine,
    ...(args.scentUrl ? ["", `${e.scentLine}`, `${v.pickScentButton}:`, args.scentUrl] : []),
    "",
    e.shareTitle.toUpperCase(),
    e.shareLine,
    ...(args.link ? [`Your link: https://${args.link}`] : []),
    ...(args.code ? [`Your code: ${args.code}`] : []),
    "",
    `${e.homeButton}: ${args.homeUrl}`,
    "",
    "Laurel Bath House",
    "",
  ].join("\n");
  const headline = first ? `You made it.<br><i style="color:#e6c780;">You&rsquo;re on the VIP List.</i>` : `You&rsquo;re on <i style="color:#e6c780;">the VIP List.</i>`;
  const top = [
    ...(hi ? [para(`${hi},`, "font-size:15px;line-height:21px;color:#cfc5b4;margin:0 0 8px;")] : []),
    ...(first ? [para(e.firstSaleLine, "font-size:17px;line-height:23px;font-weight:600;color:#f2e8d5;margin:0 0 6px;")] : []),
    para(e.dropsLine, "font-size:15px;line-height:21px;color:#cfc5b4;"),
    ...(args.scentUrl ? [para(e.scentLine, "font-size:15px;line-height:21px;color:#cfc5b4;margin:10px 0 0;"), pill(args.scentUrl, v.pickScentButton, true)] : []),
  ].join("\n");
  const share = [
    `<p style="margin:0 0 10px;font-family:${SANS};font-size:13px;line-height:18px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#1a1714;">${typo(e.shareTitle)}</p>`,
    para(e.shareLine, "font-size:15px;line-height:21px;font-weight:600;color:#1a1714;margin:0 0 10px;"),
    linkAndCode(args.link, args.code),
    pill(args.homeUrl, e.homeButton, false),
  ].join("\n");
  return { subject, text, html: brandedEmail({ title: subject, preheader: e.preheader, kicker: "The VIP List", headline, cards: [darkCard(top), lightCard(share)] }) };
}

/** The reminder's subject: "10 days left to make your first sale" ("1 day left" when it is one). */
export function trialReminderSubject(daysLeft: number): string {
  return KEY_CONFIG.useItOrLoseIt.reminder.subject.replace("{days} days", daysLeft === 1 ? "1 day" : `${daysLeft} days`);
}

/**
 * Should the day-20 reminder go to this member now? A trial member (not on the VIP List), not
 * paused or removed, on or after reminderDay of their trial and still inside it, with no credited
 * Bottle Sold in it, and never sent before (`sentAt`).
 */
export function trialReminderDue(
  m: { vip: boolean; status: string; trialStartedAt: Date | null; unpausedAt?: Date | null; sentAt?: unknown },
  bottlesInWindow: number,
  now: Date = new Date(),
  reminderDay: number = KEY_CONFIG.useItOrLoseIt.reminderDay,
): boolean {
  const start = trialClockStart(m);
  const w = trialVipWindow(m);
  if (m.vip || !start || !w || m.sentAt) return false;
  if (m.status === "paused" || m.status === "removed") return false;
  if (bottlesInWindow >= 1) return false;
  const t = now.getTime();
  // Day 20 of the current 30 days (a fresh 30 days after an un-pause gets its own reminder).
  return t >= start.getTime() + reminderDay * DAY && t < w.to.getTime();
}

/** The day-20 reminder: days left, their link and code, a button back to Home, and one tip. */
export function buildTrialReminderEmail(args: { daysLeft: number; name?: string | null; link: string | null; code: string | null; homeUrl: string }): { subject: string; text: string; html: string } {
  const r = KEY_CONFIG.useItOrLoseIt.reminder;
  const subject = trialReminderSubject(args.daysLeft);
  const hi = (args.name ?? "").trim().split(/\s+/)[0];
  const text = [
    "LAUREL BATH HOUSE · THE TRIAL",
    "",
    subject + ".",
    "",
    ...(hi ? [`${hi},`, ""] : []),
    r.line,
    "",
    ...(args.link ? [`Your link: https://${args.link}`] : []),
    ...(args.code ? [`Your code: ${args.code}`] : []),
    `${r.button}: ${args.homeUrl}`,
    "",
    `${r.tipTitle.toUpperCase()}: ${r.tip}`,
    "",
    "Laurel Bath House",
    "",
  ].join("\n");
  const left = args.daysLeft === 1 ? "1 day left" : `${args.daysLeft} days left`;
  const headline = `<i style="color:#e6c780;">${left}</i><br>to make your first sale.`;
  const top = [
    ...(hi ? [para(`${hi},`, "font-size:15px;line-height:21px;color:#cfc5b4;margin:0 0 8px;")] : []),
    para(r.line, "font-size:16px;line-height:22px;font-weight:600;color:#f2e8d5;"),
  ].join("\n");
  const share = [linkAndCode(args.link, args.code), pill(args.homeUrl, r.button, false)].join("\n");
  const tip = [
    `<p style="margin:0 0 6px;font-family:${SANS};font-size:13px;line-height:18px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#1a1714;">${typo(r.tipTitle)}</p>`,
    `<p style="margin:0;font-family:${SERIF};font-style:italic;font-size:22px;line-height:28px;color:#1a1714;">${typo(r.tip)}</p>`,
  ].join("\n");
  return { subject, text, html: brandedEmail({ title: subject, preheader: r.preheader, kicker: "The Trial", headline, cards: [darkCard(top), lightCard(share), lightCard(tip)] }) };
}

/* --------------------------------------------- the invite bonus emails */

/** Fill {amount}, {invited}, {inviter} in an invite bonus email line. */
function fillBonus(t: string, v: { amount: string; invited: string; inviter?: string }): string {
  return t.replace(/\{amount\}/g, v.amount).replace(/\{invited\}/g, v.invited).replace(/\{inviter\}/g, v.inviter ?? "");
}

/**
 * "You earned $50" (David, Dec 9 2026): to the inviter, once, when their invited creator's first sale
 * to a new customer is found. `invited` = "@handle", `amount` = "$50", `shareUrl` = The Key's Share Key.
 */
export function buildInviteEarnedEmail(args: { amount: string; invited: string; shareUrl: string }): { subject: string; text: string; html: string } {
  const e = KEY_CONFIG.inviteBonus.email;
  const v = { amount: args.amount, invited: args.invited };
  const subject = fillBonus(e.subject, v);
  const headline = fillBonus(e.headline, v);
  const line = fillBonus(e.line, v);
  const text = ["LAUREL BATH HOUSE · THE KEY", "", headline, "", line, e.paid, "", `${e.button}: ${args.shareUrl}`, "", "Grow it together. Split it together.", "", "Laurel Bath House", ""].join("\n");
  const [lead, gold] = headline.split(/(?=\$)/);
  const top = [para(line, "font-size:16px;line-height:23px;font-weight:600;color:#f2e8d5;margin:0 0 10px;"), para(e.paid, "font-size:14px;line-height:20px;color:#cfc5b4;"), pill(args.shareUrl, e.button, true)].join("\n");
  const head = gold ? `${typo(lead)}<i style="color:#e6c780;">${typo(gold)}</i>` : typo(headline);
  return { subject, text, html: brandedEmail({ title: subject, preheader: line, kicker: "The Key", headline: head, cards: [darkCard(top)] }) };
}
