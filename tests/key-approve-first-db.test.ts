/**
 * Dec 14 2026, against a real (in-memory) Postgres:
 *  - Nobody is auto-trialed: an applicant who skips every proof waits on the Waitlist (no code, no
 *    link, no trial email), and "Not now" is still what starts a trial.
 *  - One tap puts a trial applicant into the program: a Key is emailed, the trial link stops
 *    working, the trial code is switched off, and a second tap changes nothing.
 * PGlite when installed (else skipped); Shopify is the mock adapter and the mailer only counts.
 * Every person and address is invented.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

(process.env as Record<string, string>).NODE_ENV = "test";
process.env.KEY_MOCK = "1";

type Schema = typeof import("../src/db/schema");
type Filter = typeof import("../src/lib/key/filter-service");
type Approve = typeof import("../src/lib/key/trial-approve-service");
type Shopify = typeof import("../src/lib/key/adapters/shopify");

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";
const ORIGIN = "https://key.example";

let db: any;
let s: Schema;
let filter: Filter;
let approve: Approve;
let shop: Shopify;
let cfg: typeof import("../src/lib/key/config");
let eq: (a: unknown, b: unknown) => unknown;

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
  fakeModule(require.resolve("next/server"), { after: (fn: () => unknown) => void fn });
  cfg = require("../src/lib/key/config");
  filter = require("../src/lib/key/filter-service");
  approve = require("../src/lib/key/trial-approve-service");
  shop = require("../src/lib/key/adapters/shopify");
});

function countingMailer() {
  const sent: Array<{ to: string; subject: string; text: string; html: string }> = [];
  return { sent, live: true, async send(m: { to: string; subject: string; text: string; html: string }) { sent.push(m); return { sent: true as const, ref: `fake-${sent.length}` }; } };
}
const noClerk = { live: false, async invite() { return { ok: false, reason: "off" }; } } as never;
const noProofs = (email: string) => ({ email, name: null, tiktokHandle: email.split("@")[0].replace(/\W/g, ""), igHandle: null, proofs: { saleUrl: null, saleShot: null, lastSale: null, statsShot: null, count: 0 } });
const rowByEmail = async (email: string) => (await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, email)))[0];
const ops = (op: string) => shop.mockShopifyLog.filter((l) => l.op === op);

test("the default is OFF: skipping every proof puts them in line for David (no trial, no code, no email)", { skip }, async () => {
  assert.equal(cfg.KEY_CONFIG.trial.autoStart, false);
  const codes = ops("createTrialDiscount").length;
  const mailer = countingMailer();
  const out = await filter.submitApplication(noProofs("goodengagement@example.com") as never, { origin: ORIGIN, mailer: mailer as never });
  assert.equal(out.kind, "added");
  const row = await rowByEmail("goodengagement@example.com");
  assert.equal(row.status, "new");
  assert.equal(row.trialCode, null);
  assert.equal(row.trialAt, null);
  assert.equal(row.inviteId, null);
  assert.equal(mailer.sent.length, 0);
  assert.equal(ops("createTrialDiscount").length, codes);
});

test("\"Not now\" on the Waitlist is still what starts a trial", { skip }, async () => {
  const mailer = countingMailer();
  await filter.submitApplication(noProofs("notnow@example.com") as never, { origin: ORIGIN, mailer: mailer as never });
  const row = await rowByEmail("notnow@example.com");
  const res = await filter.trialFromWaitlist(row.id, { origin: ORIGIN, mailer: mailer as never, notNow: true });
  assert.equal(res.kind, "trial");
  assert.equal((await rowByEmail("notnow@example.com")).status, "trial");
  assert.equal(mailer.sent.length, 1);
});

test("trial → one tap Approve: Key emailed, trial link dead, code switched off; a second tap changes nothing", { skip }, async () => {
  const first = countingMailer();
  const out = await filter.submitApplication(noProofs("upgrade@example.com") as never, { origin: ORIGIN, mailer: first as never, autoTrial: true });
  assert.equal(out.kind, "trial");
  const trial = await rowByEmail("upgrade@example.com");
  assert.equal(trial.status, "trial");
  const offBefore = ops("deactivateDiscountCode").length;

  const mailer = countingMailer();
  const res = await approve.approveFromTrial(trial.id, { origin: ORIGIN, mailer: mailer as never, clerk: noClerk });
  assert.equal(res.kind, "approved");
  assert.equal(res.kind === "approved" && res.emailed, true);
  const after = await rowByEmail("upgrade@example.com");
  assert.equal(after.status, "invited");
  assert.notEqual(after.inviteId, trial.inviteId);
  assert.equal(mailer.sent.length, 1);
  assert.equal(mailer.sent[0].to, "upgrade@example.com");
  assert.match(mailer.sent[0].subject, /approved/i);
  const [oldLink] = await db.select().from(s.keyInvites).where(eq(s.keyInvites.id, trial.inviteId));
  assert.equal(oldLink.status, "revoked", "the trial link no longer works");
  assert.equal(ops("deactivateDiscountCode").length, offBefore + 1);
  assert.match(approve.trialApproveMessage(res), /upgrade@example\.com is approved\. Their Key is emailed\./);
  // The trial screen for the old link is gone too.
  assert.equal((await filter.trialLinkByToken(out.kind === "trial" ? out.token : "")).trial, null);

  const again = await approve.approveFromTrial(trial.id, { origin: ORIGIN, mailer: mailer as never, clerk: noClerk });
  assert.equal(again.kind, "not_trial");
  assert.equal(mailer.sent.length, 1);
  assert.equal(ops("deactivateDiscountCode").length, offBefore + 1);
});

test("a trial who already made their account is not re-invited: the message points to Add to VIP", { skip }, async () => {
  const mailer = countingMailer();
  await filter.submitApplication(noProofs("joinedtrial@example.com") as never, { origin: ORIGIN, mailer: mailer as never, autoTrial: true });
  const row = await rowByEmail("joinedtrial@example.com");
  await db.update(s.keyInvites).set({ status: "used", usedAt: new Date() }).where(eq(s.keyInvites.id, row.inviteId));
  const res = await approve.approveFromTrial(row.id, { origin: ORIGIN, mailer: mailer as never, clerk: noClerk });
  assert.equal(res.kind, "joined");
  assert.match(approve.trialApproveMessage(res), /Add to VIP/);
  assert.equal((await rowByEmail("joinedtrial@example.com")).status, "trial");
  assert.equal(mailer.sent.length, 1, "only the first trial email");
  assert.equal((await approve.approveFromTrial("00000000-0000-4000-8000-000000000000", { origin: ORIGIN })).kind, "not_found");
});
