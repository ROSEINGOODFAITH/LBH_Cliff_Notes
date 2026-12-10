/**
 * David's five picks (Dec 2026), against a real (in-memory) Postgres:
 *   3. a creator's held sales are counted for them alone (every hold reason), refund adjustments
 *      and other creators' holds are not, and a decided sale drops out of the count;
 *   4. the "You made it" email reads the member's own link rate (and the standard one without);
 *   5. the Command Center's month total and per-day chart are Pacific: a 9pm Nov 30 sale in Los
 *      Angeles is November's, a 7pm Dec 31 sale is December's, and each bar is a Pacific day.
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed. Nothing leaves
 * the machine: email is a counting fake, Shopify is the mock (NODE_ENV=test), no payout is sent.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

type Schema = typeof import("../src/db/schema");
type Sales = typeof import("../src/lib/key/sales-service");
type Payouts = typeof import("../src/lib/key/payout-service");
type FilterSvc = typeof import("../src/lib/key/filter-service");

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

let db: any;
let s: Schema;
let sales: Sales;
let payouts: Payouts;
let filterSvc: FilterSvc;
const ids: Record<string, string> = {};
let ext = 0;

before(async () => {
  if (!pglite) return;
  const { drizzle } = require("drizzle-orm/pglite");
  s = require("../src/db/schema");
  const pg = new pglite.PGlite();
  db = drizzle(pg, { schema: s });
  const dir = path.join(__dirname, "..", "drizzle");
  for (const f of fs.readdirSync(dir).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort()) {
    for (const stmt of fs.readFileSync(path.join(dir, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt);
  }
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  sales = require("../src/lib/key/sales-service");
  payouts = require("../src/lib/key/payout-service");
  filterSvc = require("../src/lib/key/filter-service");

  const member = async (no: number, vanity: string, v: Record<string, unknown> = {}) => {
    const [m] = await db.insert(s.keyMembers).values({ clerkUserId: `t_${vanity}`, memberNo: no, vanity, status: "active", tiktokHandle: vanity, email: `${vanity}@example.com`, keysAvailable: 3, vip: true, ...v }).returning();
    await db.insert(s.keyLinks).values({ memberId: m.id, slug: vanity, code: vanity.toUpperCase(), shopifyDiscountId: `mock-discount-${vanity.toUpperCase()}` });
    ids[vanity] = m.id;
    return m;
  };
  await member(1, "jules");
  await member(2, "remy");
  await member(3, "sunny", { commissionRateBps: 3500 });
  await member(4, "plain");
});

const sale = (memberId: string, v: Record<string, unknown>) =>
  db
    .insert(s.keyAttributedOrders)
    .values({ source: "shopify", externalId: `five-${++ext}`, shopifyOrderId: `five-${ext}`, memberId, matchedBy: "code", status: "credited", netCents: 6_100, bottles: 1, commissionCents: 915, orderedAt: new Date("2026-12-05T20:00:00Z"), ...v })
    .returning()
    .then((r: Array<{ id: string }>) => r[0]);

/* --------------------------------------------------------------- 3. held sales */

test("3 · held sales: counted for that creator only, every hold reason, never refund adjustments; a decided sale drops out", { skip }, async () => {
  assert.equal(await sales.memberHeldSalesCount(ids.jules), 0, "nothing held yet");
  const spike = await sale(ids.jules, { status: "held", holdReasons: [{ kind: "spike", usesToday: 9, threshold: 4 }] });
  await sale(ids.jules, { status: "held", holdReasons: [{ kind: "coupon_site", site: "dealspotr.com" }] });
  await sale(ids.jules, { status: "held", holdReasons: [{ kind: "paused" }] });
  // Not counted: a held refund adjustment (not a sale), a credited and a rejected sale, and someone else's hold.
  await sale(ids.jules, { source: "adjustment", externalId: `five-${spike.id}:refund:1`, status: "held", netCents: -3_050, bottles: 0, commissionCents: -458 });
  await sale(ids.jules, { status: "credited" });
  await sale(ids.jules, { status: "rejected" });
  await sale(ids.remy, { status: "held", holdReasons: [{ kind: "spike", usesToday: 9, threshold: 4 }] });

  assert.equal(await sales.memberHeldSalesCount(ids.jules), 3);
  assert.equal(await sales.memberHeldSalesCount(ids.remy), 1);
  assert.equal(await sales.memberHeldSalesCount(ids.plain), 0);
  // The Back Room's own count is everyone's held sales (still without adjustments).
  assert.equal(await sales.heldSalesCount(), 4);

  // The team decides one: it leaves the creator's count either way.
  assert.equal((await sales.reviewHeldSale(spike.id, false, "team@lbh")).ok, true);
  assert.equal(await sales.memberHeldSalesCount(ids.jules), 2);
});

/* ---------------------------------------------------------- 4. the VIP email */

test("4 · the 'You made it' email: a member on their own rate reads it; everyone else reads the standard rate", { skip }, async () => {
  const sent: Array<{ to: string; subject: string; text: string; html: string }> = [];
  const mailer = { live: true, async send(m: { to: string; subject: string; text: string; html: string }) { sent.push(m); return { sent: true, ref: `fake-${sent.length}` }; } };
  assert.equal(await filterSvc.sendVipEmail(ids.sunny, "team", mailer as never), true);
  assert.equal(await filterSvc.sendVipEmail(ids.plain, "team", mailer as never), true);
  const [sunny, plain] = sent;
  assert.equal(sunny.to, "sunny@example.com");
  assert.match(sunny.text, /Your link and code still earn 35% on every sale\./);
  assert.doesNotMatch(sunny.text + sunny.html, /15%/, "never the standard rate to a member on her own rate");
  assert.equal(plain.to, "plain@example.com");
  assert.match(plain.text, /Your link and code still earn 15% on every sale\./);
});

/* ------------------------------------------------------- 5. the Pacific month */

test("5 · Command Center: the month total and the daily chart are Pacific days", { skip }, async () => {
  const at = (iso: string, bottles = 1) => sale(ids.remy, { matchedBy: "link", status: "credited", bottles, orderedAt: new Date(iso) });
  // Before December in Los Angeles: Nov 30, 9pm PST (Dec 1, 05:00 UTC). UTC would have counted it as December.
  await at("2026-12-01T05:00:00Z", 10);
  // December in Los Angeles:
  await at("2026-12-01T09:00:00Z", 1); // Dec 1, 1am
  await at("2026-12-02T03:00:00Z", 2); // Dec 1, 7pm (UTC says Dec 2)
  await at("2026-12-31T20:00:00Z", 4); // Dec 31, noon
  await at("2027-01-01T03:00:00Z", 8); // Dec 31, 7pm (UTC says Jan 1)

  // Dec 31, 11pm in Los Angeles (Jan 1, 07:00 UTC): still December's Command Center.
  const now = new Date("2027-01-01T07:00:00Z");
  const cc = await payouts.commandCenter(now);
  assert.equal(cc.monthFrom.toISOString(), "2026-12-01T08:00:00.000Z", "midnight Dec 1 in Los Angeles");
  // Earlier tests left Dec 5 sales: one credited sale for jules (1 bottle). Held and rejected ones never count.
  const fromEarlier = 1;
  assert.equal(cc.month.bottles, 1 + 2 + 4 + 8 + fromEarlier, "the Nov 30 (Pacific) sale is not December's; the Dec 31 7pm sale is");
  const byDay = Object.fromEntries(cc.daily.map((d) => [d.day, d.bottles]));
  assert.equal(byDay["2026-12-01"], 3, "1am and 7pm on Dec 1 in Los Angeles are the same Pacific day");
  assert.equal(byDay["2026-12-02"], undefined, "no Pacific Dec 2 sale (UTC would have put the 7pm sale here)");
  assert.equal(byDay["2026-12-31"], 12, "noon and 7pm on Dec 31");
  assert.equal(byDay["2027-01-01"], undefined);
  assert.equal(byDay["2026-11-30"], undefined, "before the month: not on the chart");
  assert.equal(cc.daily.reduce((t, d) => t + d.bottles, 0), cc.month.bottles, "the chart adds up to the month total");

  // An hour later it is January in Los Angeles: a fresh month, and none of December's sales.
  const jan = await payouts.commandCenter(new Date("2027-01-01T08:30:00Z"));
  assert.equal(jan.monthFrom.toISOString(), "2027-01-01T08:00:00.000Z");
  assert.equal(jan.month.bottles, 0);
  assert.deepEqual(jan.daily, []);
});
