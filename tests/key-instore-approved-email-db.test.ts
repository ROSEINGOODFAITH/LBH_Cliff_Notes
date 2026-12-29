/**
 * The "your Ulta video is approved" email, against a real (in-memory) Postgres (Dec 29 2026):
 * approving a video emails the creator once; approving again (or "Add the bonus line") never
 * sends a second one; the amounts and the current-method line come from the rows; a mailer that
 * throws never fails or undoes the approval; saving a payout choice marks it as chosen, and the
 * payout batch shows who is on store credit only by default.
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed. Nothing
 * leaves the machine: the mailer is a fake that only counts.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

type Schema = typeof import("../src/db/schema");
type Svc = typeof import("../src/lib/key/instore-approved-email-service");
type Choice = typeof import("../src/lib/key/payout-choice-service");
type Payouts = typeof import("../src/lib/key/payout-service");
type Msg = import("../src/lib/key/adapters/email").KeyEmailMessage;

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

let db: any;
let s: Schema;
let svc: Svc;
let choice: Choice;
let payouts: Payouts;
let eq: any;
const ids: Record<string, string> = {};
const NOW = new Date("2026-12-29T15:00:00-08:00");

function fakeMailer(mode: "ok" | "throw" = "ok") {
  const sent: Msg[] = [];
  return {
    sent,
    live: true,
    async send(m: Msg) {
      sent.push(m);
      if (mode === "throw") throw new Error("Gmail is down");
      return { sent: true as const, ref: "m" };
    },
  };
}
const opts = (mailer: ReturnType<typeof fakeMailer>) => ({ mailer, replyTo: "owner@example.com", origin: "https://key.example.com", now: NOW, log: () => {} });

before(async () => {
  if (!pglite) return;
  const { drizzle } = require("drizzle-orm/pglite");
  ({ eq } = require("drizzle-orm"));
  s = require("../src/db/schema");
  const pg = new pglite.PGlite();
  db = drizzle(pg, { schema: s });
  const dir = path.join(__dirname, "..", "drizzle");
  for (const f of fs.readdirSync(dir).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort()) {
    for (const stmt of fs.readFileSync(path.join(dir, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt);
  }
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  svc = require("../src/lib/key/instore-approved-email-service");
  choice = require("../src/lib/key/payout-choice-service");
  payouts = require("../src/lib/key/payout-service");

  const member = async (no: number, vanity: string, v: Record<string, unknown> = {}) => {
    const [m] = await db.insert(s.keyMembers).values({ clerkUserId: `t_${vanity}`, memberNo: no, vanity, status: "active", tiktokHandle: vanity, email: `${vanity}@example.com`, keysAvailable: 3, vip: true, ...v }).returning();
    ids[vanity] = m.id;
    return m;
  };
  await member(1, "rae"); // a fast-pass creator: never asked how to be paid
  await member(2, "lena", { payoutMethod: "paypal", payoutHandle: "lena.pays@example.com" });
  await member(3, "noaddr", { email: null });
});

/** A waiting in-store video, sent in during the endcap week ($250, paid 1 day after approval). */
async function video(vanity: string, slot: number, v: Record<string, unknown> = {}): Promise<string> {
  const [row] = await db
    .insert(s.keyInstoreVideos)
    .values({ memberId: ids[vanity], storeNum: "33", store: "Ulta #33 · Scottsdale, AZ", bonusCents: 25_000, slot, payDaysAfterApproval: 1, createdAt: new Date(NOW.getTime() - 3_600_000), ...v })
    .returning();
  return row.id;
}
const mailEvents = async (videoId: string) => (await db.select().from(s.events).where(eq(s.events.type, svc.APPROVED_EMAIL_EVENT))).filter((e: any) => e.payload?.videoId === videoId);

test("approving emails the creator once, with the amounts and the payout options; replies go to the owner", { skip }, async () => {
  const id = await video("rae", 1);
  const mailer = fakeMailer();
  const res = await svc.reviewInStoreVideoAndEmail(id, true, "owner@example.com", null, { ...opts(mailer), defer: (t) => void (ids.pending = t as never) });
  assert.equal(res.ok, true);
  assert.match(res.message, /^Approved\. \$250 added to their earnings\./);
  assert.match(res.message, /being emailed/);
  // The approval is saved before any email work starts.
  assert.equal(mailer.sent.length, 0);
  const [v] = await db.select().from(s.keyInstoreVideos).where(eq(s.keyInstoreVideos.id, id));
  assert.equal(v.status, "approved");
  await (ids.pending as unknown as () => Promise<unknown>)();
  assert.equal(mailer.sent.length, 1);
  const m = mailer.sent[0];
  assert.equal(m.to, "rae@example.com");
  assert.equal(m.replyTo, "owner@example.com");
  assert.equal(m.subject, "Your Ulta video is approved. $250 is yours.");
  assert.match(m.text, /Your video from Ulta #33 · Scottsdale, AZ is approved\./);
  assert.match(m.text, /You're paid 1 day after approval\. That's Wednesday, December 30\./);
  assert.match(m.text, /Pick how you want to be paid:/);
  assert.ok(m.text.includes("- PayPal: $250"));
  assert.ok(m.text.includes("- Venmo: $250"));
  assert.ok(m.text.includes("- Laurel Bath House store credit: $312.50"));
  assert.ok(m.text.includes("https://key.example.com/key/payout?m=store_credit"));
  assert.match(m.text, /You've used 1 of 5\./);
  assert.match(m.text, /reply to this email with your PayPal email or Venmo @handle/);
  assert.ok(!m.text.includes("Nothing to do")); // never chose: no "you're set" line
  const ev = await mailEvents(id);
  assert.deepEqual(ev.map((e: any) => e.payload.sent), [true]);
});

test("approving again, or 'Add the bonus line', never sends a second email", { skip }, async () => {
  const id = await video("rae", 2);
  const mailer = fakeMailer();
  const first = await svc.reviewInStoreVideoAndEmail(id, true, "owner@example.com", null, opts(mailer));
  assert.equal(first.emailed, true);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(mailer.sent.length, 1);
  // The same button again.
  const again = await svc.reviewInStoreVideoAndEmail(id, true, "owner@example.com", null, opts(mailer));
  assert.match(again.message, /Already approved/);
  assert.equal(again.emailed, false);
  // "Add the bonus line": the ledger row went missing, the button re-adds it. Still no email.
  await db.delete(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, id));
  const readd = await svc.reviewInStoreVideoAndEmail(id, true, "owner@example.com", null, opts(mailer));
  assert.match(readd.message, /^Approved\. \$250 added/);
  assert.equal(readd.emailed, false);
  // And even a direct second call is stopped by the activity-log guard.
  assert.deepEqual(await svc.sendInStoreApprovedEmail(id, opts(mailer)), { sent: false, reason: "Already sent for this video." });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(mailer.sent.length, 1);
  const ledger = await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, id));
  assert.equal(ledger.length, 1); // one bonus row, whatever was pressed
});

test("a creator who already chose reads 'You're set to …'; the full payout address is never in the email", { skip }, async () => {
  const id = await video("lena", 1, { payDaysAfterApproval: null, bonusCents: 20_000, createdAt: new Date(NOW.getTime() - 10 * 86_400_000) });
  const mailer = fakeMailer();
  await svc.reviewInStoreVideoAndEmail(id, true, "owner@example.com", null, opts(mailer));
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(mailer.sent.length, 1);
  const m = mailer.sent[0];
  assert.equal(m.subject, "Your Ulta video is approved. $200 is yours.");
  assert.match(m.text, /You're set to PayPal · lena\.pays@…\. Nothing to do\./);
  assert.ok(!m.text.includes("lena.pays@example.com") && !m.html.includes("lena.pays@example.com"));
  assert.ok(m.text.includes("- Laurel Bath House store credit: $250")); // $200 + 25%
  assert.match(m.text, /It goes out with our next payout\./); // sent in 10 days ago: already past the normal wait
});

test("a mailer that throws never fails or undoes the approval, and a declined video sends nothing", { skip }, async () => {
  const id = await video("rae", 3);
  const mailer = fakeMailer("throw");
  const res = await svc.reviewInStoreVideoAndEmail(id, true, "owner@example.com", null, opts(mailer));
  assert.equal(res.ok, true);
  assert.match(res.message, /^Approved\. \$250 added/);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(mailer.sent.length, 1); // it tried once
  const [v] = await db.select().from(s.keyInstoreVideos).where(eq(s.keyInstoreVideos.id, id));
  assert.equal(v.status, "approved");
  assert.equal((await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.externalId, id))).length, 1);
  assert.deepEqual((await mailEvents(id)).map((e: any) => e.payload.sent), [false]);
  // A defer that itself blows up (nowhere to run the email) still leaves the approval standing.
  const id2 = await video("rae", 4);
  const res2 = await svc.reviewInStoreVideoAndEmail(id2, true, "owner@example.com", null, { ...opts(fakeMailer()), defer: () => { throw new Error("no request scope"); } });
  assert.equal(res2.ok, true);
  assert.equal(res2.emailed, false);
  // No email on file: approved, nothing sent, and the reason is kept for the Back Room row.
  const id3 = await video("noaddr", 1);
  const none = fakeMailer();
  assert.equal((await svc.reviewInStoreVideoAndEmail(id3, true, "owner@example.com", null, opts(none))).ok, true);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(none.sent.length, 0);
  assert.equal((await svc.approvedEmailStatus([id3])).get(id3)?.reason, "No email on file for this creator.");
  // Declined: no email.
  const id4 = await video("lena", 2);
  const dec = fakeMailer();
  const d = await svc.reviewInStoreVideoAndEmail(id4, false, "owner@example.com", "Not filmed in store", opts(dec));
  assert.equal(d.emailed, false);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(dec.sent.length, 0);
});

test("saving a payout choice marks it as chosen; the team can set it for a creator with the same rules", { skip }, async () => {
  const { payoutState } = require("../src/lib/key/payout-choice");
  const read = async (v: string) => (await db.select().from(s.keyMembers).where(eq(s.keyMembers.id, ids[v])))[0];
  assert.equal(payoutState(await read("rae")).why, "never_chose");
  // The team types in what the creator replied with.
  const bad = await choice.setMemberPayoutByTeam(ids.rae, "venmo", "rae@example.com");
  assert.equal(bad.ok, false);
  assert.equal(payoutState(await read("rae")).why, "never_chose"); // nothing saved
  const ok = await choice.setMemberPayoutByTeam(ids.rae, "venmo", "@rae-films");
  assert.deepEqual(ok, { ok: true, message: "Saved. They are paid by Venmo · @rae-films." });
  assert.deepEqual([(await read("rae")).payoutMethod, (await read("rae")).payoutHandle], ["venmo", "@rae-films"]);
  // Choosing store credit on purpose is a choice (and other keys in `verified` are kept).
  await db.update(s.keyMembers).set({ payoutMethod: "store_credit", payoutHandle: null, verified: { w9: true } }).where(eq(s.keyMembers.id, ids.rae));
  assert.equal(payoutState(await read("rae")).why, "never_chose");
  await choice.savePayoutChoice(ids.rae, { method: "store_credit", handle: null }, NOW);
  const after = await read("rae");
  assert.equal(payoutState(after).needsChoice, false);
  assert.equal(after.verified.w9, true);
  assert.equal(after.verified.payoutChosenAt, NOW.toISOString());
});

test("the payout batch shows who is on store credit only because they never chose", { skip }, async () => {
  await db.update(s.keyMembers).set({ payoutMethod: "store_credit", payoutHandle: null, verified: {} }).where(eq(s.keyMembers.id, ids.noaddr));
  const later = new Date(NOW.getTime() + 5 * 86_400_000);
  const rows = await payouts.payoutPreview(later);
  const by = new Map(rows.map((r) => [r.handle, r]));
  assert.equal(by.get("@noaddr")?.neverChose, true);
  assert.equal(by.get("@rae")?.neverChose, false); // chose store credit on purpose in the test above
  assert.equal(by.get("@lena")?.neverChose, false);
  assert.equal(by.get("@lena")?.method, "paypal");
});
