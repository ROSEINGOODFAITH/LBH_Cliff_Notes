/**
 * Receipt reading. REAL: when ANTHROPIC_API_KEY is set, the receipt image goes
 * to the Claude API (vision) and comes back as store, date, receipt number
 * and the Laurel Bath House line items. MOCK / no key: nothing is read and the
 * shopper's typed fields are used (manual), so the receipt lands in review.
 *
 * The request builder and the response parser are pure and unit tested with
 * fixtures (tests/key-adapters.test.ts). The network is never tested.
 */
import { KEY_CONFIG } from "../config";
import { normalizeDate } from "../receipts";
import { envSet, keyMockMode, timedFetch } from "./mode";

export interface OcrLineItem {
  description: string;
  quantity: number;
  priceCents: number | null;
}

export interface OcrResult {
  store: string | null;
  storeNumber: string | null;
  purchaseDate: string | null;
  receiptNumber: string | null;
  /** Laurel Bath House lines only. */
  lbhItems: OcrLineItem[];
  /** Sum of the LBH lines (the sale's net value for commission). */
  totalCents: number | null;
  /** LBH bottles on the receipt. */
  bottles: number | null;
  isUlta: boolean | null;
  confidence: number; // 0..1
  provider: "claude" | "manual";
}

export const EMPTY_OCR: OcrResult = { store: null, storeNumber: null, purchaseDate: null, receiptNumber: null, lbhItems: [], totalCents: null, bottles: null, isUlta: null, confidence: 0, provider: "manual" };

export interface ReceiptImage {
  bytes: ArrayBuffer;
  mediaType: string;
}

export interface OcrAdapter {
  readonly provider: "claude" | "manual";
  parseReceipt(image: ReceiptImage): Promise<OcrResult>;
}

/* ------------------------------------------------------------------- pure */

const VISION_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export function visionSupports(mediaType: string): boolean {
  return VISION_TYPES.has(mediaType.toLowerCase());
}

export const OCR_MODEL_DEFAULT = "claude-sonnet-4-6";

const SYSTEM = `You read photos of store receipts for Laurel Bath House (LBH), a fragrance brand sold at Ulta Beauty.
Reply with ONE JSON object and nothing else. Use null when you cannot read a field. Never guess.
{
  "store": string|null,            // retailer name as printed, e.g. "ULTA BEAUTY"
  "store_number": string|null,     // store / location number
  "purchase_date": string|null,    // YYYY-MM-DD
  "receipt_number": string|null,   // receipt / transaction number
  "lbh_items": [ { "description": string, "quantity": number, "price_cents": number|null } ],
  "confidence": number             // 0..1, how sure you are of the fields above
}
"lbh_items" lists ONLY Laurel Bath House products: lines mentioning LBH, LAUREL BATH, LAUREL BH or an LBH scent (${KEY_CONFIG.scents.map((s) => s.name).join(", ")}; receipts abbreviate, e.g. "LBH CONTACT SPRTS"). "price_cents" is the line total after line discounts. If there is no LBH line, return an empty list.`;

export function receiptVisionRequest(base64: string, mediaType: string, model: string = OCR_MODEL_DEFAULT) {
  return {
    model,
    max_tokens: 700,
    system: SYSTEM,
    messages: [
      {
        role: "user" as const,
        content: [
          { type: "image" as const, source: { type: "base64" as const, media_type: mediaType, data: base64 } },
          { type: "text" as const, text: "Read this receipt." },
        ],
      },
    ],
  };
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : typeof v === "number" ? String(v) : null);

/** Parse the Claude Messages API response into an OcrResult. Anything malformed → EMPTY_OCR (manual). */
export function parseReceiptVisionResponse(json: unknown): OcrResult {
  const blocks = (json as { content?: Array<{ type?: string; text?: string }> } | null)?.content ?? [];
  const text = blocks.filter((b) => b.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return { ...EMPTY_OCR };
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return { ...EMPTY_OCR };
  }
  const items: OcrLineItem[] = (Array.isArray(raw.lbh_items) ? raw.lbh_items : [])
    .map((i): OcrLineItem | null => {
      const o = (i ?? {}) as Record<string, unknown>;
      const description = str(o.description);
      const qty = Math.floor(Number(o.quantity ?? 1));
      if (!description || !Number.isFinite(qty) || qty <= 0 || qty > 50) return null;
      const price = Number(o.price_cents);
      return { description, quantity: qty, priceCents: Number.isFinite(price) && price >= 0 && o.price_cents != null ? Math.round(price) : null };
    })
    .filter((i): i is OcrLineItem => i !== null);
  const allPriced = items.length > 0 && items.every((i) => i.priceCents !== null);
  const conf = Number(raw.confidence);
  const store = str(raw.store);
  return {
    store,
    storeNumber: str(raw.store_number),
    purchaseDate: normalizeDate(str(raw.purchase_date)) || null,
    receiptNumber: str(raw.receipt_number),
    lbhItems: items,
    totalCents: allPriced ? items.reduce((s, i) => s + (i.priceCents ?? 0), 0) : null,
    bottles: items.length ? items.reduce((s, i) => s + i.quantity, 0) : 0,
    isUlta: store ? /ulta/i.test(store) : null,
    confidence: Number.isFinite(conf) ? Math.max(0, Math.min(1, conf)) : 0,
    provider: "claude",
  };
}

export interface ManualReceiptFields {
  receiptNumber?: string | null;
  storeNumber?: string | null;
  purchaseDate?: string | null;
  totalCents?: number | null;
  bottles?: number | null;
}

/** Merge OCR output with what the shopper typed: OCR wins only when it is confident; otherwise manual, then OCR as a fallback. */
export function mergeReceiptFields(o: OcrResult, manual: ManualReceiptFields, minConfidence: number = KEY_CONFIG.receipts.ocrMinConfidence) {
  const useOcr = o.provider !== "manual" && o.confidence >= minConfidence;
  const pick = <T,>(ocrV: T | null, manV: T | null | undefined): T | null => (useOcr && ocrV != null ? ocrV : manV ?? ocrV ?? null);
  const ocrBottles = o.bottles && o.bottles > 0 ? o.bottles : null;
  return {
    receiptNumber: pick(o.receiptNumber, manual.receiptNumber),
    storeNumber: pick(o.storeNumber, manual.storeNumber),
    purchaseDate: pick(o.purchaseDate, manual.purchaseDate),
    totalCents: pick(o.totalCents, manual.totalCents),
    bottles: pick(ocrBottles, manual.bottles),
    /** OCR read the receipt with confidence and found no LBH line at all. */
    ocrSawNoLbhItem: useOcr && o.lbhItems.length === 0,
  };
}

/* --------------------------------------------------------------- adapters */

export const manualOcr: OcrAdapter = {
  provider: "manual",
  async parseReceipt() {
    return { ...EMPTY_OCR };
  },
};

export const claudeOcr: OcrAdapter = {
  provider: "claude",
  async parseReceipt(image) {
    if (!visionSupports(image.mediaType) || image.bytes.byteLength > 4_500_000) return { ...EMPTY_OCR };
    try {
      const body = receiptVisionRequest(Buffer.from(image.bytes).toString("base64"), image.mediaType.toLowerCase(), process.env.KEY_OCR_MODEL?.trim() || OCR_MODEL_DEFAULT);
      const res = await timedFetch(
        "https://api.anthropic.com/v1/messages",
        { method: "POST", headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY!.trim(), "anthropic-version": "2023-06-01" }, body: JSON.stringify(body) },
        30_000,
      );
      if (!res.ok) return { ...EMPTY_OCR };
      return parseReceiptVisionResponse(await res.json());
    } catch {
      return { ...EMPTY_OCR }; // never block a shopper on the reader
    }
  },
};

export function ocr(): OcrAdapter {
  if (keyMockMode() || !envSet("ANTHROPIC_API_KEY")) return manualOcr;
  return claudeOcr;
}
