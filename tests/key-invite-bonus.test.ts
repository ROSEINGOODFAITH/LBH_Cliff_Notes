import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { getTableConfig } from "drizzle-orm/pg-core";
import { keyAttributedOrders, keyInviteBonuses, keyPayouts } from "../src/db/schema";
import { KEY_CONFIG } from "../src/lib/key/config";
import { rankSellers } from "../src/lib/key/bonus";
import { storeCreditValue } from "../src/lib/key/money";
import {
  INVITE_BONUS_KIND,
  bottlesStillCounting,
  buyerFlags,
  buyerMatches,
  firstQualifyingSale,
  headlineParts,
  inviteBonusCopy,
  inviteBonusLabel,
  inviteBonusLine,
  inviteBonusPayout,
  inviteBonusWindow,
  inviteOfferLive,
  isLegacyCreditBonus,
  isNewCustomerSale,
  newCustomerFromLookup,
  newCustomerFromPayload,
  saleStillCounts,
  selfDealingSignals,
  type InviteSaleRow,
} from "../src/lib/key/invite-bonus";
import { mockShopify, orderCustomerHistoryRequest, orderGid, parseOrderCustomerHistory } from "../src/lib/key/adapters/shopify";
import { buildApprovalEmail } from "../src/lib/key/adapters/email";

const DAY = 86_400_000;
const cfg = { enabled: true, bonusCents: 10_000, startsOn: "2026-12-06", endsOn: null as string | null, timeZone: "America/Los_Angeles" };
const at = (iso: string) => new Date(iso);
/** A Shopify sale to a brand-new customer, unless `v` says otherwise. */
const sale = (id: string, iso: string, v: Partial<InviteSaleRow> = {}): InviteSaleRow => ({ id, source: "shopify", status: "credited", bottles: 1, orderedAt: at(iso), shopifyOrderId: `o-${id}`, newCustomer: true, ...v });
const refund = (of: InviteSaleRow, bottles: number): InviteSaleRow => ({ id: `${of.id}-r`, source: "adjustment", status: "credited", bottles: -bottles, orderedAt: of.orderedAt, shopifyOrderId: of.shopifyOrderId, newCustomer: null });

test("the offer (David, Dec 8 2026): $50, cash, on, starts Dec 6 2026, no end date", () => {
  const c = KEY_CONFIG.inviteBonus;
  assert.equal(c.enabled, true);
  assert.equal(c.bonusCents, 5_000);
  assert.equal(c.startsOn, "2026-12-06");
  assert.equal(c.endsOn, null, "no end date: on until switched off");
  assert.equal(KEY_CONFIG.timeZone, "America/Los_Angeles");
  assert.equal(inviteBonusLabel(), "$50");
  assert.equal(inviteBonusWindow().end, null);
  // On today, and still on years from now: nothing ends it but the switch.
  assert.equal(inviteOfferLive(at("2026-12-08T20:00:00Z")), true);
  assert.equal(inviteOfferLive(at("2031-06-01T20:00:00Z")), true);
  assert.equal(inviteOfferLive(at("2026-12-06T07:59:59Z")), false, "the day before it starts (Pacific)");
});

test("the words live in config, are the same everywhere, and say cash, new customers only, no 'limited time'", () => {
  const w = inviteBonusCopy();
  assert.equal(w.amount, "$50");
  assert.equal(w.headline, "Invite a creator. Get $50.");
  assert.equal(w.sub, "When they're accepted and sell 1 bottle to a new customer.");
  assert.deepEqual(w.steps, ["Invite", "They're accepted", "They sell 1 bottle to a new customer"]);
  assert.equal(w.payoff, "You get $50 cash");
  assert.equal(w.terms, "Paid in cash with your payout after we approve it. New customers only. Terms apply.");
  assert.equal(w.button, "Invite");
  assert.equal(inviteBonusLine(), "Invite a creator. Get $50. When they're accepted and sell 1 bottle to a new customer.");
  assert.deepEqual(headlineParts(w.headline), ["Invite a creator.", "Get $50."]);
  assert.deepEqual(headlineParts("Invite a creator"), ["Invite a creator", ""]);
  // The amount follows bonusCents: change one number, every line follows.
  assert.equal(inviteBonusCopy(7_500).headline, "Invite a creator. Get $75.");
  assert.equal(inviteBonusCopy(7_500).payoff, "You get $75 cash");
  // Every screen reads the copy from config; none of them types its own, and "limited time" is gone everywhere.
  const root = path.join(__dirname, "..");
  const files = ["src/app/(key)/key/page.tsx", "src/app/(key)/key/share/page.tsx", "src/app/(key)/key/onboarding/page.tsx", "src/components/key/home-cards.tsx", "src/components/key/invite-offer.tsx", "src/lib/key/adapters/email.ts"];
  const code = (f: string) => fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""); // comments may quote the words or tell the history
  for (const f of files) assert.doesNotMatch(code(path.join(root, f)), /Get \$50|new customer\./, `${f} reads the words from config`);
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.(tsx?|css)$/.test(e.name) ? [path.join(dir, e.name)] : []));
  for (const f of walk(path.join(root, "src"))) {
    assert.doesNotMatch(code(f), /limited[ -]time/i, `${path.relative(root, f)} still says "limited time"`);
  }
});

test("the approval email carries one highlighted line about it, in the same words, and drops it when the offer is off", () => {
  const LINK = "https://lbh.example/key/i/QaToken";
  const on = buildApprovalEmail({ link: LINK, expiresAt: at("2026-12-13T20:00:00Z"), inviteOffer: inviteBonusCopy() });
  assert.match(on.text, /INVITE A CREATOR\. GET \$50\. When they're accepted and sell 1 bottle to a new customer\./);
  assert.ok(on.text.indexOf("INVITE A CREATOR") < on.text.indexOf("Open your Key:"), "before the button");
  assert.match(on.html, /Invite a creator\. <span style="color:#e6c780;">Get \$50\.<\/span><\/span><br>When they&rsquo;re accepted and sell 1 bottle to a new customer\./);
  assert.equal(on.html.split("href=").length - 1, 2, "still only the button, plus the \"Terms apply.\" link");
  const off = buildApprovalEmail({ link: LINK, expiresAt: at("2026-12-13T20:00:00Z"), inviteOffer: null });
  assert.doesNotMatch(off.text + off.html, /\$50|new customer/);
  // The default follows the switch: on today.
  assert.match(buildApprovalEmail({ link: LINK, expiresAt: at("2026-12-13T20:00:00Z") }).text, /GET \$50/);
  // Still short: the one line adds about 16 words to the ~190 the email had.
  assert.ok(on.text.split(/\s+/).length < 215, `the email stays short (${on.text.split(/\s+/).length} words)`);
});

test("no end date: the window is open-ended; an end date, if ever set again, still ends it at midnight Pacific", () => {
  const w = inviteBonusWindow(cfg);
  assert.equal(w.start.toISOString(), "2026-12-06T08:00:00.000Z");
  assert.equal(w.end, null);
  assert.equal(inviteOfferLive(at("2027-01-01T08:00:00Z"), cfg), true, "Jan 1 2027: still on");
  assert.equal(inviteOfferLive(at("2029-03-01T08:00:00Z"), cfg), true);
  // A qualifying sale long after the old Dec 31 end still earns it.
  assert.equal(firstQualifyingSale([sale("late", "2027-03-01T20:00:00Z")], at("2027-03-10T20:00:00Z"), cfg)?.id, "late");
  // Switched off, or no amount: not live, whatever the date.
  assert.equal(inviteOfferLive(at("2026-12-15T00:00:00Z"), { ...cfg, enabled: false }), false);
  assert.equal(inviteOfferLive(at("2026-12-15T00:00:00Z"), { ...cfg, bonusCents: 0 }), false);
  // An end date still works if David ever sets one.
  const ends = { ...cfg, endsOn: "2026-12-31" };
  assert.equal(inviteBonusWindow(ends).end?.toISOString(), "2027-01-01T08:00:00.000Z");
  assert.equal(inviteOfferLive(at("2027-01-01T07:59:59Z"), ends), true);
  assert.equal(inviteOfferLive(at("2027-01-01T08:00:00Z"), ends), false);
  assert.equal(firstQualifyingSale([sale("out", "2027-01-01T08:00:00Z")], at("2027-01-10T20:00:00Z"), ends), null);
});

test("new customer, from the order webhook: the customer's order count, this order included (1 = new)", () => {
  assert.equal(newCustomerFromPayload({ customer: { orders_count: 1 } }), true);
  assert.equal(newCustomerFromPayload({ customer: { orders_count: 0 } }), true);
  assert.equal(newCustomerFromPayload({ customer: { orders_count: 2 } }), false);
  assert.equal(newCustomerFromPayload({ customer: { orders_count: "1" } }), true);
  assert.equal(newCustomerFromPayload({ customer: { number_of_orders: "3" } }), false);
  // The payload does not say: not known, so the caller asks Shopify.
  assert.equal(newCustomerFromPayload({ customer: { email: "x@example.com" } as never }), null);
  assert.equal(newCustomerFromPayload({ customer: null }), null);
  assert.equal(newCustomerFromPayload({}), null);
  assert.equal(newCustomerFromPayload({ customer: { orders_count: "lots" } }), null);
});

test("new customer, from Shopify (read only): the lifetime order count decides, the earliest visible order only breaks a tie", () => {
  // read_orders shows 60 days: a repeat buyer whose older orders are past 60 days looks like "earliest order = this one". The count wins.
  assert.equal(newCustomerFromLookup({ orderId: "5001", firstOrderId: "gid://shopify/Order/5001", numberOfOrders: "4" }), false, "older orders hidden past 60 days: still a repeat buyer");
  assert.equal(newCustomerFromLookup({ orderId: "5001", firstOrderId: "gid://shopify/Order/5001", numberOfOrders: 1 }), true);
  assert.equal(newCustomerFromLookup({ orderId: "5001", firstOrderId: "gid://shopify/Order/4000", numberOfOrders: "1" }), true, "the count decides first");
  assert.equal(newCustomerFromLookup({ orderId: "5001", firstOrderId: "gid://shopify/Order/5001", numberOfOrders: null }), true, "no count: the earliest order breaks the tie");
  assert.equal(newCustomerFromLookup({ orderId: "5001", firstOrderId: "gid://shopify/Order/4000" }), false, "no count, an earlier order: repeat");
  assert.equal(newCustomerFromLookup({ orderId: "5001", firstOrderId: "gid://shopify/Order/5001", numberOfOrders: "lots" }), null, "a count it can't read: unknown");
  assert.equal(newCustomerFromLookup({ orderId: "gid://shopify/Order/5002", firstOrderId: "gid://shopify/Order/4100", numberOfOrders: "2" }), false);
  assert.equal(newCustomerFromLookup({ orderId: "5003", firstOrderId: null, numberOfOrders: "1" }), true, "no order list: the count decides");
  assert.equal(newCustomerFromLookup({ orderId: "5003", firstOrderId: null, numberOfOrders: 2 }), false);
  assert.equal(newCustomerFromLookup({ orderId: "5004", hasCustomer: false }), null, "no customer on the order: not known");
  assert.equal(newCustomerFromLookup({ orderId: "5004" }), null);
  // The request is a read (no mutation), by order id.
  const req = orderCustomerHistoryRequest("5001");
  assert.equal(orderGid("5001"), "gid://shopify/Order/5001");
  assert.equal(orderGid("gid://shopify/Order/5001"), "gid://shopify/Order/5001");
  assert.deepEqual(req.variables, { id: "gid://shopify/Order/5001" });
  assert.match(req.query, /^query /);
  assert.doesNotMatch(req.query, /mutation/);
  assert.match(req.query, /numberOfOrders/);
  assert.match(req.query, /orders\(first: 1, sortKey: CREATED_AT\)/);
  const parsed = parseOrderCustomerHistory({ data: { order: { id: "gid://shopify/Order/5001", customer: { id: "gid://shopify/Customer/9", numberOfOrders: "4", orders: { nodes: [{ id: "gid://shopify/Order/5001" }] } } } } });
  assert.deepEqual([parsed.ok, parsed.hasCustomer, parsed.numberOfOrders, parsed.firstOrderId], [true, true, "4", "gid://shopify/Order/5001"]);
  assert.deepEqual([parseOrderCustomerHistory({ data: { order: { id: "x", customer: null } } }).hasCustomer], [false]);
  assert.equal(parseOrderCustomerHistory({ errors: [{ message: "Throttled" }] }).ok, false);
  assert.equal(parseOrderCustomerHistory({ data: { order: null } }).ok, false);
});

test("mock-safe: in mock mode Shopify is not asked, and the sale stays 'not known' (which earns nothing)", async () => {
  const h = await mockShopify.orderCustomerHistory("5001");
  assert.equal(h.mock, true);
  assert.equal(h.ok, false);
  assert.equal(newCustomerFromLookup({ orderId: "5001", firstOrderId: h.firstOrderId, numberOfOrders: h.numberOfOrders, hasCustomer: h.hasCustomer }), null);
  assert.equal(isNewCustomerSale(sale("u", "2026-12-10T20:00:00Z", { newCustomer: null })), false);
  // The ledger keeps only the yes/no, nullable (older rows read "not known").
  const col = getTableConfig(keyAttributedOrders).columns.find((c) => c.name === "new_customer");
  assert.ok(col);
  assert.equal(col.notNull, false);
  assert.equal(col.getSQLType(), "boolean");
});

const now = at("2026-12-20T20:00:00Z");

test("only a sale to a brand-new customer qualifies: credited, past the 3-day check, not refunded", () => {
  const good = sale("a", "2026-12-10T20:00:00Z");
  assert.equal(firstQualifyingSale([good], now, cfg)?.id, "a");
  // A repeat customer, or one Shopify could not place, earns nothing.
  assert.equal(firstQualifyingSale([sale("r", "2026-12-10T20:00:00Z", { newCustomer: false })], now, cfg), null);
  assert.equal(firstQualifyingSale([sale("n", "2026-12-10T20:00:00Z", { newCustomer: null })], now, cfg), null);
  assert.equal(firstQualifyingSale([sale("n2", "2026-12-10T20:00:00Z", { newCustomer: undefined })], now, cfg), null);
  // Held or rejected sales count for nothing.
  assert.equal(firstQualifyingSale([sale("h", "2026-12-10T20:00:00Z", { status: "held" })], now, cfg), null);
  assert.equal(firstQualifyingSale([sale("x", "2026-12-10T20:00:00Z", { status: "rejected" })], now, cfg), null);
  // Still inside the 3-day check: not yet. Three days on, it qualifies.
  const fresh = sale("f", "2026-12-19T20:00:00Z");
  assert.equal(firstQualifyingSale([fresh], now, cfg), null);
  assert.equal(firstQualifyingSale([fresh], at("2026-12-22T20:00:00Z"), cfg)?.id, "f");
  // An Ulta receipt never qualifies: a receipt says nothing about the buyer's history (even if a row claimed it did).
  assert.equal(firstQualifyingSale([sale("u", "2026-12-10T20:00:00Z", { source: "ulta_receipt", shopifyOrderId: null, newCustomer: null })], now, cfg), null);
  assert.equal(firstQualifyingSale([sale("u2", "2026-12-10T20:00:00Z", { source: "ulta_receipt", shopifyOrderId: null, newCustomer: true })], now, cfg), null);
  // A bonus row is not a sale.
  assert.equal(firstQualifyingSale([sale("v", "2026-12-10T20:00:00Z", { source: "instore_video", bottles: 0, shopifyOrderId: null })], now, cfg), null);
  assert.equal(firstQualifyingSale([], now, cfg), null);
});

test("the FIRST QUALIFYING sale triggers it: a first sale to a repeat customer (or at Ulta) does not use it up", () => {
  const repeat = sale("rep", "2026-12-07T20:00:00Z", { newCustomer: false, bottles: 3 });
  const receipt = sale("ulta", "2026-12-08T20:00:00Z", { source: "ulta_receipt", shopifyOrderId: null, newCustomer: null });
  const newer = sale("new", "2026-12-12T20:00:00Z");
  const newest = sale("new2", "2026-12-14T20:00:00Z");
  assert.equal(firstQualifyingSale([repeat, receipt, newer, newest], now, cfg)?.id, "new");
  // Order on the ledger does not matter, only time.
  assert.equal(firstQualifyingSale([newest, newer, receipt, repeat], now, cfg)?.id, "new");
  // While the first new-customer sale is still being checked, a later one does not jump ahead.
  const checking = sale("chk", "2026-12-19T00:00:00Z");
  assert.equal(firstQualifyingSale([repeat, checking, sale("later", "2026-12-19T10:00:00Z")], now, cfg), null);
});

test("a refunded qualifying sale earns nothing; the next one that counts becomes the first", () => {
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

test("not retroactive: a qualifying sale before Dec 6 2026 (Pacific) means no bonus for that creator", () => {
  // 11:59 pm Pacific on Dec 5 (already Dec 6 in UTC): before the start.
  const before = sale("old", "2026-12-06T07:59:00Z");
  assert.equal(firstQualifyingSale([before, sale("new", "2026-12-10T20:00:00Z")], now, cfg), null);
  // Midnight Pacific on Dec 6: inside.
  assert.equal(firstQualifyingSale([sale("in", "2026-12-06T08:00:00Z")], now, cfg)?.id, "in");
  // Sales before the start to repeat customers are not "the first qualifying" one, so they do not block a later one.
  assert.equal(firstQualifyingSale([sale("oldrep", "2026-11-20T20:00:00Z", { newCustomer: false }), sale("new", "2026-12-10T20:00:00Z")], now, cfg)?.id, "new");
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
  const a = inviteBonusPayout({ inviterId: "jules", invitedId: "remy", bonusCents: 10_000, now, method: "paypal" });
  const b = inviteBonusPayout({ inviterId: "jules", invitedId: "remy", bonusCents: 10_000, now: at("2026-12-25T00:00:00Z"), method: "venmo" });
  assert.deepEqual([a.memberId, a.kind, a.period], [b.memberId, b.kind, b.period]);
  assert.deepEqual([a.memberId, a.kind, a.period], ["jules", INVITE_BONUS_KIND, "remy"]);
  // A second invited creator is a different key: up to one bonus per Key used.
  assert.notEqual(inviteBonusPayout({ inviterId: "jules", invitedId: "kit", bonusCents: 10_000, now }).period, a.period);
  // The migrations only add: 0014 (one new table, its indexes, one nullable column) and 0020 (one nullable column).
  const ddl = fs.readFileSync(path.join(__dirname, "..", "drizzle", "0014_key_invite_bonuses.sql"), "utf8");
  const statements = ddl.split("--> statement-breakpoint").map((st) => st.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").trim());
  assert.equal(statements.length, 5);
  for (const st of statements.slice(0, 4)) assert.match(st, /^CREATE (TABLE|UNIQUE INDEX|INDEX) IF NOT EXISTS "key_invite_bonuses/);
  assert.equal(statements[4], 'ALTER TABLE "key_attributed_orders" ADD COLUMN IF NOT EXISTS "buyer_flags" jsonb;');
  const ddl20 = fs.readFileSync(path.join(__dirname, "..", "drizzle", "0020_key_new_customer.sql"), "utf8");
  const s20 = ddl20.split("--> statement-breakpoint").map((st) => st.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").trim()).filter(Boolean);
  assert.deepEqual(s20, ['ALTER TABLE "key_attributed_orders" ADD COLUMN IF NOT EXISTS "new_customer" boolean;']);
  // Deploys run every journal entry newer than the last one applied, so the entries must be in time order and each must have its file.
  const journal = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "drizzle", "meta", "_journal.json"), "utf8")) as { entries: Array<{ tag: string; when: number }> };
  const from = journal.entries.findIndex((e) => e.tag === "0010_the_key_v2"); // everything since The Key went live
  for (let i = from + 1; i < journal.entries.length; i++) assert.ok(journal.entries[i].when > journal.entries[i - 1].when, `${journal.entries[i].tag} runs after ${journal.entries[i - 1].tag}`);
  for (const tag of ["0013_key_instore_videos", "0014_key_invite_bonuses", "0020_key_new_customer"]) {
    assert.ok(journal.entries.some((e) => e.tag === tag), tag);
    assert.ok(fs.existsSync(path.join(__dirname, "..", "drizzle", `${tag}.sql`)), tag);
  }
  assert.ok(journal.entries.find((e) => e.tag === "0020_key_new_customer")!.when > 1796786400000);
});

test("approved = CASH for the inviter, paid with their payout the way commission is (David, Dec 8 2026)", () => {
  const amount = KEY_CONFIG.inviteBonus.bonusCents;
  for (const method of ["paypal", "venmo"] as const) {
    const p = inviteBonusPayout({ inviterId: "jules", invitedId: "remy", bonusCents: amount, now, method, handle: "jules@sample.com" });
    assert.equal(p.method, method);
    assert.equal(p.cashCents, amount, "$50 cash");
    assert.equal(p.creditCents, 0);
    assert.equal(p.handle, "jules@sample.com");
    assert.equal(p.status, "pending"); // waits for the payout batch David signs off
    assert.equal(p.payableOn, now);
    assert.equal(isLegacyCreditBonus(p), false);
  }
  // A member who takes their payouts as store credit gets it the same way as their commission: +25%.
  const sc = inviteBonusPayout({ inviterId: "jules", invitedId: "remy", bonusCents: amount, now, method: "store_credit" });
  assert.equal(sc.cashCents, amount);
  assert.equal(sc.creditCents, storeCreditValue(amount));
  // Bonuses approved before the change (flat store credit, no cash) are recognised and stay store credit.
  assert.equal(isLegacyCreditBonus({ kind: INVITE_BONUS_KIND, cashCents: 0, creditCents: amount }), true);
  assert.equal(isLegacyCreditBonus({ kind: "quarterly_bonus", cashCents: 0, creditCents: amount }), false);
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

test("Share Key's payoff for a member paid in store credit says store credit ($62.50 for $50), never cash", () => {
  const cash = inviteBonusCopy(5_000, undefined, "venmo");
  assert.equal(cash.payoff, "You get $50 cash");
  assert.match(cash.terms, /^Paid in cash/);
  const credit = inviteBonusCopy(5_000, undefined, "store_credit");
  assert.equal(credit.payoff, "You get $62.50 in store credit");
  assert.equal(storeCreditValue(5_000), 6_250);
  assert.doesNotMatch(credit.terms, /cash/i);
  assert.equal(credit.headline, cash.headline, "the headline stays the same for everyone");
  assert.equal(inviteBonusCopy(8_000, undefined, "store_credit").payoff, "You get $100 in store credit");
  // No method (the approval email, the public details page): the cash words.
  assert.equal(inviteBonusCopy().payoff, "You get $50 cash");
});
