/**
 * THE KEY — "Your path" (pure: no database, no network; both are injected).
 *
 * The one idea, shown the same way on onboarding, Home, My Card, The details
 * and in the approval email:
 *   1. Pick your scent. We send it.
 *   2. Sell 5 bottles. Your VIP Ulta box unlocks.
 *   3. Film inside Ulta. Get paid for each approved video. Open from day one.
 *
 * Rules the tests pin down (tests/key-path.test.ts):
 *   - one scent request per member, one VIP box per member; a double tap makes one;
 *   - skipping at onboarding makes nothing, and the scent can still be picked later;
 *   - the VIP box needs the unlock count of lifetime Bottles Sold (config), checked
 *     here on the server side of the claim, never trusted from the screen;
 *   - a box somebody asked for before this change is theirs: it is never locked again;
 *   - every figure a person reads comes from config (with David's approved terms
 *     standing in for the two that arrive with the in-store video work).
 */
import { KEY_CONFIG } from "./config";
import { potRateLabel } from "./bonus";

/* ---------------------------------------------------------------- figures */

/** Config keys that arrive with the Ulta receipt / in-store video work. Read loosely so this file works before and after that merge. */
type LaterConfig = {
  ultaReceiptCommissionRate?: number;
  inStoreVideo?: { bonusCents?: number; maxPerCreator?: number; minSeconds?: number; usage?: string; selectStores?: string };
};
const later = KEY_CONFIG as unknown as LaterConfig;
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

/**
 * Every number the path shows, read from config. Two of them (the Ulta receipt
 * rate and the video bonus) land in config with the in-store video work; until
 * then David's approved figures stand in, exactly as the approval email did.
 */
export function pathFigures(): PathFigures {
  return {
    linkRate: pct(KEY_CONFIG.commissionRate),
    ultaRate: pct(later.ultaReceiptCommissionRate ?? 0.25),
    videoBonus: `$${Math.round((later.inStoreVideo?.bonusCents ?? 20_000) / 100).toLocaleString("en-US")}`,
    topN: KEY_CONFIG.quarterlyBonus.topN,
    potRate: potRateLabel(),
    unlockBottles: KEY_CONFIG.path.vipBoxUnlockBottles,
  };
}

/** The in-store video terms behind the tap on stop 3 (config, with David's Nov 2026 terms as the stand-in). */
export function videoRules(): { maxPerCreator: number; minSeconds: number; usage: string; where: string } {
  const v = later.inStoreVideo ?? {};
  return { maxPerCreator: v.maxPerCreator ?? 1, minSeconds: v.minSeconds ?? 8, usage: v.usage ?? "social only", where: v.selectStores ?? "a Laurel Bath House Ulta store" };
}

const bottlesWord = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "bottle" : "bottles"}`;

/** The words of the path. One place, so every screen and the email say it the same way. */
export function pathCopy() {
  const f = pathFigures();
  const r = videoRules();
  return {
    scent: { title: "Pick your scent.", sub: "We send it." },
    box: { title: `Sell ${bottlesWord(f.unlockBottles)}.`, sub: `Your ${KEY_CONFIG.path.vipBoxName} unlocks.` },
    video: { title: "Film inside Ulta.", sub: `Get paid ${f.videoBonus}.` },
    /** Goes wherever the video bonus is shown (David: "make sure it's clear that only approved videos will be paid out"). */
    videoRule: `${f.videoBonus} per approved video. Only approved videos are paid.`,
    /** Behind the tap on stop 3. */
    videoDetail: [
      r.maxPerCreator === 1 ? "One per creator." : `${r.maxPerCreator} per creator.`,
      `${r.minSeconds} seconds or longer.`,
      "Approved by Laurel Bath House first.",
      r.usage === "social only" ? "We may share it on social." : `Use: ${r.usage}.`,
      "Pick your store on the Submit screen.",
    ],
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
  return KEY_CONFIG.path.monthScents.map((s) => ({ name: s.name, image: s.image, shopifyVariantId: null }));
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

export type ScentRequestResult = { ok: true; created: boolean; scent: string } | { ok: false; reason: "scent" | "address" };

/**
 * "Pick your scent": one request per member, for a scent on this month's list,
 * with a full address. Asking again before it ships changes the pick (they
 * went Back and tapped another card); once it is sent it stays as it is.
 */
export async function requestScentWith(store: ShipStore, args: { memberId: string; scent: string | null | undefined; menu: MonthScent[]; shipTo: PathShipTo | null | undefined; from: "onboarding" | "card" | "path" }): Promise<ScentRequestResult> {
  const pick = findMonthScent(args.menu, args.scent);
  if (!pick) return { ok: false, reason: "scent" };
  if (!addressComplete(args.shipTo)) return { ok: false, reason: "address" };
  const shipTo = args.shipTo as PathShipTo;
  const created = await store.insert({ memberId: args.memberId, kind: "scent", scent: pick.name, scentVariantId: pick.shopifyVariantId, shipTo, requestedFrom: args.from });
  if (created) return { ok: true, created: true, scent: pick.name };
  // Already asked. Not shipped yet: the newest pick and address stand. Shipped: nothing changes.
  const changed = await store.amend(args.memberId, "scent", { scent: pick.name, scentVariantId: pick.shopifyVariantId, shipTo });
  if (changed) return { ok: true, created: false, scent: pick.name };
  const existing = await store.get(args.memberId, "scent");
  return { ok: true, created: false, scent: existing?.scent ?? pick.name };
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

export type ScentStop = { state: "pick" } | { state: "on_its_way" | "sent"; scent: string };

export interface BoxStop {
  /** locked = still selling toward it · claim = unlocked, not asked for yet · on_its_way / sent = theirs. */
  state: "locked" | "claim" | "on_its_way" | "sent";
  /** Bottles to show against the goal ("2 of 5"): never negative, never past the goal. */
  bottles: number;
  goal: number;
  /** 0..1, for the lock that fills. */
  progress: number;
}

export interface PathState {
  scent: ScentStop;
  box: BoxStop;
  /** True once their in-store video is approved (comes from the in-store video work; false until then). */
  videoDone: boolean;
  /** All three stops behind them: Home shows the small "all done" line. */
  allDone: boolean;
}

export function pathState(args: { scent: ShipRequest | null | undefined; box: ShipRequest | null | undefined; lifetimeBottles: number; videoDone?: boolean; goal?: number }): PathState {
  const goal = args.goal ?? KEY_CONFIG.path.vipBoxUnlockBottles;
  const scent: ScentStop = live(args.scent) ? { state: args.scent.status === "sent" ? "sent" : "on_its_way", scent: args.scent.scent ?? "Your scent" } : { state: "pick" };
  const shown = Math.max(0, Math.min(goal, Math.floor(args.lifetimeBottles)));
  const box: BoxStop = live(args.box)
    ? { state: args.box.status === "sent" ? "sent" : "on_its_way", bottles: goal, goal, progress: 1 }
    : { state: boxUnlocked(args.lifetimeBottles, goal) ? "claim" : "locked", bottles: shown, goal, progress: goal > 0 ? shown / goal : 1 };
  const videoDone = Boolean(args.videoDone);
  return { scent, box, videoDone, allDone: scent.state !== "pick" && (box.state === "on_its_way" || box.state === "sent") && videoDone };
}

/** "2 of 5" */
export const boxCount = (b: BoxStop) => `${b.bottles.toLocaleString("en-US")} of ${b.goal.toLocaleString("en-US")}`;

/** The few words under each stop for where this member is right now. */
export function pathStatusWords(s: PathState): { scent: string; box: string; video: string } {
  return {
    scent: s.scent.state === "pick" ? "Not picked yet" : s.scent.state === "sent" ? `${s.scent.scent} · sent` : `${s.scent.scent} · on its way`,
    box: s.box.state === "locked" ? boxCount(s.box) : s.box.state === "claim" ? "Unlocked" : s.box.state === "sent" ? "Sent" : "On its way",
    video: s.videoDone ? "Done" : "approved videos only",
  };
}

/* ------------------------------------------------------------ step counters */

/**
 * Onboarding steps. The real steps are 1 profile (handles), 2 scent, 3 code,
 * 4 path. A waitlist approval already gave us the handle, so it skips step 1
 * and sees three steps (scent, code, path); a Share Key invitee sees four.
 */
export function onboardingSteps(skipsProfile: boolean, step: number): { step: number; shown: number; of: number; first: boolean } {
  const clamped = Math.min(Math.max(Math.floor(step) || 1, 1), 4);
  const real = skipsProfile ? Math.max(clamped, 2) : clamped;
  return skipsProfile ? { step: real, shown: real - 1, of: 3, first: real === 2 } : { step: real, shown: real, of: 4, first: real === 1 };
}
