/**
 * End cap photo refunds against a real (in-memory) Postgres: adding, duplicate skipping, and above all
 * that NOBODY IS PAID TWICE: two presses at once, a stale confirm step, a timeout, a crash after the
 * send, a hand payment in between. Creator payouts are never touched.
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed. PayPal is a fake
 * that only records.
 */
import { before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

type Schema = typeof import("../src/db/schema");
type Service = typeof import("../src/lib/key/refund-service");
type Rules = typeof import("../src/lib/key/refunds");
type Adapter = typeof import("../src/lib/key/adapters/refund-payouts");
type Body = import("../src/lib/key/adapters/payouts").PaypalBatchBody;

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

let db: any;
let s: Schema;
let svc: Service;
let rules: Rules;
let adapters: Adapter;
let eq: any;
const BY = "owner@example.com";
const NOW = new Date("2026-12-30T15:00:00-08:00");
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);
const KEY = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** The real refund adapter over a fake PayPal that remembers every request. */
function fake(answer: { status: number; json: any } | Error = { status: 201, json: { batch_header: { payout_batch_id: "PB1", batch_status: "PENDING" } } }, report: any = {}) {
  const bodies: Body[] = [];
  const asked: string[] = [];
  const paypal = {
    async createBatch(b: Body) { bodies.push(b); await new Promise((r) => setTimeout(r, 5)); if (answer instanceof Error) throw answer; return answer; },
    async getBatch(id: string) { asked.push(id); return { status: 200, json: report }; },
  };
  return { bodies, asked, adapter: adapters.refundPayouts(true, paypal) };
}

const TWO = "Wren Sample,48.50,Wash,Store A,12/28/2026,12/29/2026,PayPal,wren@example.com,t-wren\nIvo Sample,20,Candle,Store B,12/28/2026,12/29/2026,Venmo,@ivo-s,t-ivo";
const WAITING = "\nOda Sample,31,Wash,Store C,12/28/2026,12/29/2026,,,t-oda";
let form = 0;
const add = async (text: string) => {
  const { good } = rules.parseRefundPaste(text, "2026-12-30");
  return svc.addRefunds(good, KEY(++form), BY);
};
/** What the confirm step posts back. */
const confirm = async () => rules.parseConfirmed(JSON.stringify((await svc.refundBoard()).ready.map((r) => ({ id: r.id, amountCents: r.amountCents, method: r.method, handle: r.handle }))));
const all = async () => db.select().from(s.keyRefunds);
const one = async (name: string) => (await all()).find((r: any) => r.name.startsWith(name));
const statuses = async () => Object.fromEntries((await all()).map((r: any) => [r.name.split(" ")[0], r.status]));
const reportOf = async (batchId: string, status: string, by: Record<string, string>) => ({ batch_header: { batch_status: status, sender_batch_header: { sender_batch_id: `lbh-refund-${batchId}` } }, items: await Promise.all(Object.entries(by).map(async ([n, t], i) => ({ payout_item_id: `I${i}`, transaction_status: t, payout_item: { sender_item_id: (await one(n)).id } }))) });

before(async () => {
  if (!pglite) return;
  const { drizzle } = require("drizzle-orm/pglite");
  ({ eq } = require("drizzle-orm"));
  s = require("../src/db/schema");
  const pg = new pglite.PGlite();
  db = drizzle(pg, { schema: s });
  const dir = path.join(__dirname, "..", "drizzle");
  const run = async (f: string) => { for (const stmt of fs.readFileSync(path.join(dir, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt); };
  for (const f of fs.readdirSync(dir).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort()) await run(f);
  await run("0027_key_refunds.sql"); // safe to run twice
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  svc = require("../src/lib/key/refund-service");
  rules = require("../src/lib/key/refunds");
  adapters = require("../src/lib/key/adapters/refund-payouts");
});

beforeEach(async () => {
  if (!pglite) return;
  await db.delete(s.keyRefunds);
  await db.delete(s.keyRefundBatches);
});

test("adding: the same thread is skipped (removed ones too), the same form twice adds once", { skip }, async () => {
  assert.deepEqual(await add(TWO + WAITING), { added: 3, skippedLines: [] });
  assert.deepEqual(await statuses(), { Wren: "ready", Ivo: "ready", Oda: "waiting" });
  await svc.removeRefund((await one("Ivo")).id);
  const p = await svc.previewRefunds(`${TWO}\nWren Sample,48.50\nNew Sample,5,,,,,,,t-new`, NOW);
  assert.deepEqual(p.rows.map((r) => r.note), ["already", "already_removed", "lookalike", null]);
  assert.deepEqual(await add(`${TWO}\nNew Sample,5,,,,,,,t-new`), { added: 1, skippedLines: [1, 2] });
  const { good } = rules.parseRefundPaste("No Thread,7", "2026-12-30");
  const twice = await Promise.all([svc.addRefunds(good, KEY(900), BY), svc.addRefunds(good, KEY(900), BY)]);
  assert.deepEqual(twice.map((r) => r.added).sort(), [0, 1]);
  assert.equal((await one("Wren")).amountCents, 4_850);
});

test("pay: one batch with everyone ready, the waiting one is skipped, creator tables stay empty", { skip }, async () => {
  await add(TWO + WAITING);
  const f = fake();
  const res = await svc.payRefunds(await confirm(), BY, { now: NOW, adapter: f.adapter });
  assert.equal(res.ok, true);
  assert.match(res.message, /^Sent to PayPal: 2 people · \$68\.50/);
  assert.equal(f.bodies.length, 1);
  assert.deepEqual(f.bodies[0].items.map((i) => [i.receiver, i.amount.value]).sort(), [["ivo-s", "20.00"], ["wren@example.com", "48.50"]]);
  assert.equal(f.bodies[0].sender_batch_header.sender_batch_id, `lbh-refund-${res.batchId}`);
  assert.deepEqual(await statuses(), { Wren: "sent", Ivo: "sent", Oda: "waiting" });
  const [b] = await db.select().from(s.keyRefundBatches);
  assert.deepEqual([b.status, b.totalCents, b.itemCount, b.providerBatchId, b.approvedBy], ["sent", 6_850, 2, "PB1", BY]);
  assert.equal((await db.select().from(s.keyPayoutBatches)).length + (await db.select().from(s.keyPayouts)).length, 0);
});

test("two clicks, two tabs, or the same form again: PayPal is called once", { skip }, async () => {
  await add(TWO);
  const f = fake();
  const list = await confirm();
  const res = await Promise.all([1, 2, 3, 4].map(() => svc.payRefunds(list, BY, { now: NOW, adapter: f.adapter })));
  assert.equal(res.filter((r) => r.ok).length, 1);
  assert.equal((await svc.payRefunds(list, BY, { now: later(5), adapter: f.adapter })).ok, false);
  assert.equal(f.bodies.length, 1);
  assert.equal((await db.select().from(s.keyRefundBatches)).length, 1);
});

test("two tabs with overlapping lists: the second one pays nobody at all", { skip }, async () => {
  await add(TWO);
  const list = (await confirm())!;
  const f = fake();
  await svc.payRefunds([list[0]], BY, { now: NOW, adapter: f.adapter });
  const res = await svc.payRefunds(list, BY, { now: NOW, adapter: f.adapter });
  assert.equal(res.ok, false);
  assert.match(res.message, /^Nothing was sent: the list changed/);
  assert.equal(f.bodies.length, 1);
  assert.deepEqual(Object.values(await statuses()).sort(), ["ready", "sent"]);
});

test("changed since the confirm step (amount, destination, removed, paid by hand): nothing is sent", { skip }, async () => {
  const changes: Array<[string, (id: string) => Promise<unknown>]> = [
    ["amount", (id) => svc.setRefundDetails(id, { amount: "49.50", method: "paypal", handle: "wren@example.com", photoApprovedOn: "2026-12-29" }, NOW)],
    ["destination", (id) => svc.setRefundDetails(id, { amount: "48.50", method: "paypal", handle: "other@example.com", photoApprovedOn: "2026-12-29" }, NOW)],
    ["photo", (id) => svc.setRefundDetails(id, { amount: "48.50", method: "paypal", handle: "wren@example.com", photoApprovedOn: null }, NOW)],
    ["removed", (id) => svc.removeRefund(id)],
    ["by hand", (id) => svc.markRefundPaidByHand(id, BY, NOW)],
  ];
  for (const [what, change] of changes) {
    await db.delete(s.keyRefunds);
    await add(TWO);
    const list = await confirm();
    await change((await one("Wren")).id);
    const f = fake();
    const res = await svc.payRefunds(list, BY, { now: NOW, adapter: f.adapter });
    assert.equal(res.ok, false, what);
    assert.equal(f.bodies.length, 0, what);
    assert.equal((await one("Ivo")).status, "ready", what);
    assert.equal((await db.select().from(s.keyRefundBatches)).length, 0, what);
  }
});

test("a timeout: check PayPal, locked everywhere, and only a person can settle it", { skip }, async () => {
  await add(TWO);
  const list = await confirm();
  const f = fake(new Error("This operation was aborted"));
  const res = await svc.payRefunds(list, BY, { now: NOW, adapter: f.adapter });
  assert.equal(res.ok, false);
  assert.match(res.message, /^Check PayPal/);
  assert.deepEqual(await statuses(), { Wren: "check", Ivo: "check" });
  const wren = (await one("Wren")).id;
  // Locked: not payable, not editable, not removable, not "paid by hand".
  assert.equal(await confirm(), null);
  for (const r of [await svc.payRefunds(list, BY, { now: NOW, adapter: f.adapter }), await svc.markRefundPaidByHand(wren, BY), await svc.removeRefund(wren), await svc.setRefundDetails(wren, { amount: "1", method: null, handle: null, photoApprovedOn: null }, NOW)]) assert.equal(r.ok, false);
  assert.equal(f.bodies.length, 1);
  // A wrong PayPal number is refused.
  const wrong = fake(undefined, await reportOf("someone-else", "SUCCESS", { Wren: "SUCCESS" }));
  assert.match((await svc.refreshRefundBatch(res.batchId!, "PBX", { adapter: wrong.adapter })).message, /different one/);
  assert.deepEqual(await statuses(), { Wren: "check", Ivo: "check" });
  // "Not in PayPal" needs the tick, and 10 minutes.
  assert.equal((await svc.releaseRefundBatch(res.batchId!, BY, false, later(11))).ok, false);
  assert.equal((await svc.releaseRefundBatch(res.batchId!, BY, true, later(9))).ok, false);
  assert.deepEqual(await statuses(), { Wren: "check", Ivo: "check" });
  // It was there after all: the right number settles everyone.
  const right = fake(undefined, await reportOf(res.batchId!, "SUCCESS", { Wren: "SUCCESS", Ivo: "UNCLAIMED" }));
  assert.equal((await svc.refreshRefundBatch(res.batchId!, " PB7 ", { adapter: right.adapter })).ok, true);
  assert.deepEqual(right.asked, ["PB7"]);
  assert.deepEqual(await statuses(), { Wren: "sent", Ivo: "unclaimed" });
  assert.equal((await svc.releaseRefundBatch(res.batchId!, BY, true, later(60))).ok, false); // too late to "put back"
  assert.equal((await svc.markRefundPaidByHand((await one("Ivo")).id, BY)).ok, false); // unclaimed can still be claimed
});

test("not in PayPal, ticked after 10 minutes: back in Ready once, and the next pay is a new batch", { skip }, async () => {
  await add(TWO);
  const res = await svc.payRefunds(await confirm(), BY, { now: NOW, adapter: fake(new Error("aborted")).adapter });
  const twice = await Promise.all([1, 2].map(() => svc.releaseRefundBatch(res.batchId!, BY, true, later(11))));
  assert.equal(twice.filter((r) => r.ok).length, 1);
  assert.deepEqual(await statuses(), { Wren: "ready", Ivo: "ready" });
  const f = fake();
  const again = await svc.payRefunds(await confirm(), BY, { now: later(12), adapter: f.adapter });
  assert.equal(again.ok, true);
  assert.notEqual(again.batchId, res.batchId);
  // The old batch can't touch them any more.
  assert.equal((await svc.refreshRefundBatch(res.batchId!, "PB9", { adapter: fake(undefined, await reportOf(res.batchId!, "SUCCESS", { Wren: "FAILED" })).adapter })).ok, false);
  assert.deepEqual(await statuses(), { Wren: "sent", Ivo: "sent" });
});

test("a crash after the send (answer never saved): shown as check PayPal, never Ready", { skip }, async () => {
  await add(TWO);
  const list = await confirm();
  const real = db.update;
  let called = 0;
  const adapter = { live: true, async send() { called++; db.update = () => { throw new Error("database gone"); }; return { outcome: "accepted" as const, providerBatchId: "PB1", providerStatus: "PENDING", message: "", skipped: [] }; }, async refresh() { return null; } };
  let res;
  try {
    res = await svc.payRefunds(list, BY, { now: NOW, adapter });
  } finally {
    db.update = real;
  }
  assert.match(res.message, /^Check PayPal/);
  assert.equal(called, 1);
  const board = await svc.refundBoard();
  assert.deepEqual([board.ready.length, board.inFlight.length], [0, 2]);
  assert.equal(svc.batchNeedsCheck(board.batches[0], later(1)), false);
  assert.equal(svc.batchNeedsCheck(board.batches[0], later(3)), true);
});

test("PayPal says no: failed with the reason, and a person puts them back", { skip }, async () => {
  await add(TWO);
  const res = await svc.payRefunds(await confirm(), BY, { now: NOW, adapter: fake({ status: 422, json: { name: "INSUFFICIENT_FUNDS", message: "Sender does not have sufficient funds." } }).adapter });
  assert.match(res.message, /^Nobody was paid\. PayPal said no: Sender does not have sufficient funds\./);
  assert.deepEqual(await statuses(), { Wren: "failed", Ivo: "failed" });
  await svc.markRefundPaidByHand((await one("Ivo")).id, BY, NOW);
  assert.equal((await svc.releaseRefundBatch(res.batchId!, BY, false, later(1))).ok, true);
  assert.deepEqual(await statuses(), { Wren: "ready", Ivo: "paid_by_hand" }); // the hand-paid one stays paid
});

test("not enough money, found out later (PayPal took the batch, then denied it): everyone failed, one retry, no double", { skip }, async () => {
  await add(TWO);
  const res = await svc.payRefunds(await confirm(), BY, { now: NOW, adapter: fake().adapter });
  assert.deepEqual(await statuses(), { Wren: "sent", Ivo: "sent" });
  const denied = fake(undefined, await reportOf(res.batchId!, "DENIED", {}));
  await svc.refreshRefundBatch(res.batchId!, null, { adapter: denied.adapter });
  assert.deepEqual(await statuses(), { Wren: "failed", Ivo: "failed" });
  assert.equal((await svc.releaseRefundBatch(res.batchId!, BY, false, later(5))).ok, true);
  const f = fake();
  assert.equal((await svc.payRefunds(await confirm(), BY, { now: later(6), adapter: f.adapter })).ok, true);
  assert.equal(f.bodies.length, 1);
  assert.equal((await svc.refreshRefundBatch(res.batchId!, null, { adapter: denied.adapter })).ok, false); // the old batch can't mark the new payment failed
  assert.deepEqual(await statuses(), { Wren: "sent", Ivo: "sent" });
});

test("refresh: failed and returned come back with a reason; a hand payment is never overwritten", { skip }, async () => {
  await add(TWO);
  const res = await svc.payRefunds(await confirm(), BY, { now: NOW, adapter: fake().adapter });
  const f = fake(undefined, await reportOf(res.batchId!, "SUCCESS", { Wren: "SUCCESS", Ivo: "RETURNED" }));
  await svc.refreshRefundBatch(res.batchId!, null, { adapter: f.adapter });
  assert.deepEqual(f.asked, ["PB1"]);
  assert.deepEqual(await statuses(), { Wren: "sent", Ivo: "returned" });
  assert.equal((await one("Ivo")).paidAt, null);
  assert.ok((await one("Wren")).paidAt);
  await svc.markRefundPaidByHand((await one("Ivo")).id, BY, NOW);
  await svc.refreshRefundBatch(res.batchId!, null, { adapter: f.adapter });
  assert.deepEqual(await statuses(), { Wren: "sent", Ivo: "paid_by_hand" });
});

test("paid by hand and undo; live payouts off sends nothing", { skip }, async () => {
  await add(TWO);
  const list = await confirm();
  const off = adapters.refundPayouts(false);
  assert.match((await svc.payRefunds(list, BY, { now: NOW, adapter: off })).message, /live payouts are off/);
  assert.deepEqual(await statuses(), { Wren: "ready", Ivo: "ready" });
  const id = (await one("Wren")).id;
  assert.equal((await svc.markRefundPaidByHand(id, BY, NOW)).ok, true);
  assert.equal((await svc.markRefundPaidByHand(id, BY, NOW)).ok, false);
  assert.deepEqual((await svc.refundBoard()).ready.map((r) => r.name), ["Ivo Sample"]);
  assert.equal((await svc.undoRefundPaidByHand(id)).ok, true);
  assert.equal((await svc.undoRefundPaidByHand(id)).ok, false);
  assert.deepEqual(await statuses(), { Wren: "ready", Ivo: "ready" });
});
