/**
 * David's QA decisions (Dec 8 2026), against a real (in-memory) Postgres:
 *   2. a paused creator's /r/<word> receipt is TAKEN but always held for David ("creator paused"),
 *      never auto-approved; the same receipt for an active creator still auto-approves;
 *   3. a paused creator can't make invite links (refused on the server, no Key spent);
 *   4. "Clear top-up" on the pot card: guarded on the amount shown, open quarters only, logged;
 *   5. gift cards never earn, driven through the Shopify WEBHOOK ROUTE (signed like Shopify signs):
 *      a gift-card-only order is not a sale, a gift card line in a mixed order earns nothing and is
 *      no bottle, GIFT-prefixed SKUs likewise, an order PAID WITH a gift card earns normally, and a
 *      refund of a gift card line takes nothing back.
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed. Nothing leaves
 * the machine: Shopify and email are the mocks (NODE_ENV=test), no payout is sent.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

type Schema = typeof import("../src/db/schema");
type Svc = typeof import("../src/lib/key/service");
type Sales = typeof import("../src/lib/key/sales-service");
type Payouts = typeof import("../src/lib/key/payout-service");
type Route = typeof import("../src/app/api/webhooks/shopify/key/route");

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

const SECRET = "qa_decisions_webhook_secret";
let db: any;
let s: Schema;
let svc: Svc;
let sales: Sales;
let payouts: Payouts;
let route: Route;
let eq: (a: unknown, b: unknown) => unknown;
const ids: Record<string, string> = {};

before(async () => {
  if (!pglite) return;
  const { drizzle } = require("drizzle-orm/pglite");
  eq = require("drizzle-orm").eq;
  s = require("../src/db/schema");
  const pg = new pglite.PGlite();
  db = drizzle(pg, { schema: s });
  const dir = path.join(__dirname, "..", "drizzle");
  for (const f of fs.readdirSync(dir).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort()) {
    for (const stmt of fs.readFileSync(path.join(dir, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt);
  }
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  svc = require("../src/lib/key/service");
  sales = require("../src/lib/key/sales-service");
  payouts = require("../src/lib/key/payout-service");
  route = require("../src/app/api/webhooks/shopify/key/route");

  const member = async (no: number, vanity: string, v: Record<string, unknown> = {}) => {
    const [m] = await db.insert(s.keyMembers).values({ clerkUserId: `t_${vanity}`, memberNo: no, vanity, status: "active", tiktokHandle: vanity, email: `${vanity}@example.com`, keysAvailable: 3, ...v }).returning();
    await db.insert(s.keyLinks).values({ memberId: m.id, slug: vanity, code: vanity.toUpperCase(), shopifyDiscountId: `mock-discount-${vanity.toUpperCase()}` });
    ids[vanity] = m.id;
    return m;
  };
  await member(1, "jules");
  await member(2, "remy", { status: "paused", pausedAt: new Date(), pauseReason: "no_sale_30d" });
});

/* ------------------------------------------------------------ 5. gift cards, via the webhook route */

async function webhook(topic: string, body: unknown): Promise<{ status: number; json: any }> {
  const raw = JSON.stringify(body);
  const hmac = createHmac("sha256", SECRET).update(raw, "utf8").digest("base64");
  const prev = { secret: process.env.SHOPIFY_WEBHOOK_SECRET, inngest: process.env.INNGEST_EVENT_KEY };
  process.env.SHOPIFY_WEBHOOK_SECRET = SECRET;
  delete process.env.INNGEST_EVENT_KEY; // processed inline, like the live route without Inngest
  try {
    const res = await route.POST(new Request("http://local.test/api/webhooks/shopify/key", { method: "POST", body: raw, headers: { "content-type": "application/json", "x-shopify-topic": topic, "x-shopify-hmac-sha256": hmac } }));
    return { status: res.status, json: await res.json() };
  } finally {
    if (prev.secret === undefined) delete process.env.SHOPIFY_WEBHOOK_SECRET;
    else process.env.SHOPIFY_WEBHOOK_SECRET = prev.secret;
    if (prev.inngest !== undefined) process.env.INNGEST_EVENT_KEY = prev.inngest;
  }
}
const order = (id: number, subtotal: string, lines: Array<Record<string, unknown>>, v: Record<string, unknown> = {}) => ({
  id,
  name: `#${id}`,
  created_at: new Date().toISOString(),
  subtotal_price: subtotal,
  note_attributes: [{ name: "lbh_key", value: "jules" }],
  line_items: lines,
  customer: { orders_count: 2 },
  ...v,
});
const ledger = async (externalId: string) => db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, externalId));
const rate = () => require("../src/lib/key/config").KEY_CONFIG.commissionRate as number;

test("webhook: a gift-card-only order is not a sale (no ledger row, no bottles, no commission)", { skip }, async () => {
  const r = await webhook("orders/paid", order(950001, "100.00", [{ id: 1, quantity: 1, price: "100.00", gift_card: true, title: "Gift Card" }]));
  assert.equal(r.status, 200);
  assert.equal(r.json.result.status, "ignored");
  assert.equal((await ledger("950001")).length, 0);
  // A GIFT-prefixed SKU (no gift_card flag) on its own is the same.
  const r2 = await webhook("orders/paid", order(950002, "50.00", [{ id: 1, quantity: 1, price: "50.00", sku: "GIFT-CARD-50" }]));
  assert.equal(r2.json.result.status, "ignored");
  assert.equal((await ledger("950002")).length, 0);
});

test("webhook: a gift card line in a mixed order earns nothing and is no bottle; the bottles earn as usual", { skip }, async () => {
  const r = await webhook(
    "orders/paid",
    order(950003, "113.00", [
      { id: 1, quantity: 1, price: "38.00", sku: "LBH-NV-50" },
      { id: 2, quantity: 1, price: "50.00", gift_card: true },
      { id: 3, quantity: 1, price: "25.00", sku: "GIFT-WRAP-LUX" },
    ]),
  );
  assert.equal(r.json.result.status, "recorded");
  const [row] = await ledger("950003");
  assert.equal(row.netCents, 3_800, "only the bottle earns");
  assert.equal(row.bottles, 1);
  assert.equal(row.commissionCents, Math.round(3_800 * rate()));
});

test("webhook: an order PAID WITH a gift card earns normally on its real products", { skip }, async () => {
  const r = await webhook("orders/paid", order(950004, "76.00", [{ id: 1, quantity: 2, price: "38.00", sku: "LBH-RM-50" }], { payment_gateway_names: ["gift_card"], total_price: "0.00" }));
  assert.equal(r.json.result.status, "recorded");
  const [row] = await ledger("950004");
  assert.equal(row.netCents, 7_600);
  assert.equal(row.bottles, 2);
  assert.equal(row.commissionCents, Math.round(7_600 * rate()));
});

test("webhook: refunding the gift card line of a mixed order takes nothing back; refunding the bottle does", { skip }, async () => {
  const gift = await webhook("refunds/create", { id: 1, order_id: 950003, refund_line_items: [{ quantity: 1, subtotal: "50.00", line_item: { quantity: 1, price: "50.00", gift_card: true } }] });
  assert.equal(gift.json.result.status, "nothing_to_reverse");
  const bottle = await webhook("refunds/create", { id: 2, order_id: 950003, refund_line_items: [{ quantity: 1, subtotal: "38.00", line_item: { quantity: 1, price: "38.00", sku: "LBH-NV-50" } }] });
  assert.equal(bottle.json.result.status, "reversed");
  const [adj] = await ledger("950003:refund:2");
  assert.equal(adj.netCents, -3_800);
  assert.equal(adj.bottles, -1);
});

test("webhook: a bad signature is still refused", { skip }, async () => {
  process.env.SHOPIFY_WEBHOOK_SECRET = SECRET;
  const res = await route.POST(new Request("http://local.test/x", { method: "POST", body: "{}", headers: { "x-shopify-topic": "orders/paid", "x-shopify-hmac-sha256": "bm9wZQ==" } }));
  delete process.env.SHOPIFY_WEBHOOK_SECRET;
  assert.equal(res.status, 401);
});

/* ------------------------------------------------------------ 2. paused creator's receipts */

const receipt = (memberRow: unknown, n: string) => ({
  member: memberRow as never,
  postNumber: null,
  imageUrl: "mock://receipt.png",
  receiptNumber: `R-${n}`,
  storeNumber: "123",
  purchaseDate: new Date().toISOString().slice(0, 10),
  totalCents: 3_800,
  bottles: 1,
  ocrSawNoLbhItem: false,
  ocrUnsure: false,
  miniPick: "Not Vanilla",
  shopperEmail: `shopper${n}@example.com`,
  shipTo: null,
  ocr: { provider: "claude", confidence: 0.99 },
});

test("a paused creator's receipt is taken but held for David (creator paused), never auto-approved", { skip }, async () => {
  const [active] = await db.select().from(s.keyMembers).where(eq(s.keyMembers.id, ids.jules));
  const [paused] = await db.select().from(s.keyMembers).where(eq(s.keyMembers.id, ids.remy));
  const ok = await sales.submitReceipt(receipt(active, "1001"));
  assert.equal(ok.status, "approved", "the same kind of receipt auto-approves for an active creator");
  const held = await sales.submitReceipt(receipt(paused, "1002"));
  assert.equal(held.status, "pending");
  assert.equal(held.sendMini, true, "the shopper's mini is not lost: it is sent once David approves");
  const [row] = await db.select().from(s.keyReceipts).where(eq(s.keyReceipts.receiptNumber, "R-1002"));
  assert.equal(row.status, "pending");
  assert.deepEqual(row.reviewReasons, ["creator_paused"]);
  assert.equal(row.autoApproved, false);
  assert.equal((await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.receiptId, row.id))).length, 0, "nothing credited until David approves");
  // The Back Room's Receipts tab lists it with the reason.
  const { REVIEW_REASON_LABEL, receiptPageOpen } = require("../src/lib/key/receipts");
  assert.match(REVIEW_REASON_LABEL.creator_paused, /^Creator paused/);
  assert.equal(receiptPageOpen("paused"), true);
  assert.equal(receiptPageOpen("active"), true);
  assert.equal(receiptPageOpen("removed"), false);
  assert.equal(receiptPageOpen("onboarding"), false);
  // David approves: credited like any receipt, and the creator is un-paused (the same as approving a sale held for the pause).
  assert.equal(await sales.approveReceipt(row.id, "david@example.com"), true);
  assert.equal((await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.receiptId, row.id))).length, 1);
  assert.equal((await db.select().from(s.keyMembers).where(eq(s.keyMembers.id, paused.id)))[0].status, "active");
  // Paused again for the tests below.
  await db.update(s.keyMembers).set({ status: "paused" }).where(eq(s.keyMembers.id, paused.id));
});

/* ------------------------------------------------------------ 3. paused creators make no invite links */

test("a paused creator can't make an invite link (refused on the server, no Key spent); un-paused they can", { skip }, async () => {
  const before = (await db.select().from(s.keyMembers).where(eq(s.keyMembers.id, ids.remy)))[0].keysAvailable;
  const res = await svc.createMemberInvite(ids.remy);
  assert.equal(res.ok, false);
  assert.equal((res as { code: string }).code, "paused");
  assert.equal((await db.select().from(s.keyMembers).where(eq(s.keyMembers.id, ids.remy)))[0].keysAvailable, before, "no Key spent");
  assert.equal((await db.select().from(s.keyInvites).where(eq(s.keyInvites.inviterId, ids.remy))).length, 0);
  const ok = await svc.createMemberInvite(ids.jules);
  assert.equal(ok.ok, true);
  await db.update(s.keyMembers).set({ status: "active" }).where(eq(s.keyMembers.id, ids.remy));
  assert.equal((await svc.createMemberInvite(ids.remy)).ok, true);
  await db.update(s.keyMembers).set({ status: "paused", keysAvailable: 0 }).where(eq(s.keyMembers.id, ids.remy));
  const none = await svc.createMemberInvite(ids.remy);
  assert.equal((none as { code: string }).code, "paused", "paused wins over 'no Keys' in the message");
});

/* ------------------------------------------------------------ 4. Clear top-up */

test("Clear top-up: only the amount shown, only an open quarter, logged; the pot drops to the slice of sales", { skip }, async () => {
  const { quarterOf } = require("../src/lib/key/bonus");
  const q = quarterOf(new Date());
  assert.equal((await payouts.setBonusAmount(q.label, 50_000, "david@example.com")).ok, true);
  const withTopup = await payouts.quarterPot(q);
  assert.equal(withTopup.topupCents, 50_000);
  assert.equal(withTopup.potCents, withTopup.salesCents + 50_000);
  // A stale page (a different amount) changes nothing.
  const stale = await payouts.clearBonusTopup(q.label, 40_000, "david@example.com");
  assert.equal(stale.ok, false);
  assert.equal((await payouts.quarterPot(q)).topupCents, 50_000);
  // The amount shown: cleared, and logged.
  const res = await payouts.clearBonusTopup(q.label, 50_000, "david@example.com");
  assert.equal(res.ok, true, res.message);
  const after = await payouts.quarterPot(q);
  assert.equal(after.topupCents, 0);
  assert.equal(after.potCents, after.salesCents);
  const [pool] = await db.select().from(s.keyBonusPools).where(eq(s.keyBonusPools.period, q.label));
  assert.equal(pool.amountCents, null);
  assert.equal(pool.setBy, "david@example.com");
  const logged = await db.select().from(s.events).where(eq(s.events.type, "key.pot.topup_cleared"));
  assert.equal(logged.length, 1);
  assert.deepEqual({ period: logged[0].payload.period, clearedCents: logged[0].payload.clearedCents, by: logged[0].payload.by }, { period: q.label, clearedCents: 50_000, by: "david@example.com" });
  // A second tap: nothing to clear, nothing logged.
  assert.equal((await payouts.clearBonusTopup(q.label, 50_000, "david@example.com")).ok, false);
  assert.equal((await db.select().from(s.events).where(eq(s.events.type, "key.pot.topup_cleared"))).length, 1);
  // An approved quarter is locked.
  await db.insert(s.keyBonusPools).values({ period: "2026-Q1", amountCents: 10_000, status: "approved" });
  const locked = await payouts.clearBonusTopup("2026-Q1", 10_000, "david@example.com");
  assert.equal(locked.ok, false);
  assert.match(locked.message, /already approved/);
  assert.equal((await db.select().from(s.keyBonusPools).where(eq(s.keyBonusPools.period, "2026-Q1")))[0].amountCents, 10_000);
});
