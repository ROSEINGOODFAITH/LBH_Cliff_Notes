/**
 * Back Room → "Approved · not signed up yet" → Edit email (Dec 12 2026), against a real (in-memory)
 * Postgres: a mistyped applicant email is corrected once; a trial keeps its ONE code (moved to the
 * corrected email's Shopify customer, never a second code) and gets the trial email again with the
 * same link; an approval gets a fresh Key at the corrected address; an email that belongs to someone
 * else, a bad email, or a person who already joined changes nothing.
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed. Shopify is the
 * mock adapter (NODE_ENV=test) and the mailer only counts; nothing leaves the machine. Every person
 * and address is invented.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

(process.env as Record<string, string>).NODE_ENV = "test";
process.env.KEY_MOCK = "1";

type Schema = typeof import("../src/db/schema");
type Filter = typeof import("../src/lib/key/filter-service");
type Fix = typeof import("../src/lib/key/fix-email-service");
type Svc = typeof import("../src/lib/key/service");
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
let fix: Fix;
let svc: Svc;
let shop: Shopify;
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
  // These tests cover the applicant-started trial; it is off by default since Dec 14 2026 (KEY_CONFIG.trial.autoStart).
  (require("../src/lib/key/config").KEY_CONFIG.trial as { autoStart: boolean }).autoStart = true;
  fakeModule(require.resolve("next/server"), { after: (fn: () => unknown) => void fn });
  svc = require("../src/lib/key/service");
  filter = require("../src/lib/key/filter-service");
  fix = require("../src/lib/key/fix-email-service");
  shop = require("../src/lib/key/adapters/shopify");
});

function countingMailer() {
  const sent: Array<{ to: string; subject: string; text: string; html: string }> = [];
  return { sent, live: true, async send(m: { to: string; subject: string; text: string; html: string }) { sent.push(m); return { sent: true as const, ref: `fake-${sent.length}` }; } };
}
const noClerk = { live: false, async invite() { return { ok: false, reason: "off" }; } } as never;
const app = (email: string) => ({ email, name: null, tiktokHandle: email.split("@")[0].replace(/\W/g, ""), igHandle: null, proofs: { saleUrl: null, saleShot: null, lastSale: null, statsShot: null, count: 0 } });
const rowOf = async (id: string) => (await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.id, id)))[0];
const rowByEmail = async (email: string) => (await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, email)))[0];
const ops = (op: string) => shop.mockShopifyLog.filter((l) => l.op === op);

async function trialApplicant(email: string) {
  const mailer = countingMailer();
  const out = await filter.submitApplication(app(email) as never, { origin: ORIGIN, mailer: mailer as never });
  assert.equal(out.kind, "trial");
  const row = await rowByEmail(email);
  assert.equal(row.status, "trial");
  assert.ok(row.trialCode);
  return { row, token: out.kind === "trial" ? out.token : "" };
}

test("looksLikeEmail", { skip }, () => {
  assert.equal(fix.looksLikeEmail("ana@gmail.com"), true);
  assert.equal(fix.looksLikeEmail("ana@gmail"), false);
  assert.equal(fix.looksLikeEmail("ana gmail.com"), false);
  assert.equal(fix.looksLikeEmail("ana@@gmail.com"), false);
  assert.equal(fix.looksLikeEmail(""), false);
});

test("trial with a typo → email fixed, the SAME code moved to it (no second code), trial email re-sent with the same link", { skip }, async () => {
  const { row, token } = await trialApplicant("ana.typo@gmail.comt");
  const creates = ops("createTrialDiscount").length;
  const mailer = countingMailer();
  const res = await fix.fixApplicantEmail(row.id, "  Ana.Typo@Gmail.com ", { origin: ORIGIN, mailer: mailer as never });
  assert.equal(res.kind, "fixed");
  assert.equal(res.kind === "fixed" && res.was, "trial");
  assert.equal(res.kind === "fixed" && res.emailed, true);
  const after = await rowOf(row.id);
  assert.equal(after.email, "ana.typo@gmail.com");
  assert.equal(after.status, "trial");
  assert.equal(after.trialCode, row.trialCode, "the same code");
  assert.equal(after.inviteId, row.inviteId, "the same link");
  assert.equal(ops("createTrialDiscount").length, creates, "never a second code");
  assert.deepEqual(ops("retargetTrialDiscount").at(-1), { op: "retargetTrialDiscount", detail: `${row.trialCode}:ana.typo@gmail.comt>ana.typo@gmail.com` });
  assert.equal(mailer.sent.length, 1);
  assert.equal(mailer.sent[0].to, "ana.typo@gmail.com");
  assert.ok(mailer.sent[0].text.includes(row.trialCode));
  assert.ok(mailer.sent[0].text.includes(`/key/i/${token}`));
  const [invite] = await db.select().from(s.keyInvites).where(eq(s.keyInvites.id, row.inviteId));
  assert.equal(invite.note, "trial:ana.typo@gmail.com");
  assert.equal(invite.emailStatus, "sent");
  assert.match(fix.fixEmailMessage(res), /Trial email sent to ana\.typo@gmail\.com/);
  // A second tap with the same address changes and sends nothing.
  const again = await fix.fixApplicantEmail(row.id, "ana.typo@gmail.com", { origin: ORIGIN, mailer: mailer as never });
  assert.equal(again.kind, "same");
  assert.equal(mailer.sent.length, 1);
});

test("Shopify can't move the code → the email is still fixed and sent, and the row says the code needs a look", { skip }, async () => {
  const { row } = await trialApplicant("bo.typo@gmial.con");
  const real = shop.mockShopify.retargetTrialDiscount;
  shop.mockShopify.retargetTrialDiscount = async () => ({ ok: false, ref: null, tiedToEmail: false, message: "Access denied", mock: false });
  try {
    const mailer = countingMailer();
    const res = await fix.fixApplicantEmail(row.id, "bo.typo@gmail.com", { origin: ORIGIN, mailer: mailer as never });
    assert.equal(res.kind === "fixed" && res.codeMoved, false);
    assert.equal(mailer.sent.length, 1);
    assert.match((await rowOf(row.id)).trialCodeNote ?? "", /could not move the code/);
    assert.match(fix.fixEmailMessage(res), /could not move the code/);
  } finally {
    shop.mockShopify.retargetTrialDiscount = real;
  }
});

test("approved (Key emailed) with a typo → a fresh Key goes to the corrected address", { skip }, async () => {
  const [w] = await db.insert(s.keyWaitlist).values({ email: "cy.typo@yaho.com", tiktokHandle: "cytypo", proofCount: 2 }).returning();
  const first = countingMailer();
  const approved = await svc.inviteFromWaitlist(w.id, null, ORIGIN, { mailer: first as never, clerk: noClerk });
  assert.equal(approved.ok, true);
  assert.equal(first.sent[0].to, "cy.typo@yaho.com");
  const before = await rowOf(w.id);
  const mailer = countingMailer();
  const res = await fix.fixApplicantEmail(w.id, "cy.typo@yahoo.com", { origin: ORIGIN, mailer: mailer as never, clerk: noClerk });
  assert.equal(res.kind, "fixed");
  assert.equal(res.kind === "fixed" && res.was, "invited");
  assert.equal(res.kind === "fixed" && res.emailed, true);
  const after = await rowOf(w.id);
  assert.equal(after.email, "cy.typo@yahoo.com");
  assert.notEqual(after.inviteId, before.inviteId, "a fresh Key (the old link is retired)");
  assert.equal(mailer.sent.length, 1);
  assert.equal(mailer.sent[0].to, "cy.typo@yahoo.com");
  assert.match(fix.fixEmailMessage(res), /fresh Key sent to cy\.typo@yahoo\.com/);
});

test("nothing changes: a bad email, someone else's email, someone still in line, someone who joined", { skip }, async () => {
  const { row } = await trialApplicant("di.typo@gmail.comm");
  const mailer = countingMailer();
  const deps = { origin: ORIGIN, mailer: mailer as never };
  assert.equal((await fix.fixApplicantEmail(row.id, "not-an-email", deps)).kind, "bad_email");
  assert.equal((await fix.fixApplicantEmail(row.id, null, deps)).kind, "bad_email");
  // Another application has it.
  await db.insert(s.keyWaitlist).values({ email: "taken@example.com", tiktokHandle: "taken" });
  assert.equal((await fix.fixApplicantEmail(row.id, "Taken@Example.com", deps)).kind, "taken");
  // A member has it.
  await db.insert(s.keyMembers).values({ clerkUserId: "t_member", memberNo: 901, vanity: "memberword", status: "active", email: "member@example.com", tiktokHandle: "memberword" });
  assert.equal((await fix.fixApplicantEmail(row.id, "member@example.com", deps)).kind, "taken");
  // Still in line (undecided): not fixed here.
  const [inLine] = await db.insert(s.keyWaitlist).values({ email: "inline@example.con", tiktokHandle: "inline", proofCount: 1 }).returning();
  assert.equal((await fix.fixApplicantEmail(inLine.id, "inline@example.com", deps)).kind, "not_pending");
  // Joined: their trial link was used.
  await db.update(s.keyInvites).set({ status: "used", usedAt: new Date() }).where(eq(s.keyInvites.id, row.inviteId));
  assert.equal((await fix.fixApplicantEmail(row.id, "di.typo@gmail.com", deps)).kind, "joined");
  assert.equal((await fix.fixApplicantEmail("00000000-0000-4000-8000-000000000000", "x@example.com", deps)).kind, "not_found");
  assert.equal((await rowOf(row.id)).email, "di.typo@gmail.comm");
  assert.equal(mailer.sent.length, 0);
  assert.equal(ops("retargetTrialDiscount").filter((l) => l.detail.includes("di.typo")).length, 0);
});
