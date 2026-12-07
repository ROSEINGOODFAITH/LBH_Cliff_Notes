import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeDate, receiptDecision, receiptDedupeKey } from "../src/lib/key/receipts";
import { mergeReceiptFields, mockStorage, stubOcr, stubPayouts, storage, keyMockMode } from "../src/lib/key/adapters";

test("dedupe key normalizes receipt number, store and date", () => {
  const a = receiptDedupeKey({ receiptNumber: "TXN-00123 45", storeNumber: "0042", purchaseDate: "12/2/2026" });
  const b = receiptDedupeKey({ receiptNumber: "txn0012345", storeNumber: "42", purchaseDate: "2026-12-02" });
  assert.equal(a, b);
  assert.equal(a, "TXN0012345|42|2026-12-02");
});

test("different store or date is not a duplicate", () => {
  const base = { receiptNumber: "123", storeNumber: "42", purchaseDate: "2026-12-02" };
  assert.notEqual(receiptDedupeKey(base), receiptDedupeKey({ ...base, storeNumber: "43" }));
  assert.notEqual(receiptDedupeKey(base), receiptDedupeKey({ ...base, purchaseDate: "2026-12-03" }));
});

test("incomplete receipts get no dedupe key (manual review)", () => {
  assert.equal(receiptDedupeKey({ receiptNumber: "123", storeNumber: null, purchaseDate: "2026-12-02" }), null);
  assert.equal(receiptDedupeKey({ receiptNumber: "", storeNumber: "1", purchaseDate: "2026-12-02" }), null);
  assert.equal(receiptDedupeKey({ receiptNumber: "1", storeNumber: "1", purchaseDate: "not a date" }), null);
  assert.equal(normalizeDate("12/02/26"), "2026-12-02");
});

test("auto-approve only complete, non-duplicate receipts under the limit", () => {
  const key = "1|2|2026-12-02";
  assert.equal(receiptDecision({ dedupeKey: key, isDuplicate: false, totalCents: 4_000, bottles: 1, autoApproveMaxCents: 6_000 }), "auto_approve");
  assert.equal(receiptDecision({ dedupeKey: key, isDuplicate: false, totalCents: 9_000, bottles: 1, autoApproveMaxCents: 6_000 }), "review");
  assert.equal(receiptDecision({ dedupeKey: key, isDuplicate: true, totalCents: 100, bottles: 1, autoApproveMaxCents: 6_000 }), "duplicate");
  assert.equal(receiptDecision({ dedupeKey: null, isDuplicate: false, totalCents: 100, bottles: 1, autoApproveMaxCents: 6_000 }), "review");
  assert.equal(receiptDecision({ dedupeKey: key, isDuplicate: false, totalCents: null, bottles: 1, autoApproveMaxCents: 6_000 }), "review");
  assert.equal(receiptDecision({ dedupeKey: key, isDuplicate: false, totalCents: 100, bottles: 1, autoApproveMaxCents: 0 }), "review");
});

test("stub OCR falls back to manual entry", async () => {
  const o = await stubOcr.parseReceipt("mock://x");
  const m = mergeReceiptFields(o, { receiptNumber: "9", storeNumber: "8", purchaseDate: "2026-12-01", totalCents: 3800, bottles: 1 });
  assert.deepEqual(m, { receiptNumber: "9", storeNumber: "8", purchaseDate: "2026-12-01", totalCents: 3800, bottles: 1 });
  const confident = mergeReceiptFields({ ...o, receiptNumber: "OCR", confidence: 0.95 }, { receiptNumber: "manual" });
  assert.equal(confident.receiptNumber, "OCR");
});

test("adapters run in mock mode in tests and never touch the network", async () => {
  process.env.KEY_MOCK = "1";
  assert.equal(keyMockMode(), true);
  assert.equal(storage(), mockStorage);
  const f = await storage().put("key-receipts/jules/a.jpg", new Blob(["x"]), "image/jpeg");
  assert.equal(f.mock, true);
  assert.match(f.url, /^mock:\/\//);
  const sent = await stubPayouts.send("b1", [{ payoutId: "p1", memberId: "m1", method: "paypal", handle: "a@b.co", cents: 1234 }]);
  assert.equal(sent[0].status, "skipped");
});
