/**
 * Back Room Waitlist "Not now → trial" (David, Dec 9 2026), against a real (in-memory) Postgres:
 * "Not now" moves the applicant into the SAME trial as skipping every proof (one $39 code, one trial
 * link, status "trial", the trial email with one kind opening line). A double tap makes nothing twice;
 * a row that already joined, or is already a trial, is left alone. The trial member that comes out of
 * it runs on the same clock, VIP check, reminder and pause as any trial member.
 *
 * Plus the pure bits of the same change: the Back Room's result line, the "We reply within 3 days."
 * line on the "You're in line" screen, and the trial email's opening line.
 *
 * Uses PGlite when it is installed; without it the DB tests are skipped, never failed. Nothing leaves
 * the machine: Shopify is the mock (NODE_ENV=test) and email is a fake mailer that only counts.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { KEY_CONFIG } from "../src/lib/key/config";
import { buildTrialEmail, notNowMessage, replyLine } from "../src/lib/key/filter";

type Schema = typeof import("../src/db/schema");
type Svc = typeof import("../src/lib/key/service");
type Filter = typeof import("../src/lib/key/filter-service");

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

const DAY = 86_400_000;
const ORIGIN = "https://app.example";
let db: any;
let s: Schema;
let svc: Svc;
let filter: Filter;
let eq: (a: unknown, b: unknown) => unknown;
let log: Array<{ op: string; detail: string }>;

type Sent = { to: string; subject: string; text: string; html: string };
/** A mailer that counts what it was asked to send (and says it went). */
function fakeMailer() {
  const sent: Sent[] = [];
  return { sent, live: true, async send(m: Sent) { sent.push(m); return { sent: true as const, ref: `fake-${sent.length}` }; } };
}

const proofs = (count: number) => ({ saleUrl: count ? "https://www.tiktok.com/@x/video/1" : null, saleShot: null, lastSale: count > 1 ? "Lip oil, ~40" : null, statsShot: null, count });
const app = (email: string, count: number) => ({ email, name: null, tiktokHandle: email.split("@")[0], igHandle: null, proofs: proofs(count) });
const row = async (email: string) => (await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, email)))[0];
const codesMade = () => log.filter((l) => l.op === "createTrialDiscount").length;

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
  filter = require("../src/lib/key/filter-service");
  log = require("../src/lib/key/adapters").mockShopifyLog;
});

/* ------------------------------------------------------------------ pure */

test("the Back Room's line after Not now: 'Sent the trial to …' only when the email really went", () => {
  assert.equal(notNowMessage({ kind: "trial", email: "ana@example.com", emailed: true, emailError: null }), "Sent the trial to ana@example.com.");
  assert.equal(notNowMessage({ kind: "trial", email: "ana@example.com", emailed: false, emailError: "Email is off." }), "Trial made for ana@example.com, but the email didn't go out: Email is off. Their code and link are on their row.");
  assert.match(notNowMessage({ kind: "already_trial", email: "ana@example.com" }), /already in the trial\. Nothing sent again\./);
  assert.match(notNowMessage({ kind: "joined", email: "ana@example.com" }), /already joined\. Nothing changed\./);
  assert.equal(notNowMessage({ kind: "not_found", email: null }), "Couldn't find that person on the waitlist.");
  for (const k of ["trial", "already_trial", "joined", "not_new", "not_found"]) assert.doesNotMatch(notNowMessage({ kind: k, email: "a@b.co", emailed: true }), /reject|declin/i);
});

test("'You're in line' promises a reply in KEY_CONFIG.apply.replyDays days", () => {
  assert.equal(KEY_CONFIG.apply.replyDays, 3);
  assert.equal(replyLine(), "We reply within 3 days.");
  assert.equal(replyLine(1), "We reply within 1 day.");
  assert.equal(replyLine(5), "We reply within 5 days.");
  const page = fs.readFileSync(path.join(__dirname, "..", "src", "app", "(key)", "key", "apply", "page.tsx"), "utf8");
  assert.match(page, /!ALREADY_IN\.has\(done\) && \(\s*<p[^>]*>\s*\{replyLine\(\)\}/, "shown on the in-line screens only, not on 'already in'");
});

test("the trial email for Not now: one kind line before the steps, in both versions; the normal trial email has none", () => {
  const line = KEY_CONFIG.apply.trial.notNowLine;
  assert.equal(line, "We're not approving straight in yet, but you can prove it in the trial.");
  assert.doesNotMatch(line, /reject|declin|sorry/i);
  const args = { code: "TRIAL-ABCDEF", shopUrl: null, accountUrl: "https://a.example/key/i/t", trialUrl: "https://a.example/key/apply?done=trial&t=t", codeEndsAt: null };
  const m = buildTrialEmail({ ...args, intro: line });
  const plain = buildTrialEmail(args);
  assert.ok(m.text.indexOf(line) > m.text.indexOf(KEY_CONFIG.apply.trial.headline));
  assert.ok(m.text.indexOf(line) < m.text.indexOf(KEY_CONFIG.apply.trial.stepsIntro), "before the steps");
  assert.equal(m.text.split(line).length - 1, 1);
  const html = m.html.replace(/&rsquo;/g, "'");
  assert.equal(html.split(line).length - 1, 1);
  assert.ok(html.indexOf(line) < html.indexOf(KEY_CONFIG.apply.trial.stepsIntro));
  assert.equal(plain.text.includes(line), false);
  assert.equal(plain.html.replace(/&rsquo;/g, "'").includes(line), false);
  // Everything else is the same email.
  assert.equal(m.text.replace(`${line}\n`, ""), plain.text);
  assert.equal(m.subject, plain.subject);
});

test("'Terms apply.' links to /key/details, which is a public page (opens signed out)", () => {
  const mw = fs.readFileSync(path.join(__dirname, "..", "src", "middleware.ts"), "utf8");
  assert.match(mw, /isPublicRoute = createRouteMatcher\(\[[\s\S]*"\/key\/details",[\s\S]*\]\)/);
  assert.equal(KEY_CONFIG.termsPath, "/key/details");
});

test("the Back Room button reads 'Not now → trial' and calls the trial path, not a plain decline", () => {
  const page = fs.readFileSync(path.join(__dirname, "..", "src", "app", "key-admin", "waitlist", "page.tsx"), "utf8");
  assert.match(page, /Not now → trial/);
  const actions = fs.readFileSync(path.join(__dirname, "..", "src", "app", "key-admin", "actions.ts"), "utf8");
  assert.match(actions, /trialFromWaitlist\(id/);
  assert.match(actions, /notNowMessage\(res\)/);
  assert.doesNotMatch(actions, /declineWaitlist/);
});

/* -------------------------------------------------------------------- DB */

let notNowToken = "";
test("Not now → trial: exactly one code, one trial link and one email (with the kind line); the row is a trial", { skip }, async () => {
  log.length = 0;
  const mailer = fakeMailer();
  const added = await filter.submitApplication(app("nina@example.com", 2), { origin: ORIGIN, mailer });
  assert.equal(added.kind, "added");
  assert.equal(mailer.sent.length, 0);
  const w0 = await row("nina@example.com");
  assert.equal(w0.status, "new");

  const res = await filter.trialFromWaitlist(w0.id, { origin: ORIGIN, mailer });
  assert.deepEqual(res, { kind: "trial", email: "nina@example.com", emailed: true, emailError: null });
  const w = await row("nina@example.com");
  assert.equal(w.status, "trial");
  assert.ok(w.trialAt);
  assert.match(w.trialCode, /^TRIAL-[A-Z2-9]{6}$/);
  assert.equal(Math.round((w.trialCodeEndsAt.getTime() - w.trialAt.getTime()) / DAY), KEY_CONFIG.trial.codeDays);
  assert.equal(w.proofCount, 2, "what they showed stays on the row");
  assert.equal(codesMade(), 1, "one $39 code");
  assert.deepEqual(log.filter((l) => l.op === "createTrialDiscount").map((l) => l.detail), [`${w.trialCode}:nina@example.com:0.5`]);

  const invites = await db.select().from(s.keyInvites).where(eq(s.keyInvites.waitlistId, w.id));
  assert.equal(invites.length, 1, "one trial link");
  const [inv] = invites;
  assert.equal(inv.id, w.inviteId);
  assert.equal(inv.inviterId, null);
  assert.equal(inv.note, "trial-notnow:nina@example.com");
  assert.equal(inv.emailStatus, "sent");
  notNowToken = inv.token;

  assert.equal(mailer.sent.length, 1, "one email");
  const [mail] = mailer.sent;
  assert.equal(mail.to, "nina@example.com");
  assert.equal(mail.subject, KEY_CONFIG.apply.trial.emailSubject);
  assert.ok(mail.text.indexOf(KEY_CONFIG.apply.trial.notNowLine) < mail.text.indexOf(KEY_CONFIG.apply.trial.stepsIntro));
  assert.ok(mail.text.includes(w.trialCode));
  assert.ok(mail.text.includes(`${ORIGIN}/key/i/${inv.token}`), "their account link");
  assert.ok(mail.text.includes(`${ORIGIN}/key/apply?done=trial&t=${inv.token}`), "the trial screen");

  // The trial screen opens from the link, exactly like an applicant's own trial.
  assert.equal((await filter.trialByToken(inv.token))?.code, w.trialCode);
  // The Back Room shows where the trial came from.
  const listed = (await svc.listWaitlist()).find((r) => r.id === w.id);
  assert.equal(listed?.notNowTrial, true);
  assert.equal(listed?.status, "trial");
  assert.equal(await svc.waitlistCount(), 0, "no longer in line for David");

  // A second tap afterwards: nothing new.
  const again = await filter.trialFromWaitlist(w.id, { origin: ORIGIN, mailer });
  assert.deepEqual(again, { kind: "already_trial", email: "nina@example.com" });
  assert.equal(codesMade(), 1);
  assert.equal(mailer.sent.length, 1);
  assert.equal((await db.select().from(s.keyInvites).where(eq(s.keyInvites.waitlistId, w.id))).length, 1);
  assert.equal((await row("nina@example.com")).trialCode, w.trialCode);
});

test("double tap at the same moment: one winner, one code, one link, one email", { skip }, async () => {
  log.length = 0;
  const mailer = fakeMailer();
  await filter.submitApplication(app("dot@example.com", 3), { origin: ORIGIN, mailer });
  const w0 = await row("dot@example.com");
  const both = await Promise.all([filter.trialFromWaitlist(w0.id, { origin: ORIGIN, mailer }), filter.trialFromWaitlist(w0.id, { origin: ORIGIN, mailer })]);
  assert.deepEqual(both.map((r) => r.kind).sort(), ["already_trial", "trial"]);
  assert.equal(codesMade(), 1);
  assert.equal(mailer.sent.length, 1);
  assert.equal((await db.select().from(s.keyInvites).where(eq(s.keyInvites.waitlistId, w0.id))).length, 1);
});

test("rows that already joined, are already a trial, or were approved are left alone", { skip }, async () => {
  log.length = 0;
  const mailer = fakeMailer();
  // Already a trial (skipped every proof): untouched, no second code or email.
  await filter.submitApplication(app("tia@example.com", 0), { origin: ORIGIN, mailer });
  const t0 = await row("tia@example.com");
  assert.equal(t0.status, "trial");
  assert.equal(mailer.sent.length, 1);
  assert.deepEqual(await filter.trialFromWaitlist(t0.id, { origin: ORIGIN, mailer }), { kind: "already_trial", email: "tia@example.com" });
  assert.equal(mailer.sent.length, 1);
  assert.equal(codesMade(), 1);
  assert.deepEqual(await row("tia@example.com"), t0);

  // Still "new" on the waitlist, but a member already has this email: nothing happens.
  await filter.submitApplication(app("mem@example.com", 2), { origin: ORIGIN, mailer });
  const m0 = await row("mem@example.com");
  await db.insert(s.keyMembers).values({ clerkUserId: "t_mem", memberNo: 9001, vanity: "mem", status: "active", email: "Mem@Example.com" });
  assert.deepEqual(await filter.trialFromWaitlist(m0.id, { origin: ORIGIN, mailer }), { kind: "joined", email: "mem@example.com" });
  assert.deepEqual(await row("mem@example.com"), m0);

  // Approved and already used their Key: nothing happens.
  await filter.submitApplication(app("used@example.com", 2), { origin: ORIGIN, mailer });
  const u0 = await row("used@example.com");
  const [inv] = await db.insert(s.keyInvites).values({ inviterId: null, token: "used-token-0000000000000000000000", expiresAt: new Date(Date.now() + 7 * DAY), waitlistId: u0.id, status: "used", usedAt: new Date() }).returning();
  await db.update(s.keyWaitlist).set({ status: "invited", inviteId: inv.id }).where(eq(s.keyWaitlist.id, u0.id));
  const u1 = await row("used@example.com");
  assert.deepEqual(await filter.trialFromWaitlist(u0.id, { origin: ORIGIN, mailer }), { kind: "joined", email: "used@example.com" });
  assert.deepEqual(await row("used@example.com"), u1);

  // Approved, not joined yet: not in line any more, so not moved either.
  await filter.submitApplication(app("appr@example.com", 2), { origin: ORIGIN, mailer });
  const a0 = await row("appr@example.com");
  await db.update(s.keyWaitlist).set({ status: "invited" }).where(eq(s.keyWaitlist.id, a0.id));
  assert.equal((await filter.trialFromWaitlist(a0.id, { origin: ORIGIN, mailer })).kind, "not_new");
  assert.equal((await row("appr@example.com")).status, "invited");

  assert.equal((await filter.trialFromWaitlist("00000000-0000-4000-8000-000000000000", { origin: ORIGIN, mailer })).kind, "not_found");
  assert.equal(codesMade(), 1, "none of these made a code");
  assert.equal(mailer.sent.length, 1, "none of these sent an email");
});

test("a Not-now trial member runs like any trial member: not VIP, no Keys, the day-20 reminder, then the pause", { skip }, async () => {
  const res = await svc.claimInviteAndCreateMember({ token: notNowToken, clerkUserId: "t_nina", email: "nina@example.com", name: "Nina" });
  assert.ok(res.ok);
  const m = res.member;
  const w = await row("nina@example.com");
  assert.equal(m.vip, false);
  assert.ok(m.trialStartedAt);
  assert.equal(m.trialCode, w.trialCode);
  assert.equal(m.keysAvailable, 0);
  assert.deepEqual(await filter.trialLinkByToken(notNowToken), { state: "used", trial: null });
  const p = await svc.getPath(m);
  assert.equal(p.vipLocked, true, "no free scent or VIP box until their first sale");

  // The daily job: the reminder on day 20, then the pause after 30 days with no sale (same as an applicant's trial).
  const start = new Date("2026-12-10T18:00:00Z");
  await db.update(s.keyMembers).set({ status: "active", vanity: "nina", joinedAt: start, trialStartedAt: start }).where(eq(s.keyMembers.id, m.id));
  const mailer = fakeMailer();
  const d21 = await filter.runUseItOrLoseIt(new Date(start.getTime() + 21 * DAY), mailer);
  assert.ok(d21.reminded.includes(m.id), "day-20 reminder");
  assert.equal(d21.paused.includes(m.id), false);
  const d31 = await filter.runUseItOrLoseIt(new Date(start.getTime() + 31 * DAY), mailer);
  assert.ok(d31.paused.includes(m.id), "paused after 30 days with no sale");
});
