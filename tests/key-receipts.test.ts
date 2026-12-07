import { test } from "node:test";
import assert from "node:assert/strict";
import { addressKey, judgeReceipt, miniBudget, normalizeDate, personKey, receiptDedupeKey } from "../src/lib/key/receipts";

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

const key = "1|2|2026-12-02";
const ok = { dedupeKey: key, isDuplicate: false, totalCents: 4_000, bottles: 1, autoApproveMaxCents: 6_000 };

test("auto-approve only complete, non-duplicate receipts under the limit", () => {
  assert.deepEqual(judgeReceipt(ok), { decision: "auto_approve", reasons: [], sendMini: true });
  assert.deepEqual(judgeReceipt({ ...ok, totalCents: 9_000 }).reasons, ["over_auto_limit"]);
  assert.deepEqual(judgeReceipt({ ...ok, isDuplicate: true }), { decision: "duplicate", reasons: [], sendMini: false });
  assert.deepEqual(judgeReceipt({ ...ok, dedupeKey: null }).reasons, ["missing_details"]);
  assert.equal(judgeReceipt({ ...ok, totalCents: null }).decision, "review");
  assert.equal(judgeReceipt({ ...ok, autoApproveMaxCents: 0 }).decision, "review");
  assert.deepEqual(judgeReceipt({ ...ok, ocrSawNoLbhItem: true }).reasons, ["no_lbh_item"]);
});

test("one mini per person and per address: a repeat goes to review and earns no mini", () => {
  const person = judgeReceipt({ ...ok, repeatPerson: true });
  assert.deepEqual(person, { decision: "review", reasons: ["repeat_person"], sendMini: false });
  const address = judgeReceipt({ ...ok, repeatAddress: true });
  assert.deepEqual(address, { decision: "review", reasons: ["repeat_address"], sendMini: false });
  assert.equal(personKey("Jules.Park+ulta@Gmail.com"), "julespark@gmail.com");
  assert.equal(personKey("jules.park@googlemail.com"), "julespark@gmail.com");
  assert.equal(personKey("a.b+x@sample.com"), "a.b@sample.com");
  assert.equal(personKey("nope"), null);
  assert.equal(addressKey({ address1: "1234 Sample Street", address2: "Apt 5", zip: "90000-1234" }), addressKey({ address1: "1234 sample st.", address2: "#5", zip: "90000" }));
  assert.notEqual(addressKey({ address1: "1234 Sample St", address2: "Apt 5", zip: "90000" }), addressKey({ address1: "1234 Sample St", address2: "Apt 6", zip: "90000" }));
  assert.equal(addressKey({ address1: "1234 Sample St", zip: "" }), null);
});

test("monthly mini budget cap stops auto-approval once it is used up", () => {
  const cfg = { miniCostCents: 700, monthlyMiniBudgetCents: 2_100 };
  assert.deepEqual(miniBudget(2, cfg), { capCents: 2_100, spentCents: 1_400, leftCents: 700, hasRoom: true });
  assert.equal(miniBudget(3, cfg).hasRoom, false);
  assert.equal(miniBudget(999, { miniCostCents: 700, monthlyMiniBudgetCents: 0 }).hasRoom, true); // 0 = no cap
  assert.deepEqual(judgeReceipt({ ...ok, budgetHasRoom: false }), { decision: "review", reasons: ["mini_budget"], sendMini: false });
});
