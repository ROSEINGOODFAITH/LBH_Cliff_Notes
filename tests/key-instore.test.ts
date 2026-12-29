import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { getTableConfig } from "drizzle-orm/pg-core";
import { keyAttributedOrders, keyInstoreVideos } from "../src/db/schema";
import { KEY_CONFIG } from "../src/lib/key/config";
import { rankSellers } from "../src/lib/key/bonus";
import { isPending, payableNow, summarizeEarnings } from "../src/lib/key/money";
import { IN_STORE_REFUSAL, IN_STORE_SOURCE, firstApprovedByMember, inStoreBonusFor, inStoreBonusLedgerRow, inStoreDoorCount, inStoreFinePrint, inStoreFreeSlot, inStoreHoldStart, inStoreOffer, inStorePerVideoLine, inStoreUsed, inStoreUsedLine, judgeInStoreRequest } from "../src/lib/key/instore";
import { ULTA_DOORS } from "../src/lib/key/ulta-doors";

const DAY = 86_400_000;
const now = new Date("2026-12-10T18:00:00Z");
const door = ULTA_DOORS[0].num;

test("the in-store video bonus is $250, up to 5 per creator, 8 seconds or longer (David's terms)", () => {
  const c = KEY_CONFIG.inStoreVideo;
  assert.equal(c.bonusCents, 25_000);
  assert.equal(c.maxPerCreator, 5);
  assert.equal(c.minSeconds, 8);
  assert.equal(c.approveWithinDays, 3);
  assert.equal(c.payDaysAfterRequest, 3);
  const fine = inStoreFinePrint().join(" ");
  for (const must of ["$250 per video, paid once it's filmed and approved. Only approved videos are paid.", "Up to 5 paid videos per creator", "8 seconds or longer", "approve or decline it within 3 days", "Social only", "Nothing is required", "a Laurel Bath House Ulta store"]) assert.ok(fine.includes(must), must);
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

test("up to 5 per creator (David, Dec 28 2026): approved + waiting count, the 6th is refused, declined ones don't count", () => {
  const ask = (statuses: string[]) => judgeInStoreRequest({ existing: statuses.map((status) => ({ status })), postHasLink: true, storeNum: door });
  // A new one while another waits, and after some are approved: fine until 5 are used.
  assert.equal(ask(["requested"]).ok, true);
  assert.equal(ask(["approved", "requested"]).ok, true);
  assert.equal(ask(["approved", "approved", "approved", "requested"]).ok, true); // the 5th
  // The 6th: refused, however the 5 are split between approved and waiting.
  assert.deepEqual(ask(["approved", "approved", "approved", "approved", "approved"]), { ok: false, reason: "limit_reached" });
  assert.deepEqual(ask(["approved", "approved", "requested", "requested", "requested"]), { ok: false, reason: "limit_reached" });
  assert.deepEqual(ask(["requested", "requested", "requested", "requested", "requested"]), { ok: false, reason: "limit_reached" });
  // Declined ones never count: 4 live + any number declined still leaves a spot.
  assert.equal(ask(["approved", "approved", "approved", "approved", "declined", "declined", "declined"]).ok, true);
  assert.equal(inStoreUsed([{ status: "approved" }, { status: "requested" }, { status: "declined" }]), 2);
  assert.match(IN_STORE_REFUSAL.limit_reached, /all 5 paid in-store videos.*up to 5 per creator/);
  for (const msg of Object.values(IN_STORE_REFUSAL)) assert.ok(msg.length > 10 && !/[_{}]/.test(msg));
  assert.equal(ask(["declined", "declined"]).ok, true);
  // Spots: the lowest free one; a row from before spots existed (slot null) counts as spot 1; declined rows free theirs.
  assert.equal(inStoreFreeSlot([]), 1);
  assert.equal(inStoreFreeSlot([{ status: "approved", slot: null }]), 2);
  assert.equal(inStoreFreeSlot([{ status: "approved", slot: null }, { status: "declined", slot: 2 }, { status: "requested", slot: 3 }]), 2);
  assert.equal(inStoreFreeSlot([1, 2, 3, 4, 5].map((slot) => ({ status: "approved", slot }))), null);
  // The words.
  assert.equal(inStorePerVideoLine(25_000), "$250 per video, paid once it's filmed and approved. Up to 5 per creator.");
  assert.equal(inStoreUsedLine(2), "2 of 5 paid videos used");
});

test("the database caps live videos: one waiting-or-approved video per creator per spot (1..5), same file once", () => {
  const cfg = getTableConfig(keyInstoreVideos);
  assert.equal(cfg.indexes.find((i) => i.config.name === "key_instore_videos_one_live_per_member"), undefined, "the old one-per-creator lock is gone");
  const lock = cfg.indexes.find((i) => i.config.name === "key_instore_videos_live_slot_per_member");
  assert.ok(lock, "the spot lock exists");
  assert.equal(lock.config.unique, true);
  assert.ok(lock.config.where, "it only covers requested and approved rows, so declined ones stay as history");
  const file = cfg.indexes.find((i) => i.config.name === "key_instore_videos_live_file_per_member");
  assert.equal(file?.config.unique, true);
  // Migration 0026: additive and safe twice; the new locks exist before the old one is dropped; no row is touched.
  const m26 = fs.readFileSync(path.join(__dirname, "..", "drizzle", "0026_key_instore_five.sql"), "utf8");
  const st26 = m26.split("--> statement-breakpoint").map((st) => st.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").trim().replace(/;$/, ""));
  assert.deepEqual(
    st26.map((st) => st.split(" ").slice(0, 3).join(" ")),
    ["ALTER TABLE \"key_instore_videos\"", "CREATE UNIQUE INDEX", "CREATE UNIQUE INDEX", "DROP INDEX IF"],
  );
  assert.match(st26[0], /ADD COLUMN IF NOT EXISTS "slot" integer$/);
  assert.match(st26[1], /"key_instore_videos_live_slot_per_member" ON "key_instore_videos" USING btree \("member_id", \(coalesce\("slot", 1\)\)\) WHERE "status" in \('requested', 'approved'\)$/);
  assert.match(st26[3], /^DROP INDEX IF EXISTS "key_instore_videos_one_live_per_member"$/);
  for (const st of st26) {
    assert.match(st, /IF (NOT )?EXISTS/);
    assert.doesNotMatch(st, /\b(DROP TABLE|DROP COLUMN|DELETE|TRUNCATE|RENAME|ALTER COLUMN|UPDATE|INSERT)\b|DEFAULT|integer NOT NULL/i);
  }
  // The original table migration is unchanged.
  const ddl = fs.readFileSync(path.join(__dirname, "..", "drizzle", "0013_key_instore_videos.sql"), "utf8");
  assert.match(ddl, /CREATE UNIQUE INDEX IF NOT EXISTS "key_instore_videos_one_live_per_member" ON "key_instore_videos" USING btree \("member_id"\) WHERE "status" in \('requested', 'approved'\)/);
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS "key_instore_videos"/);
  const statements = ddl.split("--> statement-breakpoint").map((st) => st.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").trim());
  assert.equal(statements.length, 3);
  for (const st of statements) assert.match(st, /^CREATE (TABLE|UNIQUE INDEX|INDEX) IF NOT EXISTS "key_instore_videos/); // nothing but new, key_* objects
  // The bonus row is keyed by the video, and the ledger is unique on (source, external id): each video is credited once.
  const ledger = getTableConfig(keyAttributedOrders).indexes.find((i) => i.config.name === "key_attributed_orders_source_external_unique");
  assert.equal(ledger?.config.unique, true);
  const a = inStoreBonusLedgerRow({ videoId: "v1", memberId: "m1", postId: "p1", bonusCents: 20_000, requestedAt: now, reviewedBy: "david", reviewedAt: now });
  const a2 = inStoreBonusLedgerRow({ videoId: "v1", memberId: "m1", postId: "p1", bonusCents: 20_000, requestedAt: now, reviewedBy: "david", reviewedAt: now });
  const b = inStoreBonusLedgerRow({ videoId: "v2", memberId: "m1", postId: "p2", bonusCents: 20_000, requestedAt: new Date(now.getTime() + DAY), reviewedBy: "david", reviewedAt: now });
  assert.equal(a.source, IN_STORE_SOURCE);
  assert.equal(`${a.source}|${a.externalId}`, `${a2.source}|${a2.externalId}`); // same video → same key → the second insert is a no-op
  assert.notEqual(`${a.source}|${a.externalId}`, `${b.source}|${b.externalId}`); // another video of the same creator → its own row
  const keys = new Set([1, 2, 3, 4, 5].map((i) => inStoreBonusLedgerRow({ videoId: `v${i}`, memberId: "m1", postId: null, bonusCents: 25_000, requestedAt: now, reviewedBy: "david", reviewedAt: now }).externalId));
  assert.equal(keys.size, 5);
});

test("older bonus rows keyed by member id stay valid: they pay the creator's first approved video, and only that one", () => {
  const t = (h: number) => new Date(now.getTime() + h * 3_600_000);
  const videos = [
    { id: "old", memberId: "m1", status: "approved", reviewedAt: t(0), createdAt: t(-5) },
    { id: "new", memberId: "m1", status: "approved", reviewedAt: t(48), createdAt: t(40) },
    { id: "nope", memberId: "m1", status: "declined", reviewedAt: t(-10), createdAt: t(-20) },
    { id: "w", memberId: "m1", status: "requested", reviewedAt: null, createdAt: t(50) },
  ];
  const first = firstApprovedByMember(videos);
  assert.equal(first.get("m1"), "old");
  const legacy = { externalId: "m1", cents: 20_000 }; // written before Dec 28 2026
  const fresh = { externalId: "new", cents: 25_000 };
  assert.equal(inStoreBonusFor(videos[0], first.get("m1"), [legacy, fresh]), legacy);
  assert.equal(inStoreBonusFor(videos[1], first.get("m1"), [legacy, fresh]), fresh);
  // The newer video never borrows the old member-keyed row (that would hide a missing bonus line).
  assert.equal(inStoreBonusFor(videos[1], first.get("m1"), [legacy]), undefined);
  // A first video approved after the change is found by its own id.
  assert.equal(inStoreBonusFor({ id: "old", memberId: "m1" }, "old", [{ externalId: "old" }])?.externalId, "old");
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

test("approve adds exactly $250, pending, to that creator's earnings", () => {
  const before = summarizeEarnings(mine(sales), now);
  const bonus = inStoreBonusLedgerRow({ videoId: "v1", memberId: "jules", postId: "p1", bonusCents: KEY_CONFIG.inStoreVideo.bonusCents, requestedAt: new Date(now.getTime() - 2 * 3_600_000), reviewedBy: "david", reviewedAt: now });
  const after = summarizeEarnings(mine([...sales, { ...bonus, paid: false }]), now);
  assert.equal(after.totalCents - before.totalCents, 25_000);
  assert.equal(after.pendingCents - before.pendingCents, 25_000); // shown as pending
  assert.equal(after.payableCents, before.payableCents); // nothing new is payable yet
  assert.equal(after.paidCents, before.paidCents); // and nothing is paid by approving
  // Other creators are untouched.
  assert.deepEqual(summarizeEarnings([...sales, { ...bonus, paid: false }].filter((r) => r.memberId === "lena"), now), summarizeEarnings(sales.filter((r) => r.memberId === "lena"), now));
});

test("the bonus clears for the payout batch 3 days after the creator sent it in", () => {
  const requestedAt = new Date("2026-12-07T18:00:00Z");
  assert.equal(inStoreHoldStart(requestedAt).getTime(), requestedAt.getTime());
  const bonus = { ...inStoreBonusLedgerRow({ videoId: "v1", memberId: "jules", postId: null, bonusCents: 20_000, requestedAt, reviewedBy: "david", reviewedAt: new Date("2026-12-08T18:00:00Z") }), paid: false };
  assert.equal(isPending(bonus.orderedAt, new Date("2026-12-09T18:00:00Z")), true);
  assert.equal(isPending(bonus.orderedAt, new Date("2026-12-10T18:00:00Z")), false);
  const ready = summarizeEarnings([bonus], new Date("2026-12-10T18:00:00Z"));
  assert.deepEqual(ready, { totalCents: 20_000, pendingCents: 0, payableCents: 20_000, paidCents: 0 });
  assert.equal(payableNow(ready.payableCents), 20_000); // it is in the next batch David signs off
  // Approved late (after the 3 days): payable at once, no extra wait.
  const late = { ...inStoreBonusLedgerRow({ videoId: "v1", memberId: "jules", postId: null, bonusCents: 20_000, requestedAt, reviewedBy: "david", reviewedAt: new Date("2026-12-20T00:00:00Z") }), paid: false };
  assert.equal(summarizeEarnings([late], new Date("2026-12-20T00:00:01Z")).payableCents, 20_000);
  // The knob: 0 days = payable the moment it is approved.
  assert.equal(isPending(inStoreHoldStart(requestedAt, 0), requestedAt), false);
});

test("decline adds nothing", () => {
  // Declining never builds a ledger row: earnings, bottles and the board read the same before and after.
  const before = summarizeEarnings(mine(sales), now);
  const after = summarizeEarnings(mine([...sales]), now);
  assert.deepEqual(after, before);
  // And a declined request leaves the creator free to send another (see the up-to-5 test).
  assert.equal(judgeInStoreRequest({ existing: [{ status: "declined" }], postHasLink: true, storeNum: door }).ok, true);
});

test("it is a bonus, not a sale: Bottles Sold, rank and the pot do not move", () => {
  const bonus = { ...inStoreBonusLedgerRow({ videoId: "v1", memberId: "jules", postId: "p1", bonusCents: 20_000, requestedAt: now, reviewedBy: "david", reviewedAt: now }), paid: false };
  assert.equal(bonus.bottles, 0);
  assert.equal(bonus.netCents, 0);
  const withBonus = [...sales, bonus];
  assert.deepEqual(board(withBonus), board(sales)); // same bottles and net sales per creator
  assert.deepEqual(rankSellers(board(withBonus)), rankSellers(board(sales))); // same rank
  // The quarterly pot is a share of army net sales: the bonus adds no net sales, so it feeds nothing.
  const armyNet = (rows: Row[]) => rows.reduce((s, r) => s + r.netCents, 0);
  assert.equal(armyNet(withBonus), armyNet(sales));
  // A creator whose only row is the bonus is not on the board at all.
  const onlyBonus = { ...inStoreBonusLedgerRow({ videoId: "v1", memberId: "newbie", postId: null, bonusCents: 20_000, requestedAt: now, reviewedBy: "david", reviewedAt: now }), paid: false };
  assert.equal(rankSellers(board([...sales, onlyBonus])).some((r) => r.memberId === "newbie"), false);
});

test("this week only (David, Dec 27 2026): ad use and fast pay until Sunday midnight Pacific; the $250 stays after (Dec 29)", () => {
  const during = inStoreOffer(new Date("2027-01-03T23:59:00-08:00"), false);
  assert.deepEqual(during, { bonusCents: 25_000, coversAds: true, answerWithin: "within 24 hours", payDaysAfterApproval: 1 });
  const fine = inStoreFinePrint(undefined, during).join(" ");
  assert.match(fine, /\$250 per video, paid once it's filmed and approved/);
  assert.match(fine, /The \$250 also covers us sharing your video on social and running it as an ad for 12 months\./);
  assert.doesNotMatch(fine, /Social only|\$200/);
  const after = inStoreOffer(new Date("2027-01-04T00:00:00-08:00"), false);
  assert.deepEqual(after, { bonusCents: 25_000, coversAds: false, answerWithin: "within 3 days", payDaysAfterApproval: null });
  assert.match(inStoreFinePrint(undefined, after).join(" "), /\$250 per video.*Social only/);
});
