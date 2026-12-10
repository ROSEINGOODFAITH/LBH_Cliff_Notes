/**
 * THE KEY — "Your path" (pure: no database, no network; both are injected).
 *
 * The one idea, shown the same way on onboarding, Home, My Card, The details
 * and in the approval email:
 *   1. Pick your scent. We send a 50ml bottle.
 *   2. Sell 3 bottles. Your VIP Ulta box unlocks.
 *   3. Film inside Ulta. Get paid for an approved video. Open from day one.
 *      (The video flow itself lives in instore.ts / instore-service.ts and on Submit.)
 *
 * Rules the tests pin down (tests/key-path.test.ts):
 *   - one scent request per member, one VIP box per member; a double tap makes one;
 *   - the free scent is for new people only (David, Dec 2026: "Only offer it to new
 *     people"): see scentOffered(). Everyone else sees two stops and the server
 *     refuses their scent request. A scent request that already exists is kept;
 *   - skipping at onboarding makes nothing, and the scent can still be picked later;
 *   - once picked, the creator cannot change it in the app (David: "Allow scent
 *     switching if they reach out in time"): only Laurel Bath House changes it,
 *     from the Ship list, and only before it is sent (changeScentWith);
 *   - the VIP box needs the unlock count of lifetime Bottles Sold (config), checked
 *     here on the server side of the claim, never trusted from the screen;
 *   - a box somebody asked for before this change is theirs: it is never locked again;
 *   - every figure a person reads comes from config.
 */
import { KEY_CONFIG } from "./config";
import { potRateLabel } from "./bonus";
import { inStoreBonusLabel, inStoreFinePrint } from "./instore";

/* ---------------------------------------------------------------- figures */

const pct = (rate: number) => `${Math.round(rate * 1000) / 10}%`;

export interface PathFigures {
  /** "15%": paid on every sale through the creator's link or code. */
  linkRate: string;
  /** "25%": paid on an approved Ulta receipt. */
  ultaRate: string;
  /** "$200": the in-store video bonus. */
  videoBonus: string;
  /** How many top sellers split the pot. */
  topN: number;
  /** "5%": what Laurel Bath House adds to the pot from every sale. */
  potRate: string;
  /** Lifetime Bottles Sold that unlock the VIP Ulta box. */
  unlockBottles: number;
}

/** Every number the path (and the approval email) shows. All of them are read from config; none is typed in on a screen. */
export function pathFigures(): PathFigures {
  return {
    linkRate: pct(KEY_CONFIG.commissionRate),
    ultaRate: pct(KEY_CONFIG.ultaReceiptCommissionRate),
    videoBonus: inStoreBonusLabel(),
    topN: KEY_CONFIG.quarterlyBonus.topN,
    potRate: potRateLabel(),
    unlockBottles: KEY_CONFIG.path.vipBoxUnlockBottles,
  };
}

const bottlesWord = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "bottle" : "bottles"}`;

/** The words of the path. One place, so every screen and the email say it the same way. */
export function pathCopy() {
  const f = pathFigures();
  return {
    scent: { title: "Pick your scent.", sub: "We send a 50ml bottle." },
    box: { title: `Sell ${bottlesWord(f.unlockBottles)}.`, sub: `Your ${KEY_CONFIG.path.vipBoxName} unlocks.` },
    video: { title: "Film inside Ulta.", sub: `Get paid ${f.videoBonus}.` },
    /**
     * Goes wherever the video bonus is shown (David: "make sure it's clear that
     * only approved videos will be paid out"). The sentence is the first line of
     * the in-store fine print (instore.ts), so Submit, The details and the path
     * always say it in exactly the same words.
     */
    videoRule: inStoreFinePrint()[0],
    /** Behind the tap on stop 2. */
    boxDetail: `${KEY_CONFIG.giftBox.contents}. On the House.`,
  };
}

/* ------------------------------------------------------ this month's scents */

export interface MonthScent {
  name: string;
  image: string | null;
  shopifyVariantId: string | null;
}

/** The starting list (config) in the shape the screens use. */
export function defaultMonthScents(): MonthScent[] {
  return KEY_CONFIG.path.monthScents.map((s) => ({ name: s.name, image: s.image, shopifyVariantId: (s as { shopifyVariantId?: string | null }).shopifyVariantId ?? null }));
}

/** What David saved in the Back Room wins; an empty table means the starting list. Never more than the slot count. */
export function monthScentsFrom(rows: Array<{ slot: number; name: string; image: string | null; shopifyVariantId: string | null }> | null | undefined): MonthScent[] {
  const saved = (rows ?? [])
    .filter((r) => r.name.trim().length > 0)
    .sort((a, b) => a.slot - b.slot)
    .slice(0, KEY_CONFIG.path.scentSlots)
    .map((r) => ({ name: r.name.trim(), image: r.image, shopifyVariantId: r.shopifyVariantId }));
  return saved.length ? saved : defaultMonthScents();
}

/** The scent on this month's list with that name (case and spacing forgiven), or null. */
export function findMonthScent(menu: MonthScent[], name: string | null | undefined): MonthScent | null {
  const want = (name ?? "").trim().toLowerCase();
  if (!want) return null;
  return menu.find((s) => s.name.trim().toLowerCase() === want) ?? null;
}

/** An image the Back Room may save for a scent: a file under /public, or an https address. Anything else is dropped. */
export function cleanScentImage(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  if (!t || t.length > 500 || /[\s"'<>\\]/.test(t)) return null;
  if (/^\/[A-Za-z0-9_\-./]+\.(png|jpe?g|webp|avif)$/i.test(t) && !t.includes("..")) return t;
  if (/^https:\/\/[A-Za-z0-9.-]+\/[^\s]*$/i.test(t)) return t;
  return null;
}

/** A Shopify variant as typed in the Back Room: the number, or the full gid. Anything else is dropped. */
export function cleanVariantId(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  if (/^\d{4,20}$/.test(t)) return t;
  if (/^gid:\/\/shopify\/ProductVariant\/\d{4,20}$/.test(t)) return t;
  return null;
}

/** The editor's four rows → what gets saved. A row with no name is an empty slot. Names are unique (the later twin is dropped). */
export function monthScentRows(input: Array<{ name: string | null; image: string | null; customImage?: string | null; variantId: string | null }>): Array<{ slot: number; name: string; image: string | null; shopifyVariantId: string | null }> {
  const seen = new Set<string>();
  const out: Array<{ slot: number; name: string; image: string | null; shopifyVariantId: string | null }> = [];
  for (const row of input.slice(0, KEY_CONFIG.path.scentSlots)) {
    const name = (row.name ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ slot: out.length + 1, name, image: cleanScentImage(row.customImage) ?? cleanScentImage(row.image), shopifyVariantId: cleanVariantId(row.variantId) });
  }
  return out;
}

/* ------------------------------------------------------------ the requests */

export type ShipKind = "scent" | "vip_box";

export interface PathShipTo {
  name?: string | null;
  address1?: string | null;
  address2?: string | null;
  city?: string | null;
  province?: string | null;
  zip?: string | null;
  country?: string | null;
}

/** A row of the ship list, as far as the path cares. */
export interface ShipRequest {
  kind: string;
  scent: string | null;
  status: string; // requested | sent | cancelled
}

/** A request that still stands (a cancelled one does not hold the slot on screen). */
const live = (r: ShipRequest | null | undefined): r is ShipRequest => Boolean(r && r.status !== "cancelled");

export function addressComplete(s: PathShipTo | null | undefined): boolean {
  return Boolean(s?.address1?.trim() && s.city?.trim() && s.zip?.trim());
}

/** What scentOffered needs to know about a member. */
export interface ScentOfferMember {
  joinedAt: Date | string | null | undefined;
  status: string;
  onboardingStep?: number | null;
}

/**
 * Is the free scent offered to this member? David: "Only offer it to new people".
 * New means any one of:
 *   - they joined on or after the moment the scent pick went live (path.scentOfferStartsAt);
 *   - they have not finished onboarding yet (the scent step is still ahead of them);
 *   - they finished onboarding through the scent-first flow, which ends on step 5
 *     (the flow before it ended on step 4), so someone who was mid-onboarding when it
 *     went live and tapped "Not now" can still pick it from My Card as promised.
 * Members who had finished onboarding before it went live are not offered it. A scent
 * request that already exists is never taken away: the screens show it whatever this says.
 */
export function scentOffered(member: ScentOfferMember | null | undefined, startsAt: string = KEY_CONFIG.path.scentOfferStartsAt): boolean {
  if (!member) return false;
  if (member.status === "onboarding") return true;
  if ((member.onboardingStep ?? 0) >= SCENT_FLOW_DONE_STEP) return true;
  const joined = member.joinedAt instanceof Date ? member.joinedAt.getTime() : Date.parse(String(member.joinedAt ?? ""));
  const start = Date.parse(startsAt);
  return Number.isFinite(joined) && Number.isFinite(start) && joined >= start;
}

/** The onboarding step a member is left on when they finish the scent-first flow ("Enter the House"). */
export const SCENT_FLOW_DONE_STEP = 5;

/** Every method is ONE guarded statement in the real store (Neon HTTP has no transactions). */
export interface ShipStore {
  /** The member's row of this kind, if there is one. */
  get(memberId: string, kind: ShipKind): Promise<ShipRequest | null>;
  /** INSERT … ON CONFLICT (member, kind) DO NOTHING. True only for the one request that made the row. */
  insert(row: { memberId: string; kind: ShipKind; scent: string | null; scentVariantId: string | null; shipTo: PathShipTo; requestedFrom: string }): Promise<boolean>;
  /** Change a request that has NOT shipped yet (status requested or cancelled → requested). True if a row changed. */
  amend(memberId: string, kind: ShipKind, patch: { scent?: string | null; scentVariantId?: string | null; shipTo: PathShipTo; requestedFrom?: string }): Promise<boolean>;
  /** Lifetime Bottles Sold that count: credited (not held), net of refunds, Ulta receipts included. */
  lifetimeBottles(memberId: string): Promise<number>;
}

export type ScentRequestResult =
  | { ok: true; created: boolean; scent: string }
  | { ok: false; reason: "scent" | "address" | "not_offered" }
  | { ok: false; reason: "picked"; scent: string };

const sameScent = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/**
 * "Pick your scent": one request per member, for a scent on this month's list,
 * with a full address, and only for a member the scent is offered to (`offered`,
 * from scentOffered on the server; never from the screen).
 * Once picked it is theirs as it is: the same scent again (a double tap) is
 * fine; any other scent is refused ("picked"). Switching goes through Laurel
 * Bath House (Ship list → Change scent) while it has not been sent.
 * A request Laurel Bath House cancelled does not hold the pick.
 */
export async function requestScentWith(store: ShipStore, args: { memberId: string; offered: boolean; scent: string | null | undefined; menu: MonthScent[]; shipTo: PathShipTo | null | undefined; from: "onboarding" | "card" | "path" }): Promise<ScentRequestResult> {
  const settled = (row: ShipRequest): ScentRequestResult =>
    sameScent(row.scent, args.scent) ? { ok: true, created: false, scent: row.scent ?? "" } : { ok: false, reason: "picked", scent: row.scent ?? "" };
  const existing = await store.get(args.memberId, "scent");
  if (live(existing)) return settled(existing);
  if (!args.offered) return { ok: false, reason: "not_offered" };
  const pick = findMonthScent(args.menu, args.scent);
  if (!pick) return { ok: false, reason: "scent" };
  if (!addressComplete(args.shipTo)) return { ok: false, reason: "address" };
  const shipTo = args.shipTo as PathShipTo;
  const created = await store.insert({ memberId: args.memberId, kind: "scent", scent: pick.name, scentVariantId: pick.shopifyVariantId, shipTo, requestedFrom: args.from });
  if (created) return { ok: true, created: true, scent: pick.name };
  // Lost the race to our own double tap: whatever that tap picked stands.
  const now = await store.get(args.memberId, "scent");
  if (live(now)) return settled(now);
  // A cancelled row was in the way: bring it back with this pick.
  await store.amend(args.memberId, "scent", { scent: pick.name, scentVariantId: pick.shopifyVariantId, shipTo, requestedFrom: args.from });
  return { ok: true, created: false, scent: pick.name };
}

/** The one line under a scent that has not shipped yet (My Card, onboarding), and where it goes. */
export function scentReachOut(memberNo: number): { line: string; email: string; href: string } {
  const email = KEY_CONFIG.contact.creatorEmail;
  const subject = `Scent change, member No. ${String(memberNo).padStart(4, "0")}`;
  return { line: "Want a different one? Reach out before it ships.", email, href: `mailto:${email}?subject=${encodeURIComponent(subject)}` };
}

/* ------------------------------------------- Ship list: "Change scent" (team) */

/** One scent request as the Ship list's "Change scent" sees it. */
export interface ScentChangeRow {
  kind: string;
  scent: string | null;
  status: string;
}

/** Both methods are ONE guarded statement in the real store. */
export interface ScentChangeStore {
  getById(rowId: string): Promise<ScentChangeRow | null>;
  /** UPDATE … WHERE id = ? AND kind = 'scent' AND status = 'requested'. True if the row changed. */
  setScent(rowId: string, patch: { scent: string; scentVariantId: string | null; note: string }): Promise<boolean>;
}

/** The choices on the Ship list's "Change scent": this month's scents, plus the one the request has now if it left the list. */
export function scentChoices(menu: MonthScent[], current: string | null | undefined): string[] {
  const names = menu.map((s) => s.name);
  const cur = (current ?? "").trim();
  return cur && !names.some((n) => sameScent(n, cur)) ? [cur, ...names] : names;
}

export type ScentChangeResult = { ok: true; changed: boolean; scent: string } | { ok: false; reason: "missing" | "sent" | "scent" };

/**
 * Laurel Bath House switches a creator's scent (she reached out before it shipped).
 * Only a scent request that has not been sent; only to a scent on this month's
 * list (or the one it already has). Who changed it and when goes in the row's note.
 */
export async function changeScentWith(store: ScentChangeStore, args: { rowId: string; scent: string | null | undefined; menu: MonthScent[]; by: string; at: Date }): Promise<ScentChangeResult> {
  const row = await store.getById(args.rowId);
  if (!row || row.kind !== "scent" || row.status === "cancelled") return { ok: false, reason: "missing" };
  if (row.status !== "requested") return { ok: false, reason: "sent" };
  if (sameScent(row.scent, args.scent)) return { ok: true, changed: false, scent: row.scent ?? "" };
  const pick = findMonthScent(args.menu, args.scent);
  if (!pick) return { ok: false, reason: "scent" };
  const note = `Scent changed from ${row.scent ?? "none"} to ${pick.name} by ${args.by} on ${args.at.toISOString()}`.slice(0, 500);
  const changed = await store.setScent(args.rowId, { scent: pick.name, scentVariantId: pick.shopifyVariantId, note });
  // Marked sent a moment ago, in another tab: nothing changes.
  if (!changed) return { ok: false, reason: "sent" };
  return { ok: true, changed: true, scent: pick.name };
}

export type BoxClaimResult = { ok: true; created: boolean } | { ok: false; reason: "locked" | "address"; bottles: number; goal: number };

/**
 * "Claim your VIP box". The count is read here, at the moment of the claim, so
 * a screen that says "unlocked" can never open a box the ledger does not back.
 * A box that already exists (asked for before this rule, or claimed a second
 * ago by the first tap) is simply theirs: no second row, no error.
 */
export async function claimVipBoxWith(store: ShipStore, args: { memberId: string; shipTo: PathShipTo | null | undefined; from?: "card" | "path"; goal?: number }): Promise<BoxClaimResult> {
  const goal = args.goal ?? KEY_CONFIG.path.vipBoxUnlockBottles;
  const existing = await store.get(args.memberId, "vip_box");
  if (live(existing)) {
    if (existing.status === "requested" && addressComplete(args.shipTo)) await store.amend(args.memberId, "vip_box", { shipTo: args.shipTo as PathShipTo });
    return { ok: true, created: false };
  }
  const bottles = await store.lifetimeBottles(args.memberId);
  if (!boxUnlocked(bottles, goal)) return { ok: false, reason: "locked", bottles, goal };
  if (!addressComplete(args.shipTo)) return { ok: false, reason: "address", bottles, goal };
  const shipTo = args.shipTo as PathShipTo;
  const created = await store.insert({ memberId: args.memberId, kind: "vip_box", scent: null, scentVariantId: null, shipTo, requestedFrom: args.from ?? "path" });
  // Lost the race to our own double tap, or a cancelled row was in the way: bring that one back instead.
  if (!created && existing && !live(existing)) await store.amend(args.memberId, "vip_box", { shipTo, requestedFrom: args.from ?? "path" });
  return { ok: true, created };
}

/** The unlock rule, in one place: lifetime Bottles Sold at or past the goal. */
export function boxUnlocked(lifetimeBottles: number, goal: number = KEY_CONFIG.path.vipBoxUnlockBottles): boolean {
  return Math.floor(lifetimeBottles) >= goal;
}

/* ----------------------------------------------------------- what to show */

/**
 * none = the scent is not offered to this member and they never asked for one: no scent stop at all (two stops).
 * vip_locked = offered, but they are not on the VIP List yet (a trial member): "Unlock with your first sale".
 */
export type ScentStop = { state: "none" } | { state: "pick" } | { state: "vip_locked" } | { state: "on_its_way" | "sent"; scent: string };

export interface BoxStop {
  /** locked = still selling toward it · claim = unlocked, not asked for yet · on_its_way / sent = theirs. */
  state: "locked" | "claim" | "on_its_way" | "sent";
  /** Bottles to show against the goal ("2 of 3"): never negative, never past the goal. */
  bottles: number;
  goal: number;
  /** 0..1, for the lock that fills. */
  progress: number;
}

/** The in-store video (key_instore_videos): nothing sent yet, waiting for Laurel Bath House, or approved. */
export type VideoStop = "open" | "in_review" | "approved";

export interface PathState {
  scent: ScentStop;
  box: BoxStop;
  video: VideoStop;
  /** True once their in-store video is approved. */
  videoDone: boolean;
  /** Every stop behind them: Home shows the small "all done" line. */
  allDone: boolean;
  /** How many stops this member's path has: 3, or 2 when the scent is not offered to them. */
  stops: 2 | 3;
  /** Not on the VIP List yet (a trial member): the scent and the box show "Unlock with your first sale". */
  vipLocked: boolean;
}

/**
 * Where a member stands. `scentOffered` (scentOffered() above; default true) only
 * matters when they have no scent request: offered → "pick", not offered → no stop.
 */
export function pathState(args: { scent: ShipRequest | null | undefined; box: ShipRequest | null | undefined; lifetimeBottles: number; video?: VideoStop | null; goal?: number; scentOffered?: boolean; vip?: boolean }): PathState {
  const goal = args.goal ?? KEY_CONFIG.path.vipBoxUnlockBottles;
  const vipLocked = args.vip === false;
  const scent: ScentStop = live(args.scent)
    ? { state: args.scent.status === "sent" ? "sent" : "on_its_way", scent: args.scent.scent ?? "Your scent" }
    : args.scentOffered === false
      ? { state: "none" }
      : vipLocked
        ? { state: "vip_locked" }
        : { state: "pick" };
  const shown = Math.max(0, Math.min(goal, Math.floor(args.lifetimeBottles)));
  const box: BoxStop = live(args.box)
    ? { state: args.box.status === "sent" ? "sent" : "on_its_way", bottles: goal, goal, progress: 1 }
    : { state: boxUnlocked(args.lifetimeBottles, goal) && !vipLocked ? "claim" : "locked", bottles: shown, goal, progress: goal > 0 ? shown / goal : 1 };
  const video: VideoStop = args.video ?? "open";
  const videoDone = video === "approved";
  const scentSettled = scent.state !== "pick" && scent.state !== "vip_locked";
  return { scent, box, video, videoDone, allDone: scentSettled && (box.state === "on_its_way" || box.state === "sent") && videoDone, stops: scent.state === "none" ? 2 : 3, vipLocked };
}

/** "2 of 3" */
export const boxCount = (b: BoxStop) => `${b.bottles.toLocaleString("en-US")} of ${b.goal.toLocaleString("en-US")}`;

/** The few words under each stop for where this member is right now. */
export function pathStatusWords(s: PathState): { scent: string; box: string; video: string } {
  return {
    scent: s.scent.state === "none" ? "" : s.scent.state === "vip_locked" ? KEY_CONFIG.vip.locked : s.scent.state === "pick" ? "Not picked yet" : s.scent.state === "sent" ? `${s.scent.scent} · sent` : `${s.scent.scent} · on its way`,
    box: s.box.state === "locked" ? boxCount(s.box) : s.box.state === "claim" ? "Unlocked" : s.box.state === "sent" ? "Sent" : "On its way",
    video: s.video === "approved" ? "Approved" : s.video === "in_review" ? "In review" : "shot inside an Ulta",
  };
}

/* ------------------------------------------------------------ step counters */

/**
 * Onboarding, link first (David, Dec 9 2026: "a new creator gets a working link
 * AND code right after sign-up, with the fewest taps"). The real steps:
 *   1 profile  their handles. Only a Share Key invitee sees it: a waitlist
 *              approval (or a trial) already gave us the handle.
 *   2 link     "Here's your link and code". The word, link and code are made
 *              the moment we know a handle, so this screen already works.
 *   3 scent    the free scent and the ship-to address. Optional ("Skip for now"),
 *              and not shown to a trial member (no free scent until their first sale).
 * The last screen's button goes straight to Home. There is no "Your path" step:
 * Home shows the same path strip.
 */
export const ONBOARDING_STEP = { profile: 1, link: 2, scent: 3 } as const;

export function onboardingSteps(
  opts: { skipsProfile: boolean; skipsScent?: boolean },
  step: number,
): { step: number; shown: number; of: number; first: boolean; last: boolean } {
  const order: number[] = [...(opts.skipsProfile ? [] : [ONBOARDING_STEP.profile]), ONBOARDING_STEP.link, ...(opts.skipsScent ? [] : [ONBOARDING_STEP.scent])];
  const want = Math.floor(step) || 1;
  // A step this member does not have (or a stale number from the old four-step flow) lands on the nearest one they do.
  const real = order.includes(want) ? want : want < order[0] ? order[0] : want > order[order.length - 1] ? order[order.length - 1] : ONBOARDING_STEP.link;
  const i = order.indexOf(real);
  return { step: real, shown: i + 1, of: order.length, first: i === 0, last: i === order.length - 1 };
}

/** Is the scent step part of this member's onboarding? Not for a trial member (not on the VIP List yet). */
export function onboardingHasScent(member: { vip?: boolean | null } | null | undefined): boolean {
  return member?.vip !== false;
}
