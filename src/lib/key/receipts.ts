/**
 * Pure receipt rules: dedupe key and auto-approve decision.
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

export type ReceiptDecision = "auto_approve" | "review" | "duplicate";

export function receiptDecision(args: {
  dedupeKey: string | null;
  isDuplicate: boolean;
  totalCents: number | null;
  bottles: number;
  autoApproveMaxCents?: number;
}): ReceiptDecision {
  if (args.isDuplicate) return "duplicate";
  const max = args.autoApproveMaxCents ?? KEY_CONFIG.receipts.autoApproveMaxCents;
  if (!args.dedupeKey || args.totalCents == null || args.bottles <= 0 || max <= 0) return "review";
  return args.totalCents <= max ? "auto_approve" : "review";
}
