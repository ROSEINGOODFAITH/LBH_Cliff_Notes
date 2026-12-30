/**
 * End cap photo refunds, the pure rules: destinations, amounts and dates, the paste box, the confirmed
 * list, the PayPal request and how its answers are read. Fixtures only: nothing touches the network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPaypalBatch, PaypalNotSentError, type PaypalBatchBody, type PaypalClient } from "../src/lib/key/adapters/payouts";
import { parseRefundBatch, REFUND_NOTE, refundPayouts, sendRefundBatch } from "../src/lib/key/adapters/refund-payouts";
import { judgeRefundDetails, openStatus, parseConfirmed, parseRefundAmount, parseRefundDate, parseRefundPaste, refundDestination, refundMoney, refundWaitingFor, sharedDestinations } from "../src/lib/key/refunds";

const TODAY = "2026-12-30";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("destinations: PayPal by email, Venmo by phone or @handle, nothing typed waits, bad ones are refused", () => {
  assert.deepEqual(judgeRefundDetails("PayPal", " Wren@Example.com "), { ok: true, method: "paypal", handle: "Wren@Example.com" });
  assert.deepEqual(judgeRefundDetails("venmo", "(310) 555-0142"), { ok: true, method: "venmo", handle: "(310) 555-0142" });
  assert.deepEqual(judgeRefundDetails("", ""), { ok: true, method: null, handle: null });
  assert.deepEqual(judgeRefundDetails("venmo", ""), { ok: true, method: "venmo", handle: null });
  assert.equal(judgeRefundDetails("paypal", "@wren").ok, false);
  assert.equal(judgeRefundDetails("venmo", "555-01").ok, false);
  assert.equal(judgeRefundDetails("", "wren@example.com").ok, false); // never guess which one
  assert.equal(judgeRefundDetails("store_credit", null).ok, false);
  assert.equal(refundDestination({ method: "paypal", handle: "Wren@Example.com" }), "PayPal · wren@example.com");
  assert.equal(refundDestination({ method: "venmo", handle: "310.555.0142" }), "Venmo · +1 (310) 555-0142");
  assert.equal(refundDestination({ method: "venmo", handle: "wren-b" }), "Venmo · @wren-b");
  assert.equal(refundDestination({ method: null, handle: null }), "No details yet");
  assert.deepEqual([...sharedDestinations([{ id: "a", method: "venmo", handle: "3105550142" }, { id: "b", method: "venmo", handle: "+1 310 555 0142" }, { id: "c", method: "paypal", handle: "x@example.com" }])], ["a", "b"]);
});

test("ready needs working details AND an approved photo", () => {
  const ok = { method: "paypal", handle: "wren@example.com", photoApprovedOn: "2026-12-29" };
  assert.equal(openStatus(ok), "ready");
  assert.equal(refundWaitingFor({ ...ok, photoApprovedOn: null }), "Waiting for the photo to be approved");
  assert.equal(refundWaitingFor({ ...ok, handle: null }), "Waiting for their PayPal email");
  assert.equal(refundWaitingFor({ method: null, handle: null, photoApprovedOn: null }), "Waiting for PayPal or Venmo details and the photo to be approved");
});

test("amounts and dates are read strictly", () => {
  assert.deepEqual(["48", "$48.5", "1,200.00", "0.10", "19.99"].map(parseRefundAmount), [4_800, 4_850, 120_000, 10, 1_999]);
  for (const bad of ["", "0", "-5", "48abc", "4 8", "1,2", "1.234", "1e3", "48.50.1"]) assert.equal(parseRefundAmount(bad), null, bad);
  assert.deepEqual(["2026-12-28", "12/28/2026", "1/5/26", ""].map(parseRefundDate), ["2026-12-28", "2026-12-28", "2026-01-05", null]);
  for (const bad of ["2/30/2026", "13/1/2026", "Dec 28", "28"]) assert.equal(parseRefundDate(bad), undefined, bad);
  assert.deepEqual([31_200, 3_150].map(refundMoney), ["$312", "$31.50"]);
});

test("paste: tabs from a sheet, header row skipped, empty cells wait", () => {
  const { good, bad } = parseRefundPaste(
    ["Name\tAmount\tItems", "Wren Sample\t$48.50\tHand wash, candle\tUlta Springfield\t12/28/2026\t12/29/2026\tPayPal\twren@example.com\tthread-1", "", "Ivo Sample\t20"].join("\r\n"),
    TODAY,
  );
  assert.deepEqual(bad, []);
  assert.deepEqual(good.map((g) => g.line), [2, 4]);
  assert.deepEqual(good[0].refund, { name: "Wren Sample", amountCents: 4_850, items: "Hand wash, candle", store: "Ulta Springfield", receivedOn: "2026-12-28", photoApprovedOn: "2026-12-29", method: "paypal", handle: "wren@example.com", externalId: "thread-1" });
  assert.deepEqual([good[1].refund.amountCents, good[1].refund.method, good[1].refund.externalId], [2_000, null, null]);
});

test("paste: commas with quotes, and a clear reason for every bad row", () => {
  const { good, bad } = parseRefundPaste(
    [
      'Wren Sample,"1,000.00","Wash, ""big"" size",Ulta Springfield,2026-12-28,2026-12-29,Venmo,@wren-s,t1',
      "Ivo Sample,48,Wash, candle, soap,Ulta Shelbyville,12/28/2026,12/29/2026,PayPal,ivo@example.com,t2", // commas not quoted
      "No Amount,,Wash",
      "Oda Sample,4800,Wash",
      "Pim Sample,48,Wash,Store,13/45/2026",
      "Quill Sample,48,Wash,Store,,12/31/2026",
      "Ravi Sample,48,Wash,Store,,,PayPal,not-an-email",
      "Sol Sample,48,Wash,Store,,,,sol@example.com",
      "Tam Sample,48,Wash,Store,,,,,t1",
      'Una Sample,48,"Wash',
      "just words",
    ].join("\n"),
    TODAY,
  );
  assert.equal(good.length, 1);
  assert.deepEqual([good[0].refund.amountCents, good[0].refund.items], [100_000, 'Wash, "big" size']);
  const why = Object.fromEntries(bad.map((b) => [b.line, b.errors.join(" ")]));
  assert.match(why[2], /Too many columns/);
  assert.match(why[3], /No amount/);
  assert.match(why[4], /looks too high/);
  assert.match(why[5], /is not a date/);
  assert.match(why[6], /in the future/);
  assert.match(why[7], /PayPal pays to an email/);
  assert.match(why[8], /PayPal or Venmo/);
  assert.match(why[9], /Same email thread ID as row 1/);
  assert.match(why[10], /never closed/);
  assert.match(why[11], /Only one column/);
});

test("the confirmed list: anything odd in it means nothing is paid", () => {
  const row = { id: ID(1), amountCents: 4_800, method: "paypal", handle: "wren@example.com" };
  assert.deepEqual(parseConfirmed(JSON.stringify([row])), [row]);
  for (const bad of [null, "", "[]", "{}", JSON.stringify([row, row]), JSON.stringify([{ ...row, amountCents: 48.5 }]), JSON.stringify([{ ...row, amountCents: -1 }]), JSON.stringify([{ ...row, handle: "nope" }]), JSON.stringify([{ ...row, id: "1" }]), "[null]"]) assert.equal(parseConfirmed(bad), null, String(bad));
});

/* ---------------------------------------------------------------- PayPal */

const items = [
  { payoutId: ID(1), method: "paypal" as const, handle: "Wren@example.com", cents: 4_850, note: REFUND_NOTE },
  { payoutId: ID(2), method: "venmo" as const, handle: "(310) 555-0142", cents: 2_000, note: REFUND_NOTE },
];
const paypal = (answer: { status: number; json: unknown } | Error, bodies: PaypalBatchBody[] = []): PaypalClient => ({
  async createBatch(body) { bodies.push(body); if (answer instanceof Error) throw answer; return answer; },
  async getBatch() { if (answer instanceof Error) throw answer; return answer; },
});
const OK = { status: 201, json: { batch_header: { payout_batch_id: "PB1", batch_status: "PENDING" } } };

test("the PayPal request says end cap refund, has fixed ids, and creator words are unchanged", async () => {
  const bodies: PaypalBatchBody[] = [];
  const run = await sendRefundBatch("b1", [...items, { ...items[0], payoutId: ID(3), handle: null }], paypal(OK, bodies));
  assert.deepEqual([run.outcome, run.providerBatchId, run.skipped], ["accepted", "PB1", [{ id: ID(3), reason: "No PayPal email on file" }]]);
  assert.equal(bodies.length, 1);
  assert.deepEqual(bodies[0].sender_batch_header, { sender_batch_id: "lbh-refund-b1", email_subject: "Your refund from Laurel Bath House", email_message: "This is your Laurel Bath House end cap refund. Thank you for sending your photo." });
  assert.deepEqual(bodies[0].items, [
    { recipient_type: "EMAIL", receiver: "wren@example.com", recipient_wallet: "PAYPAL", amount: { value: "48.50", currency: "USD" }, note: "Laurel Bath House end cap refund", sender_item_id: ID(1) },
    { recipient_type: "PHONE", receiver: "+13105550142", recipient_wallet: "VENMO", amount: { value: "20.00", currency: "USD" }, note: "Laurel Bath House end cap refund", sender_item_id: ID(2) },
  ]);
  assert.deepEqual(buildPaypalBatch("b1", items).body.sender_batch_header, { sender_batch_id: "lbh-key-b1", email_subject: "You got paid by Laurel Bath House", email_message: "Your creator army payout from Laurel Bath House. Thank you." });
});

test("Venmo items: Venmo wallet, @handle (hyphens and digits kept) or US phone, dollars, always a note; mixed with PayPal in one request", async () => {
  const bodies: PaypalBatchBody[] = [];
  const line = (n: number, method: "paypal" | "venmo", handle: string) => ({ payoutId: ID(n), method, handle, cents: 1_000 * n, note: REFUND_NOTE });
  const run = await sendRefundBatch("b2", [line(1, "venmo", "@sample-name-130"), line(2, "venmo", "Sample_Name130"), line(3, "venmo", "1-310-555-0142"), line(4, "paypal", "wren@example.com")], paypal(OK, bodies));
  assert.deepEqual([run.outcome, run.skipped, bodies.length], ["accepted", [], 1]);
  assert.deepEqual(bodies[0].items.map((i) => [i.recipient_wallet, i.recipient_type, i.receiver, i.amount.value]), [
    ["VENMO", "USER_HANDLE", "sample-name-130", "10.00"],
    ["VENMO", "USER_HANDLE", "Sample_Name130", "20.00"],
    ["VENMO", "PHONE", "+13105550142", "30.00"],
    ["PAYPAL", "EMAIL", "wren@example.com", "40.00"],
  ]);
  assert.ok(bodies[0].items.every((i) => i.amount.currency === "USD" && i.note === "Laurel Bath House end cap refund"));
  assert.equal(refundDestination({ method: "venmo", handle: "@sample-name-130" }), "Venmo · @sample-name-130");
});

test("only a clear no counts as not sent; everything else is unknown", async () => {
  const outcome = async (a: { status: number; json: unknown } | Error) => (await sendRefundBatch("b1", items, paypal(a))).outcome;
  assert.equal(await outcome({ status: 422, json: { name: "INSUFFICIENT_FUNDS", message: "Sender does not have sufficient funds." } }), "refused");
  assert.equal(await outcome({ status: 403, json: { name: "AUTHORIZATION_ERROR", message: "No permission" } }), "refused");
  assert.equal(await outcome(new PaypalNotSentError("PayPal auth failed (HTTP 401)")), "refused");
  assert.equal(await outcome(new Error("This operation was aborted")), "unknown"); // timeout
  assert.equal(await outcome({ status: 500, json: { name: "INTERNAL_SERVER_ERROR" } }), "unknown");
  assert.equal(await outcome({ status: 502, json: {} }), "unknown");
  assert.equal(await outcome({ status: 400, json: {} }), "unknown"); // not PayPal's own error
  assert.equal(await outcome({ status: 200, json: {} }), "unknown"); // no batch number
  assert.equal(await outcome({ status: 400, json: { name: "USER_BUSINESS_ERROR", message: "User business error.", details: [{ issue: "DUPLICATE_SENDER_BATCH_ID" }] } }), "unknown");
});

test("per-person results: paid, unclaimed, returned, failed, still working", () => {
  const item = (n: number, transaction_status: string, message?: string) => ({ payout_item_id: `I${n}`, transaction_status, payout_item: { sender_item_id: ID(n) }, ...(message ? { errors: { message } } : {}) });
  const r = parseRefundBatch({ batch_header: { batch_status: "SUCCESS", sender_batch_header: { sender_batch_id: "lbh-refund-b1" } }, items: [item(1, "SUCCESS"), item(2, "UNCLAIMED"), item(3, "RETURNED"), item(4, "FAILED", "Receiver is unregistered"), item(5, "PENDING"), { transaction_status: "SUCCESS" }] });
  assert.deepEqual([r.senderBatchId, r.batchStatus], ["lbh-refund-b1", "SUCCESS"]);
  assert.deepEqual(r.items.map((i) => i.status), ["sent", "unclaimed", "returned", "failed", "sent"]);
  assert.match(r.items[3].message, /Receiver is unregistered/);
});

test("not live, or in tests: PayPal is never called", async () => {
  const bodies: PaypalBatchBody[] = [];
  assert.equal(refundPayouts().live, false); // NODE_ENV/flag gate, same as creator payouts
  const off = refundPayouts(false, paypal(OK, bodies));
  assert.equal((await off.send("b1", items)).outcome, "refused");
  assert.equal(await off.refresh("PB1"), null);
  assert.equal(bodies.length, 0);
});
