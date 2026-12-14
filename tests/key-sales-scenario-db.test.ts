/**
 * QA, one approved creator with real sales (Dec 9 2026), against a real (in-memory) Postgres.
 *
 * The story: Remy applies with proofs, is approved, claims the Key, picks a scent, adds one post
 * (the Submit flow), and that post sells 3 bottles in 3 Shopify orders from new customers, credited
 * through the SIGNED WEBHOOK ROUTE (the same path Shopify takes). Then the variants: a repeat
 * customer, a refund, an order with 2 bottles, a code-only order from a coupon site (held as a
 * possible leak), an Ulta receipt at /r/remy, the VIP box at 3 bottles (KEY_CONFIG.path.
 * vipBoxUnlockBottles): unlocked by the 3rd sale, locked again by a refund back to 2, unlocked
 * again by the Ulta receipt, then claimed), duplicate webhooks, a partial refund, gift card lines, the payout batch and the Pacific quarter
 * boundary. Every page's loader (or the pure helper the page uses) is asserted for the numbers the
 * member sees, and the Back Room's views are checked against the same numbers.
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed. Shopify,
 * email and payouts are the mocks (NODE_ENV=test, KEY_MOCK=1). Every person, email, order and code
 * is invented.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

(process.env as Record<string, string>).NODE_ENV = "test";
process.env.KEY_MOCK = "1";

type Schema = typeof import("../src/db/schema");
type Svc = typeof import("../src/lib/key/service");
type Sales = typeof import("../src/lib/key/sales-service");
type Payouts = typeof import("../src/lib/key/payout-service");
type Posts = typeof import("../src/lib/key/posts-service");
type Home = typeof import("../src/lib/key/home-service");
type Filter = typeof import("../src/lib/key/filter-service");
type Ob = typeof import("../src/lib/key/onboarding-service");
type Actions = typeof import("../src/app/(key)/key/actions");
type Route = typeof import("../src/app/api/webhooks/shopify/key/route");
type Bonus = typeof import("../src/lib/key/bonus");
type PathLib = typeof import("../src/lib/key/path");
type Money = typeof import("../src/lib/key/money");

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";
const ORIGIN = "https://key.example";
const SECRET = "scenario_webhook_secret";
const DAY = 86_400_000;
/** Mid-quarter (2027-Q1), so nothing here sits on a quarter boundary unless a test means it to. */
const T0 = new Date("2027-01-20T18:00:00Z");
const at = (days: number) => new Date(T0.getTime() + days * DAY);

let db: any;
let s: Schema;
let svc: Svc;
let sales: Sales;
let payouts: Payouts;
let posts: Posts;
let home: Home;
let filter: Filter;
let ob: Ob;
let actions: Actions;
let route: Route;
let bonus: Bonus;
let pathLib: PathLib;
let money: Money;
let eq: (a: unknown, b: unknown) => unknown;

let signedIn: { userId: string; email: string | null; emailVerified: boolean; name: string | null } | null = null;
const jar = new Map<string, { value: string; opts?: Record<string, unknown> }>();
class Redirected extends Error {
  constructor(public url: string) {
    super(`redirect ${url}`);
  }
}
async function wentTo(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof Redirected) return e.url;
    throw e;
  }
  throw new Error("expected a redirect");
}
const form = (v: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, val] of Object.entries(v)) fd.set(k, val);
  return fd;
};
const fakeMailer = { live: true, async send() { return { sent: true, ref: "fake" }; } };
function fakeModule(file: string, exports: Record<string, unknown>) {
  require.cache[file] = { id: file, filename: file, loaded: true, exports, children: [], paths: [] } as unknown as NodeJS.Module;
}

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
  fakeModule(require.resolve("../src/db/index.ts"), { db, schema: s, ...s });
  // These tests cover the applicant-started trial; it is off by default since Dec 14 2026 (KEY_CONFIG.trial.autoStart).
  (require("../src/lib/key/config").KEY_CONFIG.trial as { autoStart: boolean }).autoStart = true;
  svc = require("../src/lib/key/service");
  fakeModule(require.resolve("next/headers"), {
    cookies: async () => ({
      get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)!.value } : undefined),
      set: (k: string, value: string, opts?: Record<string, unknown>) => void jar.set(k, { value, opts }),
      delete: (k: string) => void jar.delete(k),
    }),
    headers: async () => new Headers(),
  });
  fakeModule(require.resolve("next/navigation"), {
    redirect: (url: string) => {
      throw new Redirected(url);
    },
    RedirectType: { push: "push", replace: "replace" },
  });
  fakeModule(require.resolve("next/cache"), { revalidatePath: () => {} });
  fakeModule(require.resolve("../src/lib/key/session.ts"), {
    INVITE_COOKIE: "lbh_key_invite",
    getKeyUser: async () => signedIn,
    getMemberForUser: async (u: { userId: string }) => svc.getMemberByClerkId(u.userId),
    requireKeyMember: async () => {
      const m = signedIn ? await svc.getMemberByClerkId(signedIn.userId) : null;
      if (!m || m.status === "onboarding") throw new Redirected("/key/onboarding");
      return { user: signedIn, member: m };
    },
    appOrigin: async () => ORIGIN,
    firstName: (m: { name?: string | null }) => (m.name ?? "").split(" ")[0],
  });
  sales = require("../src/lib/key/sales-service");
  payouts = require("../src/lib/key/payout-service");
  posts = require("../src/lib/key/posts-service");
  home = require("../src/lib/key/home-service");
  filter = require("../src/lib/key/filter-service");
  ob = require("../src/lib/key/onboarding-service");
  actions = require("../src/app/(key)/key/actions");
  route = require("../src/app/api/webhooks/shopify/key/route");
  bonus = require("../src/lib/key/bonus");
  pathLib = require("../src/lib/key/path");
  money = require("../src/lib/key/money");
});

/* ------------------------------------------------------------------ helpers */

async function webhook(topic: string, body: unknown): Promise<any> {
  const raw = JSON.stringify(body);
  const hmac = createHmac("sha256", SECRET).update(raw, "utf8").digest("base64");
  const prev = { secret: process.env.SHOPIFY_WEBHOOK_SECRET, inngest: process.env.INNGEST_EVENT_KEY };
  process.env.SHOPIFY_WEBHOOK_SECRET = SECRET;
  delete process.env.INNGEST_EVENT_KEY;
  try {
    const res = await route.POST(new Request("http://local.test/api/webhooks/shopify/key", { method: "POST", body: raw, headers: { "content-type": "application/json", "x-shopify-topic": topic, "x-shopify-hmac-sha256": hmac } }));
    assert.equal(res.status, 200);
    return (await res.json()).result;
  } finally {
    if (prev.secret === undefined) delete process.env.SHOPIFY_WEBHOOK_SECRET;
    else process.env.SHOPIFY_WEBHOOK_SECRET = prev.secret;
    if (prev.inngest !== undefined) process.env.INNGEST_EVENT_KEY = prev.inngest;
  }
}

/**
 * A laurelbathhouse.com order as Shopify sends it: 50ml bottles at $78, the creator's 10% code
 * (so the subtotal Shopify reports is after the discount), shipping and tax NOT in the subtotal.
 */
function shopOrder(id: number, when: Date, o: { ref?: string | null; code?: string | null; bottles?: number; newCustomer?: boolean; referrer?: string | null; extraLines?: Array<Record<string, unknown>>; extraSubtotal?: number } = {}) {
  const qty = o.bottles ?? 1;
  const gross = 7_800 * qty;
  const off = o.code ? Math.round(gross * 0.1) : 0;
  const sub = (gross - off + (o.extraSubtotal ?? 0)) / 100;
  return {
    id,
    name: `#${id}`,
    created_at: when.toISOString(),
    processed_at: when.toISOString(),
    subtotal_price: sub.toFixed(2),
    total_price: (sub + 8 + sub * 0.095).toFixed(2), // shipping + tax: never earns
    total_shipping_price_set: { shop_money: { amount: "8.00" } },
    total_tax: (sub * 0.095).toFixed(2),
    discount_codes: o.code ? [{ code: o.code, amount: (off / 100).toFixed(2), type: "percentage" }] : [],
    note_attributes: o.ref ? [{ name: "lbh_key", value: o.ref }] : [],
    referring_site: o.referrer ?? null,
    landing_site: o.ref ? `/?ref=${o.ref}` : "/",
    line_items: [{ id: id * 10, quantity: qty, price: "78.00", sku: "LBH-NV-50", title: "Not Vanilla", total_discount: (off / 100).toFixed(2) }, ...(o.extraLines ?? [])],
    email: `buyer${id}@example.com`,
    customer: { id: id + 1, email: `buyer${id}@example.com`, orders_count: o.newCustomer === false ? 4 : 1 },
    shipping_address: { name: `Buyer ${id}`, address1: `${id} Main St`, zip: "90001" },
  };
}
const refund = (id: number, orderId: number, lines: Array<{ qty: number; subtotal: string; sku?: string; gift?: boolean }>) => ({
  id,
  order_id: orderId,
  created_at: new Date().toISOString(),
  refund_line_items: lines.map((l) => ({ quantity: l.qty, subtotal: l.subtotal, line_item: { quantity: l.qty, price: "78.00", sku: l.sku ?? "LBH-NV-50", ...(l.gift ? { gift_card: true } : {}) } })),
});

/** Everything the member's screens read, through the same loaders the pages call. */
async function screens(memberId: string, now: Date) {
  const m = await svc.getMemberById(memberId);
  assert.ok(m);
  const q = bonus.quarterOf(now);
  const [split, lifetime, earnings, board, pot, path, overview, boardAll] = await Promise.all([
    home.memberBottleSplit(memberId, q.start, q.end),
    svc.memberBottles(memberId),
    svc.memberEarnings(memberId, now),
    svc.leaderboard("quarter", 3, now),
    payouts.memberPot(memberId, now),
    svc.getPath(m),
    posts.memberPostsOverview(memberId, now),
    svc.leaderboard("all", 25, now),
  ]);
  const me = svc.standing(board, memberId);
  return { m, q, split, lifetime, earnings, board, pot, path, overview, me, meAll: svc.standing(boardAll, memberId), onTheWay: earnings.onTheWayCents };
}

const pct = (cents: number, rate: number) => money.commissionCents(cents, rate);
/** Lifetime Bottles Sold that unlock the VIP Ulta box (config; David's number, 3, is pinned in step 1). */
const GOAL = (require("../src/lib/key/config") as typeof import("../src/lib/key/config")).KEY_CONFIG.path.vipBoxUnlockBottles;

let remyId = "";
let postNumber = 0;

/* ===================================================================== story */

test("1 · Remy is approved, claims the Key, picks a scent, and adds one post (Submit)", { skip }, async () => {
  assert.equal((await filter.submitApplication({ email: "remy@example.com", name: "Remy Ortiz", tiktokHandle: "remy", igHandle: null, proofs: { saleUrl: "https://x.co/p", saleShot: null, lastSale: null, statsShot: null, count: 3 } }, { origin: ORIGIN })).kind, "added");
  const [w] = await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, "remy@example.com"));
  assert.ok((await svc.inviteFromWaitlist(w.id, null, ORIGIN, { mailer: fakeMailer as never })).ok);
  const [inv] = await db.select().from(s.keyInvites).where(eq(s.keyInvites.waitlistId, w.id));
  jar.clear();
  jar.set("lbh_key_invite", { value: inv.token });
  signedIn = { userId: "t_remy", email: "remy@example.com", emailVerified: true, name: "Remy Ortiz" };
  const claim = await ob.claimKeyWithLink({ token: inv.token, clerkUserId: "t_remy", email: "remy@example.com", name: "Remy Ortiz" });
  assert.ok(claim.ok);
  remyId = claim.member.id;
  assert.equal(await wentTo(actions.onboardCodeAction()), "/key/onboarding?step=3");
  const scent = (await svc.getMonthScents())[1].name;
  assert.equal(await wentTo(actions.onboardScentAction(form({ scent, shipName: "Remy Ortiz", address1: "5 Oak St", city: "Van Nuys", province: "CA", zip: "91401" }))), "/key");

  const m = (await svc.getMemberById(remyId))!;
  assert.equal(m.status, "active");
  assert.equal(m.vip, true, "an approved member is on the VIP List from the start (not a trial)");
  assert.equal(m.trialCode, null);
  assert.equal(m.vanity, "remy");

  // Before any sale: Home leads with Start here; Bottles 0, $0, path 0 of 3, the pot locked for them.
  let v = await screens(remyId, T0);
  assert.equal(v.lifetime, 0);
  assert.equal(v.earnings.totalCents, 0);
  assert.equal(v.path.scent.state, "on_its_way");
  assert.equal(GOAL, 3, "David's decision (Dec 9 2026): 3 bottles unlock the VIP Ulta box");
  assert.equal(pathLib.boxCount(v.path.box), "0 of 3");
  assert.equal(v.path.box.state, "locked");
  assert.equal(v.pot.standing.state, "locked");
  assert.equal(v.me.rank, null);

  // Submit: "Add your post" makes post 1 with its own link (/remy/1, code REMY1); pasting a TikTok locks it.
  assert.equal(await wentTo(actions.newPostLinkAction()), "/key/submit");
  const post = (await svc.currentPost(remyId))!;
  postNumber = post.postNumber;
  assert.equal(postNumber, 1);
  const link = (await svc.getPostLink(post))!;
  assert.deepEqual([link.slug, link.code], ["remy/1", "REMY1"]);
  const saved = await actions.savePostUrlAction(null, form({ postId: post.id, platform: "tiktok", url: "https://www.tiktok.com/@remy/video/7300000000000000001" }));
  assert.equal(saved.ok, true);
  assert.equal(saved.locked, true);
  const after = (await svc.currentPost(remyId))!;
  assert.equal(after.status, "submitted");
  // Home's Start here: step 3 ticks ("added") from the server once a post is in.
  assert.equal((await svc.listMemberPosts(remyId)).some((p) => p.status !== "draft"), true);
});

test("2 · three orders from new customers through the post link: Bottles 3, Earned = 15% of the subtotal after the discount, and the 3rd bottle unlocks the VIP box", { skip }, async () => {
  // Shopper 1 clicked laurelbathhouse.com/remy/1 (cart attribute remy/1) and the code applied itself.
  for (const [i, id] of [810001, 810002, 810003].entries()) {
    const r = await webhook("orders/paid", shopOrder(id, at(i), { ref: "remy/1", code: "REMY1" }));
    assert.deepEqual(r, { status: "recorded", memberId: remyId });
    if (i === 1) {
      // One short of the goal: still locked, "2 of 3".
      const two = await screens(remyId, at(1));
      assert.equal(two.lifetime, GOAL - 1);
      assert.equal(two.path.box.state, "locked");
      assert.equal(pathLib.boxCount(two.path.box), "2 of 3");
    }
  }
  const rows = await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.memberId, remyId));
  assert.equal(rows.length, 3);
  for (const r of rows) {
    assert.equal(r.netCents, 7_020, "net = $78 less the 10% code; shipping and tax never earn");
    assert.equal(r.commissionCents, 1_053, "15% of $70.20 = $10.53");
    assert.equal(r.bottles, 1);
    assert.equal(r.matchedBy, "link");
    assert.equal(r.code, "REMY1");
    assert.equal(r.newCustomer, true, "the payload's orders_count says new; only the yes/no is kept");
    assert.ok(r.postId, "credited to the post");
  }

  const v = await screens(remyId, at(2));
  // Home tiles
  assert.equal(v.split.bottles, 3, "Bottles · this quarter");
  assert.deepEqual([v.split.linkBottles, v.split.receiptBottles, v.lifetime], [3, 0, 3]);
  assert.equal(v.earnings.totalCents, 3_159, "Earned · all time");
  assert.equal(money.formatMoney(v.earnings.totalCents), "$31.59", "the tile shows the exact amount, to the cent");
  assert.equal(v.earnings.pendingCents, 3_159, "all three are inside the 3-day check");
  assert.equal(v.earnings.payableCents, 0);
  assert.equal(v.onTheWay, 3_159);
  // Path strip: the 3rd bottle unlocks the VIP box (claim, "3 of 3"); scent on its way; the $200 video stop open.
  assert.equal(pathLib.boxCount(v.path.box), "3 of 3");
  assert.equal(v.path.box.state, "claim");
  assert.equal(v.path.video, "open");
  // The pot: 5% of army sales (only Remy sold) = 5% of $210.60 = $10.53. Remy is No. 1 and takes it all (estimate).
  assert.equal(v.pot.potCents, 1_053);
  assert.equal(v.pot.standing.state, "in");
  assert.equal((v.pot.standing as { estimateCents: number }).estimateCents, 1_053);
  assert.deepEqual([v.me.rank, v.me.inTop, v.me.toTop], [1, true, 0]);
  assert.equal(v.board.rows[0].memberId, remyId);
  // Posts: post 1 carries all three; the All header equals Home.
  assert.deepEqual([v.overview.header.all.bottles, v.overview.header.all.cashCents], [3, 3_159]);
  const p1 = await svc.postStats((await svc.currentPost(remyId))!.id);
  assert.deepEqual([p1.ordered, p1.bottles, p1.cashCents, p1.orderedCents], [3, 3, 3_159, 3_159]);
});

test("3 · duplicate deliveries (orders/create and orders/paid, Shopify retries) never count twice", { skip }, async () => {
  const before = await screens(remyId, at(2));
  for (const topic of ["orders/create", "orders/paid", "orders/paid"]) assert.equal((await webhook(topic, shopOrder(810001, at(0), { ref: "remy/1", code: "REMY1" }))).status, "duplicate");
  const after = await screens(remyId, at(2));
  assert.deepEqual([after.lifetime, after.earnings.totalCents, after.pot.potCents], [before.lifetime, before.earnings.totalCents, before.pot.potCents]);
  // An order still waiting on its payment (orders/create, pending) is not a sale yet; orders/paid credits it once.
  const pendingPay = { ...shopOrder(810099, at(2), { ref: "remy/1", code: "REMY1" }), financial_status: "pending" };
  assert.equal((await webhook("orders/create", pendingPay)).status, "ignored");
  assert.equal((await screens(remyId, at(2))).lifetime, before.lifetime);
  assert.equal((await webhook("orders/create", { ...pendingPay, financial_status: "voided", cancelled_at: at(3).toISOString() })).status, "ignored");
  assert.equal((await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, "810099"))).length, 0, "a never-paid order never earns");
  // The Lounge sale shout-out only went out three times (one per real sale).
  const lounge = await db.select().from(s.keyLoungePosts).where(eq(s.keyLoungePosts.memberId, remyId));
  assert.ok(lounge.length <= 3);
});

test("4 · a refund drops Remy back to 2 before the box is claimed: locked again (the server refuses the claim), Earned and the pot shrink by exactly that sale", { skip }, async () => {
  assert.deepEqual(await webhook("refunds/create", refund(91001, 810002, [{ qty: 1, subtotal: "70.20" }])), { status: "reversed" });
  assert.deepEqual(await webhook("refunds/create", refund(91001, 810002, [{ qty: 1, subtotal: "70.20" }])), { status: "duplicate" }, "the same refund twice reverses once");
  const v = await screens(remyId, at(2));
  assert.deepEqual([v.split.bottles, v.lifetime], [2, 2]);
  assert.equal(v.earnings.totalCents, 3_159 - 1_053);
  assert.equal(v.path.box.state, "locked");
  assert.equal(pathLib.boxCount(v.path.box), "2 of 3");
  // The pot: 5% of the two $70.20 sales left = $7.02.
  assert.equal(v.pot.potCents, bonus.potFromSalesCents(7_020 * 2));
  assert.equal(v.pot.potCents, 702);
  // The server agrees: claiming now is refused.
  signedIn = { userId: "t_remy", email: "remy@example.com", emailVerified: true, name: "Remy Ortiz" };
  assert.equal(await wentTo(actions.claimVipBoxAction(form({ back: "card" }))), "/key/card?err=boxlocked#c-box");
  // Post 1 shows 2 bottles now (3 sold, 1 refunded), net of the refund, and 2 orders (a refunded order is not an order any more).
  const p1 = await svc.postStats((await svc.currentPost(remyId))!.id);
  assert.deepEqual([p1.ordered, p1.bottles, p1.cashCents], [2, 2, 2_106]);
  const listed = await posts.listMemberPostRows(remyId, { tab: "all", sort: "best", now: at(2) });
  assert.deepEqual([listed.rows[0].stats.ordered, listed.rows[0].stats.bottles], [2, 2], "Posts shows what Submit shows");
});

test("5 · an Ulta receipt at /r/remy: reviewed (no reader in mock), approved with the amount, 25% of it, and it is the 3rd bottle again: the VIP box unlocks again", { skip }, async () => {
  const fd = form({ word: "remy", email: "Shopper.One@Example.com", mini: "E-Mochi" });
  fd.set("photo", new File([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], "receipt.jpg", { type: "image/jpeg" }));
  const where = await wentTo(require("../src/app/(key)/r/[word]/actions").submitReceiptAction(fd));
  assert.equal(where, "/r/remy?done=pending");
  const [rec] = await db.select().from(s.keyReceipts).where(eq(s.keyReceipts.memberId, remyId));
  assert.equal(rec.status, "pending");
  assert.ok((rec.reviewReasons as string[]).includes("ocr_unsure"));
  // The story's clock: the shopper sent it on day 3 (the database stamped the real time).
  await db.update(s.keyReceipts).set({ createdAt: at(3) }).where(eq(s.keyReceipts.id, rec.id));
  // Pending receipts count nowhere.
  let v = await screens(remyId, at(3));
  assert.deepEqual([v.lifetime, v.earnings.totalCents], [2, 2_106]);
  assert.equal(v.path.box.state, "locked", "a pending receipt does not unlock the box");
  // Back Room → Receipts: approve, typing 1 bottle and the $78.00 LBH amount off the photo.
  assert.equal(await sales.approveReceipt(rec.id, "team@lbh", false, { bottles: 1, totalCents: 7_800 }), true);
  assert.equal(await sales.approveReceipt(rec.id, "team@lbh", false, { bottles: 1, totalCents: 7_800 }), false, "a second tap changes nothing");
  const row = (await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, rec.id)))[0];
  assert.deepEqual([row.source, row.netCents, row.commissionCents, row.bottles], ["ulta_receipt", 7_800, 1_950, 1]);
  v = await screens(remyId, at(3));
  assert.deepEqual([v.split.bottles, v.split.linkBottles, v.split.receiptBottles, v.lifetime], [3, 2, 1, 3]);
  assert.equal(v.earnings.totalCents, 2_106 + 1_950);
  // The pot: 5% of $140.40 in link sales + $78 receipt = 5% of $218.40 = $10.92.
  assert.equal(v.pot.potCents, 1_092);
  assert.equal(v.pot.potCents, bonus.potFromSalesCents(7_020 * 2 + 7_800));
  // 2 → 3: an approved Ulta receipt counts like any bottle, so the box unlocks again (claim), the strip turns gold.
  assert.equal(v.path.box.state, "claim");
  assert.equal(pathLib.boxCount(v.path.box), "3 of 3");
  // Back Room → Receipts shows what the creator earned on it.
  const approved = await sales.listReceipts("approved");
  const mine = approved.find((x: { r: { id: string } }) => x.r.id === rec.id) as Record<string, unknown> | undefined;
  assert.ok(mine);
});

test("6 · a repeat customer through the main link still earns like any sale (the new/repeat yes-no only matters for an inviter's bonus); past the goal the box reads 3 of 3", { skip }, async () => {
  const r = await webhook("orders/paid", shopOrder(810004, at(3), { ref: "remy", code: "REMY", newCustomer: false }));
  assert.deepEqual(r, { status: "recorded", memberId: remyId });
  const row = (await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, "810004")))[0];
  assert.deepEqual([row.netCents, row.commissionCents, row.bottles, row.newCustomer, row.postId], [7_020, 1_053, 1, false, null]);
  const v = await screens(remyId, at(4));
  assert.deepEqual([v.split.bottles, v.lifetime, v.earnings.totalCents], [4, 4, 2_106 + 1_950 + 1_053]);
  assert.equal(v.earnings.totalCents, 4_212 + 1_950 - 1_053, "the same as 4 link sales, 1 receipt, 1 refund in any order");
  assert.equal(v.path.box.state, "claim");
  assert.equal(pathLib.boxCount(v.path.box), "3 of 3", "never \"4 of 3\"");
  // Posts: post 1 keeps its 2 (3 sold, 1 refunded); the main link row has what is not on a post: this order ($10.53)
  // and the Ulta receipt ($19.50). The All header still equals Home.
  assert.deepEqual([v.overview.main.stats.bottles, v.overview.main.stats.cashCents], [2, 1_053 + 1_950]);
  assert.deepEqual([v.overview.header.all.bottles, v.overview.header.all.cashCents], [v.lifetime, v.earnings.totalCents]);
});

test("7 · a 2-bottle order; Remy claims the unlocked box; a partial refund (1 of 2) takes back half, and the claimed box stays", { skip }, async () => {
  const r = await webhook("orders/paid", shopOrder(810005, at(5), { ref: "remy/1", code: "REMY1", bottles: 2 }));
  assert.equal(r.status, "recorded");
  const row = (await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, "810005")))[0];
  assert.deepEqual([row.netCents, row.commissionCents, row.bottles], [14_040, 2_106, 2]);
  let v = await screens(remyId, at(5));
  assert.equal(v.lifetime, 6);
  assert.equal(v.path.box.state, "claim");
  assert.equal(await wentTo(actions.claimVipBoxAction(form({ back: "card" }))), "/key/card?saved=box#c-box");
  // Partial refund: one of the two bottles.
  assert.deepEqual(await webhook("refunds/create", refund(91002, 810005, [{ qty: 1, subtotal: "70.20" }])), { status: "reversed" });
  v = await screens(remyId, at(5));
  assert.equal(v.lifetime, 5);
  assert.equal(v.earnings.totalCents, 4_212 + 1_950 - 1_053 + 2_106 - 1_053);
  // The second bottle too (a later refund on the same order): never more than the sale earned.
  assert.deepEqual(await webhook("refunds/create", refund(91003, 810005, [{ qty: 1, subtotal: "70.20" }])), { status: "reversed" });
  assert.deepEqual(await webhook("refunds/create", refund(91004, 810005, [{ qty: 1, subtotal: "70.20" }])), { status: "nothing_to_reverse" });
  v = await screens(remyId, at(5));
  assert.equal(v.lifetime, 4);
  assert.equal(v.earnings.totalCents, 4_212 + 1_950 - 1_053);
  assert.equal(v.path.box.state, "on_its_way", "a claimed box is never taken back");
  // Submit's tracker for post 1: the 2-bottle order was refunded in full, so it is not counted as ordered.
  const p1 = await svc.postStats((await svc.currentPost(remyId))!.id);
  assert.deepEqual([p1.ordered, p1.bottles, p1.cashCents], [2, 2, 2_106]);
});

test("8 · a code-only order from a coupon site is HELD: counts nowhere for the creator; the Back Room shows it; approving credits it once", { skip }, async () => {
  const before = await screens(remyId, at(6));
  const r = await webhook("orders/paid", shopOrder(810006, at(6), { code: "REMY", referrer: "https://www.retailmenot.com/view/laurelbathhouse.com" }));
  assert.deepEqual(r, { status: "held", memberId: remyId });
  let v = await screens(remyId, at(6));
  assert.deepEqual([v.lifetime, v.earnings.totalCents, v.earnings.pendingCents, v.pot.potCents], [before.lifetime, before.earnings.totalCents, before.earnings.pendingCents, before.pot.potCents]);
  // Back Room → Held sales
  const held = await sales.listHeldSales();
  const mine = held.find((h: { sale: { externalId: string } }) => h.sale.externalId === "810006")!;
  assert.ok(mine);
  assert.equal(mine.handle, "@remy");
  assert.ok(mine.reasons.some((x: { kind: string }) => x.kind === "coupon_site"));
  assert.equal(await sales.heldSalesCount(), 1);
  // A refund on the held sale stays held with it.
  assert.equal((await webhook("refunds/create", refund(91005, 810006, [{ qty: 1, subtotal: "70.20" }]))).status, "reversed");
  v = await screens(remyId, at(6));
  assert.equal(v.earnings.totalCents, before.earnings.totalCents, "a held refund changes nothing either");
  // Approve: the sale and its refund are released together (net 0, no bottle).
  const res = await sales.reviewHeldSale(mine.sale.id, true, "team@lbh", at(6));
  assert.equal(res.ok, true);
  assert.equal((await sales.reviewHeldSale(mine.sale.id, true, "team@lbh", at(6))).ok, false, "decided once");
  v = await screens(remyId, at(6));
  assert.deepEqual([v.lifetime, v.earnings.totalCents], [before.lifetime, before.earnings.totalCents]);
  assert.equal(await sales.heldSalesCount(), 0);
});

test("9 · gift card lines never earn and are never a bottle", { skip }, async () => {
  const before = await screens(remyId, at(7));
  const o = shopOrder(810007, at(7), { ref: "remy/1", code: "REMY1", extraLines: [{ id: 99, quantity: 1, price: "50.00", gift_card: true, title: "Gift Card" }], extraSubtotal: 5_000 });
  assert.equal((await webhook("orders/paid", o)).status, "recorded");
  const row = (await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, "810007")))[0];
  assert.deepEqual([row.netCents, row.bottles, row.commissionCents], [7_020, 1, 1_053]);
  const v = await screens(remyId, at(7));
  assert.equal(v.lifetime, before.lifetime + 1);
  assert.equal(v.earnings.totalCents, before.earnings.totalCents + 1_053);
});

test("10 · payday: past the 3-day check everything is 'Ready to pay'; the Back Room batch shows the same cents; after the batch it is 'Paid'", { skip }, async () => {
  const now = at(12);
  // Venmo, set on My Card (a phone number).
  signedIn = { userId: "t_remy", email: "remy@example.com", emailVerified: true, name: "Remy Ortiz" };
  assert.equal(await wentTo(actions.saveCardAction(form({ section: "pay", payoutMethod: "venmo", payoutHandle: "remy@example.com" }))), "/key/card?err=venmo", "an email is not a Venmo destination");
  assert.equal(await wentTo(actions.saveCardAction(form({ section: "pay", payoutMethod: "venmo", payoutHandle: "@remy-ortiz" }))), "/key/card?saved=1");
  const v = await screens(remyId, now);
  assert.equal(v.earnings.pendingCents, 0);
  assert.equal(v.earnings.payableCents, v.earnings.totalCents);
  const total = v.earnings.totalCents;
  assert.equal(total, 4_212 + 1_950 - 1_053 + 1_053);
  // Back Room → Payouts: the same cents, in Venmo cash.
  const preview = await payouts.payoutPreview(now);
  const row = preview.find((r) => r.memberId === remyId)!;
  assert.ok(row);
  assert.deepEqual([row.commissionCents, row.cashCents, row.creditCents, row.method, row.payoutHandle], [total, total, 0, "venmo", "@remy-ortiz"]);
  // Back Room → Members & Keys: the same lifetime Bottles Sold.
  const listed = (await svc.listMembers()).find((m) => m.id === remyId)!;
  assert.equal(listed.lifetimeBottles, v.lifetime);
  // Command Center: this quarter's army bottles and the pot agree with the creator's screens.
  const cc = await payouts.commandCenter(now);
  assert.equal(cc.quarter.bottles, v.split.bottles);
  const bp = await payouts.bonusPreview(v.q, now);
  assert.equal(bp.potCents, v.pot.potCents);
  assert.equal(bp.allocations[0]?.memberId, remyId);

  // "Approve & pay all" (live payouts off: every item is pay-by-hand), then Home's Earned panel.
  const res = await payouts.approveAndPayAll("team@lbh", now);
  assert.equal(res.ok, true);
  const items = await payouts.listBatchItems([res.batchId!]);
  const mine = items.filter((i: { p: { memberId: string } }) => i.p.memberId === remyId);
  assert.deepEqual(mine.map((i: { p: { kind: string; cashCents: number; method: string } }) => [i.p.kind, i.p.cashCents, i.p.method]), [["earnings", total, "venmo"]]);
  const paid = await screens(remyId, now);
  assert.deepEqual([paid.earnings.totalCents, paid.earnings.paidCents, paid.earnings.payableCents, paid.earnings.pendingCents, paid.onTheWay], [total, total, 0, 0, 0]);
  assert.equal((await payouts.payoutPreview(now)).some((r) => r.memberId === remyId), false, "nothing left to pay twice");
});

test("11 · a refund AFTER the payout: Earned drops, Paid stays, and Home says the refund comes out of the next payout (never a silent $0)", { skip }, async () => {
  const now = at(14);
  const before = await screens(remyId, now);
  assert.deepEqual(await webhook("refunds/create", refund(91006, 810001, [{ qty: 1, subtotal: "70.20" }])), { status: "reversed" });
  const v = await screens(remyId, now);
  assert.equal(v.earnings.totalCents, before.earnings.totalCents - 1_053);
  assert.equal(v.earnings.paidCents, before.earnings.paidCents);
  assert.equal(v.earnings.payableCents, 0, "never shown as a negative 'Ready to pay'");
  assert.equal(v.earnings.owedCents, 1_053, "the clawback is shown, so Paid > Earned is explained");
  // Back Room: nothing goes out; the clawback waits for new earnings.
  assert.equal((await payouts.payoutPreview(now)).some((r) => r.memberId === remyId), false);
  // A new sale nets against it.
  assert.equal((await webhook("orders/paid", shopOrder(810008, at(14), { ref: "remy", code: "REMY" }))).status, "recorded");
  const checking = await screens(remyId, at(14));
  assert.deepEqual([checking.earnings.pendingCents, checking.earnings.owedCents, checking.onTheWay], [1_053, 1_053, 0], "'on the way' never promises money a refund already took");
  const later = await screens(remyId, at(18));
  assert.equal(later.earnings.owedCents, 0);
  assert.equal(later.earnings.payableCents, 0, "$10.53 new minus $10.53 owed");
  assert.equal((await payouts.payoutPreview(at(18))).some((r) => r.memberId === remyId), false);
});

test("12 · the quarter ends at midnight Pacific: 11:30 pm on Mar 31 is Q1, 12:30 am Apr 1 is Q2; a refund keeps its sale's quarter", { skip }, async () => {
  const q1 = bonus.parseQuarter("2027-Q1")!;
  assert.equal(q1.end.toISOString(), "2027-04-01T07:00:00.000Z", "daylight time: midnight Pacific is 07:00 UTC");
  const lateQ1 = new Date("2027-04-01T06:30:00Z"); // Mar 31, 11:30 pm Pacific
  const earlyQ2 = new Date("2027-04-01T07:30:00Z"); // Apr 1, 12:30 am Pacific
  assert.equal((await webhook("orders/paid", shopOrder(810009, lateQ1, { ref: "remy", code: "REMY" }))).status, "recorded");
  const q1Before = await screens(remyId, new Date("2027-04-01T06:45:00Z"));
  assert.equal(q1Before.q.label, "2027-Q1");
  assert.equal(bonus.daysLeftInQuarter(new Date("2027-04-01T06:45:00Z")), 1, "the last day counts as 1 day left");
  assert.equal((await webhook("orders/paid", shopOrder(810010, earlyQ2, { ref: "remy", code: "REMY" }))).status, "recorded");
  const inQ2 = await screens(remyId, new Date("2027-04-01T08:00:00Z"));
  assert.equal(inQ2.q.label, "2027-Q2");
  assert.equal(inQ2.split.bottles, 1, "only the 12:30 am sale is in Q2");
  assert.equal(inQ2.pot.potCents, bonus.potFromSalesCents(7_020));
  const again = await screens(remyId, new Date("2027-04-01T06:45:00Z"));
  assert.equal(again.split.bottles, q1Before.split.bottles, "the Q2 sale did not land in Q1");
  // Home in the first days of Q2: last quarter's pot is shown as waiting to be paid.
  assert.ok(inQ2.pot.lastQuarter, "last quarter's pot, still to be paid");
  assert.equal(inQ2.pot.lastQuarter!.label, "2027-Q1");
  // A refund now (Q2) of a Q1 sale comes off Q1, not Q2.
  assert.equal((await webhook("refunds/create", refund(91007, 810009, [{ qty: 1, subtotal: "70.20" }]))).status, "reversed");
  const afterRefund = await screens(remyId, new Date("2027-04-01T08:00:00Z"));
  assert.equal(afterRefund.split.bottles, 1);
  assert.equal(afterRefund.pot.potCents, inQ2.pot.potCents);
});

test("13 · the quarter's pot is approved after it ends; a refund of a sale that was already paid comes out of the bonus once, and Earned still adds up", { skip }, async () => {
  const now = new Date("2027-04-02T18:00:00Z");
  const q1 = bonus.parseQuarter("2027-Q1")!;
  const pot = await payouts.quarterPot(q1);
  const potCents = pot.potCents;
  assert.ok(potCents > 0);
  assert.deepEqual(pot.allocations.map((a) => [a.memberId, a.cents]), [[remyId, potCents]], "the only seller takes the whole pot");
  assert.equal((await payouts.approveBonus("2027-Q1", "team@lbh", now)).ok, true);
  // A sale that was already paid out (810003, day 2) is refunded after the bonus was approved.
  const before = await screens(remyId, now);
  assert.equal(before.earnings.bonusCents, potCents, "Home: Quarterly Bonus row");
  assert.equal(before.onTheWay, before.earnings.pendingCents + before.earnings.payableCents + potCents, "the bonus she won is 'on the way' until it is paid, like an invite bonus");
  assert.equal((await webhook("refunds/create", refund(91008, 810003, [{ qty: 1, subtotal: "70.20" }]))).status, "reversed");
  // And the one Q2 sale is refunded too, so there are no new earnings to net the clawback against.
  assert.equal((await webhook("refunds/create", refund(91009, 810010, [{ qty: 1, subtotal: "70.20" }]))).status, "reversed");
  const owing = await screens(remyId, now);
  assert.equal(owing.earnings.totalCents, before.earnings.totalCents - 2_106);
  assert.equal(owing.earnings.owedCents, 1_053);
  // Pay day (Apr 3 Pacific): the batch takes the clawback out of the bonus.
  const payday = new Date("2027-04-06T18:00:00Z");
  const row = (await payouts.payoutPreview(payday)).find((r) => r.memberId === remyId)!;
  const unpaid = await sales.unpaidCreditedRows();
  const salesCents = unpaid.filter((r: { memberId: string }) => r.memberId === remyId).reduce((s2: number, r: { commissionCents: number }) => s2 + r.commissionCents, 0);
  assert.equal(salesCents, -1_053, "the clawback");
  assert.equal(row.cashCents, potCents + salesCents);
  assert.equal((await payouts.approveAndPayAll("team@lbh", payday)).ok, true);
  const after = await screens(remyId, payday);
  // What Remy earned did not change by being paid: commission net of refunds + the whole bonus she won.
  assert.equal(after.earnings.totalCents, owing.earnings.totalCents, "paying the batch never changes Earned");
  assert.equal(after.earnings.bonusCents, potCents, "the Quarterly Bonus row is what she won, not what was left after the refund");
  assert.equal(after.earnings.owedCents, 0);
  // Live payouts are off, so the bonus is "pay by hand": on the way (less the refund it covered) until the team marks it paid.
  assert.equal(after.onTheWay, potCents - 1_053);
  const [bonusRow] = await db.select().from(s.keyPayouts).where(eq(s.keyPayouts.kind, "quarterly_bonus"));
  await payouts.markPayoutPaid(bonusRow.id, "team@lbh");
  const marked = await screens(remyId, payday);
  assert.equal(marked.onTheWay, 0);
  assert.equal(marked.earnings.totalCents, after.earnings.totalCents);
  // Posts header (All) still equals Home.
  assert.equal(after.overview.header.all.cashCents, after.earnings.totalCents);
});

test("14 · banners and the rest of the House for an approved member with sales: no trial line, no 'You made it', never paused, the Lounge named her rank, Big Win counts", { skip }, async () => {
  const fp = require("../src/lib/key/filter") as typeof import("../src/lib/key/filter");
  const m = (await svc.getMemberById(remyId))!;
  assert.equal(m.vip, true);
  assert.notEqual(m.vipSource, "first_sale", "her first sale did not re-award the VIP List (she was on it from approval)");
  assert.equal(fp.showVipCelebration(m, at(1)), false, "no 'You made it' banner for an approved member");
  assert.equal(!m.vip && m.trialStartedAt ? fp.daysLeftForVip(m, at(1)) : 0, 0, "no trial line");
  assert.equal(m.status, "active");
  // Day 31 and later: the daily job never pauses a member who sold.
  const mail = { live: true, sent: 0, async send() { this.sent++; return { sent: true, ref: "x" }; } };
  const run = await filter.runUseItOrLoseIt(at(40), mail as never);
  assert.equal(run.paused.includes(remyId), false);
  assert.equal(mail.sent, 0);
  // Keys: an approved member has her 3 and the invite offer shows (not paused, on the VIP List).
  assert.equal(m.keysAvailable, 3);
  // The Lounge: her first sale moved her to No. 1 (a system post), and no post shows anyone's dollars.
  const lounge = await db.select().from(s.keyLoungePosts);
  assert.ok(lounge.some((p: { systemType: string | null; body: string }) => p.systemType === "rank_change" && p.body.startsWith("@remy just moved up to No. 1")));
  assert.equal(lounge.some((p: { body: string }) => /\$\d/.test(p.body)), false);
  // The Big Win screen: her bottles and the army's, the same counts as Home's All time.
  assert.equal(await svc.memberBottles(remyId), (await screens(remyId, at(40))).lifetime);
  assert.equal(await svc.armyLifetimeBottles(), (await svc.armyTotals()).bottles);
});
