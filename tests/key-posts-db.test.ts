/**
 * My posts against a real (in-memory) Postgres: the per-post numbers match the
 * Submit tracker's own query for the same post, the SQL order and Live filter
 * match the pure rules, and End link / Turn back on are owner-only, refuse the
 * main code, and are safe to tap twice.
 *
 * Uses PGlite when it is installed (`npm install --no-save @electric-sql/pglite`);
 * without it these tests are skipped, never failed. Shopify is always the mock
 * here (NODE_ENV=test), so nothing leaves the machine.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { bestPost, comparePosts, mainIsBest, postLinkState } from "../src/lib/key/posts";

type Svc = typeof import("../src/lib/key/service");
type Posts = typeof import("../src/lib/key/posts-service");
type Schema = typeof import("../src/db/schema");

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

const NOW = new Date("2026-12-06T20:00:00Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);
const BOTTLE = 3_420;

let pg: { exec(sql: string): Promise<unknown>; close(): Promise<void> };
let db: any;
let s: Schema;
let svc: Svc;
let posts: Posts;
let shopifyLog: Array<{ op: string; detail: string }>;

const ids: Record<string, string> = {};
const links: Record<string, string> = {};

before(async () => {
  if (!pglite) return;
  const { drizzle } = require("drizzle-orm/pglite");
  s = require("../src/db/schema");
  pg = new pglite.PGlite();
  db = drizzle(pg, { schema: s });
  const dir = path.join(__dirname, "..", "drizzle");
  for (const f of fs.readdirSync(dir).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort()) {
    for (const stmt of fs.readFileSync(path.join(dir, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt);
  }
  // The services import { db } from "@/db" (Neon). Hand them this database instead, before they load.
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  svc = require("../src/lib/key/service");
  posts = require("../src/lib/key/posts-service");
  shopifyLog = require("../src/lib/key/adapters").mockShopifyLog;

  const member = async (no: number, vanity: string) => {
    const [m] = await db.insert(s.keyMembers).values({ clerkUserId: `t_${vanity}`, memberNo: no, vanity, status: "active", tiktokHandle: vanity }).returning();
    const [main] = await db.insert(s.keyLinks).values({ memberId: m.id, slug: vanity, code: vanity.toUpperCase(), shopifyDiscountId: `mock-discount-${vanity.toUpperCase()}` }).returning();
    ids[vanity] = m.id;
    links[vanity] = main.id;
    return m;
  };
  const post = async (vanity: string, num: number, v: { made: Date; status?: string; expired?: boolean; disabled?: string; locked?: boolean }) => {
    const code = `${vanity.toUpperCase()}${num}`;
    const [l] = await db
      .insert(s.keyLinks)
      .values({ memberId: ids[vanity], slug: `${vanity}/${num}`, code, postNumber: num, shopifyDiscountId: `mock-discount-${code}`, createdAt: v.made, expiresAt: v.expired ? ago(1) : new Date(NOW.getTime() + 20 * DAY), disabledAt: v.disabled ? ago(2) : null, disabledReason: v.disabled ?? null })
      .returning();
    const locked = v.locked ?? true;
    const [p] = await db
      .insert(s.keyPosts)
      .values({ memberId: ids[vanity], linkId: l.id, postNumber: num, status: v.status ?? "submitted", tiktokUrl: locked ? `https://www.tiktok.com/@${vanity}/video/${num}` : null, tiktokLocked: locked, submittedAt: locked ? v.made : null, createdAt: v.made })
      .returning();
    ids[`${vanity}/${num}`] = p.id;
    links[`${vanity}/${num}`] = l.id;
  };
  let ext = 0;
  const sale = async (slug: string | null, vanity: string, bottles: number, v: Record<string, unknown> = {}) => {
    ext++;
    const source = (v.source as string) ?? "shopify";
    await db.insert(s.keyAttributedOrders).values({
      source,
      externalId: `t-${ext}`,
      shopifyOrderId: source === "ulta_receipt" ? null : `59${ext}`,
      memberId: ids[vanity],
      postId: slug ? ids[slug] : null,
      linkId: slug ? links[slug] : links[vanity],
      matchedBy: source === "ulta_receipt" ? "receipt" : source === "adjustment" ? "refund" : "link",
      netCents: bottles * BOTTLE,
      bottles,
      commissionCents: Math.round(bottles * BOTTLE * 0.15),
      orderedAt: ago(3),
      ...v,
    });
  };

  await member(1, "jules");
  await member(2, "dani");
  const [payout] = await db.insert(s.keyPayouts).values({ memberId: ids.jules, kind: "earnings", method: "paypal", cashCents: 100, status: "paid" }).returning();

  await post("jules", 1, { made: ago(12) });
  await post("jules", 2, { made: ago(10) });
  await post("jules", 3, { made: ago(40), expired: true, status: "approved" });
  await post("jules", 4, { made: ago(9), disabled: "disabled" });
  await post("jules", 5, { made: ago(1), status: "draft", locked: false }); // untouched draft: not a post yet
  await post("jules", 6, { made: ago(1), status: "draft", locked: false }); // draft that already sold
  await post("jules", 7, { made: ago(6) });
  await post("jules", 8, { made: ago(5) });
  await post("dani", 1, { made: ago(4) });

  // jules/1: two orders (one already paid), a receipt, a refund, plus a held and a rejected order that count nowhere.
  await sale("jules/1", "jules", 3, { payoutId: payout.id });
  await sale("jules/1", "jules", 2);
  await sale("jules/1", "jules", 1, { source: "ulta_receipt" });
  await sale("jules/1", "jules", -1, { source: "adjustment", netCents: -BOTTLE, commissionCents: -513 });
  await sale("jules/1", "jules", 9, { status: "held" });
  await sale("jules/1", "jules", 9, { status: "rejected" });
  // jules/2: nothing. jules/3 (expired): one order. jules/4 (switched off by LBH): two receipts.
  await sale("jules/3", "jules", 2);
  await sale("jules/4", "jules", 1, { source: "ulta_receipt" });
  await sale("jules/4", "jules", 1, { source: "ulta_receipt" });
  await sale("jules/6", "jules", 1);
  // jules/7: the clear best. jules/8: ties jules/1 on bottles (5); with its in-store bonus it earned more, so it sorts above it.
  await sale("jules/7", "jules", 12);
  await sale("jules/8", "jules", 5, { commissionCents: 100 });
  // An approved in-store video on jules/8 (the bonus row is what the Back Room's approve writes), and a declined one on jules/2.
  await db.insert(s.keyInstoreVideos).values({ memberId: ids.jules, postId: ids["jules/2"], storeNum: "33", store: "Ulta #33 · Scottsdale, AZ", status: "declined", bonusCents: 20_000, declineReason: "Not filmed in the store.", createdAt: ago(4) });
  await db.insert(s.keyInstoreVideos).values({ memberId: ids.jules, postId: ids["jules/8"], storeNum: "33", store: "Ulta #33 · Scottsdale, AZ", status: "approved", bonusCents: 20_000, createdAt: ago(3) });
  await db.insert(s.keyAttributedOrders).values({ source: "instore_video", externalId: ids.jules, memberId: ids.jules, postId: ids["jules/8"], matchedBy: "bonus", netCents: 0, bottles: 0, commissionCents: 20_000, orderedAt: ago(3) });
  // Main-link sales and another member's sales never land on these posts.
  await sale(null, "jules", 30);
  await sale("dani/1", "dani", 4);
  // More on Jules' main link: an Ulta receipt sent on her general receipt page (no ?p=), a refund, and a held order that counts nowhere.
  await sale(null, "jules", 2, { source: "ulta_receipt", commissionCents: 1_710 });
  await sale(null, "jules", -1, { source: "adjustment", netCents: -BOTTLE, commissionCents: -513 });
  await sale(null, "jules", 7, { status: "held" });
  // Bonuses that are not sales: a Quarterly Bonus (cash), an older invite bonus (flat store credit) and a new one (cash since Dec 8 2026;
  // she takes store credit, so its credit value carries the usual +25%, which must not be counted on top of the cash), as the payout rows Home reads.
  await db.insert(s.keyPayouts).values({ memberId: ids.jules, kind: "quarterly_bonus", period: "2026-Q3", method: "paypal", cashCents: 5_000, status: "pending" });
  await db.insert(s.keyPayouts).values({ memberId: ids.jules, kind: "invite_bonus", method: "store_credit", cashCents: 0, creditCents: 5_000, status: "pending" });
  await db.insert(s.keyPayouts).values({ memberId: ids.jules, kind: "invite_bonus", period: "invited-creator", method: "store_credit", cashCents: 5_000, creditCents: 6_250, status: "pending" });
  // A creator with sales on her main link only (no post at all), and a brand-new one with nothing.
  await member(3, "solo");
  await sale(null, "solo", 3);
  await sale(null, "solo", 1, { source: "ulta_receipt", commissionCents: 855 });
  await member(4, "fresh");
});

after(async () => {
  if (pg) await pg.close();
});

const numbers = (rows: Array<{ post: { postNumber: number } }>) => rows.map((r) => r.post.postNumber);

test("per-post numbers are the Submit tracker's numbers for the same post", { skip }, async () => {
  const { rows } = await posts.listMemberPostRows(ids.jules, { tab: "all", sort: "new", limit: 50, now: NOW });
  assert.deepEqual(numbers(rows), [8, 7, 6, 4, 3, 2, 1]); // the untouched draft (5) is not a post yet
  for (const r of rows) assert.deepEqual(r.stats, await svc.postStats(r.post.id), `post ${r.post.postNumber}`);
  const one = rows.find((r) => r.post.postNumber === 1)!;
  // 3 + 2 + 1 receipt − 1 refunded; held and rejected orders count nowhere.
  assert.deepEqual(one.stats, { ordered: 2, receipts: 1, bottles: 5, cashCents: 1_539 + 1_026 + 513 - 513, orderedCents: 2_052, receiptCents: 513, anyPaid: true });
  assert.deepEqual(one.split, { linkBottles: 4, receiptBottles: 1, videoCents: 0, rightsCents: 0 });
  const zero = rows.find((r) => r.post.postNumber === 2)!;
  assert.deepEqual(zero.stats, { ordered: 0, receipts: 0, bottles: 0, cashCents: 0, orderedCents: 0, receiptCents: 0, anyPaid: false });
  const four = rows.find((r) => r.post.postNumber === 4)!;
  assert.deepEqual(four.split, { linkBottles: 0, receiptBottles: 2, videoCents: 0, rightsCents: 0 });
  assert.equal(four.stats.receiptCents, 1_026);
  // An approved in-store video: its bonus is on the post's "earned" (as on the tracker) and adds no bottles.
  const eight = rows.find((r) => r.post.postNumber === 8)!;
  assert.deepEqual(eight.stats, { ordered: 1, receipts: 0, bottles: 5, cashCents: 100 + 20_000, orderedCents: 100, receiptCents: 0, anyPaid: false });
  assert.deepEqual(eight.split, { linkBottles: 5, receiptBottles: 0, videoCents: 20_000, rightsCents: 0 });
  for (const r of rows) {
    assert.equal(r.split.linkBottles + r.split.receiptBottles, r.stats.bottles);
    assert.equal(r.stats.orderedCents + r.stats.receiptCents + r.split.videoCents, r.stats.cashCents);
  }
  // In-store video state per post: approved on 8, waiting on 2 is not possible at once (one live per creator), declined on 2.
  assert.deepEqual(eight.inStore, { status: "approved", store: "Ulta #33 · Scottsdale, AZ", declineReason: null });
  assert.deepEqual(zero.inStore, { status: "declined", store: "Ulta #33 · Scottsdale, AZ", declineReason: "Not filmed in the store." });
  assert.equal(one.inStore, null);
});

test("another member's posts and numbers never show", { skip }, async () => {
  const { rows } = await posts.listMemberPostRows(ids.dani, { tab: "all", sort: "best", limit: 50, now: NOW });
  assert.deepEqual(numbers(rows), [1]);
  assert.equal(rows[0].stats.bottles, 4);
  const none = await posts.listMemberPostRows("00000000-0000-4000-8000-000000000000", { tab: "all", sort: "best", now: NOW });
  assert.deepEqual(none, { rows: [], more: false, top: null });
});

test("Best sorts by Bottles Sold and marks one top post; Newest sorts by post", { skip }, async () => {
  const best = await posts.listMemberPostRows(ids.jules, { tab: "all", sort: "best", limit: 50, now: NOW });
  assert.deepEqual(numbers(best.rows), [7, 8, 1, 4, 3, 6, 2]); // 8 and 1 tie on 5 bottles: 8 earned more. 4 and 3 tie on both: the newer post first
  const flat = best.rows.map((r) => ({ postNumber: r.post.postNumber, bottles: r.stats.bottles, cashCents: r.stats.cashCents }));
  assert.deepEqual(flat, [...flat].sort(comparePosts("best")));
  assert.deepEqual(numbers(best.rows.filter((r) => r.best)), [7]);
  assert.equal(bestPost(flat)?.postNumber, 7);
  const newest = await posts.listMemberPostRows(ids.jules, { tab: "all", sort: "new", limit: 50, now: NOW });
  assert.deepEqual(numbers(newest.rows.filter((r) => r.best)), [7]); // the marker does not move with the sort
  // The marker is worked out before paging, so it is right even when only part of the list is loaded.
  const page = await posts.listMemberPostRows(ids.jules, { tab: "all", sort: "new", limit: 2, now: NOW });
  assert.deepEqual(numbers(page.rows), [8, 7]);
  assert.equal(page.more, true);
  assert.deepEqual(numbers(page.rows.filter((r) => r.best)), [7]);
  const all = await posts.listMemberPostRows(ids.jules, { tab: "all", sort: "new", limit: 7, now: NOW });
  assert.equal(all.more, false);
});

test("Live holds only links that still work; the rest are ended or expired", { skip }, async () => {
  const all = await posts.listMemberPostRows(ids.jules, { tab: "all", sort: "new", limit: 50, now: NOW });
  const state = Object.fromEntries(all.rows.map((r) => [r.post.postNumber, postLinkState(r.link, NOW)]));
  assert.deepEqual(state, { 1: "live", 2: "live", 3: "expired", 4: "ended", 6: "live", 7: "live", 8: "live" });
  const live = await posts.listMemberPostRows(ids.jules, { tab: "live", sort: "new", limit: 50, now: NOW });
  assert.deepEqual(numbers(live.rows), numbers(all.rows.filter((r) => postLinkState(r.link, NOW) === "live")));
  const sum = await posts.memberPostsSummary(ids.jules, NOW);
  const add = (rows: typeof all.rows) => ({ count: rows.length, bottles: rows.reduce((t, r) => t + r.stats.bottles, 0), cashCents: rows.reduce((t, r) => t + r.stats.cashCents, 0) });
  assert.deepEqual(sum, { live: add(live.rows), all: add(all.rows) });
  assert.equal(sum.all.bottles, 5 + 2 + 2 + 1 + 12 + 5); // the 30 main-link bottles are not on a post
  assert.equal(sum.all.cashCents, all.rows.reduce((t, r) => t + r.stats.cashCents, 0));
});

test("Main link row: everything not on a post, and the All header equals what Home shows", { skip }, async () => {
  const over = await posts.memberPostsOverview(ids.jules, NOW);
  // 30 bottles ordered + 2 on a receipt with no post − 1 refunded; the held order counts nowhere.
  assert.deepEqual(over.main.stats, { ordered: 1, receipts: 1, bottles: 31, cashCents: 15_390 + 1_710 - 513, orderedCents: 15_390 - 513, receiptCents: 1_710, anyPaid: false });
  assert.deepEqual(over.main.split, { linkBottles: 29, receiptBottles: 2, videoCents: 0, rightsCents: 0 });
  assert.deepEqual(over.bonuses, { quarterlyCents: 5_000, inviteCashCents: 5_000, inviteCreditCents: 5_000 });

  const all = await posts.listMemberPostRows(ids.jules, { tab: "all", sort: "best", limit: 50, now: NOW });
  const live = await posts.listMemberPostRows(ids.jules, { tab: "live", sort: "best", limit: 50, now: NOW });
  const add = (rows: typeof all.rows) => ({ bottles: rows.reduce((t, r) => t + r.stats.bottles, 0), cashCents: rows.reduce((t, r) => t + r.stats.cashCents, 0) });

  // The header is the rows on screen, added up: Main link + posts (+ the Bonuses block, in All's Earned).
  assert.deepEqual(over.header.all, { bottles: over.main.stats.bottles + add(all.rows).bottles, cashCents: over.main.stats.cashCents + add(all.rows).cashCents + 15_000 });
  assert.deepEqual(over.header.live, { bottles: over.main.stats.bottles + add(live.rows).bottles, cashCents: over.main.stats.cashCents + add(live.rows).cashCents });

  // …and All is exactly what Home shows this member: "All time" Bottles Sold, and "Earned".
  const home = await svc.memberEarnings(ids.jules, NOW);
  assert.equal(over.header.all.bottles, await svc.memberBottles(ids.jules));
  assert.equal(over.header.all.cashCents, home.totalCents);
  assert.equal(over.header.all.bottles, 58);
  // The Bonuses block is Home's own two bonus lines; the in-store video bonus stays on its post (it is on the sales ledger, as on the tracker).
  assert.equal(over.bonuses.quarterlyCents, home.bonusCents);
  assert.equal(over.bonuses.inviteCreditCents, home.inviteCreditCents);
  assert.equal(over.bonuses.inviteCashCents, home.inviteCashCents);
  assert.equal(home.inviteOnTheWayCents, 5_000, "approved, not paid yet: on the way");
  assert.equal(all.rows.find((r) => r.post.postNumber === 8)!.split.videoCents, 20_000);

  // The best post in the tab comes back even when it is not on the loaded page; the Main link (31) outsells it (12).
  assert.deepEqual(all.top, { bottles: 12, cashCents: 6_156 });
  const page = await posts.listMemberPostRows(ids.jules, { tab: "all", sort: "new", limit: 1, now: NOW });
  assert.deepEqual(page.top, all.top);
  assert.equal(mainIsBest(over.main.stats, all.top), true);

  // Main-link sales only, no post: one row's worth of numbers, still equal to Home.
  const solo = await posts.memberPostsOverview(ids.solo, NOW);
  assert.deepEqual({ live: solo.live, all: solo.all }, { live: { count: 0, bottles: 0, cashCents: 0 }, all: { count: 0, bottles: 0, cashCents: 0 } });
  assert.deepEqual(solo.main.stats, { ordered: 1, receipts: 1, bottles: 4, cashCents: 1_539 + 855, orderedCents: 1_539, receiptCents: 855, anyPaid: false });
  assert.deepEqual(solo.header.all, solo.header.live);
  assert.equal(solo.header.all.bottles, await svc.memberBottles(ids.solo));
  assert.equal(solo.header.all.cashCents, (await svc.memberEarnings(ids.solo, NOW)).totalCents);
  assert.deepEqual(await posts.listMemberPostRows(ids.solo, { tab: "all", sort: "best", now: NOW }), { rows: [], more: false, top: null });
  assert.equal(mainIsBest(solo.main.stats, null), true);

  // Brand new: zeros everywhere, and nothing is "Best".
  const fresh = await posts.memberPostsOverview(ids.fresh, NOW);
  assert.deepEqual(fresh.header, { live: { bottles: 0, cashCents: 0 }, all: { bottles: 0, cashCents: 0 } });
  assert.equal(await svc.memberBottles(ids.fresh), 0);
  assert.equal((await svc.memberEarnings(ids.fresh, NOW)).totalCents, 0);
  assert.equal(mainIsBest(fresh.main.stats, null), false);

  // Another member's Main link never carries Jules' sales.
  const dani = await posts.memberPostsOverview(ids.dani, NOW);
  assert.equal(dani.main.stats.bottles, 0);
  assert.equal(dani.header.all.bottles, await svc.memberBottles(ids.dani));
  assert.equal(dani.header.all.cashCents, (await svc.memberEarnings(ids.dani, NOW)).totalCents);
});

test("End link: only the owner, never the main code, safe to tap twice, sales stay", { skip }, async () => {
  const linkRow = async (key: string) => (await db.select().from(s.keyLinks).where(require("drizzle-orm").eq(s.keyLinks.id, links[key])))[0];
  const offCalls = (code: string) => shopifyLog.filter((l) => l.op === "deactivateDiscountCode" && l.detail === `mock-discount-${code}`).length;

  // Someone else's post, a made-up id, and junk: nothing happens.
  assert.deepEqual(await posts.endPostLink(ids.dani, ids["jules/7"], NOW), { ok: false, reason: "not_found" });
  assert.deepEqual(await posts.endPostLink(ids.jules, "00000000-0000-4000-8000-000000000000", NOW), { ok: false, reason: "not_found" });
  assert.deepEqual(await posts.endPostLink(ids.jules, "'; drop table key_links; --", NOW), { ok: false, reason: "not_found" });
  assert.deepEqual(await posts.endPostLink(ids.jules, undefined, NOW), { ok: false, reason: "not_found" });
  assert.equal((await linkRow("jules/7")).disabledAt, null);

  // Not live: expired, or switched off by Laurel Bath House.
  assert.deepEqual(await posts.endPostLink(ids.jules, ids["jules/3"], NOW), { ok: false, reason: "not_live" });
  assert.deepEqual(await posts.endPostLink(ids.jules, ids["jules/4"], NOW), { ok: false, reason: "not_live" });

  const before = await svc.postStats(ids["jules/7"]);
  assert.deepEqual(await svc.resolveSlug("jules/7", NOW), { slug: "jules/7", code: "JULES7", active: true, expiresAt: (await linkRow("jules/7")).expiresAt });

  // Two taps at once, then a third: one switch-off, every answer is "ended".
  const [a, b] = await Promise.all([posts.endPostLink(ids.jules, ids["jules/7"], NOW), posts.endPostLink(ids.jules, ids["jules/7"], NOW)]);
  const c = await posts.endPostLink(ids.jules, ids["jules/7"], NOW);
  for (const r of [a, b, c]) assert.equal(r.ok && r.postNumber === 7 && r.code === "JULES7", true);
  assert.equal([a, b, c].filter((r) => r.ok && r.changed).length, 1);
  assert.equal(offCalls("JULES7"), 1);
  const ended = await linkRow("jules/7");
  assert.ok(ended.disabledAt);
  assert.equal(ended.disabledReason, "member");
  assert.equal(postLinkState(ended, NOW), "ended_by_you");
  assert.equal(await svc.resolveSlug("jules/7", NOW), null); // the link stops resolving, like an admin disable
  assert.deepEqual(await svc.postStats(ids["jules/7"]), before); // sales already made stay
  assert.deepEqual(numbers((await posts.listMemberPostRows(ids.jules, { tab: "live", sort: "new", now: NOW })).rows), [8, 6, 2, 1]);

  // The main link is untouched, and can never be ended here — even if a post row were pointed at it.
  assert.equal((await linkRow("jules")).disabledAt, null);
  await db.insert(s.keyPosts).values({ id: "00000000-0000-4000-8000-0000000000aa", memberId: ids.jules, linkId: links.jules, postNumber: 90, status: "submitted" });
  assert.deepEqual(await posts.endPostLink(ids.jules, "00000000-0000-4000-8000-0000000000aa", NOW), { ok: false, reason: "main" });
  assert.deepEqual(await posts.resumePostLink(ids.jules, "00000000-0000-4000-8000-0000000000aa", NOW), { ok: false, reason: "main" });
  // …and a post row pointed at another member's link reaches nothing.
  await db.insert(s.keyPosts).values({ id: "00000000-0000-4000-8000-0000000000bb", memberId: ids.jules, linkId: links["dani/1"], postNumber: 91, status: "submitted" });
  assert.deepEqual(await posts.endPostLink(ids.jules, "00000000-0000-4000-8000-0000000000bb", NOW), { ok: false, reason: "no_link" });
  assert.equal((await linkRow("jules")).disabledAt, null);
  assert.equal((await linkRow("dani/1")).disabledAt, null);
  assert.equal(offCalls("JULES") + offCalls("DANI1"), 0);
  await db.delete(s.keyPosts).where(require("drizzle-orm").inArray(s.keyPosts.postNumber, [90, 91]));
});

test("Turn back on: only your own End link, only before the code's end date, safe to tap twice", { skip }, async () => {
  const { eq } = require("drizzle-orm");
  const linkRow = async (key: string) => (await db.select().from(s.keyLinks).where(eq(s.keyLinks.id, links[key])))[0];
  const onCalls = (code: string) => shopifyLog.filter((l) => l.op === "reactivateDiscountCode" && l.detail === `mock-discount-${code}`).length;

  // jules/7 was ended by Jules in the test above.
  assert.deepEqual(await posts.resumePostLink(ids.dani, ids["jules/7"], NOW), { ok: false, reason: "not_found" });
  assert.deepEqual(await posts.resumePostLink(ids.jules, ids["jules/4"], NOW), { ok: false, reason: "not_yours" }); // switched off by LBH
  assert.deepEqual(await posts.resumePostLink(ids.jules, ids["jules/3"], NOW), { ok: false, reason: "expired" });
  assert.ok((await linkRow("jules/4")).disabledAt);
  // Past the code's own end date there is nothing to turn back on.
  const late = new Date(NOW.getTime() + 21 * DAY);
  assert.deepEqual(await posts.resumePostLink(ids.jules, ids["jules/7"], late), { ok: false, reason: "expired" });
  assert.ok((await linkRow("jules/7")).disabledAt);
  assert.equal(onCalls("JULES7"), 0);

  const [a, b] = await Promise.all([posts.resumePostLink(ids.jules, ids["jules/7"], NOW), posts.resumePostLink(ids.jules, ids["jules/7"], NOW)]);
  const c = await posts.resumePostLink(ids.jules, ids["jules/7"], NOW);
  for (const r of [a, b, c]) assert.equal(r.ok && r.postNumber === 7, true);
  assert.equal([a, b, c].filter((r) => r.ok && r.changed).length, 1);
  const on = await linkRow("jules/7");
  assert.equal(on.disabledAt, null);
  assert.equal(on.disabledReason, null);
  assert.equal(postLinkState(on, NOW), "live");
  assert.equal((await svc.resolveSlug("jules/7", NOW))?.code, "JULES7");
  assert.deepEqual(numbers((await posts.listMemberPostRows(ids.jules, { tab: "live", sort: "new", now: NOW })).rows), [8, 7, 6, 2, 1]);
  // It can be ended again afterwards.
  const again = await posts.endPostLink(ids.jules, ids["jules/7"], NOW);
  assert.equal(again.ok && again.changed, true);
});

test("a post by its number is only ever the member's own", { skip }, async () => {
  assert.equal((await posts.memberPostByNumber(ids.jules, "3"))?.id, ids["jules/3"]);
  assert.equal((await posts.memberPostByNumber(ids.dani, "3")), null);
  assert.equal((await posts.memberPostByNumber(ids.dani, "1"))?.id, ids["dani/1"]);
  for (const bad of ["", "abc", "3; drop", "-1", "1.5", undefined, null, "999999"]) assert.equal(await posts.memberPostByNumber(ids.jules, bad), null);
});
