/**
 * A trial creator's whole life after sign-up, against a real (in-memory) Postgres, with the
 * clock moved by hand (Dec 9 2026): day 0 sign-up; their own $39 bottle never counts; the
 * day-20 reminder (once); a first sale puts them on the VIP List with ONE "You made it" email
 * and opens the free scent and Keys; no sale by day 30 pauses them (held sales, review-only
 * receipts, no invites); a sale during the pause; the un-pause; a code used before the Key is
 * claimed; the team's Add / Remove VIP.
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed. Shopify and
 * email are the mocks (NODE_ENV=test) or a fake mailer that only counts; nothing leaves the machine.
 * Every person, email, order and code is invented.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

(process.env as Record<string, string>).NODE_ENV = "test";
process.env.KEY_MOCK = "1";

type Schema = typeof import("../src/db/schema");
type Svc = typeof import("../src/lib/key/service");
type Sales = typeof import("../src/lib/key/sales-service");
type Filter = typeof import("../src/lib/key/filter-service");
type Ob = typeof import("../src/lib/key/onboarding-service");
type Pure = typeof import("../src/lib/key/onboarding");
type FilterPure = typeof import("../src/lib/key/filter");
type Actions = typeof import("../src/app/(key)/key/actions");

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";
const ORIGIN = "https://key.example";
const DAY = 86_400_000;
/** Day 0 of every trial below: after the use-it-or-lose-it release, so the clock runs from joining. */
const T0 = new Date("2026-12-12T18:00:00Z");
const day = (n: number) => new Date(T0.getTime() + n * DAY);

let db: any;
let s: Schema;
let svc: Svc;
let sales: Sales;
let filter: Filter;
let ob: Ob;
let pure: Pure;
let fp: FilterPure;
let actions: Actions;
let eq: (a: unknown, b: unknown) => unknown;
let outbox: Array<{ to: string; subject: string }>;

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
const app = (email: string) => ({ email, name: null, tiktokHandle: email.split("@")[0], igHandle: null, proofs: { saleUrl: null, saleShot: null, lastSale: null, statsShot: null, count: 0 } });
const member = async (id: string) => (await db.select().from(s.keyMembers).where(eq(s.keyMembers.id, id)))[0];
const saleRow = async (externalId: string) => (await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, externalId)))[0];
/** A mailer that counts what it was asked to send (and says it went). */
function countingMailer() {
  const sent: Array<{ to: string; subject: string; text: string; html: string }> = [];
  return { sent, live: true, async send(m: { to: string; subject: string; text: string; html: string }) { sent.push(m); return { sent: true, ref: `fake-${sent.length}` }; } };
}
/** One order through the creator's link (note attribute), one 50ml bottle. */
const order = (id: number, word: string, at: Date, extra: Record<string, unknown> = {}) =>
  ({ id, name: `#${id}`, created_at: at.toISOString(), processed_at: at.toISOString(), subtotal_price: "78.00", line_items: [{ id: 1, quantity: 1, price: "78.00", sku: "LBH-NV-50" }], note_attributes: [{ name: "lbh_key", value: word }], email: `shopper${id}@example.com`, customer: { email: `shopper${id}@example.com`, orders_count: 1 }, ...extra }) as never;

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
  });
  sales = require("../src/lib/key/sales-service");
  filter = require("../src/lib/key/filter-service");
  ob = require("../src/lib/key/onboarding-service");
  pure = require("../src/lib/key/onboarding");
  fp = require("../src/lib/key/filter");
  actions = require("../src/app/(key)/key/actions");
  outbox = require("../src/lib/key/adapters").mockKeyEmailOutbox;
});

/** Apply with no proofs, claim the Key, tap through onboarding; day 0 is T0. */
async function trialMember(word: string): Promise<{ id: string; code: string }> {
  const email = `${word}@example.com`;
  const t = await filter.submitApplication(app(email), { origin: ORIGIN });
  assert.equal(t.kind, "trial");
  jar.clear();
  jar.set("lbh_key_invite", { value: (t as { token: string }).token });
  signedIn = { userId: `t_${word}`, email, emailVerified: true, name: word[0].toUpperCase() + word.slice(1) };
  // Link first: their one screen is the link; its button enters the House (no free scent yet).
  assert.equal(await wentTo(actions.onboardCodeAction()), "/key");
  const m = (await svc.getMemberByClerkId(`t_${word}`))!;
  await db.update(s.keyMembers).set({ joinedAt: T0, trialStartedAt: T0 }).where(eq(s.keyMembers.id, m.id));
  return { id: m.id, code: m.trialCode! };
}

test("day 0 → first sale on day 10: own bottle never counts; one 'You made it' email; scent, Keys and invites open", { skip }, async () => {
  const { id, code } = await trialMember("tia");
  let m = await member(id);
  assert.equal(m.status, "active");
  assert.equal(m.vip, false);
  assert.equal(m.keysAvailable, 0);
  assert.equal(m.vanity, "tia");
  assert.ok(code.startsWith("TRIAL-"));

  // A trial member cannot invite (no Keys until the VIP List) and cannot pick the free scent (told why).
  const inv = await svc.createMemberInvite(id);
  assert.equal(inv.ok, false);
  assert.equal((inv as { code: string }).code, "nokeys");
  signedIn = { userId: "t_tia", email: "tia@example.com", emailVerified: true, name: "Tia" };
  const scent = (await svc.getMonthScents())[0].name;
  const ship = { scent, shipName: "Tia", address1: "1 Elm St", city: "Reseda", province: "CA", zip: "91335" };
  assert.equal(await wentTo(actions.pickScentAction(form(ship))), "/key/card?err=scentvip#c-scent");
  assert.equal((await svc.getShipRequests(id)).scent, null);
  assert.equal((await svc.getPath(m)).scent.state, "vip_locked");

  // Day 2: their own bottle with the trial code, through their own link. Not a sale; the code card goes.
  const ends = await ob.trialCodeEndsAt(m);
  assert.equal(pure.trialCodeCard(m, ends, day(1))?.code, code);
  assert.equal((await sales.attributeShopifyOrder(order(7001, "tia", day(2), { discount_codes: [{ code }] }))).status, "unattributed");
  m = await member(id);
  assert.equal(pure.trialCodeCard(m, await ob.trialCodeEndsAt(m), day(2)), null);
  // Day 3: themselves again through their link, no code: held for David, not their sale.
  const self = await sales.attributeShopifyOrder(order(7002, "tia", day(3), { email: "tia@example.com", customer: { email: "tia@example.com" } }));
  assert.equal(self.status, "held");
  // Day 4: their own Ulta receipt: always reviewed (the same rule as their own order), never auto-credited.
  const rec = await sales.submitReceipt({ member: m, postNumber: null, imageUrl: "x.jpg", receiptNumber: "R-1", storeNumber: "101", purchaseDate: day(4).toISOString().slice(0, 10), totalCents: 7_800, bottles: 1, ocrSawNoLbhItem: false, miniPick: null, shopperEmail: "TIA@example.com", ocr: {} });
  assert.equal(rec.status, "pending");
  const [r] = await db.select().from(s.keyReceipts).where(eq(s.keyReceipts.memberId, id));
  assert.ok((r.reviewReasons as string[]).includes("trial_self_purchase"));
  assert.equal(await svc.memberBottles(id), 0, "nothing counts yet");
  assert.equal((await member(id)).vip, false);

  // Day 10: a real customer through their link. Credited, VIP List, Keys, one email.
  outbox.length = 0;
  const sale = await sales.attributeShopifyOrder(order(7003, "tia", day(10)));
  assert.equal(sale.status, "recorded");
  m = await member(id);
  assert.equal(m.vip, true);
  assert.equal(m.vipSource, "first_sale");
  assert.equal(m.keysAvailable, 3);
  assert.deepEqual(outbox.filter((o) => o.to === "tia@example.com").map((o) => o.subject), ["You made it. You're on the VIP List."]);
  // Home: the banner (time-limited), its scent button, no trial line.
  assert.equal(fp.showVipCelebration(m, new Date(m.vipChangedAt.getTime() + 13 * DAY)), true);
  assert.equal(fp.showVipCelebration(m, new Date(m.vipChangedAt.getTime() + 14 * DAY)), false);
  assert.equal((await svc.getPath(m)).scent.state, "pick");
  // A second sale, the daily job on day 20 and day 31: no second email, no reminder, no pause.
  assert.equal((await sales.attributeShopifyOrder(order(7004, "tia", day(12)))).status, "recorded");
  const mail = countingMailer();
  for (const d of [20, 31]) {
    const run = await filter.runUseItOrLoseIt(day(d), mail as never);
    assert.equal(run.paused.includes(id), false);
    assert.equal(run.reminded.includes(id), false);
  }
  assert.equal(mail.sent.length, 0);
  assert.equal(outbox.filter((o) => o.to === "tia@example.com").length, 1, "exactly one VIP email");
  // My Card: the free scent now works; invites work.
  assert.equal(await wentTo(actions.pickScentAction(form(ship))), "/key/card?saved=scent");
  assert.equal((await svc.getShipRequests(id)).scent?.scent, scent);
  assert.equal((await svc.createMemberInvite(id)).ok, true);
});

test("the 'You made it' email: what it says, with and without a scent to pick", { skip }, () => {
  const a = fp.buildVipEmail({ why: "first_sale", name: "Tia Lee", link: "laurelbathhouse.com/tia", code: "TIA", scentUrl: `${ORIGIN}/key/card?open=c-scent#c-scent`, homeUrl: `${ORIGIN}/key` });
  assert.equal(a.subject, "You made it. You're on the VIP List.");
  for (const want of ["You made your first sale.", "every future drop, sent to you free", "Pick your free scent", "https://laurelbathhouse.com/tia", "Your code: TIA", `${ORIGIN}/key`]) assert.ok(a.text.includes(want), want);
  assert.ok(a.html.includes(`href="${ORIGIN}/key/card?open=c-scent#c-scent"`));
  const b = fp.buildVipEmail({ why: "team", name: null, link: null, code: null, scentUrl: null, homeUrl: `${ORIGIN}/key` });
  assert.equal(b.subject, "You're on the VIP List.");
  assert.equal(b.text.includes("first sale"), false);
  assert.equal(b.text.includes("Pick your free scent"), false);
  assert.equal(b.html.includes("<script"), false);
});

test("no sale: day-20 reminder once; day 30 pause (email once); paused = held sales, reviewed receipts, no invites; un-pause on day 60", { skip }, async () => {
  const { id } = await trialMember("ned");
  const mail = countingMailer();
  // Day 19: nothing yet. Day 20: one reminder. Day 21 and 25: nothing more.
  assert.deepEqual((await filter.runUseItOrLoseIt(day(19), mail as never)).reminded, []);
  assert.deepEqual((await filter.runUseItOrLoseIt(day(20), mail as never)).reminded, [id]);
  for (const d of [21, 25]) assert.deepEqual((await filter.runUseItOrLoseIt(day(d), mail as never)).reminded, []);
  const reminders = mail.sent.filter((x) => x.to === "ned@example.com");
  assert.equal(reminders.length, 1);
  assert.equal(reminders[0].subject, "10 days left to make your first sale");
  for (const want of ["https://laurelbathhouse.com/ned", "Your code: NED", "No pitch. Show the moment.", "/key"]) assert.ok(reminders[0].text.includes(want), want);
  assert.ok((await member(id)).verified.trialReminderAt, "the marker is on the member (no new column)");
  assert.equal(fp.daysLeftForVip(T0, day(29)), 1);

  // Day 30: paused, emailed once. Home: the paused note (the trial line is gone for good: 0 days left).
  let run = await filter.runUseItOrLoseIt(day(30), mail as never);
  assert.deepEqual(run.paused, [id]);
  assert.equal(run.emailed, 1);
  const m = await member(id);
  assert.equal(m.status, "paused");
  assert.equal(m.pauseReason, "no_sale_30d");
  assert.equal(fp.daysLeftForVip(T0, day(30)), 0);
  run = await filter.runUseItOrLoseIt(day(31), mail as never);
  assert.equal(run.paused.length + run.emailed + run.reminded.length, 0, "nothing twice");

  // Paused: no invites; a receipt always goes to review; a sale is kept but held.
  assert.equal((await svc.createMemberInvite(id)) .ok, false);
  const rec = await sales.submitReceipt({ member: m, postNumber: null, imageUrl: "y.jpg", receiptNumber: "R-9", storeNumber: "202", purchaseDate: day(33).toISOString().slice(0, 10), totalCents: 7_800, bottles: 1, ocrSawNoLbhItem: false, miniPick: null, shopperEmail: "fan@example.com", ocr: {} });
  assert.equal(rec.status, "pending");
  const held = await sales.attributeShopifyOrder(order(7101, "ned", day(35)));
  assert.equal(held.status, "held");
  assert.deepEqual((await saleRow("7101")).holdReasons, [{ kind: "paused" }]);
  // David approves it: credited, but it was after the 30 days, so no VIP List; still paused until un-paused.
  assert.equal((await sales.reviewHeldSale((await saleRow("7101")).id, true, "david")).ok, true);
  const after = await member(id);
  assert.equal(after.vip, false);
  assert.equal(after.status, "paused");
  assert.equal(await svc.memberBottles(id), 1);

  // Day 60: un-paused by hand. Fresh 30 days; with a sale on the books they are never paused again by this rule.
  await filter.changeMemberStatus(id, "active", day(60));
  const back = await member(id);
  assert.equal(back.status, "active");
  assert.equal(back.pauseEmailedAt, null, "a later pause would send its own email");
  assert.equal((await filter.runUseItOrLoseIt(day(95), mail as never)).paused.includes(id), false);
  assert.equal((await svc.createMemberInvite(id)).ok, false, "still a trial member: no Keys (owner decision)");
});

test("the reminder is never sent to a VIP, a paused member, or someone who already sold; a failed send is tried again", { skip }, async () => {
  const mail = countingMailer();
  const mk = async (no: number, word: string, v: Record<string, unknown>) =>
    (await db.insert(s.keyMembers).values({ clerkUserId: `t_${word}`, memberNo: no, vanity: word, email: `${word}@example.com`, status: "active", vip: false, keysAvailable: 0, trialStartedAt: T0, joinedAt: T0, ...v }).returning())[0];
  const vip = await mk(801, "rvip", { vip: true, vipSource: "team" });
  const paused = await mk(802, "rpaused", { status: "paused" });
  const sold = await mk(803, "rsold", {});
  await db.insert(s.keyAttributedOrders).values({ source: "shopify", externalId: "rs-1", shopifyOrderId: "rs-1", memberId: sold.id, matchedBy: "link", status: "held", netCents: 7_800, bottles: 1, commissionCents: 1_170, orderedAt: day(5) });
  const flaky = await mk(804, "rflaky", {});
  const got = await filter.sendTrialReminders(day(20), mail as never);
  assert.equal(got.includes(vip.id) || got.includes(paused.id), false);
  assert.equal(got.includes(sold.id), true, "a HELD sale is not a sale yet: they still get the reminder");
  // A send that did not go out leaves no marker, so the next day tries again.
  const down = { live: true, async send() { return { sent: false }; } };
  const [late] = await db.insert(s.keyMembers).values({ clerkUserId: "t_rlate", memberNo: 805, vanity: "rlate", email: "rlate@example.com", status: "active", vip: false, keysAvailable: 0, trialStartedAt: T0, joinedAt: T0 }).returning();
  assert.deepEqual(await filter.sendTrialReminders(day(20), down as never), []);
  assert.equal((await member(late.id)).verified.trialReminderAt, undefined);
  assert.deepEqual(await filter.sendTrialReminders(day(21), mail as never), [late.id]);
  assert.equal(got.includes(flaky.id), true);
  // Never twice.
  assert.deepEqual(await filter.sendTrialReminders(day(22), mail as never), []);
  assert.equal(fp.trialReminderSubject(1), "1 day left to make your first sale");
});

test("bought with the trial code BEFORE claiming the Key: the $39 card never shows on Home", { skip }, async () => {
  const t = await filter.submitApplication(app("pia@example.com"), { origin: ORIGIN });
  assert.equal(t.kind, "trial");
  const [w] = await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, "pia@example.com"));
  const r = await sales.attributeShopifyOrder(order(7201, "nobody", new Date(), { note_attributes: [], discount_codes: [{ code: w.trialCode.toLowerCase() }] }));
  assert.equal(r.status, "unattributed");
  const res = await ob.claimKeyWithLink({ token: (t as { token: string }).token, clerkUserId: "t_pia", email: "pia@example.com", name: "Pia" });
  assert.ok(res.ok);
  const m = await member(res.member.id);
  assert.equal(m.vip, false);
  assert.equal(pure.trialCodeCard(m, await ob.trialCodeEndsAt(m)), null);
  // And a code nobody used still shows, until it expires.
  const t2 = await filter.submitApplication(app("quin@example.com"), { origin: ORIGIN });
  const res2 = await ob.claimKeyWithLink({ token: (t2 as { token: string }).token, clerkUserId: "t_quin", email: "quin@example.com", name: "Quin" });
  assert.ok(res2.ok);
  const q = await member(res2.member.id);
  const ends = await ob.trialCodeEndsAt(q);
  assert.ok(pure.trialCodeCard(q, ends));
  assert.equal(pure.trialCodeCard(q, ends, new Date(ends!.getTime() + 1)), null, "expired");
});

test("Back Room: Add to VIP sends one email; Remove from VIP is not undone by the daily job", { skip }, async () => {
  const mail = countingMailer();
  const [m] = await db.insert(s.keyMembers).values({ clerkUserId: "t_vic", memberNo: 820, vanity: "vic", email: "vic@example.com", status: "active", vip: false, keysAvailable: 0, trialStartedAt: T0, joinedAt: T0 }).returning();
  await db.insert(s.keyLinks).values({ memberId: m.id, slug: "vic", code: "VIC", shopifyDiscountId: "mock-discount-VIC" });
  assert.equal(await filter.setVip(m.id, true, day(3), mail as never), true);
  assert.equal(await filter.setVip(m.id, true, day(3), mail as never), true, "a double tap");
  assert.deepEqual(mail.sent.map((x) => x.subject), ["You're on the VIP List."]);
  assert.ok(mail.sent[0].text.includes("Your code: VIC"));
  // Removed by the team, then a sale inside the 30 days: the daily job leaves them off the list.
  assert.equal(await filter.setVip(m.id, false, day(4), mail as never), true);
  await db.insert(s.keyAttributedOrders).values({ source: "shopify", externalId: "vic-1", shopifyOrderId: "vic-1", memberId: m.id, matchedBy: "link", status: "credited", netCents: 7_800, bottles: 1, commissionCents: 1_170, orderedAt: day(6) });
  const run = await filter.runUseItOrLoseIt(day(7), mail as never);
  assert.equal(run.promoted.includes(m.id), false);
  assert.equal((await member(m.id)).vip, false);
  assert.equal(mail.sent.length, 1);
});

test("refund of the first sale: the VIP List stays (no rule takes it back), and the pause rule sees zero sales", { skip }, async () => {
  const { id } = await trialMember("ria");
  assert.equal((await sales.attributeShopifyOrder(order(7301, "ria", day(5)))).status, "recorded");
  assert.equal((await member(id)).vip, true);
  assert.equal((await sales.reverseShopifyRefund({ id: 99, order_id: 7301, refund_line_items: [{ quantity: 1, subtotal: "78.00", line_item: { id: 1, quantity: 1, price: "78.00", sku: "LBH-NV-50" } }] } as never)).status, "reversed");
  assert.equal(await svc.memberBottles(id), 0);
  assert.equal((await member(id)).vip, true, "VIP is not revoked (owner decision)");
  const run = await filter.runUseItOrLoseIt(day(30), countingMailer() as never);
  assert.equal(run.paused.includes(id), true, "net of refunds they have no sale, so day 30 pauses them while they stay VIP");
});

test("a second pause (after an un-pause, still no sale) sends its own email", { skip }, async () => {
  const mail = countingMailer();
  const [m] = await db.insert(s.keyMembers).values({ clerkUserId: "t_zed", memberNo: 830, vanity: "zed", email: "zed@example.com", status: "active", joinedAt: T0 }).returning();
  assert.deepEqual((await filter.runUseItOrLoseIt(day(30), mail as never)).paused, [m.id]);
  await filter.changeMemberStatus(m.id, "active", day(40));
  assert.deepEqual((await filter.runUseItOrLoseIt(day(70), mail as never)).paused, [m.id]);
  assert.equal(mail.sent.filter((x) => x.to === "zed@example.com" && x.subject === "Your Key is paused for now").length, 2);
});
