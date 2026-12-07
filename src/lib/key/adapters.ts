/**
 * External-service adapters for The Key. Each one has a REAL mode (env
 * configured) and a MOCK mode used in tests and whenever the env is missing or
 * KEY_MOCK=1. Mock mode never touches the network.
 *
 *  - storage  → Vercel Blob (BLOB_READ_WRITE_TOKEN) | in-memory mock
 *  - ocr      → STUB in both modes (returns nothing parsed → manual entry)
 *  - payouts  → STUB in both modes (records intent, never sends money)
 */
import { randomUUID } from "node:crypto";

export function keyMockMode(): boolean {
  return process.env.KEY_MOCK === "1" || process.env.NODE_ENV === "test";
}

/* ------------------------------------------------------------------ storage */

export interface StoredFile {
  url: string;
  key: string;
  mock: boolean;
}

export interface StorageAdapter {
  put(key: string, data: Blob | ArrayBuffer, contentType: string): Promise<StoredFile>;
}

const memoryStore = new Map<string, { bytes: number; contentType: string }>();

export const mockStorage: StorageAdapter = {
  async put(key, data, contentType) {
    const bytes = data instanceof Blob ? data.size : data.byteLength;
    memoryStore.set(key, { bytes, contentType });
    return { url: `mock://${key}`, key, mock: true };
  },
};

export const vercelBlobStorage: StorageAdapter = {
  async put(key, data, contentType) {
    const { put } = await import("@vercel/blob");
    const res = await put(key, data instanceof Blob ? data : new Blob([data], { type: contentType }), {
      access: "public",
      contentType,
      addRandomSuffix: true,
    });
    return { url: res.url, key: res.pathname, mock: false };
  },
};

export function storage(): StorageAdapter {
  if (keyMockMode() || !process.env.BLOB_READ_WRITE_TOKEN) return mockStorage;
  return vercelBlobStorage;
}

export function receiptStorageKey(word: string, ext: string): string {
  const safeExt = /^(jpe?g|png|webp|heic|heif)$/i.test(ext) ? ext.toLowerCase() : "jpg";
  return `key-receipts/${word}/${randomUUID()}.${safeExt}`;
}

/* --------------------------------------------------------------------- ocr */

export interface OcrResult {
  receiptNumber: string | null;
  storeNumber: string | null;
  purchaseDate: string | null;
  totalCents: number | null;
  bottles: number | null;
  confidence: number; // 0..1
  provider: string;
}

export interface OcrAdapter {
  parseReceipt(imageUrl: string): Promise<OcrResult>;
}

/**
 * STUB. Returns no parsed fields so the shopper's manual entry is used and the
 * receipt lands in admin review. Swap in a real OCR provider here later.
 */
export const stubOcr: OcrAdapter = {
  async parseReceipt() {
    return { receiptNumber: null, storeNumber: null, purchaseDate: null, totalCents: null, bottles: null, confidence: 0, provider: "stub" };
  },
};

export function ocr(): OcrAdapter {
  return stubOcr;
}

/** Merge OCR output with manual entry: manual wins when OCR is empty/low confidence. */
export function mergeReceiptFields(
  o: OcrResult,
  manual: { receiptNumber?: string | null; storeNumber?: string | null; purchaseDate?: string | null; totalCents?: number | null; bottles?: number | null },
  minConfidence = 0.8,
) {
  const useOcr = o.confidence >= minConfidence;
  const pick = <T,>(ocrV: T | null, manV: T | null | undefined): T | null => (useOcr && ocrV != null ? ocrV : manV ?? ocrV ?? null);
  return {
    receiptNumber: pick(o.receiptNumber, manual.receiptNumber),
    storeNumber: pick(o.storeNumber, manual.storeNumber),
    purchaseDate: pick(o.purchaseDate, manual.purchaseDate),
    totalCents: pick(o.totalCents, manual.totalCents),
    bottles: pick(o.bottles, manual.bottles),
  };
}

/* ----------------------------------------------------------------- payouts */

export interface PayoutInstruction {
  payoutId: string;
  memberId: string;
  method: "paypal" | "venmo" | "store_credit";
  handle: string | null;
  cents: number;
}

export interface PayoutSendResult {
  payoutId: string;
  status: "sent" | "failed" | "skipped";
  providerRef: string | null;
  message: string;
}

export interface PayoutAdapter {
  send(batchId: string, items: PayoutInstruction[]): Promise<PayoutSendResult[]>;
}

/**
 * STUB. Never sends money. Marks every item "skipped" with a note so the admin
 * pays by hand (PayPal Payouts / Venmo / Shopify gift card) until the real
 * integration is built.
 */
export const stubPayouts: PayoutAdapter = {
  async send(_batchId, items) {
    return items.map((i) => ({
      payoutId: i.payoutId,
      status: "skipped" as const,
      providerRef: null,
      message: `STUB: pay ${(i.cents / 100).toFixed(2)} via ${i.method}${i.handle ? ` to ${i.handle}` : ""} manually.`,
    }));
  },
};

export function payouts(): PayoutAdapter {
  return stubPayouts;
}
