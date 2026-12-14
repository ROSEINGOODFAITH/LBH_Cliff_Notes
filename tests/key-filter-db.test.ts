/**
 * The door's filter against a real (in-memory) Postgres, end to end (David's decisions, Dec 8 2026):
 * proofs route 0 → trial, 1–2 → waitlist, 3 → waitlist; a trial makes a house link and a one-time
 * 50% code (mock Shopify) and becomes a member who is NOT on the VIP List (no free scent, no Keys);
 * a credited sale within 30 days puts them on it; their own 50% bottle is not a sale; the daily
 * job pauses members with no sale in 30 days (not retroactive, once, idempotent) and a paused
 * member's sale is held; un-pause gives a fresh 30 days; David can add / remove VIP by hand.
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed. Nothing leaves
 * the machine: Shopify and email are the mocks (NODE_ENV=test), nothing is written to Shopify.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

type Schema = typeof import("../src/db/schema");
type Svc = typeof import("../src/lib/key/service");
type Sales = typeof import("../src/lib/key/sales-service");
type Filter = typeof import("../src/lib/key/filter-service");

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

const DAY = 86_400_000;
const RELEASE = new Date("2026-12-09T08:00:00Z"); // KEY_CONFIG.useItOrLoseIt.startsAt

let db: any;
let s: Schema;
let svc: Svc;
let sales: Sales;
let filter: Filter;
let eq: (a: unknown, b: unknown) => unknown;
let log: Array<{ op: string; detail: string }>;
const proofs = (count: number, v: Record<string, string | null> = {}) => ({ saleUrl: null, saleShot: null, lastSale: null, statsShot: null, count, ...v });
const app = (email: string, count: number, v: Record<string, string | null> = {}) => ({ email, name: null, tiktokHandle: email.split("@")[0], igHandle: null, proofs: proofs(count, v) });
const member = async (id: string) => (await db.select().from(s.keyMembers).where(eq(s.keyMembers.id, id)))[0];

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
  // These tests cover the applicant-started trial; it is off by default since Dec 14 2026 (KEY_CONFIG.trial.autoStart).
  (require("../src/lib/key/config").KEY_CONFIG.trial as { autoStart: boolean }).autoStart = true;
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  svc = require("../src/lib/key/service");
  sales = require("../src/lib/key/sales-service");
  filter = require("../src/lib/key/filter-service");
  log = require("../src/lib/key/adapters").mockShopifyLog;
});

test("migration 0021: existing members are on the VIP List; the new columns are there", { skip }, async () => {
  const [m] = await db.insert(s.keyMembers).values({ clerkUserId: "t_old", memberNo: 1, vanity: "oldie", status: "active" }).returning();
  assert.equal(m.vip, true);
  assert.equal(m.trialStartedAt, null);
  assert.equal(m.pausedAt, null);
});

test("proofs route: 0 → trial (house link + one-time 50% code), 2 → waitlist, 3 → waitlist; re-applying never mints a second code", { skip }, async () => {
  log.length = 0;
  const origin = "https://app.example";
  const t = await filter.submitApplication(app("tara@example.com", 0), { origin });
  assert.equal(t.kind, "trial");
  const [w] = await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, "tara@example.com"));
  assert.equal(w.status, "trial");
  assert.equal(w.proofCount, 0);
  assert.ok(w.agreedAt);
  assert.match(w.trialCode, /^TRIAL-[A-Z2-9]{6}$/);
  assert.ok(w.trialCodeEndsAt && Math.round((w.trialCodeEndsAt.getTime() - w.trialAt.getTime()) / DAY) === 30);
  assert.equal(w.trialCodeNote, "Mock: not made in Shopify.");
  assert.deepEqual(log.filter((l) => l.op === "createTrialDiscount").map((l) => l.detail), [`${w.trialCode}:tara@example.com:0.5`]);
  const [inv] = await db.select().from(s.keyInvites).where(eq(s.keyInvites.id, w.inviteId));
  assert.equal(inv.waitlistId, w.id);
  assert.equal(inv.inviterId, null);
  assert.equal((t as { token: string }).token, inv.token);
  // The trial screen reads it back by the link's token.
  const screen = await filter.trialByToken(inv.token);
  assert.equal(screen?.code, w.trialCode);

  // Applying again with the same email (PRIVACY, Dec 8 2026): a neutral "already in" answer that carries
  // no token, so the page can never show that person's code or one-time link. No second code either.
  const again = await filter.submitApplication(app("tara@example.com", 0), { origin });
  assert.deepEqual(again, { kind: "already" });
  assert.ok(!("token" in again), "no token rides back to whoever typed the email");
  assert.equal(log.filter((l) => l.op === "createTrialDiscount").length, 1);
  // Even with proofs this time: still the neutral answer, the trial row untouched.
  const again2 = await filter.submitApplication(app("tara@example.com", 3, { saleUrl: "https://x.co/t" }), { origin });
  assert.deepEqual(again2, { kind: "already" });
  const [w2] = await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, "tara@example.com"));
  assert.equal(w2.status, "trial");
  assert.equal(w2.trialCode, w.trialCode);
  // The trial screen still opens from the token link.
  assert.equal((await filter.trialByToken(inv.token))?.code, w.trialCode);

  const two = await filter.submitApplication(app("pia@example.com", 2, { saleUrl: "https://www.tiktok.com/@pia/video/1", lastSale: "Lip oil, ~120" }), { origin });
  assert.equal(two.kind, "added");
  const [p] = await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, "pia@example.com"));
  assert.equal(p.status, "new");
  assert.equal(p.proofCount, 2);
  assert.equal(p.trialCode, null);
  assert.equal(p.inviteId, null);

  const three = await filter.submitApplication(app("max@example.com", 3, { saleUrl: "https://x.co/p", lastSale: "Serum, 40", statsShot: "mock://key-apply/max/s.png" }), { origin });
  assert.equal(three.kind, "added");
  const [m3] = await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, "max@example.com"));
  assert.equal(m3.status, "new");
  assert.equal(m3.proofStatsShot, "mock://key-apply/max/s.png");
  assert.equal(await svc.waitlistCount(), 2, "trials are not in line for David");

  // Someone in line who re-applies with nothing stays in line (no trial from a second try).
  const back = await filter.submitApplication(app("pia@example.com", 0), { origin });
  assert.equal(back.kind, "updated");
  const [p2] = await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, "pia@example.com"));
  assert.equal(p2.status, "new");
  assert.equal(p2.trialCode, null);
});

let trialId = "";
test("a trial link becomes a TRIAL member: not on the VIP List, no Keys, no free scent, no VIP box", { skip }, async () => {
  const [w] = await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, "tara@example.com"));
  const [inv] = await db.select().from(s.keyInvites).where(eq(s.keyInvites.id, w.inviteId));
  assert.deepEqual(await filter.trialLinkByToken(inv.token), { state: "ok", trial: { code: w.trialCode, codeEndsAt: w.trialCodeEndsAt, token: inv.token } });
  const res = await svc.claimInviteAndCreateMember({ token: inv.token, clerkUserId: "t_tara", email: "tara@example.com", name: "Tara" });
  assert.ok(res.ok);
  // Once the link is used, the trial screen's link reads "used" (the page sends them into The Key), not "nothing".
  assert.deepEqual(await filter.trialLinkByToken(inv.token), { state: "used", trial: null });
  assert.equal(await filter.trialByToken(inv.token), null, "the buy route only works while the link does");
  assert.deepEqual(await filter.trialLinkByToken("not-a-real-token-at-all"), { state: "not_found", trial: null });
  const m = res.member;
  trialId = m.id;
  assert.equal(m.vip, false);
  assert.ok(m.trialStartedAt);
  assert.equal(m.trialCode, w.trialCode);
  assert.equal(m.keysAvailable, 0);
  assert.equal(m.tiktokHandle, "tara");
  const ship = { name: "Tara", address1: "1 Main St", city: "LA", province: "CA", zip: "90001", country: "US" };
  const scent = await svc.requestScent(m, "E-Mochi", ship, "card");
  assert.deepEqual(scent, { ok: false, reason: "not_offered" });
  const box = await svc.claimVipBox(m, ship, "path");
  assert.equal(box.ok, false);
  const p = await svc.getPath(m);
  assert.equal(p.scent.state, "vip_locked");
  assert.equal(p.vipLocked, true);
});

test("their own 50% bottle is not a sale; a credited sale within 30 days puts them on the VIP List (once)", { skip }, async () => {
  const joined = new Date("2026-12-10T18:00:00Z");
  await db.update(s.keyMembers).set({ status: "active", vanity: "tara", joinedAt: joined, trialStartedAt: joined }).where(eq(s.keyMembers.id, trialId));
  await db.insert(s.keyLinks).values({ memberId: trialId, slug: "tara", code: "TARA", shopifyDiscountId: "mock-discount-TARA" });
  const m = await member(trialId);
  const base = { created_at: new Date(joined.getTime() + 3 * DAY).toISOString(), subtotal_price: "38.00", line_items: [{ id: 1, quantity: 1, price: "38.00", sku: "LBH-NV-50" }], note_attributes: [{ name: "lbh_key", value: "tara" }] };
  const own = await sales.attributeShopifyOrder({ id: 8101, name: "#8101", ...base, discount_codes: [{ code: m.trialCode }] } as never);
  assert.equal(own.status, "unattributed");
  assert.equal((await member(trialId)).vip, false);
  // Through their own link without the code, bought by themselves: held for David, not credited, no VIP List.
  const self = await sales.attributeShopifyOrder({ id: 8100, name: "#8100", ...base, email: m.email ?? "tara@example.com", customer: { email: m.email ?? "tara@example.com" } } as never);
  assert.equal(self.status, "held");
  const [selfRow] = await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, "8100"));
  assert.deepEqual(selfRow.holdReasons, [{ kind: "trial_self_purchase" }]);
  assert.equal((await member(trialId)).vip, false);

  const sale = await sales.attributeShopifyOrder({ id: 8102, name: "#8102", ...base } as never);
  assert.equal(sale.status, "recorded");
  const after = await member(trialId);
  assert.equal(after.vip, true);
  assert.equal(after.vipSource, "first_sale");
  assert.ok(after.vipChangedAt);
  assert.equal(after.keysAvailable, 3, "the usual Keys once on the VIP List");
  assert.equal(await filter.promoteTrialIfEarned(trialId), false, "once");
  const p = await svc.getPath(after);
  assert.equal(p.scent.state, "pick", "the free scent opens");
});

test("a sale after the 30 days does not put a trial member on the VIP List", { skip }, async () => {
  const [late] = await db
    .insert(s.keyMembers)
    .values({ clerkUserId: "t_late", memberNo: 40, vanity: "late", status: "active", vip: false, trialStartedAt: new Date("2026-10-01T00:00:00Z"), joinedAt: new Date("2026-10-01T00:00:00Z") })
    .returning();
  await db.insert(s.keyAttributedOrders).values({ source: "shopify", externalId: "late-1", shopifyOrderId: "late-1", memberId: late.id, matchedBy: "link", status: "credited", netCents: 3_800, bottles: 1, commissionCents: 570, orderedAt: new Date("2026-11-15T00:00:00Z") });
  assert.equal(await filter.promoteTrialIfEarned(late.id), false);
  assert.equal((await member(late.id)).vip, false);
});

test("use it or lose it: the daily job pauses once (not retroactive), emails once at most, holds a paused member's sale, and an un-pause gives 30 fresh days", { skip }, async () => {
  const mk = async (no: number, vanity: string, joinedAt: Date) => {
    const [m] = await db.insert(s.keyMembers).values({ clerkUserId: `t_${vanity}`, memberNo: no, vanity, status: "active", email: `${vanity}@example.com`, joinedAt }).returning();
    await db.insert(s.keyLinks).values({ memberId: m.id, slug: vanity, code: vanity.toUpperCase(), shopifyDiscountId: `mock-discount-${vanity.toUpperCase()}` });
    return m;
  };
  const longAgo = await mk(50, "quiet", new Date("2026-03-01T00:00:00Z")); // joined long before the release, never sold
  const seller = await mk(51, "seller", new Date("2026-03-01T00:00:00Z")); // sold once, long ago
  const newbie = await mk(52, "newbie", new Date(RELEASE.getTime() + 5 * DAY)); // joined after the release
  await db.insert(s.keyAttributedOrders).values({ source: "shopify", externalId: "s-1", shopifyOrderId: "s-1", memberId: seller.id, matchedBy: "link", status: "credited", netCents: 3_800, bottles: 1, commissionCents: 570, orderedAt: new Date("2026-04-01T00:00:00Z") });

  // 29 days after the release: nobody is paused (the clock never started before the release).
  let r = await filter.runUseItOrLoseIt(new Date(RELEASE.getTime() + 29 * DAY));
  assert.equal(r.paused.length, 0);
  // 31 days after the release: only the member who never sold and whose 30 days ran from the release.
  r = await filter.runUseItOrLoseIt(new Date(RELEASE.getTime() + 31 * DAY));
  assert.ok(r.paused.includes(longAgo.id));
  assert.equal(r.paused.includes(seller.id), false, "sold once: never paused by this rule");
  assert.equal(r.paused.includes(newbie.id), false);
  assert.equal(r.emailed, 0, "email is off in tests (mock): nothing is sent");
  const q = await member(longAgo.id);
  assert.equal(q.status, "paused");
  assert.equal(q.pauseReason, "no_sale_30d");
  assert.equal(q.pauseEmailedAt, null);
  assert.equal((await member(seller.id)).status, "active");
  assert.equal((await member(newbie.id)).status, "active", "their 30 days run from joining");
  // Run again: nothing changes twice.
  r = await filter.runUseItOrLoseIt(new Date(RELEASE.getTime() + 32 * DAY));
  for (const m of [longAgo, seller, newbie]) assert.equal(r.paused.includes(m.id), false, "nothing changes twice"); // other fixtures in this db may be dated "now", so only these members are checked
  // The newbie's own 30 days.
  r = await filter.runUseItOrLoseIt(new Date(RELEASE.getTime() + 36 * DAY));
  assert.ok(r.paused.includes(newbie.id));

  // A paused member's sale is kept, but held for David.
  const base = { created_at: new Date().toISOString(), subtotal_price: "38.00", line_items: [{ id: 1, quantity: 1, price: "38.00", sku: "LBH-NV-50" }], note_attributes: [{ name: "lbh_key", value: "quiet" }] };
  const held = await sales.attributeShopifyOrder({ id: 8201, name: "#8201", ...base } as never);
  assert.equal(held.status, "held");
  const [row] = await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, "8201"));
  assert.deepEqual(row.holdReasons, [{ kind: "paused" }]);

  // Un-pause: a fresh 30 days from the un-pause (the held sale is still held until David approves it).
  const unpausedAt = new Date(RELEASE.getTime() + 40 * DAY);
  await filter.changeMemberStatus(newbie.id, "active", unpausedAt);
  const n = await member(newbie.id);
  assert.equal(n.status, "active");
  assert.equal(n.unpausedAt.getTime(), unpausedAt.getTime());
  r = await filter.runUseItOrLoseIt(new Date(unpausedAt.getTime() + 29 * DAY));
  assert.equal(r.paused.includes(newbie.id), false);
  r = await filter.runUseItOrLoseIt(new Date(unpausedAt.getTime() + 30 * DAY));
  assert.equal(r.paused.includes(newbie.id), true);
  // Paused by hand is recorded as such.
  await filter.changeMemberStatus(seller.id, "paused", new Date());
  assert.equal((await member(seller.id)).pauseReason, "team");
});

test("Back Room: Add to VIP / Remove from VIP", { skip }, async () => {
  const [m] = await db.insert(s.keyMembers).values({ clerkUserId: "t_vipx", memberNo: 60, vanity: "vipx", status: "active", vip: false, keysAvailable: 0, trialStartedAt: new Date() }).returning();
  assert.equal(await filter.setVip(m.id, true), true);
  let x = await member(m.id);
  assert.equal(x.vip, true);
  assert.equal(x.vipSource, "team");
  assert.equal(x.keysAvailable, 3, "added by hand: the same Keys as a first sale gives (a trial member had 0)");
  assert.equal(await filter.setVip(m.id, false), true);
  x = await member(m.id);
  assert.equal(x.vip, false);
  assert.equal(x.vipSource, "team_removed");
  assert.equal(x.keysAvailable, 3, "removing does not take Keys back");
  // Removed from VIP: the scent locks again.
  assert.deepEqual(await svc.requestScent(x, "E-Mochi", { name: "V", address1: "1 St", city: "LA", zip: "90001", country: "US" }, "card"), { ok: false, reason: "not_offered" });
  assert.equal(await filter.setVip("00000000-0000-4000-8000-000000000000", true), false);
});
