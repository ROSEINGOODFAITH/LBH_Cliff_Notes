/**
 * The invite bonus against a real (in-memory) Postgres, end to end (David's decisions, Dec 8 2026):
 * a sale is marked new customer or repeat when it comes in, only the first sale to a NEW customer
 * finds a bonus (Ulta receipts never do), approving queues CASH with the inviter's payout, Home shows
 * it "on the way" until the batch pays it, and older store-credit bonuses stay store credit.
 *
 * Uses PGlite when it is installed (`npm install --no-save @electric-sql/pglite`); without it these
 * tests are skipped, never failed. Shopify is a stand-in here: nothing leaves the machine, nothing
 * is written to Shopify, no payout is sent (live payouts are off: every item is "pay by hand").
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

type Schema = typeof import("../src/db/schema");
type Svc = typeof import("../src/lib/key/service");
type Sales = typeof import("../src/lib/key/sales-service");
type Invite = typeof import("../src/lib/key/invite-bonus-service");
type Payouts = typeof import("../src/lib/key/payout-service");

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

/** When the bonuses are looked for: after every sale below has passed its 3-day check. */
const SYNC_AT = new Date("2026-12-20T20:00:00Z");
const day = (d: number) => new Date(Date.UTC(2026, 11, d, 20));

let db: any;
let s: Schema;
let svc: Svc;
let sales: Sales;
let invite: Invite;
let payouts: Payouts;
let eq: (a: unknown, b: unknown) => unknown;
const ids: Record<string, string> = {};
const saleIds: Record<string, string> = {};

/** A stand-in for the live Shopify adapter: answers the read-only "first order?" lookup from a table, and logs every question. */
const asked: string[] = [];
const firstOrders: Record<string, string> = { "9003": "gid://shopify/Order/9003", "9004": "gid://shopify/Order/1000" };
const liveShopify = {
  live: true,
  async orderCustomerHistory(orderId: string) {
    asked.push(orderId);
    const id = orderId.split("/").pop()!;
    return { ok: true, hasCustomer: true, numberOfOrders: null, firstOrderId: firstOrders[id] ?? null, message: "ok", mock: false };
  },
};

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
  // The services import { db } from "@/db" (Neon). Hand them this database instead, before they load.
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  svc = require("../src/lib/key/service");
  sales = require("../src/lib/key/sales-service");
  invite = require("../src/lib/key/invite-bonus-service");
  payouts = require("../src/lib/key/payout-service");

  const member = async (no: number, vanity: string, v: Record<string, unknown> = {}) => {
    const [m] = await db.insert(s.keyMembers).values({ clerkUserId: `t_${vanity}`, memberNo: no, vanity, status: "active", tiktokHandle: vanity, email: `${vanity}@example.com`, ...v }).returning();
    await db.insert(s.keyLinks).values({ memberId: m.id, slug: vanity, code: vanity.toUpperCase(), shopifyDiscountId: `mock-discount-${vanity.toUpperCase()}` });
    ids[vanity] = m.id;
    return m;
  };
  // Inviters: one paid by PayPal, one who takes store credit.
  await member(1, "jules", { payoutMethod: "paypal", payoutHandle: "jules@sample.com" });
  await member(2, "mae", { payoutMethod: "store_credit" });
  // Invited creators.
  await member(10, "remy", { invitedById: ids.jules }); // first sale to a repeat customer, then one to a new customer
  await member(11, "kit", { invitedById: ids.jules }); // Ulta receipts only
  await member(12, "lou", { invitedById: ids.mae }); // the webhook did not say; Shopify says it was the buyer's first order
  await member(13, "ash", { invitedById: ids.mae }); // the webhook did not say; Shopify says the buyer had ordered before
  await member(14, "pia", { invitedById: ids.jules }); // a new customer, but before the offer began (Dec 6)
  await member(15, "zed", { invitedById: ids.jules }); // no sale yet: comes in through the webhook below

  const sale = async (key: string, who: string, orderedAt: Date, v: Record<string, unknown> = {}) => {
    const [r] = await db
      .insert(s.keyAttributedOrders)
      .values({ source: "shopify", externalId: key, shopifyOrderId: key, memberId: ids[who], matchedBy: "link", status: "credited", netCents: 3_420, bottles: 1, commissionCents: 513, orderedAt, ...v })
      .returning();
    saleIds[key] = r.id;
  };
  await sale("9001", "remy", day(8), { newCustomer: false });
  await sale("9002", "remy", day(11), { newCustomer: true });
  await sale("9005", "remy", day(12), { newCustomer: true });
  await sale("r-1", "kit", day(9), { source: "ulta_receipt", shopifyOrderId: null, matchedBy: "receipt", newCustomer: null });
  await sale("9003", "lou", day(10), { newCustomer: null });
  await sale("9004", "ash", day(10), { newCustomer: null });
  await sale("9000", "pia", new Date("2026-12-01T20:00:00Z"), { newCustomer: true });
  await sale("9006", "pia", day(12), { newCustomer: true });
  // An invite bonus approved before Dec 8 2026, as flat store credit: it stays that way.
  await db.insert(s.keyPayouts).values({ memberId: ids.jules, kind: "invite_bonus", period: "an-earlier-invite", method: "store_credit", cashCents: 0, creditCents: 5_000, status: "pending", payableOn: new Date(Date.now() - 60_000) });
});

test("a sale coming in from Shopify keeps one yes/no: new customer or not (the webhook's count first, else Shopify, read only)", { skip }, async () => {
  const base = { created_at: day(14).toISOString(), subtotal_price: "38.00", line_items: [{ id: 1, quantity: 1, price: "38.00", sku: "LBH-NV-50" }], note_attributes: [{ name: "lbh_key", value: "zed" }] };
  const read = async (id: string) => (await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, id)))[0];
  // The payload says: 1 order (this one) = new; 3 = repeat. Shopify is not asked.
  await sales.attributeShopifyOrder({ id: 7001, name: "#7001", ...base, customer: { orders_count: 1 } });
  await sales.attributeShopifyOrder({ id: 7002, name: "#7002", ...base, customer: { orders_count: 3 } });
  assert.equal((await read("7001")).newCustomer, true);
  assert.equal((await read("7002")).newCustomer, false);
  // The payload does not say: Shopify is asked (here the mock, which knows nothing): "not known".
  const log = require("../src/lib/key/adapters").mockShopifyLog as Array<{ op: string; detail: string }>;
  log.length = 0;
  await sales.attributeShopifyOrder({ id: 7003, name: "#7003", ...base, customer: { email: "someone@example.com" } });
  assert.equal((await read("7003")).newCustomer, null);
  assert.deepEqual(log.filter((l) => l.op === "orderCustomerHistory").map((l) => l.detail), ["7003"]);
  // A creator nobody invited: no invite bonus can hang on it, so Shopify is not asked.
  await db.update(s.keyLinks).set({ slug: "jules" }).where(eq(s.keyLinks.memberId, ids.jules));
  log.length = 0;
  await sales.attributeShopifyOrder({ id: 7004, name: "#7004", ...base, note_attributes: [{ name: "lbh_key", value: "jules" }], customer: null });
  assert.equal((await read("7004")).newCustomer, null);
  assert.equal(log.filter((l) => l.op === "orderCustomerHistory").length, 0);
  // newCustomerOfOrder with a live Shopify: this order is the buyer's earliest one → new.
  assert.equal(await sales.newCustomerOfOrder({ id: 9003 } as never, true, liveShopify), true);
  assert.equal(await sales.newCustomerOfOrder({ id: 9004 } as never, true, liveShopify), false);
  assert.equal(await sales.newCustomerOfOrder({ id: 9003 } as never, false, liveShopify), null, "not asked");
  asked.length = 0;
  // Tidy up: these sales are not part of the bonus story below.
  for (const id of ["7001", "7002", "7003", "7004"]) await db.delete(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, id));
});

test("only the first sale to a NEW customer finds a bonus; receipts never; unknown buyers are looked up in the Back Room", { skip }, async () => {
  // The inviter opening Share Key: no Shopify lookups on their screen.
  const mine = await invite.syncInviteBonuses(SYNC_AT, ids.mae, liveShopify);
  assert.deepEqual(mine, { created: 0, voided: 0 }, "lou and ash are not known yet");
  assert.deepEqual(asked, []);
  // The Back Room queue: unknown Shopify buyers are asked about (read only), and the answer is kept on the sale.
  const all = await invite.syncInviteBonuses(SYNC_AT, undefined, liveShopify);
  assert.deepEqual(all, { created: 2, voided: 0 });
  assert.deepEqual([...asked].sort(), ["9003", "9004"], "only the unknown Shopify sales, never the receipt or the known ones");
  const kept = async (key: string) => (await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.id, saleIds[key])))[0].newCustomer;
  assert.equal(await kept("9003"), true);
  assert.equal(await kept("9004"), false);
  const rows = await db.select().from(s.keyInviteBonuses);
  const of = (who: string) => rows.find((r: { invitedId: string }) => r.invitedId === ids[who]);
  // Remy's first sale went to a repeat customer; her first sale to a new customer is the one.
  assert.equal(of("remy")?.saleId, saleIds["9002"]);
  assert.equal(of("remy")?.inviterId, ids.jules);
  assert.equal(of("remy")?.bonusCents, 5_000);
  assert.equal(of("lou")?.saleId, saleIds["9003"]);
  assert.equal(of("kit"), undefined, "Ulta receipts do not count");
  assert.equal(of("ash"), undefined, "a repeat customer does not count");
  assert.equal(of("pia"), undefined, "a new-customer sale before Dec 6: not retroactive");
  // Running it again changes nothing, and does not ask Shopify again for what it already knows.
  asked.length = 0;
  assert.deepEqual(await invite.syncInviteBonuses(SYNC_AT, undefined, liveShopify), { created: 0, voided: 0 });
  assert.deepEqual(asked, []);
});

test("approve → cash with the inviter's payout, on the way on Home, in the same batch as commission; old store credit stays store credit", { skip }, async () => {
  const rows = await db.select().from(s.keyInviteBonuses);
  const remy = rows.find((r: { invitedId: string }) => r.invitedId === ids.remy);
  const lou = rows.find((r: { invitedId: string }) => r.invitedId === ids.lou);
  const now = new Date(Date.now() - 1_000);
  const ok = await invite.reviewInviteBonus(remy.id, true, "team", null, now);
  assert.equal(ok.ok, true);
  assert.match(ok.message, /\$50 is added to the inviter's next payout/);
  assert.doesNotMatch(ok.message, /store credit/);
  // Pressing twice pays once.
  assert.match((await invite.reviewInviteBonus(remy.id, true, "team", null, now)).message, /Already approved/);
  await invite.reviewInviteBonus(lou.id, true, "team", null, now);

  const rowsOf = async (who: string) => db.select().from(s.keyPayouts).where(eq(s.keyPayouts.memberId, ids[who]));
  const julesCash = (await rowsOf("jules")).filter((p: { cashCents: number }) => p.cashCents > 0);
  assert.equal(julesCash.length, 1);
  assert.deepEqual([julesCash[0].kind, julesCash[0].method, julesCash[0].handle, julesCash[0].cashCents, julesCash[0].creditCents, julesCash[0].status], ["invite_bonus", "paypal", "jules@sample.com", 5_000, 0, "pending"]);
  const mae = (await rowsOf("mae"))[0];
  assert.deepEqual([mae.method, mae.cashCents, mae.creditCents], ["store_credit", 5_000, 6_250], "store-credit members get it the way they get commission: +25%");

  // Home: Earned counts it, and it is "on the way" until a batch pays it. The older store credit is its own line.
  const home = await svc.memberEarnings(ids.jules);
  assert.equal(home.inviteCashCents, 5_000);
  assert.equal(home.inviteOnTheWayCents, 5_000);
  assert.equal(home.inviteCreditCents, 5_000);
  assert.equal(home.totalCents, 10_000);

  // Payouts: in the batch exactly like a Quarterly Bonus, in the member's method.
  const preview = await payouts.payoutPreview();
  const j = preview.find((r) => r.memberId === ids.jules)!;
  assert.equal(j.bonusCents, 5_000);
  assert.equal(j.inviteCashCents, 5_000);
  assert.equal(j.cashCents, 5_000, "cash");
  assert.equal(j.inviteCreditCents, 5_000, "the older one is still flat store credit");
  assert.equal(j.creditCents, 5_000);
  assert.deepEqual(j.bonusItems.map((b) => [b.kind, b.cents]), [["invite_bonus", 5_000]]);
  const m = preview.find((r) => r.memberId === ids.mae)!;
  assert.deepEqual([m.cashCents, m.creditCents, m.inviteCreditCents], [5_000, 6_250, 0]);

  const res = await payouts.approveAndPayAll("team");
  assert.equal(res.ok, true);
  const items = await payouts.listBatchItems([res.batchId!]);
  const mineNow = items.filter((i: { p: { memberId: string } }) => i.p.memberId === ids.jules).map((i: { p: { kind: string; method: string; cashCents: number; creditCents: number; status: string } }) => [i.p.kind, i.p.method, i.p.cashCents, i.p.creditCents, i.p.status]);
  assert.deepEqual(
    mineNow.sort(),
    [
      ["invite_bonus", "paypal", 5_000, 0, "ready"],
      ["invite_bonus", "store_credit", 0, 5_000, "ready"],
    ].sort(),
    "live payouts are off: both are 'pay by hand', nothing moved",
  );
  // Still on the way until it is marked paid; then it is just earned.
  assert.equal((await svc.memberEarnings(ids.jules)).inviteOnTheWayCents, 5_000);
  await payouts.markPayoutPaid(julesCash[0].id, "team");
  const after = await svc.memberEarnings(ids.jules);
  assert.equal(after.inviteOnTheWayCents, 0);
  assert.equal(after.inviteCashCents, 5_000);
  // Nothing left to pay. (Since Dec 29 2026 a member who never chose how to be paid is held, not paid by default:
  // they stay listed as waiting on payout info, see tests/key-payout-hold-db.test.ts.)
  const left = await payouts.payoutPreview();
  assert.equal(left.filter((r) => !r.hold).length, 0);
  assert.ok(left.every((r) => r.hold === "never_chose"));
});
