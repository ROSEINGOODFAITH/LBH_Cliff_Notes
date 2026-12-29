/**
 * The endcap week against a real (in-memory) Postgres: the fast pass makes an approved,
 * active member through the normal paths (a house Key, or the Back Room approval of their
 * application, with no email sent), refuses another email; the in-store video request
 * enforces the ad terms on the server and saves them with the creator's own link; a week
 * approval clears for payout 1 day later.
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed.
 * Shopify and email are the mocks (NODE_ENV=test). Every person and email is invented.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

(process.env as Record<string, string>).NODE_ENV = "test";
process.env.KEY_MOCK = "1";
// npm test turns the week off for the standing-terms tests; here every call passes a date inside the week.
delete process.env.KEY_INSTORE_WEEK;

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";
const ORIGIN = "https://key.example";
const DAY = 86_400_000;
const WEEK = new Date("2026-12-30T12:00:00-08:00");

let db: any;
let s: typeof import("../src/db/schema");
let svc: typeof import("../src/lib/key/service");
let pass: typeof import("../src/lib/key/endcap-pass");
let passSvc: typeof import("../src/lib/key/endcap-pass-service");
let instore: typeof import("../src/lib/key/instore-service");
let eq: (a: unknown, b: unknown) => unknown;
const secret = () => pass.passSecret("sk_test_example_only")!;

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
  pass = require("../src/lib/key/endcap-pass");
  passSvc = require("../src/lib/key/endcap-pass-service");
  instore = require("../src/lib/key/instore-service");
});

const user = (id: string, email: string, verified = true) => ({ userId: id, email, emailVerified: verified, name: null });
const deps = { getMember: (u: { userId: string }) => svc.getMemberByClerkId(u.userId), origin: ORIGIN, now: WEEK, secret: undefined as Buffer | undefined };
const tokenFor = (email: string, exp = pass.passExpiry()) => pass.signPass({ email, exp }, secret());
const enter = (token: string, u: ReturnType<typeof user>) => passSvc.enterWithPass(token, u, { ...deps, secret: secret() });
const memberRow = async (clerk: string) => (await db.select().from(s.keyMembers).where(eq(s.keyMembers.clerkUserId, clerk)))[0];

test("fast pass, never applied: signed in with that email → approved and active, one handle question, then in", { skip }, async () => {
  const t = tokenFor("rae@example.com");
  const first = await enter(t, user("c_rae", "Rae@Example.com"));
  assert.equal(first.kind, "need_handle"); // a house Key has no handle: we ask for one, nothing else
  let m = await memberRow("c_rae");
  assert.ok(m, "the member exists already (made by the normal Key claim)");
  assert.equal(m.email, "Rae@Example.com");
  const [inv] = await db.select().from(s.keyInvites).where(eq(s.keyInvites.id, m.inviteId));
  assert.equal(inv.note, passSvc.PASS_INVITE_NOTE);
  assert.equal(inv.status, "used");
  assert.equal(inv.inviterId, null); // a house Key: spends nobody's Keys
  const done = await passSvc.saveHandleAndEnter(m, { handle: "raefilms", platform: "tiktok" });
  assert.equal(done.kind, "in");
  m = await memberRow("c_rae");
  assert.equal(m.status, "active"); // onboarding skipped
  assert.equal(m.tiktokHandle, "raefilms");
  assert.equal(m.vanity, "raefilms"); // their link (laurelbathhouse.com/raefilms): sales from their ad credit them
  // Opening the link again just lets them in. No second member, no second Key.
  assert.equal((await enter(t, user("c_rae", "rae@example.com"))).kind, "in");
  assert.equal((await db.select().from(s.keyMembers).where(eq(s.keyMembers.email, "Rae@Example.com"))).length, 1);
  assert.equal(await passSvc.passJoinCount(), 1);
});

test("fast pass, applied before: the Back Room approval path (no email sent), handle from the application, straight in", { skip }, async () => {
  await db.insert(s.keyWaitlist).values({ email: "ines@example.com", name: null, tiktokHandle: "ines.lbh", igHandle: null, why: null });
  const res = await enter(tokenFor("ines@example.com"), user("c_ines", "ines@example.com"));
  assert.equal(res.kind, "in");
  const m = await memberRow("c_ines");
  assert.equal(m.status, "active");
  assert.equal(m.tiktokHandle, "ines.lbh");
  assert.ok(m.vanity);
  const [w] = await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, "ines@example.com"));
  assert.equal(w.status, "invited"); // approved, exactly as Waitlist → Approve does
  const [inv] = await db.select().from(s.keyInvites).where(eq(s.keyInvites.id, w.inviteId));
  assert.equal(inv.status, "used");
  assert.equal(inv.emailStatus, "failed"); // never sent: the mailer here sends nothing
  assert.match(inv.emailError ?? "", /No email was sent/);
});

test("fast pass refuses: another email, an unverified email, an expired or forged link (and makes nobody)", { skip }, async () => {
  const t = tokenFor("milo@example.com");
  const before = (await db.select().from(s.keyMembers)).length;
  assert.deepEqual(await enter(t, user("c_x", "someone@example.com")), { kind: "mismatch", passEmail: "milo@example.com" });
  assert.deepEqual(await enter(t, user("c_x", "milo@example.com", false)), { kind: "unverified" });
  const old = tokenFor("milo@example.com", new Date(WEEK.getTime() - DAY));
  assert.deepEqual(await enter(old, user("c_milo", "milo@example.com")), { kind: "invalid", reason: "expired" });
  const other = pass.signPass({ email: "milo@example.com", exp: pass.passExpiry() }, pass.passSecret("another-secret")!);
  assert.deepEqual(await enter(other, user("c_milo", "milo@example.com")), { kind: "invalid", reason: "bad_signature" });
  assert.equal((await db.select().from(s.keyMembers)).length, before);
  assert.equal(await memberRow("c_milo"), undefined);
});

test("in-store video during the week: ad terms enforced on the server, saved with version, time and their link", { skip }, async () => {
  await enter(tokenFor("noor@example.com"), user("c_noor", "noor@example.com"));
  let m = await memberRow("c_noor");
  await passSvc.saveHandleAndEnter(m, { handle: "noor", platform: "instagram" });
  m = (await svc.getMemberByClerkId("c_noor"))!;
  const post = await svc.getOrCreateDraftPost(m);
  const store = "33"; // an endcap store

  // No file: during the week the video file is required, a post link alone is not enough.
  const none = await instore.requestInStoreVideo(m, { postId: post.id, storeNum: store, acceptedTerms: true, now: WEEK });
  assert.equal(none.reason, "no_video_file");
  // A file path that is not theirs.
  const notMine = await instore.requestInStoreVideo(m, { postId: post.id, storeNum: store, videoPath: "key-instore/9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d/video-x.mp4", acceptedTerms: true, now: WEEK });
  assert.equal(notMine.ok, false);
  // Their file, but the box not ticked: refused on the server, nothing saved.
  const mine = `key-instore/${m.id}/video-Ab12.mp4`;
  const noTerms = await instore.requestInStoreVideo(m, { postId: post.id, storeNum: store, videoPath: mine, acceptedTerms: false, now: WEEK });
  assert.deepEqual(noTerms, { ok: false, message: "Tick the box to agree to the ad terms first.", reason: "no_terms" });
  assert.equal((await db.select().from(s.keyInstoreVideos).where(eq(s.keyInstoreVideos.memberId, m.id))).length, 0);

  const ok = await instore.requestInStoreVideo(m, { postId: post.id, storeNum: store, videoPath: mine, acceptedTerms: true, now: WEEK });
  assert.equal(ok.ok, true, ok.message);
  const [row] = await db.select().from(s.keyInstoreVideos).where(eq(s.keyInstoreVideos.memberId, m.id));
  assert.equal(row.bonusCents, 25_000);
  assert.equal(row.videoPath, mine);
  assert.equal(row.adTermsVersion, "endcap-week-2026-12-v1");
  assert.equal(row.adTermsAcceptedAt.getTime(), WEEK.getTime());
  assert.match(row.adTerms, /paid ads for 12 months/);
  assert.match(row.adTerms, /15% on every sale from your ad/);
  assert.equal(row.adLink, "https://laurelbathhouse.com/noor");
  assert.equal(row.payDaysAfterApproval, 1);

  // Approved: the $250 is ready for a payout batch 1 day after approval.
  const at = new Date(WEEK.getTime() + 3_600_000);
  const rev = await instore.reviewInStoreVideo(row.id, true, "team@example.com", null, at);
  assert.equal(rev.ok, true);
  const [bonus] = await db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.memberId, m.id));
  assert.equal(bonus.commissionCents, 25_000);
  const { isPending } = require("../src/lib/key/money");
  assert.equal(isPending(bonus.orderedAt, new Date(at.getTime() + DAY - 60_000)), true);
  assert.equal(isPending(bonus.orderedAt, new Date(at.getTime() + DAY)), false);
});

test("after the week: no terms box needed, the $200 standing terms, nothing extra saved", { skip }, async () => {
  await db.insert(s.keyWaitlist).values({ email: "ola@example.com", name: null, tiktokHandle: "ola", igHandle: null, why: null });
  await enter(tokenFor("ola@example.com"), user("c_ola", "ola@example.com"));
  const m = (await svc.getMemberByClerkId("c_ola"))!;
  const post = await svc.getOrCreateDraftPost(m);
  const later = new Date("2027-01-04T00:00:00-08:00");
  const ok = await instore.requestInStoreVideo(m, { postId: post.id, storeNum: "151", videoPath: `key-instore/${m.id}/video-Zz.mov`, acceptedTerms: false, now: later });
  assert.equal(ok.ok, true, ok.message);
  const [row] = await db.select().from(s.keyInstoreVideos).where(eq(s.keyInstoreVideos.memberId, m.id));
  assert.equal(row.bonusCents, 20_000);
  assert.equal(row.adTerms, null);
  assert.equal(row.payDaysAfterApproval, null);
});
