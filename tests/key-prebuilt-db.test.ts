/**
 * Pre-built accounts against a real (in-memory) Postgres: "Add a creator"
 * through the real approval flow, the duplicate guards, sign-up with a
 * carried-over code, orders and receipts at a member's own rate, refunds, the
 * Simple Affiliate reminder, and the Back Room and My posts switches that must
 * never reach a carried-over code in Shopify.
 *
 * Uses PGlite when it is installed (`npm install --no-save @electric-sql/pglite`);
 * without it these tests are skipped, never failed. Email, Clerk and Shopify
 * are always the mocks here, so nothing leaves the machine. Every person,
 * email and code is invented.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

(process.env as Record<string, string>).NODE_ENV = "test";
process.env.KEY_MOCK = "1";

type Svc = typeof import("../src/lib/key/service");
type Sales = typeof import("../src/lib/key/sales-service");
type Pre = typeof import("../src/lib/key/prebuilt-service");
type Store = typeof import("../src/lib/key/prebuilt-store");
type Posts = typeof import("../src/lib/key/posts-service");
type Payouts = typeof import("../src/lib/key/payout-service");
type Schema = typeof import("../src/db/schema");
type Pg = { exec(sql: string): Promise<unknown>; query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>; close(): Promise<void> };

let pglite: { PGlite: new () => Pg } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

const ORIGIN = "https://lbh-cliff-notes.vercel.app";
const DIR = path.join(__dirname, "..", "drizzle");
const migrations = () => fs.readdirSync(DIR).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort();
const run = async (target: Pg, file: string) => {
  for (const stmt of fs.readFileSync(path.join(DIR, file), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await target.exec(stmt);
};

let pg: Pg;
let db: any;
let s: Schema;
let svc: Svc;
let sales: Sales;
let pre: Pre;
let store: Store;
let posts: Posts;
let payouts: Payouts;
let shopifyLog: Array<{ op: string; detail: string }>;
let eq: (a: unknown, b: unknown) => unknown;
const ids: Record<string, string> = {};
/** What the mock Shopify adapter was asked to do since the log was last cleared. */
const sent = () => shopifyLog.map((l) => `${l.op}:${l.detail}`);

const order = (id: number, code: string | null, net: string, v: Record<string, unknown> = {}) => ({
  id,
  name: `#T${id}`,
  created_at: new Date().toISOString(),
  subtotal_price: net,
  discount_codes: code ? [{ code }] : [],
  referring_site: "https://www.tiktok.com/",
  landing_site: "/products/not-vanilla",
  line_items: [{ id: 1, quantity: 2, price: "38.00", sku: "LBH-NV-50" }],
  email: "shopper@example.com",
  ...v,
});
const sale = async (externalId: string) => (await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, externalId)))[0];
const errorsOf = (r: { ok: boolean; errors?: string[] }) => (r.ok ? [] : (r.errors ?? []));

before(async () => {
  if (!pglite) return;
  const { drizzle } = require("drizzle-orm/pglite");
  eq = require("drizzle-orm").eq;
  s = require("../src/db/schema");
  pg = new pglite.PGlite();
  db = drizzle(pg as never, { schema: s });
  for (const f of migrations()) await run(pg, f);
  // The services import { db } from "@/db" (Neon). Hand them this database instead, before they load.
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  svc = require("../src/lib/key/service");
  sales = require("../src/lib/key/sales-service");
  pre = require("../src/lib/key/prebuilt-service");
  store = require("../src/lib/key/prebuilt-store");
  posts = require("../src/lib/key/posts-service");
  payouts = require("../src/lib/key/payout-service");
  shopifyLog = require("../src/lib/key/adapters").mockShopifyLog;

  // Two ordinary members, as they exist today: a word, and the code that word makes.
  for (const [no, vanity, handle] of [
    [1, "jules", "jules.wears.it"],
    [2, "maya", "maya.smells"],
  ] as const) {
    const [m] = await db.insert(s.keyMembers).values({ clerkUserId: `t_${vanity}`, memberNo: no, vanity, status: "active", onboardingStep: 4, tiktokHandle: handle, email: `${vanity}@example.com` }).returning();
    await db.insert(s.keyLinks).values({ memberId: m.id, slug: vanity, code: vanity.toUpperCase(), shopifyDiscountId: `mock-discount-${vanity.toUpperCase()}` });
    ids[vanity] = m.id;
  }
  await db.insert(s.keyLinks).values({ memberId: ids.jules, slug: "jules/2", code: "JULES2", postNumber: 2, shopifyDiscountId: "mock-discount-JULES2", expiresAt: new Date(Date.now() + 20 * 86_400_000) });
  // Someone mid-onboarding with nothing pre-set (a normal waitlist approval).
  const [p] = await db.insert(s.keyMembers).values({ clerkUserId: "t_priya", memberNo: 3, status: "onboarding", onboardingStep: 2, tiktokHandle: "priya.pours", email: "priya@example.com" }).returning();
  ids.priya = p.id;
});

after(async () => {
  if (pg) await pg.close();
});

test("migration 0017 on a database that already has rows: nothing existing changes, it runs twice, and nobody is seeded", { skip }, async () => {
  const live = new pglite!.PGlite();
  for (const f of migrations().filter((f) => f < "0017")) await run(live, f); // the live database today
  await live.exec(`insert into key_members (member_no, vanity) values (1, 'jules')`);
  const m = (await live.query<{ id: string }>(`select id from key_members limit 1`)).rows[0].id;
  await live.query(`insert into key_links (member_id, slug, code) values ($1, 'jules', 'JULES')`, [m]);
  await live.exec(`insert into key_waitlist (email) values ('a@example.com')`);
  const snapshot = async () => JSON.stringify([(await live.query(`select id, member_no, vanity, status, keys_available, payout_method from key_members`)).rows, (await live.query(`select id, member_id, slug, code, shopify_discount_id, disabled_at from key_links`)).rows]);
  const before0017 = await snapshot();
  await run(live, "0017_key_prebuilt_accounts.sql");
  await run(live, "0017_key_prebuilt_accounts.sql"); // a second run changes nothing and does not fail
  assert.equal(await snapshot(), before0017, "existing rows are untouched");
  const mem = (await live.query<Record<string, unknown>>(`select commission_rate_bps, ulta_receipt_rate_bps from key_members`)).rows[0];
  const link = (await live.query<Record<string, unknown>>(`select carried_from, carried_discount_id, carried_percent_bps from key_links`)).rows[0];
  assert.deepEqual(mem, { commission_rate_bps: null, ulta_receipt_rate_bps: null }, "existing members keep the standard rates");
  assert.deepEqual(link, { carried_from: null, carried_discount_id: null, carried_percent_bps: null }, "existing codes are not marked carried over");
  assert.equal((await live.query<{ c: number }>(`select count(*)::int as c from key_prebuilds`)).rows[0].c, 0, "nobody is seeded");
  const w = (await live.query<{ id: string }>(`select id from key_waitlist limit 1`)).rows[0].id;
  await live.query(`insert into key_prebuilds (waitlist_id) values ($1)`, [w]);
  await assert.rejects(live.query(`insert into key_prebuilds (waitlist_id) values ($1)`, [w]), /unique|duplicate/i, "one pre-built entry per person");
  await live.close();
});

test("add a creator: the waitlist entry, the one-time house invite and everything pre-set, with nothing sent to Shopify", { skip }, async () => {
  shopifyLog.length = 0;
  const added = await pre.addPrebuiltCreator({ name: "Sunny Vale", email: "Sunny@Example.com", tiktok: "@sunny.vale", code: "sunny10", discount: "10% off", linkRate: "35", shopifyDiscountId: "gid://shopify/DiscountCodeNode/1234567890", fromSimpleAffiliate: true, emailNow: true }, "team@example.com", ORIGIN);
  assert.equal(added.ok, true);
  if (!added.ok) return;
  const shown = (await store.prebuildForInvite(added.inviteId))!;
  ids.sunnyToken = shown.invite.token;
  assert.equal(shown.entry.email, "sunny@example.com");
  assert.equal(shown.entry.tiktokHandle, "sunny.vale");
  assert.equal(shown.entry.status, "invited", "exactly what Approve does");
  assert.equal(shown.entry.inviteId, shown.invite.id);
  assert.equal(shown.invite.status, "open");
  assert.equal(shown.invite.inviterId, null, "a house invite");
  assert.equal(shown.invite.waitlistId, shown.entry.id);
  assert.equal(shown.invite.emailStatus, "failed", "no mailer while tests run: the link is kept and the page shows the copy-the-link fallback");
  assert.equal(shown.pre.presetCode, "SUNNY10");
  assert.equal(shown.pre.presetWord, "sunnyvale");
  assert.equal(shown.pre.commissionRateBps, 3500);
  assert.equal(shown.pre.ultaReceiptRateBps, null);
  assert.equal(shown.pre.shopifyDiscountId, "gid://shopify/DiscountCodeNode/1234567890");
  assert.equal(shown.pre.discountPercentBps, 1000);
  assert.equal(shown.pre.movedFrom, "simple_affiliate");
  assert.equal(shown.pre.createdBy, "team@example.com");
  assert.equal((await svc.listWaitlist()).find((w) => w.email === "sunny@example.com")?.status, "invited", "she shows on the Waitlist like any approval");
  assert.deepEqual(sent(), []);
});

test("duplicate guards against the real tables: plain words, case-insensitive, nothing saved", { skip }, async () => {
  const count = async () => `${(await db.select().from(s.keyWaitlist)).length}/${(await db.select().from(s.keyPrebuilds)).length}/${(await db.select().from(s.keyInvites)).length}`;
  const start = await count();
  const add = (f: Record<string, string>) => pre.addPrebuiltCreator(f, "team@example.com", ORIGIN);
  assert.deepEqual(errorsOf(await add({ email: "SUNNY@example.com" })), ["sunny@example.com already has a Key waiting. Find them on the Waitlist and tap Resend."]);
  assert.deepEqual(errorsOf(await add({ email: "Jules@Example.com" })), ["jules@example.com is already a member (@jules.wears.it). Find them in Members & Keys."]);
  assert.deepEqual(errorsOf(await add({ email: "x@example.com", code: "jules" })), ["JULES already belongs to @jules.wears.it. A code can belong to one creator."]);
  assert.deepEqual(errorsOf(await add({ email: "x@example.com", code: "Jules2" })), ["JULES2 already belongs to @jules.wears.it. A code can belong to one creator."], "a real per-post code");
  assert.deepEqual(errorsOf(await add({ email: "x@example.com", code: "jules99" })), ["JULES99 looks like one of @jules.wears.it's per-post codes, so it can't be carried over."]);
  assert.deepEqual(errorsOf(await add({ email: "x@example.com", code: "Sunny10" })), ["SUNNY10 is already set aside for @sunny.vale. A code can belong to one creator."]);
  assert.deepEqual(errorsOf(await add({ email: "x@example.com", word: "MAYA" })), ["The link word “maya” is taken (@maya.smells). Pick another."]);
  assert.deepEqual(errorsOf(await add({ email: "x@example.com", word: "SunnyVale" })), ["The link word “sunnyvale” is taken (@sunny.vale). Pick another."], "set aside for someone not signed up yet");
  assert.deepEqual(errorsOf(await add({ email: "x@example.com", word: "sunny" })), ["The link word “sunny” is taken (@sunny.vale). Pick another."], "its tenth post would ask for SUNNY10");
  assert.equal(await count(), start, "nothing was saved by any refused attempt");

  // Someone signing up the normal way cannot take what is set aside either.
  const priya = (await svc.getMemberById(ids.priya))!;
  assert.deepEqual(await svc.claimVanity(priya, "sunnyvale"), { ok: false, reason: "That word is taken." });
  assert.deepEqual(await svc.claimVanity(priya, "sunny"), { ok: false, reason: "That word is taken." });
});

test("sign-up: handle and rate carried in, the pre-set code and word assigned, and the Shopify code-creation adapter never called for it", { skip }, async () => {
  shopifyLog.length = 0;
  const claimed = await svc.claimInviteAndCreateMember({ token: ids.sunnyToken, clerkUserId: "t_sunny", email: "sunny@example.com", name: "Sunny Vale" });
  assert.equal(claimed.ok, true);
  if (!claimed.ok) return;
  let sunny = claimed.member;
  ids.sunny = sunny.id;
  assert.equal(sunny.tiktokHandle, "sunny.vale", "the handle from the entry, as an application's is");
  assert.equal(sunny.onboardingStep, 2, "the short path: straight to the gift box");
  assert.equal(sunny.commissionRateBps, 3500);
  assert.equal(sunny.ultaReceiptRateBps, null);

  assert.equal(await pre.assignPresetOrVanity(sunny), "sunnyvale");
  sunny = (await svc.getMemberById(sunny.id))!;
  const link = (await svc.mainLink(sunny))!;
  ids.sunnyLink = link.id;
  assert.equal(link.code, "SUNNY10", "her existing code is her main code");
  assert.equal(link.slug, "sunnyvale");
  assert.equal(link.postNumber, null);
  assert.equal(link.expiresAt, null);
  assert.equal(link.carriedFrom, "simple_affiliate");
  assert.equal(link.carriedDiscountId, "gid://shopify/DiscountCodeNode/1234567890");
  assert.equal(link.carriedPercentBps, 1000);
  assert.equal(link.shopifyDiscountId, null);
  assert.deepEqual(sent(), [], "createDiscountCode was not called (nor anything else)");
  assert.deepEqual(await svc.resolveSlug("sunnyvale"), { slug: "sunnyvale", code: "SUNNY10", active: true, expiresAt: null }, "her link applies her own code");

  // Swapping the word during onboarding moves the link and keeps the code.
  assert.deepEqual(await svc.claimVanity(sunny, "sunnyv"), { ok: true, word: "sunnyv" });
  sunny = (await svc.getMemberById(sunny.id))!;
  assert.equal((await svc.mainLink(sunny))!.code, "SUNNY10");
  assert.equal((await svc.claimVanity(sunny, "sunny")).ok, false, "a word that would collide with her own code");
  assert.deepEqual(await svc.claimVanity(sunny, "sunnyvale"), { ok: true, word: "sunnyvale" });
  assert.deepEqual(sent(), [], "still nothing sent to Shopify, in either direction");
  await db.update(s.keyMembers).set({ status: "active", onboardingStep: 4 }).where(eq(s.keyMembers.id, sunny.id));

  // Her per-post codes are new Key codes, made the normal way.
  sunny = (await svc.getMemberById(sunny.id))!;
  const post = await svc.getOrCreateDraftPost(sunny);
  ids.sunnyPost = post.id;
  assert.deepEqual(sent(), ["createDiscountCode:SUNNYVALE1"]);

  // And someone with nothing pre-set is unaffected: the automatic word, a code created through the adapter.
  shopifyLog.length = 0;
  const priya = (await svc.getMemberById(ids.priya))!;
  assert.equal(await pre.assignPresetOrVanity(priya), "priya");
  assert.deepEqual(sent(), ["createDiscountCode:PRIYA"]);
  assert.equal((await svc.mainLink((await svc.getMemberById(ids.priya))!))!.carriedFrom, null);
});

test("orders: a carried-over code credits its member at her own rate; a member without one still gets 15%; leak protection applies", { skip }, async () => {
  assert.deepEqual(await sales.attributeShopifyOrder(order(880001, "sunny10", "61.00") as never), { status: "recorded", memberId: ids.sunny });
  const s1 = await sale("880001");
  assert.equal(s1.memberId, ids.sunny);
  assert.equal(s1.matchedBy, "code");
  assert.equal(s1.code, "SUNNY10");
  assert.equal(s1.linkId, ids.sunnyLink);
  assert.equal(s1.status, "credited");
  assert.equal(s1.commissionCents, 2_135, "35% of $61.00");

  await sales.attributeShopifyOrder(order(880002, "JULES", "61.00") as never);
  const s2 = await sale("880002");
  assert.equal(s2.memberId, ids.jules);
  assert.equal(s2.commissionCents, 915, "15% of $61.00");

  // A coupon-site order on the carried-over code is held for review, like any creator code.
  assert.equal((await sales.attributeShopifyOrder(order(880003, "SUNNY10", "61.00", { referring_site: "https://www.knoji.com/site/x" }) as never)).status, "held");
  assert.deepEqual((await sale("880003")).holdReasons, [{ kind: "coupon_site", site: "knoji" }]);

  // Through her link (no code typed): the same rate.
  await sales.attributeShopifyOrder(order(880004, null, "34.20", { note_attributes: [{ name: "lbh_key", value: "sunnyvale" }] }) as never);
  const s4 = await sale("880004");
  assert.equal(s4.matchedBy, "link");
  assert.equal(s4.commissionCents, 1_197, "35% of $34.20");
});

test("a rate change applies to new sales only, and a refund reverses at the rate the sale was credited at", { skip }, async () => {
  assert.deepEqual(await store.setMemberRates(ids.sunny, { commissionRateBps: 2000, ultaReceiptRateBps: 3000 }), { handle: "@sunny.vale" });
  assert.equal((await sale("880001")).commissionCents, 2_135, "already credited: unchanged");
  await sales.attributeShopifyOrder(order(880005, "SUNNY10", "61.00") as never);
  assert.equal((await sale("880005")).commissionCents, 1_220, "a new sale at the new 20%");

  const half = { quantity: 1, subtotal: "30.50", line_item: { quantity: 1, price: "38.00" } };
  assert.equal((await sales.reverseShopifyRefund({ id: 1, order_id: 880001, refund_line_items: [half] } as never)).status, "reversed");
  assert.equal((await sale("880001:refund:1")).commissionCents, -1_068, "half of the 35% it was credited at, not of 20% or 15%");
  assert.equal((await sales.reverseShopifyRefund({ id: 2, order_id: 880001, refund_line_items: [half] } as never)).status, "reversed");
  const rows = await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.shopifyOrderId, "880001"));
  assert.equal(rows.reduce((t: number, r: { commissionCents: number }) => t + r.commissionCents, 0), 0, "fully refunded: exactly what was credited came back");
});

test("receipts are approved at the member's own Ulta rate; the pot's base and the payout sums do not depend on anyone's rate", { skip }, async () => {
  const mk = async (memberId: string, n: number) => (await db.insert(s.keyReceipts).values({ memberId, imageUrl: "/x.png", totalCents: 4_000, bottles: 1, shopperEmail: `r${n}@example.com`, status: "pending" }).returning())[0];
  const rs = await mk(ids.sunny, 1);
  const rj = await mk(ids.jules, 2);
  const listed = await sales.listReceipts("pending");
  assert.equal(listed.find((x) => x.r.id === rs.id)?.wouldEarnCents, 1_200, "the Back Room shows what approving would pay: 30% of $40.00");
  assert.equal(listed.find((x) => x.r.id === rj.id)?.wouldEarnCents, 1_000);
  await sales.approveReceipt(rs.id, "team");
  await sales.approveReceipt(rj.id, "team");
  assert.equal((await sale(rs.id)).commissionCents, 1_200, "30% of $40.00");
  assert.equal((await sale(rj.id)).commissionCents, 1_000, "25% of $40.00");

  // My posts → "Main link": her carried-over code is the code on that row, and its numbers are what each sale was credited at.
  const sunny = (await svc.getMemberById(ids.sunny))!;
  assert.equal((await svc.mainLink(sunny))?.code, "SUNNY10");
  const main = await posts.memberMainStats(ids.sunny);
  assert.equal(main.stats.orderedCents, 1_197 + 1_220, "35% then 20% (the refunded order nets to zero)");
  assert.equal(main.stats.receiptCents, 1_200, "30% of the receipt");
  assert.equal(main.stats.cashCents, 1_197 + 1_220 + 1_200);
  assert.equal(main.stats.bottles, 2 + 2 + 1);
  const over = await posts.memberPostsOverview(ids.sunny);
  assert.equal(over.header.all.cashCents, (await svc.memberEarnings(ids.sunny)).totalCents, "My posts adds up to Home's Earned");

  // Army sales (what the pot is a slice of) count the net value of each sale, whatever rate it paid.
  const army = await svc.armyTotals();
  assert.equal(army.netCents, 0 /* 880001, fully refunded */ + 6_100 + 3_420 + 6_100 + 4_000 + 4_000);
  // The payout preview adds up what each sale was credited at.
  const mine = (await payouts.payoutPreview(new Date(Date.now() + 4 * 86_400_000))).find((r) => r.memberId === ids.sunny)!;
  assert.equal(mine.commissionCents, 1_197 + 1_220 + 1_200);
});

test("Simple Affiliate reminder: confirming records who and when, once", { skip }, async () => {
  const entry = (await store.prebuildMaps()).byMember.get(ids.sunny)!;
  assert.equal(entry.movedConfirmedAt, null);
  const when = new Date("2026-12-08T17:30:00Z");
  assert.deepEqual(await store.confirmMoved(entry.id, "david@example.com", when), { ok: true, message: "Noted: they are switched off in Simple Affiliate." });
  assert.deepEqual(await store.confirmMoved(entry.id, "other@example.com"), { ok: false, message: "Already confirmed." });
  const confirmed = (await store.prebuildMaps()).byMember.get(ids.sunny)!;
  assert.equal(confirmed.movedConfirmedBy, "david@example.com");
  assert.equal(confirmed.movedConfirmedAt?.toISOString(), when.toISOString());
});

test("My posts can never end or turn back on a carried-over main code, and Disable in the Back Room never reaches Shopify for it", { skip }, async () => {
  shopifyLog.length = 0;
  // A creator can only end per-post links. Her main code is not on any post, and a link id is not a post id.
  assert.deepEqual(await posts.endPostLink(ids.sunny, ids.sunnyLink), { ok: false, reason: "not_found" });
  assert.deepEqual(await posts.resumePostLink(ids.sunny, ids.sunnyLink), { ok: false, reason: "not_found" });
  // Even if a post were ever pointed at the carried-over main code, both switches refuse it.
  await db.update(s.keyPosts).set({ linkId: ids.sunnyLink }).where(eq(s.keyPosts.id, ids.sunnyPost));
  assert.deepEqual(await posts.endPostLink(ids.sunny, ids.sunnyPost), { ok: false, reason: "main" });
  assert.deepEqual(await posts.resumePostLink(ids.sunny, ids.sunnyPost), { ok: false, reason: "main" });
  const [still] = await db.select().from(s.keyLinks).where(eq(s.keyLinks.id, ids.sunnyLink));
  assert.equal(still.disabledAt, null, "the carried-over code is still on");
  assert.deepEqual(sent(), [], "nothing was sent to Shopify");

  // The team can stop its credit in the Back Room. That never switches it off in Shopify, even if the row somehow held a Shopify id.
  await db.update(s.keyLinks).set({ shopifyDiscountId: "gid://shopify/DiscountCodeNode/1234567890" }).where(eq(s.keyLinks.id, ids.sunnyLink));
  const off = await svc.disableCode(ids.sunnyLink);
  assert.equal(off.message, "SUNNY10 is off. No credit from now on. It was carried over, so it still gives its discount at checkout until you switch it off in Shopify.");
  assert.deepEqual(sent(), [], "deactivateDiscountCode was not called");
  assert.deepEqual(await posts.resumePostLink(ids.sunny, ids.sunnyPost), { ok: false, reason: "main" }, "and a creator cannot turn it back on");
  assert.equal((await sales.attributeShopifyOrder(order(880006, "SUNNY10", "61.00", { created_at: new Date(Date.now() + 60_000).toISOString() }) as never)).status, "unattributed", "no credit once it is off here");
  // An ordinary code is still switched off in Shopify by Disable, as before.
  const [julesMain] = await db.select().from(s.keyLinks).where(eq(s.keyLinks.code, "JULES"));
  await svc.disableCode(julesMain.id);
  assert.deepEqual(sent(), ["deactivateDiscountCode:mock-discount-JULES"]);
});

test("\"Email them now\" off makes only the link; Resend retires the older link; Withdraw archives the entry and frees its code", { skip }, async () => {
  const b = await pre.addPrebuiltCreator({ email: "mira@example.com", instagram: "mira.glow", code: "MIRAGLOW", emailNow: false }, "team@example.com", ORIGIN);
  assert.equal(b.ok, true);
  if (!b.ok) return;
  const shown = (await store.prebuildForInvite(b.inviteId))!;
  assert.equal(shown.invite.emailStatus, "failed");
  assert.equal(shown.invite.emailError, "You chose to send this one yourself.");
  assert.equal(shown.invite.linkKind, "plain");
  assert.equal(shown.pre.presetWord, "miraglow");

  const again = await svc.inviteFromWaitlist(shown.entry.id, b.inviteId, ORIGIN); // Resend, from the Waitlist page
  assert.equal(again.ok, true);
  assert.equal((await db.select().from(s.keyInvites).where(eq(s.keyInvites.id, b.inviteId)))[0].status, "revoked", "one working link");

  assert.deepEqual(await pre.withdrawPrebuiltCreator(shown.pre.id), { ok: true, message: "Withdrawn. Their Key no longer works, and their code and link word are free again." });
  const [entry] = await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.id, shown.entry.id));
  assert.equal(entry.status, "declined", "archived, never deleted");
  assert.equal((await db.select().from(s.keyInvites).where(eq(s.keyInvites.waitlistId, shown.entry.id))).filter((i: { status: string }) => i.status === "open").length, 0);
  assert.equal((await pre.addPrebuiltCreator({ email: "other@example.com", code: "miraglow", emailNow: false }, "team@example.com", ORIGIN)).ok, true, "the code is free again");
  assert.equal((await pre.addPrebuiltCreator({ email: "mira@example.com", code: "MIRASHINE", emailNow: false }, "team@example.com", ORIGIN)).ok, true, "the same email can be added again");
  assert.equal((await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, "mira@example.com"))).length, 1, "on the same entry");
  // Someone who has joined cannot be withdrawn.
  const joined = (await store.prebuildMaps()).byMember.get(ids.sunny)!;
  assert.equal((await pre.withdrawPrebuiltCreator(joined.id)).ok, false);
});
