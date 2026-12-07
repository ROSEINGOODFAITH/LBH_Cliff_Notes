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
export type ReviewReason = "missing_details" | "over_auto_limit" | "repeat_person" | "repeat_address" | "mini_budget" | "no_lbh_item";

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
};
