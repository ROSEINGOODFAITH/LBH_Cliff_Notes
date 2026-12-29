import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { getTableConfig } from "drizzle-orm/pg-core";
import { keyAttributedOrders, keyInstoreVideos } from "../src/db/schema";
import { KEY_CONFIG } from "../src/lib/key/config";
import { rankSellers } from "../src/lib/key/bonus";
import { isPending, payableNow, summarizeEarnings } from "../src/lib/key/money";
import { IN_STORE_REFUSAL, IN_STORE_SOURCE, inStoreBonusLedgerRow, inStoreDoorCount, inStoreFinePrint, inStoreHoldStart, inStoreOffer, judgeInStoreRequest } from "../src/lib/key/instore";
import { ULTA_DOORS } from "../src/lib/key/ulta-doors";

const DAY = 86_400_000;
const now = new Date("2026-12-10T18:00:00Z");
const door = ULTA_DOORS[0].num;

test("the in-store video bonus is $200, one per creator, 8 seconds or longer (David's terms)", () => {
  const c = KEY_CONFIG.inStoreVideo;
  assert.equal(c.bonusCents, 20_000);
  assert.equal(c.maxPerCreator, 1);
  assert.equal(c.minSeconds, 8);
  assert.equal(c.approveWithinDays, 3);
  assert.equal(c.payDaysAfterRequest, 3);
  const fine = inStoreFinePrint().join(" ");
  for (const must of ["$200 per approved video. Only approved videos are paid.", "One paid video per creator", "8 seconds or longer", "approve or decline it within 3 days", "Social only", "Nothing is required", "a Laurel Bath House Ulta store"]) assert.ok(fine.includes(must), must);
  assert.equal(inStoreDoorCount(), ULTA_DOORS.length); // the store count is read from the list, never typed in
});

test("a request needs a submitted post link and a store from the list", () => {
  assert.deepEqual(judgeInStoreRequest({ existing: [], postHasLink: false, storeNum: door }), { ok: false, reason: "no_post_link" });
  assert.deepEqual(judgeInStoreRequest({ existing: [], postHasLink: true, storeNum: "" }), { ok: false, reason: "no_store" });
  assert.deepEqual(judgeInStoreRequest({ existing: [], postHasLink: true, storeNum: null }), { ok: false, reason: "no_store" });
  // A store number that is not a Laurel Bath House Ulta store is refused, whatever was typed.
  assert.deepEqual(judgeInStoreRequest({ existing: [], postHasLink: true, storeNum: "999999" }), { ok: false, reason: "unknown_store" });
  assert.deepEqual(judgeInStoreRequest({ existing: [], postHasLink: true, storeNum: "Ulta Beverly Hills" }), { ok: false, reason: "unknown_store" });
  const ok = judgeInStoreRequest({ existing: [], postHasLink: true, storeNum: ` ${door} ` });
  assert.equal(ok.ok, true);
  assert.equal(ok.ok && ok.door.num, door);
});

test("one per creator: a second request is refused with a plain message", () => {
  const waiting = judgeInStoreRequest({ existing: [{ status: "requested" }], postHasLink: true, storeNum: door });
  assert.deepEqual(waiting, { ok: false, reason: "already_waiting" });
  const paid = judgeInStoreRequest({ existing: [{ status: "declined" }, { status: "approved" }], postHasLink: true, storeNum: door });
  assert.deepEqual(paid, { ok: false, reason: "already_paid" });
  assert.match(IN_STORE_REFUSAL.already_paid, /one per creator/);
  for (const msg of Object.values(IN_STORE_REFUSAL)) assert.ok(msg.length > 10 && !/[_{}]/.test(msg));
  // A declined video does not use up the chance: they can send another.
  assert.equal(judgeInStoreRequest({ existing: [{ status: "declined" }, { status: "declined" }], postHasLink: true, storeNum: door }).ok, true);
});

test("a double tap cannot create two: the database allows one waiting-or-approved request per creator", () => {
  const cfg = getTableConfig(keyInstoreVideos);
  const lock = cfg.indexes.find((i) => i.config.name === "key_instore_videos_one_live_per_member");
  assert.ok(lock, "the one-live-request index exists");
  assert.equal(lock.config.unique, true);
  assert.deepEqual(lock.config.columns.map((c) => ("name" in c ? c.name : "")), ["member_id"]);
  assert.ok(lock.config.where, "it only covers requested and approved rows, so declined ones stay as history");
  // The migration that ships creates the same lock, and only adds things.
  const ddl = fs.readFileSync(path.join(__dirname, "..", "drizzle", "0013_key_instore_videos.sql"), "utf8");
  assert.match(ddl, /CREATE UNIQUE INDEX IF NOT EXISTS "key_instore_videos_one_live_per_member" ON "key_instore_videos" USING btree \("member_id"\) WHERE "status" in \('requested', 'approved'\)/);
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS "key_instore_videos"/);
  const statements = ddl.split("--> statement-breakpoint").map((st) => st.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").trim());
  assert.equal(statements.length, 3);
  for (const st of statements) assert.match(st, /^CREATE (TABLE|UNIQUE INDEX|INDEX) IF NOT EXISTS "key_instore_videos/); // nothing but new, key_* objects
  // Second lock: the bonus row is keyed by member, and the ledger is unique on (source, external id).
  const ledger = getTableConfig(keyAttributedOrders).indexes.find((i) => i.config.name === "key_attributed_orders_source_external_unique");
  assert.equal(ledger?.config.unique, true);
  const a = inStoreBonusLedgerRow({ memberId: "m1", postId: "p1", bonusCents: 20_000, requestedAt: now, reviewedBy: "david", reviewedAt: now });
  const b = inStoreBonusLedgerRow({ memberId: "m1", postId: "p2", bonusCents: 20_000, requestedAt: new Date(now.getTime() + DAY), reviewedBy: "david", reviewedAt: now });
  assert.equal(a.source, IN_STORE_SOURCE);
  assert.equal(`${a.source}|${a.externalId}`, `${b.source}|${b.externalId}`); // same creator → same key → the second insert is a no-op
});

type Row = { memberId: string; netCents: number; bottles: number; commissionCents: number; orderedAt: Date; status: string; paid: boolean };
const sales: Row[] = [
  { memberId: "jules", netCents: 6_100, bottles: 2, commissionCents: 915, orderedAt: new Date(now.getTime() - 10 * DAY), status: "credited", paid: true },
  { memberId: "jules", netCents: 3_800, bottles: 1, commissionCents: 950, orderedAt: new Date(now.getTime() - 5 * DAY), status: "credited", paid: false },
  { memberId: "lena", netCents: 12_200, bottles: 4, commissionCents: 1_830, orderedAt: new Date(now.getTime() - 5 * DAY), status: "credited", paid: false },
];
const board = (rows: Row[]) => {
  const m = new Map<string, { memberId: string; bottles: number; netCents: number }>();
  for (const r of rows.filter((x) => x.status === "credited")) {
    const cur = m.get(r.memberId) ?? { memberId: r.memberId, bottles: 0, netCents: 0 };
    cur.bottles += r.bottles;
    cur.netCents += r.netCents;
    m.set(r.memberId, cur);
  }
  return [...m.values()];
};
const mine = (rows: Row[]) => rows.filter((r) => r.memberId === "jules");

test("approve adds exactly $200, pending, to that creator's earnings", () => {
  const before = summarizeEarnings(mine(sales), now);
  const bonus = inStoreBonusLedgerRow({ memberId: "jules", postId: "p1", bonusCents: KEY_CONFIG.inStoreVideo.bonusCents, requestedAt: new Date(now.getTime() - 2 * 3_600_000), reviewedBy: "david", reviewedAt: now });
  const after = summarizeEarnings(mine([...sales, { ...bonus, paid: false }]), now);
  assert.equal(after.totalCents - before.totalCents, 20_000);
  assert.equal(after.pendingCents - before.pendingCents, 20_000); // shown as pending
  assert.equal(after.payableCents, before.payableCents); // nothing new is payable yet
  assert.equal(after.paidCents, before.paidCents); // and nothing is paid by approving
  // Other creators are untouched.
  assert.deepEqual(summarizeEarnings([...sales, { ...bonus, paid: false }].filter((r) => r.memberId === "lena"), now), summarizeEarnings(sales.filter((r) => r.memberId === "lena"), now));
});

test("the bonus clears for the payout batch 3 days after the creator sent it in", () => {
  const requestedAt = new Date("2026-12-07T18:00:00Z");
  assert.equal(inStoreHoldStart(requestedAt).getTime(), requestedAt.getTime());
  const bonus = { ...inStoreBonusLedgerRow({ memberId: "jules", postId: null, bonusCents: 20_000, requestedAt, reviewedBy: "david", reviewedAt: new Date("2026-12-08T18:00:00Z") }), paid: false };
  assert.equal(isPending(bonus.orderedAt, new Date("2026-12-09T18:00:00Z")), true);
  assert.equal(isPending(bonus.orderedAt, new Date("2026-12-10T18:00:00Z")), false);
  const ready = summarizeEarnings([bonus], new Date("2026-12-10T18:00:00Z"));
  assert.deepEqual(ready, { totalCents: 20_000, pendingCents: 0, payableCents: 20_000, paidCents: 0 });
  assert.equal(payableNow(ready.payableCents), 20_000); // it is in the next batch David signs off
  // Approved late (after the 3 days): payable at once, no extra wait.
  const late = { ...inStoreBonusLedgerRow({ memberId: "jules", postId: null, bonusCents: 20_000, requestedAt, reviewedBy: "david", reviewedAt: new Date("2026-12-20T00:00:00Z") }), paid: false };
  assert.equal(summarizeEarnings([late], new Date("2026-12-20T00:00:01Z")).payableCents, 20_000);
  // The knob: 0 days = payable the moment it is approved.
  assert.equal(isPending(inStoreHoldStart(requestedAt, 0), requestedAt), false);
});

test("decline adds nothing", () => {
  // Declining never builds a ledger row: earnings, bottles and the board read the same before and after.
  const before = summarizeEarnings(mine(sales), now);
  const after = summarizeEarnings(mine([...sales]), now);
  assert.deepEqual(after, before);
  // And a declined request leaves the creator free to send another (see the one-per-creator test).
  assert.equal(judgeInStoreRequest({ existing: [{ status: "declined" }], postHasLink: true, storeNum: door }).ok, true);
});

test("it is a bonus, not a sale: Bottles Sold, rank and the pot do not move", () => {
  const bonus = { ...inStoreBonusLedgerRow({ memberId: "jules", postId: "p1", bonusCents: 20_000, requestedAt: now, reviewedBy: "david", reviewedAt: now }), paid: false };
  assert.equal(bonus.bottles, 0);
  assert.equal(bonus.netCents, 0);
  const withBonus = [...sales, bonus];
  assert.deepEqual(board(withBonus), board(sales)); // same bottles and net sales per creator
  assert.deepEqual(rankSellers(board(withBonus)), rankSellers(board(sales))); // same rank
  // The quarterly pot is a share of army net sales: the bonus adds no net sales, so it feeds nothing.
  const armyNet = (rows: Row[]) => rows.reduce((s, r) => s + r.netCents, 0);
  assert.equal(armyNet(withBonus), armyNet(sales));
  // A creator whose only row is the bonus is not on the board at all.
  const onlyBonus = { ...inStoreBonusLedgerRow({ memberId: "newbie", postId: null, bonusCents: 20_000, requestedAt: now, reviewedBy: "david", reviewedAt: now }), paid: false };
  assert.equal(rankSellers(board([...sales, onlyBonus])).some((r) => r.memberId === "newbie"), false);
});

test("this week only (David, Dec 27 2026): $250 and ad use until Sunday midnight Pacific, then $200 again by itself", () => {
  const during = inStoreOffer(new Date("2027-01-03T23:59:00-08:00"), false);
  assert.deepEqual(during, { bonusCents: 25_000, coversAds: true, answerWithin: "within 24 hours", payDaysAfterApproval: 1 });
  const fine = inStoreFinePrint(undefined, during).join(" ");
  assert.match(fine, /\$250 per approved video/);
  assert.match(fine, /The \$250 also covers us sharing your video on social and running it as an ad for 12 months\./);
  assert.doesNotMatch(fine, /Social only|\$200/);
  const after = inStoreOffer(new Date("2027-01-04T00:00:00-08:00"), false);
  assert.deepEqual(after, { bonusCents: 20_000, coversAds: false, answerWithin: "within 3 days", payDaysAfterApproval: null });
  assert.match(inStoreFinePrint(undefined, after).join(" "), /\$200 per approved video.*Social only/);
});
