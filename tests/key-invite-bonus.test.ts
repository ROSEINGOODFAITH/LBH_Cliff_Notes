import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { getTableConfig } from "drizzle-orm/pg-core";
import { keyInviteBonuses, keyPayouts } from "../src/db/schema";
import { KEY_CONFIG } from "../src/lib/key/config";
import { rankSellers } from "../src/lib/key/bonus";
import { storeCreditValue } from "../src/lib/key/money";
import {
  INVITE_BONUS_KIND,
  bottlesStillCounting,
  buyerFlags,
  buyerMatches,
  firstQualifyingSale,
  inviteBonusEndsLabel,
  inviteBonusLabel,
  inviteBonusLine,
  inviteBonusPayout,
  inviteBonusWindow,
  inviteOfferLive,
  saleStillCounts,
  selfDealingSignals,
  type InviteSaleRow,
} from "../src/lib/key/invite-bonus";

const DAY = 86_400_000;
const cfg = { enabled: true, bonusCents: 10_000, startsOn: "2026-12-06", endsOn: "2026-12-31", timeZone: "America/Los_Angeles" };
const at = (iso: string) => new Date(iso);
const sale = (id: string, iso: string, v: Partial<InviteSaleRow> = {}): InviteSaleRow => ({ id, source: "shopify", status: "credited", bottles: 1, orderedAt: at(iso), shopifyOrderId: `o-${id}`, ...v });
const refund = (of: InviteSaleRow, bottles: number): InviteSaleRow => ({ id: `${of.id}-r`, source: "adjustment", status: "credited", bottles: -bottles, orderedAt: of.orderedAt, shopifyOrderId: of.shopifyOrderId });

test("the offer: $50 store credit, on by default, ends Dec 31 2026 end of day Pacific (David's decision)", () => {
  const c = KEY_CONFIG.inviteBonus;
  assert.equal(c.enabled, true);
  assert.equal(c.bonusCents, 5_000);
  assert.equal(c.endsOn, "2026-12-31");
  assert.equal(KEY_CONFIG.timeZone, "America/Los_Angeles");
  assert.equal(inviteBonusLabel(), "$50");
  assert.equal(inviteBonusEndsLabel(), "Dec 31");
  assert.equal(inviteBonusLine(), "Limited time: when your invite sells their first bottle, you get $50 in store credit.");
});

test("the end date is the end of Dec 31 in Pacific time, to the second", () => {
  const w = inviteBonusWindow(cfg);
  // Midnight Pacific (PST, UTC-8) on Jan 1 is 08:00 UTC.
  assert.equal(w.end.toISOString(), "2027-01-01T08:00:00.000Z");
  assert.equal(w.start.toISOString(), "2026-12-06T08:00:00.000Z");
  assert.equal(inviteOfferLive(at("2027-01-01T07:59:59Z"), cfg), true); // 11:59:59 pm Pacific on Dec 31
  assert.equal(inviteOfferLive(at("2027-01-01T08:00:00Z"), cfg), false); // midnight Pacific: over
  assert.equal(inviteOfferLive(at("2027-01-01T00:30:00Z"), cfg), true); // already Jan 1 in UTC, still Dec 31 in Pacific
  assert.equal(inviteOfferLive(at("2026-12-06T07:59:59Z"), cfg), false); // the day before it starts
  // Daylight saving: an end date in summer ends at midnight PDT (UTC-7).
  assert.equal(inviteBonusWindow({ ...cfg, endsOn: "2027-06-30" }).end.toISOString(), "2027-07-01T07:00:00.000Z");
  // Switched off, or no amount: not live, whatever the date.
  assert.equal(inviteOfferLive(at("2026-12-15T00:00:00Z"), { ...cfg, enabled: false }), false);
  assert.equal(inviteOfferLive(at("2026-12-15T00:00:00Z"), { ...cfg, bonusCents: 0 }), false);
});

const now = at("2026-12-20T20:00:00Z");

test("the first Bottle Sold qualifies only when it counts: credited, past the 3-day check, not refunded", () => {
  const good = sale("a", "2026-12-10T20:00:00Z");
  assert.equal(firstQualifyingSale([good], now, cfg)?.id, "a");
  // Held or rejected sales count for nothing.
  assert.equal(firstQualifyingSale([sale("h", "2026-12-10T20:00:00Z", { status: "held" })], now, cfg), null);
  assert.equal(firstQualifyingSale([sale("x", "2026-12-10T20:00:00Z", { status: "rejected" })], now, cfg), null);
  // Still inside the 3-day check: not yet. Three days on, it qualifies.
  const fresh = sale("f", "2026-12-19T20:00:00Z");
  assert.equal(firstQualifyingSale([fresh], now, cfg), null);
  assert.equal(firstQualifyingSale([fresh], at("2026-12-22T20:00:00Z"), cfg)?.id, "f");
  // An approved Ulta receipt is a sale like any other.
  assert.equal(firstQualifyingSale([sale("u", "2026-12-10T20:00:00Z", { source: "ulta_receipt", shopifyOrderId: null })], now, cfg)?.id, "u");
  // A bonus row is not a sale.
  assert.equal(firstQualifyingSale([sale("v", "2026-12-10T20:00:00Z", { source: "instore_video", bottles: 0, shopifyOrderId: null })], now, cfg), null);
  assert.equal(firstQualifyingSale([], now, cfg), null);
});

test("a refunded first sale earns nothing; the next sale that counts becomes the first", () => {
  const first = sale("a", "2026-12-08T20:00:00Z", { bottles: 2 });
  const second = sale("b", "2026-12-12T20:00:00Z");
  assert.equal(bottlesStillCounting(first, [first, refund(first, 2)]), 0);
  assert.equal(firstQualifyingSale([first, refund(first, 2)], now, cfg), null);
  assert.equal(firstQualifyingSale([first, refund(first, 2), second], now, cfg)?.id, "b");
  // A partial refund still leaves a bottle sold.
  assert.equal(bottlesStillCounting(first, [first, refund(first, 1)]), 1);
  assert.equal(firstQualifyingSale([first, refund(first, 1), second], now, cfg)?.id, "a");
  // Checked again at approval: refunded in the meantime → no bonus.
  assert.equal(saleStillCounts("a", [first]), true);
  assert.equal(saleStillCounts("a", [first, refund(first, 2)]), false);
  assert.equal(saleStillCounts("a", [{ ...first, status: "rejected" }]), false);
  assert.equal(saleStillCounts(null, [first]), false);
});

test("limited time: the first sale has to happen inside the window, Pacific time", () => {
  const later = at("2027-01-10T20:00:00Z"); // the check runs after the offer ended
  // 11:30 pm Pacific on Dec 31 (already Jan 1 in UTC): inside.
  assert.equal(firstQualifyingSale([sale("in", "2027-01-01T07:30:00Z")], later, cfg)?.id, "in");
  // 12:00:00 am Pacific on Jan 1: outside.
  assert.equal(firstQualifyingSale([sale("out", "2027-01-01T08:00:00Z")], later, cfg), null);
  // A first sale before the offer began earns nothing, and later sales are not "the first".
  const before = sale("old", "2026-11-20T20:00:00Z");
  assert.equal(firstQualifyingSale([before, sale("new", "2026-12-10T20:00:00Z")], now, cfg), null);
  // After the end date a sale made inside the window still qualifies once it has passed its check (already earned → still paid).
  assert.equal(firstQualifyingSale([sale("late", "2026-12-30T20:00:00Z")], at("2027-01-03T20:00:00Z"), cfg)?.id, "late");
});

test("one bonus per invited creator: the database allows one row and one payout per pair", () => {
  const t = getTableConfig(keyInviteBonuses);
  const lock = t.indexes.find((i) => i.config.name === "key_invite_bonuses_one_per_invited");
  assert.ok(lock);
  assert.equal(lock.config.unique, true);
  assert.deepEqual(lock.config.columns.map((c) => ("name" in c ? c.name : "")), ["invited_id"]);
  assert.ok(lock.config.where, "voided rows (sale refunded before approval) do not block the next qualifying sale");
  // The payout row is keyed (inviter, kind, invited creator): approving twice cannot queue two.
  const payoutLock = getTableConfig(keyPayouts).indexes.find((i) => i.config.name === "key_payouts_pool_unique");
  assert.equal(payoutLock?.config.unique, true);
  const a = inviteBonusPayout({ inviterId: "jules", invitedId: "remy", bonusCents: 10_000, now });
  const b = inviteBonusPayout({ inviterId: "jules", invitedId: "remy", bonusCents: 10_000, now: at("2026-12-25T00:00:00Z") });
  assert.deepEqual([a.memberId, a.kind, a.period], [b.memberId, b.kind, b.period]);
  assert.deepEqual([a.memberId, a.kind, a.period], ["jules", INVITE_BONUS_KIND, "remy"]);
  // A second invited creator is a different key: up to one bonus per Key used.
  assert.notEqual(inviteBonusPayout({ inviterId: "jules", invitedId: "kit", bonusCents: 10_000, now }).period, a.period);
  // The migration only adds: one new table, its indexes, and one nullable column.
  const ddl = fs.readFileSync(path.join(__dirname, "..", "drizzle", "0014_key_invite_bonuses.sql"), "utf8");
  const statements = ddl.split("--> statement-breakpoint").map((st) => st.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").trim());
  assert.equal(statements.length, 5);
  for (const st of statements.slice(0, 4)) assert.match(st, /^CREATE (TABLE|UNIQUE INDEX|INDEX) IF NOT EXISTS "key_invite_bonuses/);
  assert.equal(statements[4], 'ALTER TABLE "key_attributed_orders" ADD COLUMN IF NOT EXISTS "buyer_flags" jsonb;');
  // Deploys run every journal entry newer than the last one applied, so the entries must be in time order and each must have its file.
  const journal = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "drizzle", "meta", "_journal.json"), "utf8")) as { entries: Array<{ tag: string; when: number }> };
  const from = journal.entries.findIndex((e) => e.tag === "0010_the_key_v2"); // everything since The Key went live
  for (let i = from + 1; i < journal.entries.length; i++) assert.ok(journal.entries[i].when > journal.entries[i - 1].when, `${journal.entries[i].tag} runs after ${journal.entries[i - 1].tag}`);
  for (const tag of ["0013_key_instore_videos", "0014_key_invite_bonuses"]) {
    assert.ok(journal.entries.some((e) => e.tag === tag), tag);
    assert.ok(fs.existsSync(path.join(__dirname, "..", "drizzle", `${tag}.sql`)), tag);
  }
});

test("approved = a flat store credit for the inviter, the configured amount: no +25%, never cash, whatever their payout method", () => {
  const amount = KEY_CONFIG.inviteBonus.bonusCents;
  const p = inviteBonusPayout({ inviterId: "jules", invitedId: "remy", bonusCents: amount, now });
  assert.equal(p.method, "store_credit");
  assert.equal(p.creditCents, amount);
  assert.notEqual(p.creditCents, storeCreditValue(amount)); // no +25% on top
  assert.equal(p.cashCents, 0);
  assert.equal(p.status, "pending"); // waits for the payout batch David signs off
  assert.equal(p.payableOn, now);
});

test("it is a bonus, not a sale: it never touches Bottles Sold, rank or the pot", () => {
  // The bonus lives in the payouts table, not the sales ledger, so the board and the pot (which read the ledger) cannot see it.
  const board = [
    { memberId: "jules", bottles: 26, netCents: 88_920 },
    { memberId: "remy", bottles: 1, netCents: 3_420 },
  ];
  const p = inviteBonusPayout({ inviterId: "jules", invitedId: "remy", bonusCents: 10_000, now });
  assert.equal("bottles" in p, false);
  assert.equal("netCents" in p, false);
  assert.deepEqual(rankSellers(board).map((r) => [r.memberId, r.rank, r.bottles]), [["jules", 1, 26], ["remy", 2, 1]]);
});

const jules = { email: "jules@example.com", name: "Jules Marin", shipTo: { name: "Jules Marin", address1: "1234 Sample St", address2: "Apt 5", zip: "90012" }, payoutHandle: "jules@sample.com" };
const remy = { email: "remy@example.com", name: "Remy Vale", shipTo: { name: "Remy Vale", address1: "77 Other Ave", address2: null, zip: "90210" }, payoutHandle: "@remy" };

test("signs of self-dealing are worked out and shown, never acted on", () => {
  // The buyer is the invited creator: same email (gmail dots and +tags ignored), same name, or same shipping address.
  assert.equal(buyerMatches({ email: "Remy+test@Example.com" }, remy), true);
  assert.equal(buyerMatches({ name: "REMY  VALE" }, remy), true);
  assert.equal(buyerMatches({ address: { address1: "77 Other Avenue", zip: "90210-1234" } }, remy), true);
  assert.equal(buyerMatches({ email: "stranger@example.com", name: "Sam Okafor", address: { address1: "9 Elm Rd", zip: "10001" } }, remy), false);
  assert.equal(buyerMatches({ name: "Remy" }, { ...remy, name: "Remy", shipTo: null }), false); // too short to mean anything
  assert.deepEqual(buyerFlags({ email: "remy@example.com" }, remy, jules), ["buyer_is_creator"]);
  assert.deepEqual(buyerFlags({ name: "Jules Marin", address: { address1: "1234 Sample Street", address2: "#5", zip: "90012" } }, remy, jules), ["buyer_is_inviter"]);
  assert.deepEqual(buyerFlags({ email: "stranger@example.com" }, remy, jules), []);
  assert.deepEqual(buyerFlags({ email: "stranger@example.com" }, remy, null), []); // a house invite has no inviter

  const clean = selfDealingSignals({ flags: [], invitedSaleCount: 4, inviter: jules, invited: remy });
  assert.deepEqual(clean, []);
  const s1 = selfDealingSignals({ flags: ["buyer_is_creator"], invitedSaleCount: 1, inviter: jules, invited: remy });
  assert.equal(s1.length, 2);
  assert.match(s1[0], /buyer looks like the invited creator/);
  assert.match(s1[1], /only sale/);
  assert.match(selfDealingSignals({ flags: ["buyer_is_inviter"], invitedSaleCount: 3, inviter: jules, invited: remy })[0], /buyer looks like the inviter/);
  // The same person behind both accounts.
  assert.match(selfDealingSignals({ flags: [], invitedSaleCount: 3, inviter: jules, invited: { ...remy, payoutHandle: "JULES@sample.com" } })[0], /share an email, payout account or shipping address/);
  assert.match(selfDealingSignals({ flags: [], invitedSaleCount: 3, inviter: jules, invited: { ...remy, shipTo: jules.shipTo } })[0], /share/);
  // A sale from before this check existed says so, instead of looking clean.
  assert.match(selfDealingSignals({ flags: null, invitedSaleCount: 3, inviter: jules, invited: remy })[0], /was not compared/);
});
