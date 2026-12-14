/**
 * The apply form's bot checks against a real (in-memory) Postgres (Dec 10 2026):
 *  - a held application is stored as "spam" with NO Shopify code and NO email; a held re-apply changes nothing;
 *  - the rate limits count the "key.apply" events (per IP per hour, trials per IP per day, per email);
 *  - the Back Room: Suspected spam lists the rows with why, "Not spam → trial" runs the normal trial,
 *    "Not spam → waitlist" puts them in line, "Archive" hides them; "Mark spam" on a trial switches its
 *    code off ONCE, retires its link and moves it to Suspected spam.
 * The owner alert is decided in applyAction by the outcome kind: "held" is not an alert kind (checked here too).
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed. Nothing leaves the
 * machine: Shopify is the mock or a fake, email is a fake mailer that only counts.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { applyAlertDue } from "../src/lib/key/apply-alert";
import { formSecret, signFormStamp } from "../src/lib/key/spam";

type Schema = typeof import("../src/db/schema");
type Svc = typeof import("../src/lib/key/service");
type Filter = typeof import("../src/lib/key/filter-service");
type Spam = typeof import("../src/lib/key/spam-service");
type Adapters = typeof import("../src/lib/key/adapters");

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

const ORIGIN = "https://app.example";
const SECRET = formSecret("sk_test_example");
let db: any;
let s: Schema;
let svc: Svc;
let filter: Filter;
let spam: Spam;
let adapters: Adapters;
let eq: (a: unknown, b: unknown) => unknown;
let log: Array<{ op: string; detail: string }>;

type Sent = { to: string; subject: string; text: string; html: string };
function fakeMailer() {
  const sent: Sent[] = [];
  return { sent, live: true, async send(m: Sent) { sent.push(m); return { sent: true as const, ref: `fake-${sent.length}` }; } };
}
const app = (email: string, handle: string, count = 0) => ({ email, name: null, tiktokHandle: handle, igHandle: null, proofs: { saleUrl: count ? "https://www.tiktok.com/@x/video/1" : null, saleShot: null, lastSale: null, statsShot: null, count } });
const row = async (email: string) => (await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, email)))[0];
const ops = (op: string) => log.filter((l) => l.op === op);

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
  spam = require("../src/lib/key/spam-service");
  adapters = require("../src/lib/key/adapters");
  log = adapters.mockShopifyLog;
});

test("held application: stored as spam, no Shopify code, no email, no owner alert; hidden from the normal line", { skip }, async () => {
  log.length = 0;
  const mailer = fakeMailer();
  const out = await filter.submitApplication(app("i.j.ugugu.x.a.2.63@gmail.com", "koqkoytndoqtsdwrkgymd"), { origin: ORIGIN, mailer, hold: ["handle_random", "gmail_dots"] });
  assert.equal(out.kind, "held");
  const w = await row("i.j.ugugu.x.a.2.63@gmail.com");
  assert.equal(w.status, "spam");
  assert.equal((out as { waitlistId: string }).waitlistId, w.id);
  assert.equal(w.trialAt, null);
  assert.equal(w.trialCode, null);
  assert.equal(w.inviteId, null);
  assert.equal(ops("createTrialDiscount").length, 0, "no Shopify code");
  assert.equal(mailer.sent.length, 0, "no trial email");
  assert.equal(applyAlertDue(out.kind), false, "no owner alert for a held application");
  assert.equal((await db.select().from(s.keyInvites).where(eq(s.keyInvites.waitlistId, w.id))).length, 0, "no trial link");
  assert.ok(!(await svc.listWaitlist()).some((r) => r.id === w.id), "not in the normal list");
  assert.equal(await svc.waitlistCount(), 0, "not counted as in line");

  // Why it was held comes from the apply log.
  await spam.logApply({ ipHash: "ipA", emailHash: "emA", outcome: "held", waitlistId: w.id, reasons: ["handle_random", "gmail_dots"] });
  const listed = await spam.listSuspectedSpam();
  const mine = listed.rows.find((r) => r.id === w.id);
  assert.deepEqual(mine?.reasons, ["handle_random", "gmail_dots"]);
  assert.equal(listed.archived, 0);
});

test("a clean application still gets the trial as before (the checks change nothing for real people)", { skip }, async () => {
  log.length = 0;
  const mailer = fakeMailer();
  const out = await filter.submitApplication(app("kate.renko34@gmail.com", "kate.renko34"), { origin: ORIGIN, mailer, hold: [] });
  assert.equal(out.kind, "trial");
  assert.equal(ops("createTrialDiscount").length, 1);
  assert.equal(mailer.sent.length, 1);
});

test("held re-apply: nothing changes and nothing is sent (no Key re-sent, no code), whatever the row's status", { skip }, async () => {
  const mailer = fakeMailer();
  await filter.submitApplication(app("pia@example.com", "pia", 2), { origin: ORIGIN, mailer });
  const before = await row("pia@example.com");
  await db.update(s.keyWaitlist).set({ status: "invited" }).where(eq(s.keyWaitlist.id, before.id));
  const out = await filter.submitApplication(app("pia@example.com", "somethingelse", 0), { origin: ORIGIN, mailer, hold: ["rate_email"] });
  assert.deepEqual(out, { kind: "held", waitlistId: null });
  const after = await row("pia@example.com");
  assert.equal(after.status, "invited");
  assert.equal(after.tiktokHandle, "pia");
  assert.equal(mailer.sent.length, 0);
});

test("re-applying: an archived row never moves; a spam row that re-applies clean goes back in line (never a trial)", { skip }, async () => {
  log.length = 0;
  await filter.submitApplication(app("arch@example.com", "arch"), { origin: ORIGIN, hold: ["too_fast"] });
  await db.update(s.keyWaitlist).set({ status: "archived" }).where(eq(s.keyWaitlist.email, "arch@example.com"));
  assert.deepEqual(await filter.submitApplication(app("arch@example.com", "arch"), { origin: ORIGIN }), { kind: "held", waitlistId: null });
  assert.equal((await row("arch@example.com")).status, "archived");

  await filter.submitApplication(app("victim@example.com", "xjqwplmzrtvb"), { origin: ORIGIN, hold: ["handle_random"] });
  const out = await filter.submitApplication(app("victim@example.com", "real.victim", 1), { origin: ORIGIN });
  assert.equal(out.kind, "updated");
  const v = await row("victim@example.com");
  assert.equal(v.status, "new");
  assert.equal(v.tiktokHandle, "real.victim");
  assert.equal(ops("createTrialDiscount").length, 0);
});

test("rate limits: counted from the apply log, per IP per hour, trials per IP per day, per email per hour", { skip }, async () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const H = 3_600_000;
  await spam.logApply({ ipHash: "ip1", emailHash: "e1", outcome: "added", waitlistId: null, reasons: [] }, ago(10 * 60_000));
  await spam.logApply({ ipHash: "ip1", emailHash: "e2", outcome: "trial", waitlistId: null, reasons: [] }, ago(30 * 60_000));
  await spam.logApply({ ipHash: "ip1", emailHash: "e1", outcome: "honeypot", waitlistId: null, reasons: ["honeypot"] }, ago(50 * 60_000));
  await spam.logApply({ ipHash: "ip1", emailHash: "e3", outcome: "trial", waitlistId: null, reasons: [] }, ago(2 * H)); // outside the hour, inside the day
  await spam.logApply({ ipHash: "ip1", emailHash: "e3", outcome: "trial", waitlistId: null, reasons: [] }, ago(25 * H)); // outside the day
  await spam.logApply({ ipHash: "ip2", emailHash: "e1", outcome: "added", waitlistId: null, reasons: [] }, ago(5 * 60_000));
  assert.deepEqual(await spam.applyRateCounts("ip1", "e1", now), { ipLastHour: 3, ipTrialsLastDay: 2, emailLastHour: 3 });
  assert.deepEqual(await spam.applyRateCounts("ip9", "e9", now), { ipLastHour: 0, ipTrialsLastDay: 0, emailLastHour: 0 });
  assert.equal(await spam.applyRateCounts(null, null, now), null);
});

test("screenApplication: honeypot alone; a slow, signed, fresh form from a quiet IP is clean; too fast / busy IP / 2nd trial are held", { skip }, async () => {
  const now = new Date("2026-12-11T12:00:00Z");
  const stamp = signFormStamp(now.getTime() - 30_000, SECRET);
  const base = { honeypot: null, stamp, turnstileToken: null, ip: "198.51.100.20", handle: "jess_smells_good", email: "jess@example.com", proofCount: 0, now, secret: SECRET, turnstileSecret: null };
  const hp = await spam.screenApplication({ ...base, honeypot: "https://seo.example" });
  assert.deepEqual(hp.verdict, { kind: "honeypot", reasons: ["honeypot"] });
  assert.ok(hp.ipHash && !hp.ipHash.includes("198"));

  const ok = await spam.screenApplication(base);
  assert.deepEqual(ok.verdict, { kind: "clean", reasons: [] });

  const fast = await spam.screenApplication({ ...base, stamp: signFormStamp(now.getTime() - 1_000, SECRET) });
  assert.deepEqual(fast.verdict.reasons, ["too_fast"]);
  const none = await spam.screenApplication({ ...base, stamp: null });
  assert.deepEqual(none.verdict.reasons, ["stamp_missing"]);

  // One trial from this IP already today: a 2nd would-be trial is held; with proofs it is not.
  await spam.logApply({ ipHash: ok.ipHash, emailHash: "x", outcome: "trial", waitlistId: null, reasons: [] }, new Date(now.getTime() - 3 * 3_600_000));
  assert.deepEqual((await spam.screenApplication(base)).verdict.reasons, ["rate_ip_trial"]);
  assert.deepEqual((await spam.screenApplication({ ...base, proofCount: 2 })).verdict.reasons, []);
  // 3 in the last hour: the 4th is held.
  for (let i = 0; i < 3; i++) await spam.logApply({ ipHash: ok.ipHash, emailHash: `y${i}`, outcome: "added", waitlistId: null, reasons: [] }, new Date(now.getTime() - 60_000));
  assert.deepEqual((await spam.screenApplication({ ...base, proofCount: 2 })).verdict.reasons, ["rate_ip"]);

  // Turnstile on: a failed check alone does not hold; with another reason it is added.
  const fail = (async () => new Response(JSON.stringify({ success: false }))) as unknown as typeof fetch;
  const ts = await spam.screenApplication({ ...base, ip: "192.0.2.50", turnstileToken: "tok", turnstileSecret: "sec", fetch: fail });
  assert.deepEqual(ts.verdict.reasons, []);
  const ts2 = await spam.screenApplication({ ...base, ip: "192.0.2.51", handle: "koqkoytndoqtsdwrkgymd", turnstileToken: "tok", turnstileSecret: "sec", fetch: fail });
  assert.deepEqual(ts2.verdict.reasons, ["handle_random", "turnstile"]);
});

test("Back Room: Not spam → waitlist, Archive (never deleted), each once", { skip }, async () => {
  await filter.submitApplication(app("held1@example.com", "held1"), { origin: ORIGIN, hold: ["too_fast"] });
  await filter.submitApplication(app("held2@example.com", "held2"), { origin: ORIGIN, hold: ["too_fast"] });
  const a = await row("held1@example.com");
  const b = await row("held2@example.com");

  const back = await spam.spamToWaitlist(a.id);
  assert.equal(back.ok, true);
  assert.equal((await row("held1@example.com")).status, "new");
  assert.ok((await svc.listWaitlist()).some((r) => r.id === a.id), "in the normal line now");
  assert.equal((await spam.spamToWaitlist(a.id)).ok, false, "a second tap changes nothing");

  assert.equal((await spam.archiveSpam(b.id)).ok, true);
  const archived = await row("held2@example.com");
  assert.equal(archived.status, "archived", "kept, not deleted");
  assert.equal((await spam.archiveSpam(b.id)).ok, false);
  const list = await spam.listSuspectedSpam();
  assert.ok(!list.rows.some((r) => r.id === b.id));
  assert.ok(list.archived >= 1);
  assert.ok(!(await svc.listWaitlist()).some((r) => r.id === b.id), "archived is hidden from the normal line too");
  assert.equal((await spam.archiveSpam("not-a-uuid")).ok, false);
});

test("Back Room: Not spam → trial runs the normal trial (one code, one email, no 'Not now' line), once", { skip }, async () => {
  log.length = 0;
  const mailer = fakeMailer();
  await filter.submitApplication(app("realone@example.com", "real.one"), { origin: ORIGIN, mailer, hold: ["stamp_missing"] });
  const w = await row("realone@example.com");
  assert.equal(mailer.sent.length, 0);
  const res = await spam.spamToTrial(w.id, { origin: ORIGIN, mailer });
  assert.equal(res.kind, "trial");
  const t = await row("realone@example.com");
  assert.equal(t.status, "trial");
  assert.match(t.trialCode, /^TRIAL-/);
  assert.equal(ops("createTrialDiscount").length, 1);
  assert.equal(mailer.sent.length, 1);
  assert.equal(mailer.sent[0].to, "realone@example.com");
  const { KEY_CONFIG } = require("../src/lib/key/config");
  assert.ok(!mailer.sent[0].text.includes(KEY_CONFIG.apply.trial.notNowLine), "the applicant's own trial, not the 'Not now' one");
  const [inv] = await db.select().from(s.keyInvites).where(eq(s.keyInvites.id, t.inviteId));
  assert.equal(inv.note, "trial:realone@example.com");
  // Again: not in Suspected spam any more, nothing made twice.
  assert.equal((await spam.spamToTrial(w.id, { origin: ORIGIN, mailer })).kind, "not_spam");
  assert.equal(ops("createTrialDiscount").length, 1);
  assert.equal(mailer.sent.length, 1);
});

test("Mark spam on a trial: code switched off ONCE (mock adapter), link retired, row to Suspected spam; idempotent", { skip }, async () => {
  log.length = 0;
  const mailer = fakeMailer();
  const t = await filter.submitApplication(app("bot2@example.com", "bot2"), { origin: ORIGIN, mailer });
  assert.equal(t.kind, "trial");
  const w = await row("bot2@example.com");
  assert.ok(w.trialDiscountId);

  const first = await spam.markTrialSpam(w.id, { by: "owner@example.com" });
  assert.equal(first.kind, "marked");
  assert.equal((first as { code: string }).code, "mock");
  assert.deepEqual(ops("deactivateDiscountCode").map((l) => l.detail), [w.trialDiscountId]);
  const after = await row("bot2@example.com");
  assert.equal(after.status, "spam");
  assert.match(after.trialCodeNote, /Marked spam/);
  const [inv] = await db.select().from(s.keyInvites).where(eq(s.keyInvites.id, w.inviteId));
  assert.equal(inv.status, "revoked", "their trial link no longer makes an account");
  assert.equal((await filter.trialLinkByToken(inv.token)).state, "not_found", "the trial screen no longer opens");
  // Listed with the team's reason; only "→ waitlist" / "Archive" make sense for a former trial.
  const listed = (await spam.listSuspectedSpam()).rows.find((r) => r.id === w.id);
  assert.deepEqual(listed?.reasons, ["team"]);
  assert.equal((await spam.spamToTrial(w.id, { origin: ORIGIN, mailer })).kind, "not_spam");

  // Double tap: nothing switched off twice.
  const second = await spam.markTrialSpam(w.id, {});
  assert.deepEqual(second, { kind: "not_trial" });
  assert.equal(ops("deactivateDiscountCode").length, 1);
  assert.equal(spam.markSpamMessage(second), "That one is not a trial any more (already marked?).");
  assert.deepEqual(await spam.markTrialSpam("00000000-0000-4000-8000-000000000000"), { kind: "not_found" });
});

test("Mark spam with a live Shopify: 'off' when Shopify switched it off, 'failed' (and said so) when it did not", { skip }, async () => {
  const made: string[] = [];
  const live = (ok: boolean) => ({
    ...adapters.mockShopify,
    async deactivateDiscountCode(id: string) {
      made.push(id);
      return ok ? { ok: true, ref: id, message: "ok", mock: false } : { ok: false, ref: null, message: "Access denied", mock: false };
    },
  });
  await filter.submitApplication(app("bot3@example.com", "bot3"), { origin: ORIGIN, mailer: fakeMailer() });
  await filter.submitApplication(app("bot4@example.com", "bot4"), { origin: ORIGIN, mailer: fakeMailer() });
  const r3 = await spam.markTrialSpam((await row("bot3@example.com")).id, { shopify: live(true) });
  assert.equal((r3 as { code: string }).code, "off");
  assert.match(spam.markSpamMessage(r3), /switched off in Shopify/);
  assert.equal((await row("bot3@example.com")).trialCodeNote, "Marked spam: code switched off in Shopify.");
  const r4 = await spam.markTrialSpam((await row("bot4@example.com")).id, { shopify: live(false) });
  assert.equal((r4 as { code: string }).code, "failed");
  assert.match(spam.markSpamMessage(r4), /Access denied.*by hand/);
  assert.equal(made.length, 2);
});
