/**
 * Applying again with an email that was already approved (Dec 9 2026), against a real (in-memory)
 * Postgres: their old link may be dead (Clerk instance move), so the Key is re-sent through the same
 * path as the Back Room "Resend" (one working link, older ones retired), at most once per 10 minutes.
 * Someone who already joined gets nothing sent and is pointed to sign in. A trial email is unchanged.
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed. Nothing leaves
 * the machine: the mailer is a fake that only records, Shopify and Clerk are the mocks (NODE_ENV=test).
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { KeyEmailAdapter, KeyEmailMessage } from "../src/lib/key/adapters/email";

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

const MIN = 60_000;
const ORIGIN = "https://key.example";

let db: any;
let s: Schema;
let svc: Svc;
let filter: Filter;
let eq: (a: unknown, b: unknown) => unknown;

const app = (email: string, count: number) => ({ email, name: null, tiktokHandle: email.split("@")[0], igHandle: null, proofs: { saleUrl: count ? "https://x.co/p" : null, saleShot: null, lastSale: null, statsShot: null, count } });

function fakeMailer(live = true) {
  const sent: KeyEmailMessage[] = [];
  const mailer: KeyEmailAdapter = {
    live,
    async send(msg) {
      sent.push(msg);
      return { sent: true, ref: `gmail-${sent.length}` };
    },
  };
  return { mailer, sent };
}

const waitlistRow = async (email: string) => (await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, email)))[0];
const invitesFor = async (waitlistId: string) => db.select().from(s.keyInvites).where(eq(s.keyInvites.waitlistId, waitlistId));

/** In line, then approved in the Back Room an hour ago (that link went out before the Clerk move). */
async function approvedAnHourAgo(email: string) {
  assert.equal((await filter.submitApplication(app(email, 3), { origin: ORIGIN })).kind, "added");
  const w = await waitlistRow(email);
  const res = await svc.inviteFromWaitlist(w.id, null, ORIGIN, { mailer: fakeMailer().mailer });
  assert.ok(res.ok && res.created);
  const hourAgo = new Date(Date.now() - 60 * MIN);
  await db.update(s.keyInvites).set({ createdAt: hourAgo, emailedAt: hourAgo }).where(eq(s.keyInvites.waitlistId, w.id));
  return (await waitlistRow(email)) as { id: string; inviteId: string; status: string };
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
  // These tests cover the applicant-started trial; it is off by default since Dec 14 2026 (KEY_CONFIG.trial.autoStart).
  (require("../src/lib/key/config").KEY_CONFIG.trial as { autoStart: boolean }).autoStart = true;
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  svc = require("../src/lib/key/service");
  filter = require("../src/lib/key/filter-service");
});

test("approved, not joined: re-applying re-sends the Key once (one working link, the old one retired); again within 10 minutes sends nothing", { skip }, async () => {
  const before = await approvedAnHourAgo("rae@example.com");
  const { mailer, sent } = fakeMailer();
  const now = new Date();

  const first = await filter.submitApplication(app("rae@example.com", 2), { origin: ORIGIN, mailer, now });
  assert.deepEqual(first, { kind: "approved" });
  assert.equal(sent.length, 1, "exactly one email");
  assert.equal(sent[0].to, "rae@example.com");

  const w = await waitlistRow("rae@example.com");
  assert.equal(w.status, "invited");
  assert.notEqual(w.inviteId, before.inviteId, "a fresh link");
  const invites = await invitesFor(w.id);
  const open = invites.filter((i: { status: string }) => i.status === "open");
  assert.equal(open.length, 1, "one working link");
  assert.equal(open[0].id, w.inviteId);
  assert.equal(invites.find((i: { id: string }) => i.id === before.inviteId).status, "revoked", "the old link stops working");
  assert.equal(open[0].emailStatus, "sent");
  assert.ok(sent[0].text.includes(`${ORIGIN}/key/i/${open[0].token}`), "the email carries the new link");

  // Tapping submit again (or a second tab) inside the 10 minutes: the same words, nothing sent, nothing changed.
  for (const later of [1, 5, 9.9]) {
    const again = await filter.submitApplication(app("rae@example.com", 2), { origin: ORIGIN, mailer, now: new Date(now.getTime() + later * MIN) });
    assert.deepEqual(again, { kind: "approved" });
  }
  assert.equal(sent.length, 1, "still one email within 10 minutes");
  assert.equal((await waitlistRow("rae@example.com")).inviteId, w.inviteId);
  assert.equal((await invitesFor(w.id)).length, invites.length, "no new link");

  // After the 10 minutes, one more re-send is allowed.
  const after = await filter.submitApplication(app("rae@example.com", 2), { origin: ORIGIN, mailer, now: new Date(now.getTime() + 11 * MIN) });
  assert.deepEqual(after, { kind: "approved" });
  assert.equal(sent.length, 2);
  assert.equal((await invitesFor(w.id)).filter((i: { status: string }) => i.status === "open").length, 1, "still one working link");
});

test("two re-applies at the same moment make one link and one email", { skip }, async () => {
  await approvedAnHourAgo("duo@example.com");
  const { mailer, sent } = fakeMailer();
  const now = new Date();
  const both = await Promise.all([0, 1].map(() => filter.submitApplication(app("duo@example.com", 1), { origin: ORIGIN, mailer, now })));
  assert.deepEqual(both, [{ kind: "approved" }, { kind: "approved" }]);
  assert.equal(sent.length, 1);
  const w = await waitlistRow("duo@example.com");
  assert.equal((await invitesFor(w.id)).filter((i: { status: string }) => i.status === "open").length, 1);
});

test("already joined (their link was used): nothing is sent, nothing changes, they are told to sign in", { skip }, async () => {
  const before = await approvedAnHourAgo("joe@example.com");
  const [inv] = (await invitesFor(before.id)).filter((i: { id: string }) => i.id === before.inviteId);
  // Signed up with a different login email: only the used link says they joined.
  const claimed = await svc.claimInviteAndCreateMember({ token: inv.token, clerkUserId: "user_joe", email: null, name: null });
  assert.ok(claimed.ok);
  const count = (await invitesFor(before.id)).length;

  const { mailer, sent } = fakeMailer();
  const res = await filter.submitApplication(app("joe@example.com", 2), { origin: ORIGIN, mailer, now: new Date() });
  assert.deepEqual(res, { kind: "joined" });
  assert.equal(sent.length, 0);
  assert.equal((await invitesFor(before.id)).length, count, "no new link");
  assert.equal((await waitlistRow("joe@example.com")).inviteId, before.inviteId);
});

test("already joined (a member has this email, any case): nothing is sent", { skip }, async () => {
  const before = await approvedAnHourAgo("mo@example.com");
  await db.insert(s.keyMembers).values({ clerkUserId: "user_mo", memberNo: 900, email: "Mo@Example.com", status: "active" });
  const { mailer, sent } = fakeMailer();
  assert.deepEqual(await filter.submitApplication(app("mo@example.com", 2), { origin: ORIGIN, mailer, now: new Date() }), { kind: "joined" });
  assert.equal(sent.length, 0);
  assert.equal((await waitlistRow("mo@example.com")).inviteId, before.inviteId);
});

test("email off: the same neutral 'approved', no throw, and their current link is left alone", { skip }, async () => {
  const before = await approvedAnHourAgo("off@example.com");
  const { mailer, sent } = fakeMailer(false);
  assert.deepEqual(await filter.submitApplication(app("off@example.com", 2), { origin: ORIGIN, mailer, now: new Date() }), { kind: "approved" });
  assert.equal(sent.length, 0);
  const invites = await invitesFor(before.id);
  assert.equal(invites.length, 1);
  assert.equal(invites[0].status, "open");
  // The real default adapter in tests is the off mock: also no throw.
  assert.deepEqual(await filter.submitApplication(app("off@example.com", 2), { origin: ORIGIN, now: new Date() }), { kind: "approved" });
});

test("a trial email applying again is unchanged: 'already', nothing sent, no second code", { skip }, async () => {
  const t = await filter.submitApplication(app("tia@example.com", 0), { origin: ORIGIN });
  assert.equal(t.kind, "trial");
  const w0 = await waitlistRow("tia@example.com");
  const { mailer, sent } = fakeMailer();
  assert.deepEqual(await filter.submitApplication(app("tia@example.com", 2), { origin: ORIGIN, mailer, now: new Date(Date.now() + 60 * MIN) }), { kind: "already" });
  assert.equal(sent.length, 0);
  const w1 = await waitlistRow("tia@example.com");
  assert.equal(w1.status, "trial");
  assert.equal(w1.trialCode, w0.trialCode);
  assert.equal(w1.inviteId, w0.inviteId);
});
