/**
 * "I already paid this": money David sent himself is recorded as paid, moves nothing, and never joins a
 * later "Approve & pay all". Real (in-memory) Postgres; skipped without PGlite.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

let pglite: any = null;
try { pglite = require("@electric-sql/pglite"); } catch { pglite = null; }
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

let db: any, s: any, payouts: any, hand: any, eq: any;
const ids: Record<string, string> = {};
const videos: Record<string, string> = {};
const NOW = new Date("2026-12-31T12:15:00-08:00");
const LATER = new Date("2027-01-05T12:00:00-08:00");
const OLD = new Date(NOW.getTime() - 10 * 86_400_000);
const BY = "owner@example.com";
let n = 0;
const sale = (who: string, cents: number) => db.insert(s.keyAttributedOrders).values({ source: "shopify", externalId: `hand-${++n}`, memberId: ids[who], netCents: cents * 5, bottles: 1, commissionCents: cents, orderedAt: OLD });
const orders = (who: string) => db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.memberId, ids[who]));
const row = async (who: string, now = LATER) => (await payouts.payoutPreview(now)).find((r: any) => r.memberId === ids[who]);

before(async () => {
  if (!pglite) return;
  const { drizzle } = require("drizzle-orm/pglite");
  ({ eq } = require("drizzle-orm"));
  s = require("../src/db/schema");
  const pg = new pglite.PGlite();
  db = drizzle(pg, { schema: s });
  const dir = path.join(__dirname, "..", "drizzle");
  for (const f of fs.readdirSync(dir).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort())
    for (const stmt of fs.readFileSync(path.join(dir, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt);
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  payouts = require("../src/lib/key/payout-service");
  hand = require("../src/lib/key/payout-by-hand-service");
  const member = async (no: number, vanity: string, v: Record<string, unknown> = {}) => {
    const [m] = await db.insert(s.keyMembers).values({ clerkUserId: `h_${vanity}`, memberNo: no, vanity, status: "active", tiktokHandle: vanity, email: `${vanity}@example.com`, ...v }).returning();
    ids[vanity] = m.id;
  };
  const slots: Record<string, number> = {};
  const video = async (who: string, key: string, approved = NOW) => {
    const [v] = await db.insert(s.keyInstoreVideos).values({ memberId: ids[who], storeNum: "388", store: "Ulta", slot: (slots[who] = (slots[who] ?? 0) + 1), bonusCents: 25_000, status: "approved", reviewedAt: approved }).returning();
    videos[key] = v.id;
    await db.insert(s.keyAttributedOrders).values({ source: "instore_video", externalId: v.id, memberId: ids[who], netCents: 0, bottles: 0, commissionCents: 25_000, orderedAt: approved });
  };
  await member(1, "ken", { payoutMethod: "paypal", payoutHandle: "ken@example.com" });
  await member(2, "ire", { payoutMethod: "paypal", payoutHandle: "ire@example.com" });
  await member(3, "lem", { payoutMethod: "store_credit", verified: { payoutChosenAt: "2026-12-29T00:00:00.000Z" } });
  await member(4, "amb"); // never chose
  await video("ken", "ken1");
  await video("ire", "ire1");
  await video("ire", "ire2");
  await video("amb", "amb1");
  await sale("ken", 3_000);
  await sale("lem", 32_430);
});

test("a video can be marked paid during the hold, only that video, and only once", { skip }, async () => {
  assert.match((await hand.markVideoPaidByHand(videos.ken1, BY, NOW)).message, /^Marked as paid: @ken, \$250\.00/);
  assert.equal((await hand.markVideoPaidByHand(videos.ken1, BY, NOW)).ok, false);
  assert.equal((await row("ken")).cashCents, 3_000); // the sale still gets paid
  assert.equal((await hand.markVideoPaidByHand(videos.ire1, BY, NOW)).ok, true);
  assert.equal((await row("ire")).cashCents, 25_000); // her other video is still owed
});

test("two presses at once count it once", { skip }, async () => {
  const both = await Promise.all([hand.markVideoPaidByHand(videos.ire2, BY, NOW), hand.markVideoPaidByHand(videos.ire2, BY, NOW)]);
  assert.equal(both.filter((r: any) => r.ok).length, 1);
  const sent = (await db.select().from(s.keyPayouts).where(eq(s.keyPayouts.memberId, ids.ire))).reduce((t: number, p: any) => t + p.cashCents, 0);
  assert.equal(sent, 50_000);
  assert.equal(await row("ire"), undefined);
});

test("undo puts the video back in line, and it can be marked again", { skip }, async () => {
  const o = (await orders("ire")).find((x: any) => x.externalId === videos.ire2);
  assert.equal((await hand.undoPaidByHand(o.payoutId, BY, NOW)).ok, true);
  assert.equal((await hand.undoPaidByHand(o.payoutId, BY, NOW)).ok, false);
  assert.equal((await row("ire")).cashCents, 25_000);
  assert.equal((await hand.markVideoPaidByHand(videos.ire2, BY, NOW)).ok, true);
});

test("a creator with no payout info is refused, and nothing is claimed", { skip }, async () => {
  assert.equal((await hand.markVideoPaidByHand(videos.amb1, BY, NOW)).ok, false);
  assert.equal((await orders("amb"))[0].payoutId, null);
});

test("a whole creator: wrong amount changes nothing, right amount is recorded, others are untouched", { skip }, async () => {
  const lem = await row("lem");
  assert.equal(lem.creditCents, 40_538);
  assert.equal((await payouts.payMemberByHand(ids.lem, { cashCents: 1, creditCents: 1 }, BY, LATER)).ok, false);
  assert.equal((await orders("lem"))[0].payoutId, null);
  assert.match((await payouts.payMemberByHand(ids.lem, { cashCents: lem.cashCents, creditCents: lem.creditCents }, BY, LATER)).message, /^Marked as paid: @lem, \$405\.38 credit/);
  assert.equal(await row("lem"), undefined);
  assert.equal((await row("ken")).cashCents, 3_000);
});

test("Approve & pay all afterwards sends only what is still owed", { skip }, async () => {
  const sent: any[] = [];
  const adapter = { live: true, async send(id: string, items: any[]) { sent.push(...items); return { live: true, senderBatchId: id, providerBatchId: "PP", results: items.map((i) => ({ payoutId: i.payoutId, status: "sent", providerRef: null, message: "" })) }; }, async refresh() { return null; } };
  await payouts.approveAndPayAll(BY, LATER, { adapter });
  assert.deepEqual(sent.map((i) => [i.memberId, i.cents]), [[ids.ken, 3_000]]);
  // A payment PayPal sent can never be undone as "paid by hand".
  assert.equal((await hand.undoPaidByHand(sent[0].payoutId, BY, LATER)).ok, false);
});
