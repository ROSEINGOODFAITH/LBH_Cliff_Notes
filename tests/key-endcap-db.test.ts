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
  // The owner alert goes out on the visit that made them active, and never again on a repeat visit.
  assert.equal(done.kind === "in" && done.joined, true);
  const repeat = await enter(t, user("c_rae", "rae@example.com"));
  assert.equal(repeat.kind === "in" && repeat.joined, undefined);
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

  // No link and no file.
  const none = await instore.requestInStoreVideo(m, { postId: post.id, storeNum: store, acceptedTerms: true, now: WEEK });
  assert.equal(none.reason, "no_post_link");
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
  assert.equal(row.adTermsVersion, "endcap-week-2026-12-v2");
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

/* ------------------------------------------------- up to 5 per creator (Dec 28 2026) */

async function weekMember(word: string) {
  await db.insert(s.keyWaitlist).values({ email: `${word}@example.com`, name: null, tiktokHandle: word, igHandle: null, why: null });
  await enter(tokenFor(`${word}@example.com`), user(`c_${word}`, `${word}@example.com`));
  const m = (await svc.getMemberByClerkId(`c_${word}`))!;
  const post = await svc.getOrCreateDraftPost(m);
  const send = (file: string, now = WEEK) => instore.requestInStoreVideo(m, { postId: post.id, storeNum: "33", videoPath: `key-instore/${m.id}/${file}.mp4`, acceptedTerms: true, now });
  const videos = async () => db.select().from(s.keyInstoreVideos).where(eq(s.keyInstoreVideos.memberId, m.id));
  const bonuses = async () => db.select().from(s.keyAttributedOrders).where(eq(s.keyAttributedOrders.memberId, m.id));
  return { m, post, send, videos, bonuses };
}

test("5 paid videos per creator: send while others wait, each approval adds its own $250 row, the 6th is refused, a declined one frees a spot", { skip }, async () => {
  const c = await weekMember("pia");
  for (let i = 1; i <= 5; i++) assert.equal((await c.send(`v${i}`)).ok, true, `video ${i}`); // all five while earlier ones wait
  const sixth = await c.send("v6");
  assert.equal(sixth.reason, "limit_reached");
  assert.match(sixth.message, /all 5 paid in-store videos/);
  assert.equal((await c.videos()).length, 5);
  assert.deepEqual((await c.videos()).map((v: { slot: number }) => v.slot).sort(), [1, 2, 3, 4, 5]);
  const vs = await c.videos();
  const at = new Date(WEEK.getTime() + 3_600_000);
  // Approve three: three bonus rows, one per video, each $250, keyed by the video id.
  for (const v of vs.slice(0, 3)) assert.equal((await instore.reviewInStoreVideo(v.id, true, "team@example.com", null, at)).ok, true);
  let b = await c.bonuses();
  assert.equal(b.length, 3);
  assert.deepEqual(b.map((r: { externalId: string }) => r.externalId).sort(), vs.slice(0, 3).map((v: { id: string }) => v.id).sort());
  assert.ok(b.every((r: { commissionCents: number }) => r.commissionCents === 25_000));
  // Pressing approve again on one adds nothing.
  const again = await instore.reviewInStoreVideo(vs[0].id, true, "team@example.com", null, at);
  assert.match(again.message, /Already approved/);
  assert.equal((await c.bonuses()).length, 3);
  // Decline one: no row, and the spot comes back.
  assert.equal((await instore.reviewInStoreVideo(vs[3].id, false, "team@example.com", "Shoppers in frame", at)).ok, true);
  const view = await instore.memberInStore(c.m.id, at);
  assert.deepEqual([view.approved, view.waiting, view.used, view.max, view.canSend], [3, 1, 4, 5, true]);
  const dup = await c.send("v5");
  assert.equal(dup.reason, "already_waiting"); // v5 is still waiting
  assert.equal((await c.send("v4b")).ok, true); // takes the freed spot
  assert.equal((await c.send("v7")).reason, "limit_reached");
  const full = await instore.memberInStore(c.m.id, at);
  assert.equal(full.canSend, false);
  assert.equal(full.used, 5);
  b = await c.bonuses();
  assert.equal(b.length, 3); // only approved videos are paid
  // Back Room: each approved video has its money, and its place among their live videos.
  const rows = (await instore.listInStoreVideos(at)).filter((r: { v: { memberId: string } }) => r.v.memberId === c.m.id);
  assert.ok(rows.filter((r: { v: { status: string } }) => r.v.status === "approved").every((r: { money: string | null }) => r.money === "pending"));
  assert.deepEqual(rows.filter((r: { videoNo: number | null }) => r.videoNo != null).map((r: { videoNo: number | null }) => r.videoNo).sort(), [1, 2, 3, 4, 5]);
});

test("two taps at once with one spot left: only one gets in (the database lock)", { skip }, async () => {
  const c = await weekMember("quin");
  for (let i = 1; i <= 4; i++) assert.equal((await c.send(`v${i}`)).ok, true);
  const [a, b] = await Promise.all([c.send("x1"), c.send("x2")]);
  assert.equal([a, b].filter((r) => r.ok).length, 1, JSON.stringify([a, b]));
  assert.equal((await c.videos()).filter((v: { status: string }) => v.status === "requested").length, 5);
});

test("a video approved before Dec 28 (slot empty, bonus row keyed by member id) stays paid once, and they can send 4 more", { skip }, async () => {
  const c = await weekMember("rio");
  const old = new Date("2026-12-20T12:00:00-08:00");
  const [v] = await db
    .insert(s.keyInstoreVideos)
    .values({ memberId: c.m.id, postId: c.post.id, storeNum: "33", store: "Ulta #33", status: "approved", bonusCents: 20_000, reviewedBy: "david", reviewedAt: old, createdAt: old })
    .returning();
  assert.equal(v.slot, null);
  // The old row exactly as the old code wrote it: external id = member id.
  await db.insert(s.keyAttributedOrders).values({ source: "instore_video", externalId: c.m.id, memberId: c.m.id, postId: c.post.id, matchedBy: "bonus", status: "credited", netCents: 0, bottles: 0, commissionCents: 20_000, orderedAt: old, reviewedBy: "david", reviewedAt: old });
  // Pressing approve on it again never adds a second $200.
  const again = await instore.reviewInStoreVideo(v.id, true, "team@example.com", null, WEEK);
  assert.equal(again.ok, true);
  assert.equal((await c.bonuses()).length, 1);
  const view = await instore.memberInStore(c.m.id, WEEK);
  assert.deepEqual([view.used, view.canSend, view.money], [1, true, "ready"]);
  // 4 more (the old one counts as spot 1), then the limit.
  for (let i = 1; i <= 4; i++) assert.equal((await c.send(`n${i}`)).ok, true, `new ${i}`);
  assert.equal((await c.send("n5")).reason, "limit_reached");
  // Approving a new one adds its own row next to the old one.
  const fresh = (await c.videos()).find((x: { status: string }) => x.status === "requested");
  assert.equal((await instore.reviewInStoreVideo(fresh.id, true, "team@example.com", null, WEEK)).ok, true);
  const b = await c.bonuses();
  assert.deepEqual(b.map((r: { externalId: string }) => r.externalId).sort(), [c.m.id, fresh.id].sort());
  const rows = (await instore.listInStoreVideos(WEEK)).filter((r: { v: { memberId: string; status: string } }) => r.v.memberId === c.m.id && r.v.status === "approved");
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r: { money: string | null }) => r.money !== "missing"), "both approved videos find their bonus row");
});

test("endcap page, link instead of a file: the link is saved on their post and the video goes in; a second link never overwrites the first", { skip }, async () => {
  const c = await weekMember("lux");
  const a = await instore.attachInStorePostLink(c.m, c.post.id, "tiktok.com/@lux/video/7300000000000000001");
  assert.equal(a.ok, true);
  assert.equal(a.postId, c.post.id); // their open post had no link yet: it is used
  assert.equal(a.url, "https://tiktok.com/@lux/video/7300000000000000001");
  const sent = await instore.requestInStoreVideo(c.m, { postId: a.postId, storeNum: "33", acceptedTerms: true, now: WEEK });
  assert.equal(sent.ok, true, sent.message);
  assert.equal(sent.storeNum, "33");
  assert.match(sent.store ?? "", /Ulta #33/);
  // The same link again: the same post, and the server says that video is already with us.
  const same = await instore.attachInStorePostLink(c.m, c.post.id, "https://tiktok.com/@lux/video/7300000000000000001");
  assert.equal(same.ok, true);
  assert.equal(same.postId, c.post.id);
  assert.equal((await instore.requestInStoreVideo(c.m, { postId: same.postId, storeNum: "33", acceptedTerms: true, now: WEEK })).reason, "already_waiting");
  // Another video's link: a new post is made for it; the first post keeps its own link.
  const b = await instore.attachInStorePostLink(c.m, c.post.id, "https://www.instagram.com/reel/Cabc123/");
  assert.equal(b.ok, true);
  assert.notEqual(b.postId, c.post.id);
  const [first] = await db.select().from(s.keyPosts).where(eq(s.keyPosts.id, c.post.id));
  assert.equal(first.tiktokUrl, "https://tiktok.com/@lux/video/7300000000000000001");
  assert.equal((await instore.requestInStoreVideo(c.m, { postId: b.postId, storeNum: "151", acceptedTerms: true, now: WEEK })).ok, true);
  assert.equal((await instore.memberInStore(c.m.id, WEEK)).used, 2);
  // Not a post link: refused, nothing saved.
  assert.deepEqual(await instore.attachInStorePostLink(c.m, c.post.id, "https://example.com/video"), { ok: false, message: "That doesn't look like a TikTok or Instagram post link." });
});
