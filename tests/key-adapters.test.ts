import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_OCR,
  adFlagFrom,
  adapterStatus,
  buildPaypalBatch,
  customerLookupRequest,
  discountCreateRequest,
  discountDeactivateRequest,
  findDisclosure,
  giftBoxDraftOrderRequest,
  giftBoxDraftOrderUpdateRequest,
  mockShopifyLog,
  parseDraftOrderUpdate,
  toProvinceCode,
  instagramOembedUrl,
  isRenderableImage,
  keyMockMode,
  keyShopify,
  manualOcr,
  mergeReceiptFields,
  mockShopify,
  mockStorage,
  ocr,
  parseCustomerLookup,
  parseDiscountMutation,
  parseDraftOrder,
  parseInstagramOembed,
  parsePaypalBatchCreate,
  parsePaypalBatchItems,
  parseReceiptVisionResponse,
  parseStoreCredit,
  parseTiktokOembed,
  payouts,
  payoutsLive,
  receiptStorageKey,
  receiptVisionRequest,
  recipientFor,
  runPayoutBatch,
  senderBatchId,
  storage,
  storeCreditRequest,
  tiktokOembedUrl,
  visionSupports,
  type PayoutItem,
  type PaypalClient,
} from "../src/lib/key/adapters";

process.env.KEY_MOCK = "1";

/* ------------------------------------------------------------- mock mode */

test("every adapter is a mock by default and in tests — nothing touches the network", async () => {
  assert.equal(keyMockMode(), true);
  assert.equal(storage(), mockStorage);
  assert.equal(keyShopify(), mockShopify);
  assert.equal(ocr(), manualOcr);
  assert.equal(payoutsLive(), false);
  assert.equal(payouts().live, false);
  const s = adapterStatus();
  assert.deepEqual([s.storage, s.shopify, s.payouts, s.ocr, s.tiktokAdCheck], [false, false, false, false, false]);
  const f = await storage().put(receiptStorageKey("Jules", "JPG"), new Blob(["x"]), "image/jpeg");
  assert.equal(f.mock, true);
  assert.match(f.url, /^mock:\/\/key-receipts\/jules\/[0-9a-f-]+\.jpg$/);
  assert.equal(isRenderableImage(f.url), false);
  assert.equal(isRenderableImage("https://blob.example/x.jpg"), true);
  assert.match(receiptStorageKey("../../etc", "exe"), /^key-receipts\/etc\/.+\.jpg$/);
});

test("live payouts need the explicit flag AND PayPal keys, and never run in mock mode", () => {
  const keep = { ...process.env };
  process.env.KEY_PAYOUTS_LIVE = "true";
  process.env.PAYPAL_CLIENT_ID = "id";
  process.env.PAYPAL_CLIENT_SECRET = "secret";
  assert.equal(payoutsLive(), false); // KEY_MOCK=1 still wins
  process.env.KEY_MOCK = "0";
  const nodeEnv = process.env.NODE_ENV;
  Object.assign(process.env, { NODE_ENV: "production" });
  assert.equal(payoutsLive(), true);
  process.env.KEY_PAYOUTS_LIVE = "1"; // must be exactly "true"
  assert.equal(payoutsLive(), false);
  process.env.KEY_PAYOUTS_LIVE = "true";
  delete process.env.PAYPAL_CLIENT_SECRET;
  assert.equal(payoutsLive(), false);
  Object.assign(process.env, { NODE_ENV: nodeEnv });
  for (const k of ["KEY_PAYOUTS_LIVE", "PAYPAL_CLIENT_ID", "PAYPAL_CLIENT_SECRET"]) delete process.env[k];
  process.env.KEY_MOCK = keep.KEY_MOCK ?? "1";
});

/* --------------------------------------------------------------- Shopify */

test("Shopify: discount code request — 10% off, per-post expiry", () => {
  const starts = new Date("2026-12-01T12:00:00Z");
  const ends = new Date("2026-12-31T12:00:00Z");
  const req = discountCreateRequest({ code: "JULES3", percentOff: 0.1, startsAt: starts, endsAt: ends });
  assert.match(req.query, /discountCodeBasicCreate\(basicCodeDiscount: \$basicCodeDiscount\)/);
  const d = req.variables.basicCodeDiscount as Record<string, unknown>;
  assert.equal(d.code, "JULES3");
  assert.equal(d.startsAt, "2026-12-01T12:00:00.000Z");
  assert.equal(d.endsAt, "2026-12-31T12:00:00.000Z");
  assert.deepEqual(d.customerGets, { value: { percentage: 0.1 }, items: { all: true } });
  assert.deepEqual(d.customerSelection, { all: true });
  const main = discountCreateRequest({ code: "JULES", percentOff: 0.1, startsAt: starts, endsAt: null });
  assert.equal((main.variables.basicCodeDiscount as Record<string, unknown>).endsAt, null);
  assert.deepEqual(discountDeactivateRequest("gid://shopify/DiscountCodeNode/1").variables, { id: "gid://shopify/DiscountCodeNode/1" });
});

test("Shopify: discount responses (created, taken, user error, top-level error)", () => {
  const created = { data: { discountCodeBasicCreate: { codeDiscountNode: { id: "gid://shopify/DiscountCodeNode/99" }, userErrors: [] } } };
  assert.deepEqual(parseDiscountMutation(created, "discountCodeBasicCreate"), { ok: true, id: "gid://shopify/DiscountCodeNode/99", message: "ok" });
  const taken = { data: { discountCodeBasicCreate: { codeDiscountNode: null, userErrors: [{ field: ["basicCodeDiscount", "code"], code: "TAKEN", message: "Code must be unique. Please try a different code." }] } } };
  const t = parseDiscountMutation(taken, "discountCodeBasicCreate");
  assert.equal(t.ok, false);
  assert.equal(t.alreadyExists, true);
  const bad = { data: { discountCodeDeactivate: { codeDiscountNode: null, userErrors: [{ field: ["id"], code: "INVALID", message: "Discount does not exist" }] } } };
  assert.deepEqual(parseDiscountMutation(bad, "discountCodeDeactivate"), { ok: false, id: null, message: "Discount does not exist", alreadyExists: false });
  assert.equal(parseDiscountMutation({ errors: [{ message: "Throttled" }] }, "discountCodeBasicCreate").message, "Throttled");
  assert.equal(parseDiscountMutation({}, "discountCodeBasicCreate").ok, false);
});

test("Shopify: gift box draft order — LBH TRAVELER GIFT BOX, free, shipped to the member", () => {
  const shipTo = { name: "Jules Park", address1: "1234 Sample St", address2: "Apt 5", city: "Los Angeles", province: "ca", zip: "90000", country: "us" };
  const custom = giftBoxDraftOrderRequest({ email: "jules@sample.com", shipTo, memberNo: 418, handle: "jules.wears.it" });
  const input = custom.variables.input as Record<string, any>;
  assert.equal(input.email, "jules@sample.com");
  assert.deepEqual(input.lineItems, [{ title: "LBH TRAVELER GIFT BOX", quantity: 1, originalUnitPriceWithCurrency: { amount: "0.00", currencyCode: "USD" }, requiresShipping: true }]);
  assert.deepEqual(input.appliedDiscount, { title: "Creator gift", value: 100, valueType: "PERCENTAGE" });
  assert.deepEqual(input.shippingAddress, { firstName: "Jules", lastName: "Park", address1: "1234 Sample St", address2: "Apt 5", city: "Los Angeles", provinceCode: "CA", zip: "90000", countryCode: "US" });
  assert.match(input.note, /5 traveler sprays \+ 1 stick fragrance/);
  assert.match(input.note, /No\. 0418/);
  const withVariant = giftBoxDraftOrderRequest({ email: null, shipTo, memberNo: 1, handle: null, variantId: "4455" });
  assert.deepEqual((withVariant.variables.input as Record<string, any>).lineItems, [{ variantId: "gid://shopify/ProductVariant/4455", quantity: 1 }]);
  assert.equal("email" in (withVariant.variables.input as object), false);
  const okRes = { data: { draftOrderCreate: { draftOrder: { id: "gid://shopify/DraftOrder/7", name: "#D7" }, userErrors: [] } } };
  assert.deepEqual(parseDraftOrder(okRes), { ok: true, id: "gid://shopify/DraftOrder/7", name: "#D7", message: "ok" });
  const errRes = { data: { draftOrderCreate: { draftOrder: null, userErrors: [{ field: ["shippingAddress"], message: "Zip is invalid" }] } } };
  assert.equal(parseDraftOrder(errRes).message, "Zip is invalid");
});

test("Shopify: draft order update — address only keeps the lines; a scent change replaces the line; never completes", async () => {
  const shipTo = { name: "Jules Park", address1: "1234 Sample St", address2: "", city: "Los Angeles", province: "California", zip: "90000", country: "us" };
  const id = "gid://shopify/DraftOrder/7";
  const scent = { email: "jules@sample.com", shipTo, memberNo: 418, handle: "jules.wears.it", item: { title: "Pulse (creator scent)", variantId: "44556677" } };
  const addr = giftBoxDraftOrderUpdateRequest(id, scent, "address");
  assert.match(addr.query, /draftOrderUpdate\(id: \$id, input: \$input\)/);
  assert.doesNotMatch(addr.query, /draftOrderComplete|draftOrderCreate/);
  assert.equal(addr.variables.id, id);
  // Only the address: line items, note, tags and anything the team added in Shopify stay as they are.
  assert.deepEqual(addr.variables.input, { shippingAddress: { firstName: "Jules", lastName: "Park", address1: "1234 Sample St", address2: "", city: "Los Angeles", provinceCode: "CA", zip: "90000", countryCode: "US" } });
  const sc = giftBoxDraftOrderUpdateRequest(id, scent, "scent");
  const input = sc.variables.input as Record<string, any>;
  assert.deepEqual(Object.keys(input).sort(), ["appliedDiscount", "lineItems", "note", "shippingAddress"]);
  assert.deepEqual(input.lineItems, [{ variantId: "gid://shopify/ProductVariant/44556677", quantity: 1 }]);
  assert.deepEqual(input.appliedDiscount, { title: "Creator gift", value: 100, valueType: "PERCENTAGE" });
  assert.match(input.note, /Pulse \(creator scent\) for member No\. 0418/);
  // A scent with no variant on file: a custom $0 line (originalUnitPriceWithCurrency, never the removed originalUnitPrice).
  const custom = giftBoxDraftOrderUpdateRequest(id, { ...scent, item: { title: "Cannoli (creator scent)", variantId: null } }, "scent");
  assert.deepEqual((custom.variables.input as Record<string, any>).lineItems, [{ title: "Cannoli (creator scent)", quantity: 1, originalUnitPriceWithCurrency: { amount: "0.00", currencyCode: "USD" }, requiresShipping: true }]);
  assert.equal(JSON.stringify(custom.variables).includes('"originalUnitPrice"'), false);
  // The create is exactly what it was before the shared parts moved out.
  const create = giftBoxDraftOrderRequest(scent).variables.input as Record<string, any>;
  assert.deepEqual(create.shippingAddress, input.shippingAddress);
  assert.deepEqual(create.lineItems, input.lineItems);
  assert.deepEqual(create.tags, ["the-key", "creator-scent"]);
  // Responses.
  assert.deepEqual(parseDraftOrderUpdate({ data: { draftOrderUpdate: { draftOrder: { id, name: "#D7" }, userErrors: [] } } }), { ok: true, id, name: "#D7", message: "ok" });
  assert.deepEqual(parseDraftOrderUpdate({ data: { draftOrderUpdate: { draftOrder: null, userErrors: [{ field: ["input"], message: "Draft order not found" }] } } }), { ok: false, id: null, name: null, message: "Draft order not found" });
  assert.equal(parseDraftOrderUpdate({ data: { draftOrderCreate: { draftOrder: { id }, userErrors: [] } } }).ok, false, "only the update payload counts");
  assert.equal(parseDraftOrderUpdate({ errors: [{ message: "Access denied for draftOrderUpdate field." }] }).message, "Access denied for draftOrderUpdate field.");
  // The mock never pretends a real draft was changed.
  const res = await mockShopify.updateGiftBoxDraftOrder(id, scent, "address");
  assert.equal(res.ok, false);
  assert.equal(res.mock, true);
  assert.equal(mockShopifyLog.at(-1)?.op, "updateGiftBoxDraftOrder");
});

test("Shopify: gift box draft order only uses fields the current Admin schema has", () => {
  const base = { name: "Jules Park", address1: "1 Sample St", address2: "", city: "Austin", zip: "78701", country: "US" };
  const named = giftBoxDraftOrderRequest({ email: null, shipTo: { ...base, province: "Texas" }, memberNo: 2, handle: null });
  const input = named.variables.input as Record<string, any>;
  // DraftOrderLineItemInput.originalUnitPrice and MailingAddressInput.province are deprecated (hidden from the schema).
  assert.equal(JSON.stringify(input).includes('"originalUnitPrice"'), false);
  assert.equal("province" in input.shippingAddress, false);
  assert.equal(input.shippingAddress.provinceCode, "TX");
  const odd = giftBoxDraftOrderRequest({ email: null, shipTo: { ...base, province: "Somewhere" }, memberNo: 3, handle: null });
  const oddAddr = (odd.variables.input as Record<string, any>).shippingAddress;
  assert.equal(oddAddr.province, "Somewhere");
  assert.equal("provinceCode" in oddAddr, false);
  assert.equal(toProvinceCode("new  york"), "NY");
  assert.equal(toProvinceCode(" ca "), "CA");
  assert.equal(toProvinceCode(""), null);
});

test("Shopify: store credit request + responses", () => {
  assert.deepEqual(customerLookupRequest('a"b@sample.com').variables, { q: 'email:"ab@sample.com"' });
  assert.equal(parseCustomerLookup({ data: { customers: { nodes: [{ id: "gid://shopify/Customer/5", email: "a@b.co" }] } } }), "gid://shopify/Customer/5");
  assert.equal(parseCustomerLookup({ data: { customers: { nodes: [] } } }), null);
  const req = storeCreditRequest("gid://shopify/Customer/5", 12_500);
  assert.deepEqual(req.variables, { id: "gid://shopify/Customer/5", creditInput: { creditAmount: { amount: "125.00", currencyCode: "USD" } } });
  const okRes = { data: { storeCreditAccountCredit: { storeCreditAccountTransaction: { amount: { amount: "125.00", currencyCode: "USD" }, account: { id: "gid://shopify/StoreCreditAccount/3", balance: { amount: "125.00", currencyCode: "USD" } } }, userErrors: [] } } };
  assert.deepEqual(parseStoreCredit(okRes), { ok: true, id: "gid://shopify/StoreCreditAccount/3", message: "ok" });
  const errRes = { data: { storeCreditAccountCredit: { storeCreditAccountTransaction: null, userErrors: [{ field: ["id"], code: "ACCOUNT_NOT_FOUND", message: "Owner not found" }] } } };
  assert.equal(parseStoreCredit(errRes).ok, false);
});

/* --------------------------------------------------------------- payouts */

const item = (over: Partial<PayoutItem>): PayoutItem => ({ payoutId: "p1", memberId: "m1", method: "paypal", handle: "jules@sample.com", email: "jules@sample.com", cents: 1_234, creditCents: 0, note: "Laurel Bath House creator earnings", ...over });

test("payout recipients: PayPal by email; Venmo by phone or handle", () => {
  assert.deepEqual(recipientFor("paypal", " Jules@Sample.com "), { ok: true, recipient_type: "EMAIL", receiver: "jules@sample.com", recipient_wallet: "PAYPAL" });
  assert.equal(recipientFor("paypal", "@jules").ok, false);
  assert.deepEqual(recipientFor("venmo", "(973) 555-0100"), { ok: true, recipient_type: "PHONE", receiver: "+19735550100", recipient_wallet: "VENMO" });
  assert.deepEqual(recipientFor("venmo", "+1 973 555 0100"), { ok: true, recipient_type: "PHONE", receiver: "+19735550100", recipient_wallet: "VENMO" });
  assert.deepEqual(recipientFor("venmo", "@Jules-Park"), { ok: true, recipient_type: "USER_HANDLE", receiver: "Jules-Park", recipient_wallet: "VENMO" });
  assert.equal(recipientFor("venmo", "555-01").ok, false);
  assert.equal(recipientFor("venmo", null).ok, false);
  assert.equal(recipientFor("store_credit", "x@y.co").ok, false);
});

test("PayPal batch body: idempotent sender_batch_id, one line per cash item, bad destinations skipped", () => {
  const items = [
    item({ payoutId: "p1" }),
    item({ payoutId: "p2", method: "venmo", handle: "9735550100", cents: 5_000 }),
    item({ payoutId: "p3", method: "paypal", handle: null }),
    item({ payoutId: "p4", method: "store_credit", handle: null, creditCents: 1_543 }),
    item({ payoutId: "p5", cents: 0 }),
  ];
  const { body, included, skipped } = buildPaypalBatch("batch-1", items);
  assert.equal(body.sender_batch_header.sender_batch_id, "lbh-key-batch-1");
  assert.equal(senderBatchId("batch-1"), buildPaypalBatch("batch-1", items).body.sender_batch_header.sender_batch_id); // same batch → same id
  assert.deepEqual(body.items, [
    { recipient_type: "EMAIL", receiver: "jules@sample.com", recipient_wallet: "PAYPAL", amount: { value: "12.34", currency: "USD" }, note: "Laurel Bath House creator earnings", sender_item_id: "p1" },
    { recipient_type: "PHONE", receiver: "+19735550100", recipient_wallet: "VENMO", amount: { value: "50.00", currency: "USD" }, note: "Laurel Bath House creator earnings", sender_item_id: "p2" },
  ]);
  assert.deepEqual(included.map((i) => i.payoutId), ["p1", "p2"]);
  assert.deepEqual(skipped.map((s) => [s.item.payoutId, s.reason]), [["p3", "No PayPal email on file"], ["p5", "Nothing to pay"]]);
});

test("PayPal responses: batch created, duplicate batch, error, per-item status", () => {
  const created = parsePaypalBatchCreate(201, { batch_header: { payout_batch_id: "5UXD2E8A7EBQJ", batch_status: "PENDING", sender_batch_header: { sender_batch_id: "lbh-key-batch-1" } } });
  assert.deepEqual(created, { ok: true, providerBatchId: "5UXD2E8A7EBQJ", batchStatus: "PENDING", duplicate: false, message: "Submitted to PayPal." });
  const dup = parsePaypalBatchCreate(400, { name: "USER_BUSINESS_ERROR", message: "User business error.", details: [{ issue: "DUPLICATE_SENDER_BATCH_ID", description: "Batch with given sender_batch_id already exists" }] });
  assert.equal(dup.ok, false);
  assert.equal(dup.duplicate, true);
  const funds = parsePaypalBatchCreate(422, { name: "INSUFFICIENT_FUNDS", message: "Sender does not have sufficient funds." });
  assert.deepEqual([funds.ok, funds.duplicate, funds.message], [false, false, "Sender does not have sufficient funds."]);
  const status = parsePaypalBatchItems({
    batch_header: { batch_status: "SUCCESS" },
    items: [
      { payout_item_id: "I1", transaction_status: "SUCCESS", payout_item: { sender_item_id: "p1" } },
      { payout_item_id: "I2", transaction_status: "UNCLAIMED", payout_item: { sender_item_id: "p2" } },
      { payout_item_id: "I3", transaction_status: "FAILED", payout_item: { sender_item_id: "p3" }, errors: { message: "Receiver is unregistered" } },
      { payout_item_id: "I4", transaction_status: "SUCCESS", payout_item: {} },
    ],
  });
  assert.equal(status.batchStatus, "SUCCESS");
  assert.deepEqual(status.items, [
    { payoutId: "p1", status: "sent", providerRef: "I1", message: "Paid" },
    { payoutId: "p2", status: "sent", providerRef: "I2", message: "Sent — waiting for them to claim it" },
    { payoutId: "p3", status: "failed", providerRef: "I3", message: "PayPal: failed · Receiver is unregistered" },
  ]);
});

const fakePaypal = (status: number, json: unknown): PaypalClient & { calls: number } => {
  const c = { calls: 0, createBatch: async () => (c.calls++, { status, json }), getBatch: async () => ({ status: 200, json: {} }) };
  return c;
};

test("not live → nothing is sent; every item is recorded ready — pay by hand", async () => {
  const paypal = fakePaypal(201, {});
  const run = await runPayoutBatch("b1", [item({}), item({ payoutId: "p2", method: "store_credit", handle: null, creditCents: 1_543 })], { live: false, paypal, shopify: mockShopify });
  assert.equal(run.live, false);
  assert.equal(paypal.calls, 0);
  assert.deepEqual(run.results.map((r) => r.status), ["ready", "ready"]);
  assert.equal(run.results[0].message, "Ready — pay by hand: $12.34 via PayPal to jules@sample.com");
  assert.equal(run.results[1].message, "Ready — pay by hand: $15.43 store credit to jules@sample.com");
});

test("live → cash goes in one PayPal batch, store credit through Shopify, bad destinations stay by hand", async () => {
  const paypal = fakePaypal(201, { batch_header: { payout_batch_id: "PB1", batch_status: "PENDING" } });
  const credited: string[] = [];
  const shopify = { ...mockShopify, live: true, issueStoreCredit: async (i: { email: string; cents: number }) => (credited.push(`${i.email}:${i.cents}`), { ok: true, ref: "gid://shopify/StoreCreditAccount/3", message: "ok", mock: false }) };
  const run = await runPayoutBatch(
    "b2",
    [item({ payoutId: "cash" }), item({ payoutId: "nodest", handle: null }), item({ payoutId: "credit", method: "store_credit", handle: null, creditCents: 1_543 })],
    { live: true, paypal, shopify },
  );
  assert.equal(paypal.calls, 1);
  assert.equal(run.providerBatchId, "PB1");
  assert.equal(run.senderBatchId, "lbh-key-b2");
  const by = Object.fromEntries(run.results.map((r) => [r.payoutId, r]));
  assert.equal(by.cash.status, "sent");
  assert.equal(by.cash.providerRef, "PB1");
  assert.equal(by.nodest.status, "ready");
  assert.match(by.nodest.message, /No PayPal email on file/);
  assert.equal(by.credit.status, "sent");
  assert.deepEqual(credited, ["jules@sample.com:1543"]);
});

test("live → a PayPal failure marks cash items failed; a duplicate batch is never paid twice", async () => {
  const failed = await runPayoutBatch("b3", [item({})], { live: true, paypal: fakePaypal(422, { name: "INSUFFICIENT_FUNDS", message: "Sender does not have sufficient funds." }), shopify: mockShopify });
  assert.deepEqual(failed.results.map((r) => [r.status, r.message]), [["failed", "PayPal: Sender does not have sufficient funds."]]);
  const dup = await runPayoutBatch("b3", [item({})], { live: true, paypal: fakePaypal(400, { name: "USER_BUSINESS_ERROR", message: "User business error.", details: [{ issue: "DUPLICATE_SENDER_BATCH_ID" }] }), shopify: mockShopify });
  assert.equal(dup.results[0].status, "sent");
  assert.match(dup.results[0].message, /Already submitted/);
  // Store credit with Shopify not connected stays by hand even when live.
  const credit = await runPayoutBatch("b4", [item({ method: "store_credit", handle: null, creditCents: 500 })], { live: true, paypal: fakePaypal(201, {}), shopify: mockShopify });
  assert.equal(credit.results[0].status, "ready");
});

/* ------------------------------------------------------------ receipt OCR */

test("receipt reader: Claude vision request shape", () => {
  const req = receiptVisionRequest("QUJD", "image/jpeg");
  assert.equal(req.model, "claude-sonnet-4-6");
  assert.deepEqual(req.messages[0].content[0], { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "QUJD" } });
  assert.match(req.system, /lbh_items/);
  assert.equal(visionSupports("image/png"), true);
  assert.equal(visionSupports("image/heic"), false);
});

test("receipt reader: parses store, date, receipt number and LBH line items", () => {
  const fixture = {
    id: "msg_1",
    type: "message",
    role: "assistant",
    content: [
      {
        type: "text",
        text: '```json\n{"store":"ULTA BEAUTY","store_number":"0412","purchase_date":"12/04/2026","receipt_number":"0000-1111-2222","lbh_items":[{"description":"LBH CONTACT SPRTS","quantity":2,"price_cents":7600},{"description":"LBH E-MOCHI","quantity":1,"price_cents":3800}],"confidence":0.93}\n```',
      },
    ],
  };
  const o = parseReceiptVisionResponse(fixture);
  assert.equal(o.provider, "claude");
  assert.equal(o.store, "ULTA BEAUTY");
  assert.equal(o.isUlta, true);
  assert.equal(o.storeNumber, "0412");
  assert.equal(o.purchaseDate, "2026-12-04");
  assert.equal(o.receiptNumber, "0000-1111-2222");
  assert.equal(o.bottles, 3);
  assert.equal(o.totalCents, 11_400);
  assert.equal(o.confidence, 0.93);
});

test("receipt reader: no LBH item, junk output, and merging with what the shopper typed", () => {
  const none = parseReceiptVisionResponse({ content: [{ type: "text", text: '{"store":"ULTA BEAUTY","store_number":"7","purchase_date":"2026-12-04","receipt_number":"9","lbh_items":[],"confidence":0.9}' }] });
  assert.equal(none.bottles, 0);
  assert.equal(none.totalCents, null);
  assert.equal(mergeReceiptFields(none, { bottles: 1, totalCents: 3_800 }).ocrSawNoLbhItem, true);
  assert.deepEqual(parseReceiptVisionResponse({ content: [{ type: "text", text: "I can't read this." }] }), EMPTY_OCR);
  assert.deepEqual(parseReceiptVisionResponse({ content: [{ type: "text", text: "{not json}" }] }), EMPTY_OCR);
  assert.deepEqual(parseReceiptVisionResponse(null), EMPTY_OCR);

  const manual = { receiptNumber: "9", storeNumber: "8", purchaseDate: "2026-12-01", totalCents: 3_800, bottles: 1 };
  // No reader (mock / no key) → manual fields.
  assert.deepEqual(mergeReceiptFields({ ...EMPTY_OCR }, manual), { ...manual, ocrSawNoLbhItem: false });
  // Confident reader wins; shaky reader only fills gaps.
  const read = { ...EMPTY_OCR, provider: "claude" as const, receiptNumber: "OCR", bottles: 2, totalCents: 7_600, lbhItems: [{ description: "LBH", quantity: 2, priceCents: 7_600 }] };
  assert.equal(mergeReceiptFields({ ...read, confidence: 0.95 }, manual).receiptNumber, "OCR");
  assert.equal(mergeReceiptFields({ ...read, confidence: 0.95 }, manual).bottles, 2);
  assert.equal(mergeReceiptFields({ ...read, confidence: 0.4 }, manual).receiptNumber, "9");
  assert.equal(mergeReceiptFields({ ...read, confidence: 0.4 }, { ...manual, receiptNumber: null }).receiptNumber, "OCR");
});

/* --------------------------------------------------------------- #ad check */

test("#ad check: finds whole disclosure tags only", () => {
  assert.deepEqual(findDisclosure('"Found it at Ulta, aisle 7." #ad'), ["#ad"]);
  assert.deepEqual(findDisclosure("smells unreal #Sponsored #LBHpartner"), ["#sponsored", "#lbhpartner"]);
  assert.deepEqual(findDisclosure("new #adidas fit, great #advice #add"), []);
  assert.deepEqual(findDisclosure("#ad"), ["#ad"]);
  assert.deepEqual(findDisclosure("cute.#ad!"), ["#ad"]);
  assert.deepEqual(findDisclosure(null), []);
});

test("#ad check: TikTok oEmbed caption", () => {
  assert.equal(tiktokOembedUrl("https://www.tiktok.com/@jules.wears.it/video/123"), "https://www.tiktok.com/oembed?url=https%3A%2F%2Fwww.tiktok.com%2F%40jules.wears.it%2Fvideo%2F123");
  const now = new Date("2026-12-02T00:00:00Z");
  const found = parseTiktokOembed({ version: "1.0", type: "video", title: "Found it at Ulta, aisle 7. Smells like a locker room in the best way. #ad #fragrance", author_unique_id: "jules.wears.it", author_name: "Jules", html: "<blockquote></blockquote>" }, now);
  assert.deepEqual(found, { status: "found", caption: "Found it at Ulta, aisle 7. Smells like a locker room in the best way. #ad #fragrance", author: "jules.wears.it", tags: ["#ad"], source: "tiktok_oembed", checkedAt: "2026-12-02T00:00:00.000Z" });
  assert.equal(parseTiktokOembed({ title: "no disclosure here", author_name: "Jules" }, now).status, "missing");
  assert.equal(parseTiktokOembed({ code: 400, message: "Something went wrong" }, now).status, "manual");
});

test("#ad check: Instagram needs a token; caption comes out of the embed html", () => {
  assert.match(instagramOembedUrl("https://www.instagram.com/reel/abc/", "tok en"), /^https:\/\/graph\.facebook\.com\/v21\.0\/instagram_oembed\?url=https%3A%2F%2Fwww\.instagram\.com%2Freel%2Fabc%2F&omitscript=true&access_token=tok%20en$/);
  const c = parseInstagramOembed({ author_name: "jules.park", html: '<blockquote class="instagram-media"><p>Locker room, but luxury &amp; clean. #LBHpartner</p></blockquote>' });
  assert.equal(c.status, "found");
  assert.deepEqual(c.tags, ["#lbhpartner"]);
  assert.equal(parseInstagramOembed({}).status, "manual");
});

test("#ad flag for a post: found anywhere → yes; all missing → no; otherwise unknown", () => {
  const mk = (status: "found" | "missing" | "manual") => ({ status, caption: null, author: null, tags: [], source: "manual" as const, checkedAt: "" });
  assert.equal(adFlagFrom([mk("missing"), mk("found")]), true);
  assert.equal(adFlagFrom([mk("missing")]), false);
  assert.equal(adFlagFrom([mk("missing"), mk("manual")]), null);
  assert.equal(adFlagFrom([]), null);
});
