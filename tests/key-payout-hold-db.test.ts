/**
 * "Approve & pay all" holds back anyone with nothing usable on file (David, Dec 29 2026), against a
 * real (in-memory) Postgres: a member who never chose, or who picked PayPal/Venmo with no working
 * destination, is SKIPPED: none of their rows is claimed or marked paid, no store credit goes out,
 * and the same money is paid by the next batch once they choose. A member who chose store credit on
 * purpose is still paid in store credit. Skipped members get one reminder email (once per press,
 * once per 24 hours). The owner is alerted when a creator sets their own payout, not when the team
 * does. Nobody is paid twice. In live mode the PayPal request only ever holds valid destinations.
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed. Nothing
 * leaves the machine: the mailer, PayPal and Shopify are fakes that only record.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

type Schema = typeof import("../src/db/schema");
type Payouts = typeof import("../src/lib/key/payout-service");
type Hold = typeof import("../src/lib/key/payout-hold-service");
type Reminders = typeof import("../src/lib/key/payout-reminder-service");
type Choice = typeof import("../src/lib/key/payout-choice-service");
type Alerts = typeof import("../src/lib/key/owner-alerts-service");
type Adapters = typeof import("../src/lib/key/adapters/payouts");
type Msg = import("../src/lib/key/adapters/email").KeyEmailMessage;

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

let db: any;
let s: Schema;
let payouts: Payouts;
let hold: Hold;
let reminders: Reminders;
let choice: Choice;
let alerts: Alerts;
let adapters: Adapters;
let eq: any;
const ids: Record<string, string> = {};
const NOW = new Date("2026-12-29T15:00:00-08:00");
const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
const OLD = new Date(NOW.getTime() - 10 * 86_400_000); // well past the hold

function fakeMailer() {
  const sent: Msg[] = [];
  return { sent, live: true, async send(m: Msg) { sent.push(m); return { sent: true as const, ref: "m" }; } };
}

/** A payouts adapter that runs the REAL batch logic (runPayoutBatch) over a fake PayPal and a fake Shopify. */
function fakeAdapter(live: boolean) {
  const paypalBodies: Array<import("../src/lib/key/adapters/payouts").PaypalBatchBody> = [];
  const credits: Array<{ email: string; cents: number }> = [];
  const items: Array<import("../src/lib/key/adapters/payouts").PayoutItem[]> = [];
  const paypal = {
    async createBatch(body: any) { paypalBodies.push(body); return { status: 201, json: { batch_header: { payout_batch_id: `PP-${paypalBodies.length}`, batch_status: "PENDING" } } }; },
    async getBatch() { return { status: 200, json: {} }; },
  };
  const shopify = { live: true, async issueStoreCredit(i: { email: string; cents: number }) { credits.push({ email: i.email, cents: i.cents }); return { ok: true, ref: "sc", message: "ok", mock: false }; } } as any;
  return {
    paypalBodies,
    credits,
    items,
    adapter: {
      live,
      send: (batchId: string, list: any[]) => { items.push(list); return adapters.runPayoutBatch(batchId, list, { live, paypal: live ? paypal : null, shopify }); },
      async refresh() { return null; },
    },
  };
}

let n = 0;
const sale = async (vanity: string, commissionCents: number, v: Record<string, unknown> = {}) => {
  const [row] = await db.insert(s.keyAttributedOrders).values({ source: "shopify", externalId: `hold-${++n}`, memberId: ids[vanity], netCents: commissionCents * 5, bottles: 1, commissionCents, orderedAt: OLD, ...v }).returning();
  return row;
};
const read = async (vanity: string) => (await db.select().from(s.keyMembers).where(eq(s.keyMembers.id, ids[vanity])))[0];
const unpaid = async (vanity: string) => (await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.memberId, ids[vanity]))).filter((o: any) => !o.payoutId);
const payoutRows = async (vanity: string) => db.select().from(s.keyPayouts).where(eq(s.keyPayouts.memberId, ids[vanity]));
const reminderEvents = async (vanity: string) => (await db.select().from(s.events).where(eq(s.events.type, reminders.PAYOUT_REMINDER_EVENT))).filter((e: any) => e.payload?.memberId === ids[vanity]);
const tasks: Array<() => Promise<unknown>> = [];
const defer = (t: () => Promise<unknown>) => void tasks.push(t);
const flush = async () => { while (tasks.length) await tasks.shift()!(); };
const run = (mailer: ReturnType<typeof fakeMailer>, a: ReturnType<typeof fakeAdapter>, now: Date) => hold.approvePayAllAndRemind("owner@example.com", { now, adapter: a.adapter, mailer, replyTo: "owner@example.com", origin: "https://key.example.com", defer, log: () => {} });

before(async () => {
  if (!pglite) return;
  const { drizzle } = require("drizzle-orm/pglite");
  ({ eq } = require("drizzle-orm"));
  s = require("../src/db/schema");
  const pg = new pglite.PGlite();
  db = drizzle(pg, { schema: s });
  const dir = path.join(__dirname, "..", "drizzle");
  for (const f of fs.readdirSync(dir).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort()) {
    for (const stmt of fs.readFileSync(path.join(dir, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt);
  }
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  payouts = require("../src/lib/key/payout-service");
  hold = require("../src/lib/key/payout-hold-service");
  reminders = require("../src/lib/key/payout-reminder-service");
  choice = require("../src/lib/key/payout-choice-service");
  alerts = require("../src/lib/key/owner-alerts-service");
  adapters = require("../src/lib/key/adapters/payouts");

  const member = async (no: number, vanity: string, v: Record<string, unknown> = {}) => {
    const [m] = await db.insert(s.keyMembers).values({ clerkUserId: `t_${vanity}`, memberNo: no, vanity, status: "active", tiktokHandle: vanity, email: `${vanity}@example.com`, keysAvailable: 3, vip: true, ...v }).returning();
    ids[vanity] = m.id;
  };
  await member(1, "nova"); // never chose: the untouched store-credit default
  await member(2, "pax", { payoutMethod: "paypal", payoutHandle: "pax.pays@example.com" });
  await member(3, "vee", { payoutMethod: "venmo", payoutHandle: "@vee-films" });
  await member(4, "cree", { payoutMethod: "store_credit", verified: { payoutChosenAt: "2026-12-29T00:00:00.000Z" } }); // chose store credit on purpose
  await member(5, "bad", { payoutMethod: "paypal", payoutHandle: "not-an-email" }); // cash, nothing usable
  await member(6, "blank", { payoutMethod: "venmo", payoutHandle: null }); // cash, nothing on file
  await member(7, "mute", { email: null }); // never chose, and no email to remind

  await sale("nova", 25_000, { source: "instore_video", externalId: "hold-video-nova", netCents: 0, bottles: 0 }); // the $250 in-store bonus
  await sale("nova", 1_500); // a link sale's commission
  await db.insert(s.keyPayouts).values([
    { memberId: ids.nova, kind: "quarterly_bonus", period: "2026-Q3", method: "store_credit", cashCents: 4_000, creditCents: 5_000, status: "pending", payableOn: OLD },
    { memberId: ids.nova, kind: "invite_bonus", period: ids.pax, method: "store_credit", cashCents: 2_000, creditCents: 0, status: "pending", payableOn: OLD }, // a cash invite bonus
  ]);
  await sale("pax", 3_000);
  await sale("vee", 2_000);
  await sale("cree", 4_000);
  await sale("bad", 5_000);
  await sale("blank", 6_000);
  await sale("mute", 7_000);
});

test("pay-by-hand mode: a member with nothing usable on file is skipped, their money is not claimed, and they get one reminder", { skip }, async () => {
  const preview = await payouts.payoutPreview(NOW);
  const by = new Map(preview.map((r) => [r.handle, r]));
  assert.deepEqual(["@nova", "@pax", "@vee", "@cree", "@bad", "@blank", "@mute"].map((h) => by.get(h)?.hold ?? null), ["never_chose", null, null, null, "no_handle", "no_handle", "never_chose"]);
  assert.equal(by.get("@nova")!.cashCents, 32_500); // $250 video + $15 sale + $40 quarterly + $20 invite

  const mailer = fakeMailer();
  const a = fakeAdapter(false);
  const res = await run(mailer, a, NOW);
  assert.equal(res.ok, true);
  assert.equal(res.paidMembers, 3);
  assert.deepEqual(res.skipped.map((r) => r.handle).sort(), ["@bad", "@blank", "@mute", "@nova"]);
  assert.match(res.message, /^Batch approved: 3 members\. Live payouts are off, so every item is ready to pay by hand\. 4 skipped: no payout info on file, so their \$505\.00 stays waiting/);
  assert.match(res.message, /Reminders: 3 creators being reminded by email now · 1 creator with no email on file\.$/);
  // Only members with something usable reached the adapter.
  assert.deepEqual(a.items[0].map((i) => i.memberId).sort(), [ids.pax, ids.vee, ids.cree].sort());
  // The explicit store-credit member is still paid in store credit, with the +25%.
  const cree = a.items[0].find((i) => i.memberId === ids.cree)!;
  assert.deepEqual([cree.method, cree.cents, cree.creditCents], ["store_credit", 4_000, 5_000]);

  // Skipped: nothing claimed, no payout row made or moved, the bonus rows still pending and out of any batch.
  for (const v of ["nova", "bad", "blank", "mute"]) assert.equal((await unpaid(v)).length, v === "nova" ? 2 : 1, `${v}: sales rows left unclaimed`);
  const novaRows = await payoutRows("nova");
  assert.equal(novaRows.length, 2);
  assert.ok(novaRows.every((p: any) => p.status === "pending" && p.batchId === null));
  for (const v of ["bad", "blank", "mute"]) assert.equal((await payoutRows(v)).length, 0);
  // Paid members: claimed.
  for (const v of ["pax", "vee", "cree"]) assert.equal((await unpaid(v)).length, 0);
  const [batch] = await db.select().from(s.keyPayoutBatches).where(eq(s.keyPayoutBatches.id, res.batchId));
  assert.deepEqual([batch.itemCount, batch.totalCashCents, batch.totalCreditCents, batch.status], [3, 9_000, 5_000, "manual"]);

  // The reminder goes out after the batch is saved, once each, to those with an email.
  assert.equal(mailer.sent.length, 0);
  await flush();
  assert.deepEqual(mailer.sent.map((m) => m.to).sort(), ["bad@example.com", "blank@example.com", "nova@example.com"]);
  const m = mailer.sent.find((x) => x.to === "nova@example.com")!;
  assert.equal(m.subject, "One thing before we can pay you");
  assert.equal(m.replyTo, "owner@example.com");
  assert.ok(m.text.includes("You have $325 waiting."));
  assert.ok(m.text.includes("you haven't told us how you want to be paid"));
  assert.ok(m.text.includes("- PayPal: $325 (cash, to your PayPal email)\n  https://key.example.com/key/payout?m=paypal"));
  assert.ok(m.text.includes("- Venmo: $325"));
  assert.ok(m.text.includes("- Laurel Bath House store credit: $406.25 (+25% more than cash)\n  https://key.example.com/key/payout?m=store_credit"));
  assert.ok(m.text.includes("Or just reply to this email with your PayPal email or Venmo @handle"));
  for (const k of ["paypal", "venmo", "store_credit"]) assert.ok(m.html.includes(`href="https://key.example.com/key/payout?m=${k}"`));
  assert.ok(mailer.sent.find((x) => x.to === "bad@example.com")!.text.includes("the PayPal details we have for you won't work"));
  const ev = await reminderEvents("nova");
  assert.equal(ev.length, 1);
  assert.deepEqual([ev[0].payload.sent, ev[0].payload.waitingCents, ev[0].payload.batchId], [true, 32_500, res.batchId]);
  assert.equal((await reminderEvents("mute")).length, 0); // no email: nothing was tried in the deferred run
});

test("pressing again: nobody is paid twice, and nobody is reminded twice inside 24 hours; after 24 hours they are reminded once more", { skip }, async () => {
  const mailer = fakeMailer();
  const a = fakeAdapter(false);
  const again = await run(mailer, a, at(1));
  assert.equal(again.ok, false);
  assert.equal(again.paidMembers, 0);
  assert.equal(a.items.length, 0, "nothing reached the adapter");
  assert.match(again.message, /^Nobody was paid\. 4 skipped/);
  assert.match(again.message, /3 creators already reminded in the last 24 hours · 1 creator with no email on file\.$/);
  await flush();
  assert.equal(mailer.sent.length, 0);
  assert.equal((await db.select().from(s.keyPayoutBatches)).length, 1, "no empty batch was created");
  // Even a direct call inside the window sends nothing (the guard is in the send itself, not only in the button).
  const direct = await reminders.sendPayoutReminder({ memberId: ids.nova, email: "nova@example.com", waitingCents: 32_500, why: "never_chose", method: "store_credit" }, null, at(23), { mailer, replyTo: null, origin: "https://key.example.com", log: () => {} });
  assert.deepEqual(direct, { sent: false, reason: "Already reminded in the last 24 hours." });
  assert.equal(mailer.sent.length, 0);
  // The Payouts page reads the last reminder per member.
  assert.equal((await reminders.lastPayoutReminders([ids.nova, ids.mute])).get(ids.nova)?.getTime(), NOW.getTime());

  const later = await run(mailer, fakeAdapter(false), at(25));
  assert.match(later.message, /3 creators being reminded by email now/);
  await flush();
  assert.equal(mailer.sent.length, 3);
  assert.equal((await reminderEvents("nova")).filter((e: any) => e.payload.sent).length, 2);
});

test("the owner is alerted when a creator sets their own payout, with a masked destination and what is waiting; not when the team sets it", { skip }, async () => {
  const mails: Array<{ to: string[]; subject: string; body: string }> = [];
  const alert = (id: string) => alerts.alertPayoutSet(id, { gate: () => ({ ok: true, to: ["owner@example.com"] }) as any, send: async (m) => void mails.push(m), now: at(26), origin: "https://key.example.com", log: () => {} });
  // The Back Room form: saved, no alert path at all.
  const team = await choice.setMemberPayoutByTeam(ids.blank, "venmo", "@blank-pays", at(26));
  assert.equal(team.ok, true);
  await flush();
  assert.equal(mails.length, 0);

  // The creator, on /key/payout or My Card.
  const r1 = await choice.savePayoutChoiceByCreator(await read("nova"), { method: "paypal", handle: "nova.private@example.com" }, { now: at(26), defer, alert });
  assert.equal(r1.alerted, true);
  assert.equal(mails.length, 0, "the alert waits until after the save");
  assert.equal((await read("nova")).payoutMethod, "paypal");
  await flush();
  assert.equal(mails.length, 1);
  assert.deepEqual(mails[0].to, ["owner@example.com"]);
  assert.equal(mails[0].subject, "The Key: @nova set their payout: PayPal");
  assert.ok(mails[0].body.includes("Method: PayPal"));
  assert.ok(mails[0].body.includes("To: nova.private@…"));
  assert.ok(!mails[0].body.includes("nova.private@example.com"), "the full PayPal email is never in the alert");
  assert.ok(mails[0].body.includes("Waiting for them now: $325.00"));
  assert.ok(mails[0].body.includes("Ready to pay: https://key.example.com/key-admin/payouts"));
  // Saving the very same thing again: no second alert. Changing it: one more.
  assert.equal((await choice.savePayoutChoiceByCreator(await read("nova"), { method: "paypal", handle: "nova.private@example.com" }, { now: at(26), defer, alert })).alerted, false);
  assert.equal((await choice.savePayoutChoiceByCreator(await read("bad"), { method: "store_credit", handle: null }, { now: at(26), defer, alert })).alerted, true);
  await flush();
  assert.equal(mails.length, 2);
  assert.equal(mails[1].subject, "The Key: @bad set their payout: Store credit");
  // An alert that blows up never fails the save.
  const boom = await choice.savePayoutChoiceByCreator(await read("mute"), { method: "venmo", handle: "@mute-pays" }, { now: at(26), defer, alert: async () => { throw new Error("gmail is down"); } });
  assert.equal(boom.alerted, true);
  await flush();
  assert.equal((await read("mute")).payoutHandle, "@mute-pays");
});

test("live mode: once they choose, the held money rolls into the next batch; the PayPal request holds only valid destinations; nobody is double-paid", { skip }, async () => {
  // One member is still held, to prove live mode skips too.
  await db.insert(s.keyMembers).values({ clerkUserId: "t_late", memberNo: 8, vanity: "late", status: "active", tiktokHandle: "late", email: "late@example.com", payoutMethod: "paypal", payoutHandle: "" }).returning().then(([m]: any[]) => (ids.late = m.id));
  await sale("late", 9_000);
  const mailer = fakeMailer();
  const a = fakeAdapter(true);
  const res = await run(mailer, a, at(27));
  assert.equal(res.ok, true);
  assert.equal(res.paidMembers, 4); // nova (PayPal), blank + mute (Venmo), bad (store credit, chosen)
  assert.deepEqual(res.skipped.map((r) => r.handle), ["@late"]);
  assert.match(res.message, /^Batch approved: 4 members paid \(\d+ sent\)\. 1 skipped: no payout info on file, so their \$90\.00 stays waiting/);

  // PayPal got one batch: every receiver is a valid destination, and no held member is in it.
  assert.equal(a.paypalBodies.length, 1);
  const body = a.paypalBodies[0];
  assert.deepEqual(body.items.map((i) => i.receiver).sort(), ["blank-pays", "mute-pays", "nova.private@example.com", "nova.private@example.com", "nova.private@example.com"].sort());
  for (const i of a.items[0].filter((x) => x.method !== "store_credit")) assert.equal(adapters.recipientFor(i.method, i.handle).ok, true);
  assert.ok(!a.items[0].some((i) => i.memberId === ids.late));
  // nova's held money all went out now, exactly once: $250 + $15 earnings, $40 quarterly, $20 invite.
  const nova = body.items.filter((i) => i.receiver === "nova.private@example.com").map((i) => Number(i.amount.value)).sort((x, y) => x - y);
  assert.deepEqual(nova, [20, 40, 265]);
  assert.equal((await unpaid("nova")).length, 0);
  assert.ok((await payoutRows("nova")).every((p: any) => p.status === "sent" && p.batchId === res.batchId && p.method === "paypal"));
  // Store credit only for the member who chose it.
  assert.deepEqual(a.credits, [{ email: "bad@example.com", cents: 6_250 }]);
  // The held member is untouched.
  assert.equal((await unpaid("late")).length, 1);
  assert.equal((await payoutRows("late")).length, 0);

  // Press again: nothing to pay twice.
  const b = fakeAdapter(true);
  const twice = await run(fakeMailer(), b, at(27.5));
  assert.equal(twice.paidMembers, 0);
  assert.equal(b.paypalBodies.length, 0);
  assert.equal(b.credits.length, 0);
  await flush();
  // Every ledger row belongs to at most one payout, and every payout to at most one batch.
  const paid = (await db.select().from(s.keyAttributedOrders)).filter((o: any) => o.payoutId);
  assert.equal(new Set(paid.map((o: any) => o.id)).size, paid.length);
  const total = (await db.select().from(s.keyPayouts)).filter((p: any) => p.status === "sent" || p.status === "ready").reduce((sum: number, p: any) => sum + p.cashCents, 0);
  assert.equal(total, 3_000 + 2_000 + 4_000 + 32_500 + 5_000 + 6_000 + 7_000, "paid in total exactly what was earned by everyone who is payable");
});

test("an older store-credit invite bonus still goes out for a held member, and none of their cash does", { skip }, async () => {
  await db.insert(s.keyMembers).values({ clerkUserId: "t_olde", memberNo: 9, vanity: "olde", status: "active", tiktokHandle: "olde", email: "olde@example.com" }).returning().then(([m]: any[]) => (ids.olde = m.id));
  await sale("olde", 8_000);
  const [legacy] = await db.insert(s.keyPayouts).values({ memberId: ids.olde, kind: "invite_bonus", period: ids.pax, method: "store_credit", cashCents: 0, creditCents: 2_500, status: "pending", payableOn: OLD }).returning();
  const a = fakeAdapter(true);
  const res = await run(fakeMailer(), a, at(28));
  await flush();
  assert.ok(res.skipped.some((r) => r.handle === "@olde" && r.waitingCents === 8_000));
  assert.equal(a.paypalBodies.length, 0, "no cash moved");
  assert.deepEqual(a.credits, [{ email: "olde@example.com", cents: 2_500 }]);
  assert.deepEqual(a.items[0].map((i) => [i.payoutId, i.cents, i.creditCents]), [[legacy.id, 0, 2_500]]);
  assert.equal((await unpaid("olde")).length, 1, "their earnings stay unclaimed");
});
