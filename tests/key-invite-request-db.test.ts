/**
 * A member's Key now asks David first, and "You earned $50" (David, Dec 9 2026), against a real
 * (in-memory) Postgres:
 *  - Opening a member's Key → "Request my Key" (handle + email): the Key is used by the request, the
 *    friend is in line on the Waitlist tied to the member, Share Key shows "Requested by @handle ·
 *    waiting for approval", the Back Room shows "Invited by @member". The Key can't open an account.
 *  - Approve → the normal approval email; Not now → the trial. Either way, joining credits the
 *    member as the inviter, so the $50 invite bonus works exactly as before.
 *  - A NEW pending bonus emails the inviter ("You earned $50") and David once, never twice, never
 *    throwing; found right after a sale is credited and in the daily job.
 *
 * Uses PGlite when it is installed; without it the DB tests are skipped, never failed. Nothing leaves
 * the machine: Shopify is the mock (NODE_ENV=test), email is a fake mailer that only counts.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { KEY_CONFIG } from "../src/lib/key/config";
import { keyRequestLine, needsRequest } from "../src/lib/key/invites";
import { buildInviteEarnedEmail } from "../src/lib/key/filter";
import { buildInviteBonusAdminEmail } from "../src/lib/key/invite-bonus";
import { buildApplyAlert } from "../src/lib/key/apply-alert";

type Schema = typeof import("../src/db/schema");
type Svc = typeof import("../src/lib/key/service");
type Filter = typeof import("../src/lib/key/filter-service");
type Req = typeof import("../src/lib/key/invite-request-service");
type Bonus = typeof import("../src/lib/key/invite-bonus-service");

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

const ORIGIN = "https://app.example";
const DAY = 86_400_000;
let db: any;
let s: Schema;
let svc: Svc;
let filter: Filter;
let req: Req;
let bonus: Bonus;
let eq: (a: unknown, b: unknown) => unknown;

type Sent = { to: string; subject: string; text: string; html: string };
function fakeMailer() {
  const sent: Sent[] = [];
  return { sent, live: true, async send(m: Sent) { sent.push(m); return { sent: true as const, ref: `fake-${sent.length}` }; } };
}
const notifyWith = (mailer: ReturnType<typeof fakeMailer>) => ({ mailer, adminTo: () => ["david@example.com"], origin: ORIGIN });
const ids: Record<string, string> = {};
const inviteRow = async (id: string) => (await db.select().from(s.keyInvites).where(eq(s.keyInvites.id, id)))[0];
const wl = async (email: string) => (await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, email)))[0];
const memberRow = async (id: string) => (await db.select().from(s.keyMembers).where(eq(s.keyMembers.id, id)))[0];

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
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  svc = require("../src/lib/key/service");
  filter = require("../src/lib/key/filter-service");
  req = require("../src/lib/key/invite-request-service");
  bonus = require("../src/lib/key/invite-bonus-service");
  const [jules] = await db.insert(s.keyMembers).values({ clerkUserId: "t_jules", memberNo: 1, vanity: "jules", status: "active", tiktokHandle: "jules", email: "jules@example.com", keysAvailable: 3 }).returning();
  ids.jules = jules.id;
});

/* ------------------------------------------------------------------ pure */

test("Share Key's line for a Key used by a request, by where the application stands", () => {
  assert.equal(keyRequestLine("@remy", "new"), "Requested by @remy · waiting for approval");
  assert.equal(keyRequestLine("@remy", "trial"), "Requested by @remy · in the trial");
  assert.equal(keyRequestLine("@remy", "invited"), "Requested by @remy · approved · not joined yet");
  assert.equal(needsRequest({ inviterId: "m1" }), true);
  assert.equal(needsRequest({ inviterId: null }), false, "a house Key (approval, trial, team-made) still opens an account");
  assert.equal(KEY_CONFIG.invites.request.button, "Request my Key");
});

test("the apply alert for a request says who invited them", () => {
  const m = buildApplyAlert({ name: null, email: "remy@example.com", handle: "remy", platform: "tiktok", proofCount: 0, proofUrl: null, trial: false, origin: ORIGIN, invitedBy: "@jules" });
  assert.equal(m.subject, "New Creator Army application: @remy · Invited by @jules");
  assert.match(m.text, /^Invited: Invited by @jules/m);
  assert.match(m.html, /Invited by @jules/);
  const plain = buildApplyAlert({ name: null, email: "a@b.co", handle: "a", platform: "tiktok", proofCount: 1, proofUrl: null, trial: false, origin: ORIGIN });
  assert.doesNotMatch(plain.subject + plain.text, /Invited/, "a normal application is unchanged");
});

test("'You earned $50' to the inviter and 'Invite bonus to approve' to David: the words and the buttons", () => {
  const m = buildInviteEarnedEmail({ amount: "$50", invited: "@remy", shareUrl: `${ORIGIN}/key/share` });
  assert.equal(m.subject, "You earned $50");
  for (const body of [m.text, m.html.replace(/&rsquo;/g, "'").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ")]) {
    assert.match(body, /You earned \s?\$50\./);
    assert.match(body, /@remy, the creator you invited, made their first sale to a new customer\./);
    assert.match(body, /It's paid with your next payout, once we approve it\./);
    assert.match(body, /Open The Key/);
  }
  assert.match(m.html, new RegExp(`<a href="${ORIGIN}/key/share"[^>]*>Open The Key</a>`));
  const a = buildInviteBonusAdminEmail({ inviter: "@jules", invited: "@remy", amount: "$50", reviewUrl: `${ORIGIN}/key-admin/posts#invite-bonuses` });
  assert.equal(a.subject, "Invite bonus to approve: @jules → @remy, $50");
  assert.match(a.html, new RegExp(`<a href="${ORIGIN}/key-admin/posts#invite-bonuses"[^>]*>Review it in the Back Room</a>`));
});

test("wiring: the bonus is looked for right after a sale is credited, and in the daily job", () => {
  const sales = fs.readFileSync(path.join(__dirname, "..", "src", "lib", "key", "sales-service.ts"), "utf8");
  assert.equal(sales.split("inviteBonusAfterSale(").length - 1, 2, "the Shopify webhook path and an approved held sale");
  const job = fs.readFileSync(path.join(__dirname, "..", "src", "inngest", "functions", "key-use-it-or-lose-it.ts"), "utf8");
  assert.match(job, /step\.run\("invite-bonuses", async \(\) => syncInviteBonuses\(new Date\(\)\)\)/);
});

/* -------------------------------------------------------------------- DB */

let remyKey = "";
let remyRow = "";
test("Request my Key: the Key is used by the request, the friend is in line tied to the member, and the Key can't open an account", { skip }, async () => {
  const made = await svc.createMemberInvite(ids.jules);
  assert.ok(made.ok);
  remyKey = made.invite.id;
  // The Key itself can't make an account any more (even one already presented before the change).
  assert.deepEqual(await svc.claimInviteAndCreateMember({ token: made.invite.token, clerkUserId: "t_early", email: "early@example.com", name: null }), { ok: false, reason: "request" });
  assert.equal((await inviteRow(remyKey)).status, "open", "refusing doesn't spend it");

  const out = await req.requestKeyFromInvite({ token: made.invite.token, email: "remy@example.com", name: null, tiktokHandle: "remy", igHandle: null });
  assert.equal(out.kind, "added");
  assert.equal((out as { inviterHandle: string }).inviterHandle, "@jules");
  assert.equal((out as { fresh: boolean }).fresh, true);
  const w = await wl("remy@example.com");
  remyRow = w.id;
  assert.equal(w.status, "new");
  assert.equal(w.tiktokHandle, "remy");
  const k = await inviteRow(remyKey);
  assert.equal(k.status, "used");
  assert.ok(k.usedAt);
  assert.equal(k.waitlistId, w.id);
  assert.equal(k.inviterId, ids.jules, "the member's Key keeps its inviter");
  assert.equal(k.usedById, null, "nobody has joined yet");
  assert.equal(await svc.waitlistCount(), 1, "in line for David");

  // The Back Room: "Invited by @jules". Share Key: "Requested by @remy · waiting for approval".
  assert.deepEqual((await req.invitersForWaitlist([w.id])).get(w.id), { inviterId: ids.jules, handle: "@jules" });
  const asked = (await req.requestsForInvites([remyKey])).get(remyKey);
  assert.deepEqual(asked, { handle: "@remy", status: "new" });
  assert.equal(keyRequestLine(asked!.handle, asked!.status), "Requested by @remy · waiting for approval");

  // The same Key again: used. Another of the member's Keys for the same email: not used, nothing changes.
  assert.deepEqual(await req.requestKeyFromInvite({ token: made.invite.token, email: "other@example.com", name: null, tiktokHandle: "other", igHandle: null }), { kind: "invalid", reason: "used" });
  const second = await svc.createMemberInvite(ids.jules);
  assert.ok(second.ok);
  assert.deepEqual(await req.requestKeyFromInvite({ token: second.invite.token, email: "remy@example.com", name: null, tiktokHandle: "remy", igHandle: null }), { kind: "already" });
  assert.equal((await inviteRow(second.invite.id)).status, "open", "still theirs to give");
  // A house Key (the approval link kind) never takes the request path.
  const house = await svc.createHouseInvite("x");
  assert.equal((await req.requestKeyFromInvite({ token: house.token, email: "h@example.com", name: null, tiktokHandle: "h", igHandle: null })).kind, "invalid");
});

test("Approve → the normal approval email; joining credits @jules as the inviter (Share Key shows them joined)", { skip }, async () => {
  const mailer = fakeMailer();
  const res = await svc.inviteFromWaitlist(remyRow, null, ORIGIN, { mailer: mailer as never });
  assert.ok(res.ok);
  assert.equal(mailer.sent.length, 1);
  assert.equal(mailer.sent[0].to, "remy@example.com");
  assert.equal(mailer.sent[0].subject, "You're approved. Here's what your Key opens.");
  const w = await wl("remy@example.com");
  assert.equal(w.status, "invited");
  assert.deepEqual((await req.requestsForInvites([remyKey])).get(remyKey), { handle: "@remy", status: "invited" });
  const house = await inviteRow(w.inviteId);
  assert.equal(house.inviterId, null);
  const joined = await svc.claimInviteAndCreateMember({ token: house.token, clerkUserId: "t_remy", email: "remy@example.com", name: "Remy" });
  assert.ok(joined.ok);
  const m = joined.member;
  ids.remy = m.id;
  assert.equal(m.invitedById, ids.jules, "credited to the member whose Key they asked with");
  assert.equal(m.inviteId, house.id);
  assert.equal(m.tiktokHandle, "remy");
  assert.equal((await inviteRow(remyKey)).usedById, m.id, "the member's Key now shows who joined with it");
  const line = await svc.lineage(await memberRow(ids.jules));
  assert.deepEqual(line.picks.map((p) => p.handle), ["@remy"]);
});

test("a NEW bonus emails the inviter and David exactly once (repeat syncs and two at once send nothing more)", { skip }, async () => {
  const at = new Date("2026-12-20T20:00:00Z");
  await db.insert(s.keyAttributedOrders).values({ source: "shopify", externalId: "9101", shopifyOrderId: "9101", memberId: ids.remy, matchedBy: "link", status: "credited", netCents: 3_900, bottles: 1, commissionCents: 585, orderedAt: new Date("2026-12-12T20:00:00Z"), newCustomer: true });
  const mailer = fakeMailer();
  const both = await Promise.all([bonus.syncInviteBonuses(at, ids.jules, undefined, notifyWith(mailer)), bonus.syncInviteBonuses(at, ids.jules, undefined, notifyWith(mailer))]);
  assert.equal(both[0].created + both[1].created, 1, "one bonus row");
  assert.equal(mailer.sent.length, 2, "one email to the inviter, one to David");
  const toJules = mailer.sent.find((m) => m.to === "jules@example.com");
  const toDavid = mailer.sent.find((m) => m.to === "david@example.com");
  assert.equal(toJules?.subject, "You earned $50");
  assert.match(toJules!.text, /@remy, the creator you invited, made their first sale to a new customer\./);
  assert.match(toJules!.text, new RegExp(`Open The Key: ${ORIGIN}/key/share`));
  assert.equal(toDavid?.subject, "Invite bonus to approve: @jules → @remy, $50");
  assert.match(toDavid!.text, new RegExp(`${ORIGIN}/key-admin/posts#invite-bonuses`));
  // Again (the queue, Share Key, the daily job, the next sale): nothing new, nothing sent.
  await bonus.syncInviteBonuses(at, undefined, { live: false, async orderCustomerHistory() { return null as never; } }, notifyWith(mailer));
  await bonus.inviteBonusAfterSale(ids.remy, at, notifyWith(mailer));
  assert.equal(mailer.sent.length, 2);
  const rows = await db.select().from(s.keyInviteBonuses).where(eq(s.keyInviteBonuses.invitedId, ids.remy));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].inviterId, ids.jules);
  assert.equal(rows[0].status, "pending");
});

test("Not now → the trial for a request; joining from the trial still credits the inviter; a bonus found after a sale emails once, and a broken mailer never throws", { skip }, async () => {
  const made = await svc.createMemberInvite(ids.jules);
  assert.ok(made.ok);
  const out = await req.requestKeyFromInvite({ token: made.invite.token, email: "kit@example.com", name: null, tiktokHandle: null, igHandle: "kit.ig" });
  assert.equal(out.kind, "added");
  const w0 = await wl("kit@example.com");
  const mailer = fakeMailer();
  const res = await filter.trialFromWaitlist(w0.id, { origin: ORIGIN, mailer });
  assert.equal(res.kind, "trial", "the member's used Key doesn't read as 'already joined'");
  assert.equal(mailer.sent.length, 1);
  assert.match(mailer.sent[0].text, new RegExp(KEY_CONFIG.apply.trial.notNowLine.replace(/[.']/g, ".")));
  assert.deepEqual((await req.requestsForInvites([made.invite.id])).get(made.invite.id), { handle: "@kit.ig", status: "trial" });
  const w = await wl("kit@example.com");
  const trialLink = await inviteRow(w.inviteId);
  const joined = await svc.claimInviteAndCreateMember({ token: trialLink.token, clerkUserId: "t_kit", email: "kit@example.com", name: null });
  assert.ok(joined.ok);
  assert.equal(joined.member.invitedById, ids.jules);
  assert.equal(joined.member.vip, false, "a trial member like any other");
  assert.ok(joined.member.trialStartedAt);

  // A sale is credited: the bonus is looked for at once (inviteBonusAfterSale), and a mailer that throws changes nothing.
  await db.insert(s.keyAttributedOrders).values({ source: "shopify", externalId: "9201", shopifyOrderId: "9201", memberId: joined.member.id, matchedBy: "link", status: "credited", netCents: 3_900, bottles: 1, commissionCents: 585, orderedAt: new Date("2026-12-12T20:00:00Z"), newCustomer: true });
  const broken = { live: true, async send(): Promise<never> { throw new Error("boom"); } };
  await bonus.inviteBonusAfterSale(joined.member.id, new Date("2026-12-20T20:00:00Z"), { mailer: broken as never, adminTo: () => ["david@example.com"], origin: ORIGIN });
  const rows = await db.select().from(s.keyInviteBonuses).where(eq(s.keyInviteBonuses.invitedId, joined.member.id));
  assert.equal(rows.length, 1, "found, even though the emails failed");
  // Found once: a later run doesn't try the emails again.
  const later = fakeMailer();
  await bonus.inviteBonusAfterSale(joined.member.id, new Date("2026-12-21T20:00:00Z"), notifyWith(later));
  assert.equal(later.sent.length, 0);
});

test("not-yet-past-the-check sales find nothing and send nothing; a creator who wasn't invited is skipped", { skip }, async () => {
  const mailer = fakeMailer();
  const [solo] = await db.insert(s.keyMembers).values({ clerkUserId: "t_solo", memberNo: 50, vanity: "solo", status: "active", email: "solo@example.com" }).returning();
  await db.insert(s.keyAttributedOrders).values({ source: "shopify", externalId: "9301", shopifyOrderId: "9301", memberId: solo.id, matchedBy: "link", status: "credited", netCents: 3_900, bottles: 1, commissionCents: 585, orderedAt: new Date("2026-12-12T20:00:00Z"), newCustomer: true });
  await bonus.inviteBonusAfterSale(solo.id, new Date("2026-12-20T20:00:00Z"), notifyWith(mailer));
  assert.equal(mailer.sent.length, 0);
  // An invited creator whose sale is still inside its check window: nothing yet.
  const [fresh] = await db.insert(s.keyMembers).values({ clerkUserId: "t_fresh", memberNo: 51, vanity: "fresh", status: "active", email: "fresh@example.com", invitedById: ids.jules }).returning();
  await db.insert(s.keyAttributedOrders).values({ source: "shopify", externalId: "9302", shopifyOrderId: "9302", memberId: fresh.id, matchedBy: "link", status: "credited", netCents: 3_900, bottles: 1, commissionCents: 585, orderedAt: new Date("2026-12-19T20:00:00Z"), newCustomer: true });
  await bonus.inviteBonusAfterSale(fresh.id, new Date("2026-12-20T20:00:00Z"), notifyWith(mailer));
  assert.equal(mailer.sent.length, 0);
  // Past it (the daily job): found, emailed once.
  await bonus.syncInviteBonuses(new Date("2026-12-23T20:00:00Z"), undefined, { live: false, async orderCustomerHistory() { return null as never; } }, notifyWith(mailer));
  assert.equal(mailer.sent.length, 2);
  assert.ok(mailer.sent.some((m) => m.to === "jules@example.com" && /@fresh, the creator you invited/.test(m.text)));
});
