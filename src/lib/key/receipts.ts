/**
 * Pure receipt rules: the dedupe key, one-per-person/address, the monthly
 * mini budget, and the auto-approve decision.
 * Unit tested in tests/key-receipts.test.ts.
 */
import { KEY_CONFIG } from "./config";

export interface ReceiptFields {
  receiptNumber?: string | null;
  storeNumber?: string | null;
  /** ISO date (YYYY-MM-DD) or anything Date can parse. */
  purchaseDate?: string | null;
}

function norm(v: string | null | undefined): string {
  return (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+(?=\d)/, "");
}

export function normalizeDate(v: string | null | undefined): string {
  if (!v) return "";
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v.trim());
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const us = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(v.trim());
  if (us) {
    const y = us[3].length === 2 ? `20${us[3]}` : us[3];
    return `${y}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

/**
 * Dedupe key = receipt number + store + date, normalized (case, punctuation,
 * leading zeros, date format). Returns null when any part is missing, so an
 * incomplete receipt is never auto-matched — it goes to manual review.
 */
export function receiptDedupeKey(f: ReceiptFields): string | null {
  const r = norm(f.receiptNumber);
  const s = norm(f.storeNumber);
  const d = normalizeDate(f.purchaseDate);
  if (!r || !s || !d) return null;
  return `${r}|${s}|${d}`;
}

/* ------------------------------------------------ one per person / address */

const STREET_WORDS: Record<string, string> = {
  STREET: "ST", AVENUE: "AVE", BOULEVARD: "BLVD", DRIVE: "DR", ROAD: "RD", LANE: "LN", COURT: "CT", PLACE: "PL",
  APARTMENT: "APT", SUITE: "STE", UNIT: "APT", NORTH: "N", SOUTH: "S", EAST: "E", WEST: "W",
};

/** Lowercased email with gmail dots and +tags removed, so one inbox is one person. */
export function personKey(email: string | null | undefined): string | null {
  const e = (email ?? "").trim().toLowerCase();
  const m = /^([^\s@]+)@([^\s@]+\.[^\s@]+)$/.exec(e);
  if (!m) return null;
  let local = m[1].replace(/\+.*$/, "");
  if (m[2] === "gmail.com" || m[2] === "googlemail.com") local = local.replace(/\./g, "");
  return `${local}@${m[2] === "googlemail.com" ? "gmail.com" : m[2]}`;
}

/** Normalized street + unit + 5-digit zip. Null when the address is incomplete. */
export function addressKey(a: { address1?: string | null; address2?: string | null; zip?: string | null } | null | undefined): string | null {
  const clean = (v: string | null | undefined) =>
    (v ?? "")
      .toUpperCase()
      .replace(/[^A-Z0-9 ]/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => STREET_WORDS[w] ?? w)
      .join(" ");
  const street = clean(a?.address1);
  const zip = (a?.zip ?? "").replace(/[^0-9]/g, "").slice(0, 5);
  if (!street || zip.length < 5) return null;
  const unit = clean(a?.address2).replace(/^(APT|STE|#)\s*/, "");
  return `${street}${unit ? ` #${unit}` : ""}|${zip}`;
}

/* ------------------------------------------------------ monthly mini budget */

export interface MiniBudget {
  capCents: number;
  spentCents: number;
  leftCents: number;
  /** Is there room for one more mini this month? Always true when the cap is 0 (off). */
  hasRoom: boolean;
}

export function miniBudget(
  minisThisMonth: number,
  cfg: { miniCostCents: number; monthlyMiniBudgetCents: number } = KEY_CONFIG.receipts,
): MiniBudget {
  const spent = Math.max(0, minisThisMonth) * cfg.miniCostCents;
  const cap = cfg.monthlyMiniBudgetCents;
  return { capCents: cap, spentCents: spent, leftCents: Math.max(0, cap - spent), hasRoom: cap <= 0 || spent + cfg.miniCostCents <= cap };
}

/* ------------------------------------------------------------ the decision */

export type ReceiptDecision = "auto_approve" | "review" | "duplicate";
export type ReviewReason = "missing_details" | "over_auto_limit" | "repeat_person" | "repeat_address" | "mini_budget" | "no_lbh_item" | "ocr_unsure" | "creator_paused" | "trial_self_purchase";

export interface ReceiptVerdict {
  decision: ReceiptDecision;
  reasons: ReviewReason[];
  /** Does this receipt earn the shopper a mini? Never for a duplicate or a repeat person/address. */
  sendMini: boolean;
}

/**
 * - Same receipt number + store + date as one already in → duplicate (no credit, no mini).
 * - One mini per person and per address: a repeat goes to review and earns no mini.
 * - Past the monthly mini budget → review (the admin decides whether a mini still ships).
 * - Missing details, or a total over the auto-approve limit → review.
 * - Otherwise auto-approve.
 */
export function judgeReceipt(args: {
  dedupeKey: string | null;
  isDuplicate: boolean;
  totalCents: number | null;
  bottles: number;
  repeatPerson?: boolean;
  repeatAddress?: boolean;
  budgetHasRoom?: boolean;
  /** OCR read the receipt and found no Laurel Bath House line. */
  ocrSawNoLbhItem?: boolean;
  /** The shopper typed nothing and the receipt reader was off or unsure: a person checks the photo. */
  ocrUnsure?: boolean;
  /** The creator is paused (David, Dec 8 2026): the shopper's receipt is taken as usual, but David always reviews it. */
  creatorPaused?: boolean;
  /** A trial member's own purchase (the shopper looks like them): it must not count as their sale, so a person checks it. */
  trialSelfPurchase?: boolean;
  autoApproveMaxCents?: number;
}): ReceiptVerdict {
  if (args.isDuplicate) return { decision: "duplicate", reasons: [], sendMini: false };
  const max = args.autoApproveMaxCents ?? KEY_CONFIG.receipts.autoApproveMaxCents;
  const reasons: ReviewReason[] = [];
  if (!args.dedupeKey || args.totalCents == null || args.bottles <= 0) reasons.push("missing_details");
  else if (max <= 0 || args.totalCents > max) reasons.push("over_auto_limit");
  if (args.repeatPerson) reasons.push("repeat_person");
  if (args.repeatAddress) reasons.push("repeat_address");
  if (args.budgetHasRoom === false) reasons.push("mini_budget");
  if (args.ocrSawNoLbhItem) reasons.push("no_lbh_item");
  if (args.ocrUnsure) reasons.push("ocr_unsure");
  if (args.creatorPaused) reasons.push("creator_paused");
  if (args.trialSelfPurchase) reasons.push("trial_self_purchase");
  const repeat = Boolean(args.repeatPerson || args.repeatAddress);
  return { decision: reasons.length ? "review" : "auto_approve", reasons, sendMini: !repeat && args.budgetHasRoom !== false };
}

export const REVIEW_REASON_LABEL: Record<ReviewReason, string> = {
  missing_details: "Missing receipt number, store, date or total",
  over_auto_limit: "Total is over the auto-approve limit",
  repeat_person: "This person already sent a receipt",
  repeat_address: "This address already got a mini",
  mini_budget: "This month's mini budget is used up",
  no_lbh_item: "The receipt reader found no LBH item",
  ocr_unsure: "The receipt reader was off or unsure: check the photo",
  creator_paused: "Creator paused: never auto-approved. Approve to credit them and un-pause them (a fresh 30 days)",
  trial_self_purchase: "A trial member's own purchase (the shopper looks like them): it does not count as their sale, so reject it unless you know otherwise",
};

/** Whose receipt page takes receipts: active creators, and paused ones (held for David's review, never auto-approved). */
export function receiptPageOpen(status: string | null | undefined): boolean {
  return status === "active" || status === "paused";
}

/* ------------------------------------------------- the shopper's one screen */

export type ReceiptDropError = "photo" | "email" | "mini";

/**
 * The shopper's form is a photo, an email and a mini tile. Nothing else is
 * asked: the receipt reader fills in store, date, total and bottles, and when
 * it can't, the receipt goes to review. Returns the first thing to fix.
 */
export function checkReceiptDrop(
  f: { photo: { size: number; type: string } | null; email: string | null; mini: string | null },
  cfg: { maxUploadBytes: number; minis: readonly string[] } = KEY_CONFIG.receipts,
): { ok: true; email: string; mini: string } | { ok: false; err: ReceiptDropError } {
  if (!f.photo || f.photo.size === 0 || f.photo.size > cfg.maxUploadBytes || !f.photo.type.startsWith("image/")) return { ok: false, err: "photo" };
  const email = (f.email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { ok: false, err: "email" };
  const mini = (f.mini ?? "").trim();
  if (!cfg.minis.includes(mini)) return { ok: false, err: "mini" };
  return { ok: true, email, mini };
}

/** A post number from the page path or the older ?p=: 1..9999, else null. */
export function receiptPostNumber(raw: string | null | undefined): number | null {
  if (!raw || !/^\d{1,4}$/.test(raw.trim())) return null;
  const n = Number.parseInt(raw.trim(), 10);
  return n > 0 ? n : null;
}

/**
 * How an approved receipt's mini reaches the shopper. Older receipts carry a
 * ship-to address (the shopper typed one), and the team ships those by hand.
 * New receipts have none: they get a $0 Shopify claim link by email instead.
 */
export function miniRoute(shipTo: unknown): "hand_ship" | "claim_link" {
  const s = (shipTo ?? null) as { address1?: string | null; city?: string | null; zip?: string | null } | null;
  return s && s.address1?.trim() && s.city?.trim() && s.zip?.trim() ? "hand_ship" : "claim_link";
}
