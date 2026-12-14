/**
 * Link first (Dec 9 2026), against a real (in-memory) Postgres and the real
 * server actions: claiming a Key makes the word, link and code at once (waitlist
 * approval and trial); a Share Key invitee gets theirs as soon as they give a
 * handle; the onboarding step order (approved: link → optional scent; trial:
 * link only); "Skip for now" makes nothing and lands on Home; a scent form sent
 * back keeps the typed address; a used trial code stops showing on Home.
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never
 * failed. Clerk, Next's cookies/redirect and the signed-in user are stand-ins;
 * Shopify and email are the mocks (NODE_ENV=test), so nothing leaves the machine.
 * Every person, email and code is invented.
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
type PathLib = typeof import("../src/lib/key/path");
type Actions = typeof import("../src/app/(key)/key/actions");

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
let svc: Svc;
let sales: Sales;
let filter: Filter;
let ob: Ob;
let pure: Pure;
let pathLib: PathLib;
let actions: Actions;
let eq: (a: unknown, b: unknown) => unknown;
let log: Array<{ op: string; detail: string }>;

/** The stand-ins: who is signed in, the cookie jar, and where redirect() sent them. */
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
const app = (email: string, count: number) => ({ email, name: null, tiktokHandle: email.split("@")[0], igHandle: null, proofs: { saleUrl: count ? "https://x.co/p" : null, saleShot: null, lastSale: null, statsShot: null, count } });
const member = async (id: string) => (await db.select().from(s.keyMembers).where(eq(s.keyMembers.id, id)))[0];
const linksOf = async (memberId: string) => db.select().from(s.keyLinks).where(eq(s.keyLinks.memberId, memberId));
const fakeMailer = { live: true, async send() { return { sent: true, ref: "fake" }; } };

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
  svc = require("../src/lib/key/service");
  // Next and Clerk, outside a request: a cookie jar, redirect() that throws where it went, a signed-in user.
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
  pathLib = require("../src/lib/key/path");
  actions = require("../src/app/(key)/key/actions");
  log = require("../src/lib/key/adapters").mockShopifyLog;
});

/** Applied with proofs, approved in the Back Room: the one-time house link. */
async function approvedToken(email: string): Promise<string> {
  assert.equal((await filter.submitApplication(app(email, 3), { origin: ORIGIN })).kind, "added");
  const [w] = await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, email));
  const res = await svc.inviteFromWaitlist(w.id, null, ORIGIN, { mailer: fakeMailer as never });
  assert.ok(res.ok);
  const [inv] = await db.select().from(s.keyInvites).where(eq(s.keyInvites.waitlistId, w.id));
  return inv.token;
}

/** Skipped all three proofs: the trial link (token) and its one-time code. */
async function trialToken(email: string): Promise<string> {
  const t = await filter.submitApplication(app(email, 0), { origin: ORIGIN });
  assert.equal(t.kind, "trial");
  return (t as { token: string }).token;
}

const stepsFor = (m: { vip: boolean; onboardingStep: number }, skipsProfile: boolean) => pathLib.onboardingSteps({ skipsProfile, skipsScent: !pathLib.onboardingHasScent(m) }, m.onboardingStep);

test("link first: claiming an approved Key makes the word, the link and the code right away (before any tap)", { skip }, async () => {
  log.length = 0;
  const token = await approvedToken("jules@example.com");
  const res = await ob.claimKeyWithLink({ token, clerkUserId: "t_jules", email: "jules@example.com", name: "Jules Marin" });
  assert.ok(res.ok);
  const m = await member(res.member.id);
  assert.equal(m.status, "onboarding");
  assert.equal(m.vanity, "jules");
  assert.equal(res.member.vanity, "jules", "the returned member already has it");
  const links = await linksOf(m.id);
  assert.deepEqual(links.map((l: { slug: string; code: string; disabledAt: Date | null }) => [l.slug, l.code, l.disabledAt]), [["jules", "JULES", null]]);
  assert.ok(log.some((l) => l.op === "createDiscountCode" && l.detail.includes("JULES")), "the code is made in (mock) Shopify too");
  // The storefront resolves it already, while they are still onboarding.
  assert.deepEqual(await svc.resolveSlug("jules").then((r) => r && [r.code, r.active]), ["JULES", true]);
  // Their first screen is the link: Step 1 of 2, then the optional scent.
  assert.deepEqual(stepsFor(m, true), { step: 2, shown: 1, of: 2, first: true, last: false });
  // Claiming again (a refresh) changes nothing.
  const again = await ob.claimKeyWithLink({ token, clerkUserId: "t_jules", email: "jules@example.com", name: "Jules Marin" });
  assert.ok(again.ok && again.member.vanity === "jules");
  assert.equal((await linksOf(m.id)).length, 1);
});

test("link first, trial: the word is made on claim too; the link screen is their only step (no free scent yet)", { skip }, async () => {
  const token = await trialToken("tara@example.com");
  const res = await ob.claimKeyWithLink({ token, clerkUserId: "t_tara", email: "tara@example.com", name: "Tara" });
  assert.ok(res.ok);
  const m = await member(res.member.id);
  assert.equal(m.vip, false);
  assert.equal(m.vanity, "tara");
  assert.equal((await linksOf(m.id))[0]?.code, "TARA");
  assert.deepEqual(stepsFor(m, true), { step: 2, shown: 1, of: 1, first: true, last: true });
  // Another trial member, through the real action: "Enter the House" on the link screen goes straight to Home.
  const t2 = await trialToken("tess@example.com");
  jar.clear();
  jar.set("lbh_key_invite", { value: t2 });
  signedIn = { userId: "t_tess", email: "tess@example.com", emailVerified: true, name: "Tess" };
  assert.equal(await wentTo(actions.onboardCodeAction()), "/key");
  const tess = await svc.getMemberByClerkId("t_tess");
  assert.equal(tess?.status, "active");
  assert.equal(tess?.vanity, "tess");
  assert.equal(tess?.onboardingStep, pathLib.SCENT_FLOW_DONE_STEP);
  assert.equal(jar.has("lbh_key_invite"), false, "the invite cookie is cleared");
});

test("a house Key with no application: no handle yet, so Create Your Profile comes first; the word is made the moment they give one", { skip }, async () => {
  // A member's Share Key no longer opens an account (Dec 9 2026): it makes a request for David (key-invite-request-db.test.ts).
  const [inviter] = await db.insert(s.keyMembers).values({ clerkUserId: "t_host", memberNo: 900, vanity: "hostess", status: "active", keysAvailable: 3, tiktokHandle: "hostess" }).returning();
  const memberKey = await svc.createMemberInvite(inviter.id);
  assert.ok(memberKey.ok);
  assert.deepEqual(await ob.claimKeyWithLink({ token: memberKey.invite.token, clerkUserId: "t_noa", email: "noa@example.com", name: null }), { ok: false, reason: "request" });
  // A team-made house Key (no application behind it) still starts on Create Your Profile.
  const inv = { invite: await svc.createHouseInvite("house key for Noa") };
  const res = await ob.claimKeyWithLink({ token: inv.invite.token, clerkUserId: "t_noa", email: "noa@example.com", name: null });
  assert.ok(res.ok);
  assert.equal(res.member.vanity, null, "nothing to make the word from yet");
  assert.deepEqual(stepsFor(res.member, false), { step: 1, shown: 1, of: 3, first: true, last: false });
  // Through the real action, as the signed-in invitee.
  signedIn = { userId: "t_noa", email: "noa@example.com", emailVerified: true, name: null };
  assert.equal(await wentTo(actions.onboardHandlesAction(form({ tiktok: "@noa.reyes" }))), "/key/onboarding?step=2");
  const m = await member(res.member.id);
  assert.equal(m.vanity, "noa");
  assert.equal((await linksOf(m.id))[0]?.code, "NOA");
  assert.deepEqual(stepsFor(m, false), { step: 2, shown: 2, of: 3, first: false, last: false });
  // ensureMemberLink never makes a second word or link.
  assert.equal((await ob.ensureMemberLink(m)).vanity, "noa");
  assert.equal((await linksOf(m.id)).length, 1);
});

test("approved: Continue goes to the optional scent; a form sent back keeps the typed address; Skip for now lands on Home with nothing made", { skip }, async () => {
  const [{ id }] = await db.select({ id: s.keyMembers.id }).from(s.keyMembers).where(eq(s.keyMembers.clerkUserId, "t_jules"));
  signedIn = { userId: "t_jules", email: "jules@example.com", emailVerified: true, name: "Jules Marin" };
  jar.clear();
  assert.equal(await wentTo(actions.onboardCodeAction()), "/key/onboarding?step=3");
  assert.equal((await member(id)).onboardingStep, 3);

  // No ZIP: sent back, and what they typed is kept (this member only), not just the scent.
  const scent = (await svc.getMonthScents())[0].name;
  const typed = { scent, shipName: "Jules Marin", address1: "12 Palm Ave", address2: "Apt 4", city: "Van Nuys", province: "CA", zip: "" };
  assert.equal(await wentTo(actions.onboardScentAction(form(typed))), "/key/onboarding?step=3&err=address");
  const cookie = jar.get(pure.SHIP_DRAFT_COOKIE);
  assert.ok(cookie, "the draft cookie is set");
  assert.equal(cookie.opts?.httpOnly, true);
  assert.equal(cookie.opts?.maxAge, pure.SHIP_DRAFT_MAX_AGE);
  const draft = pure.decodeShipDraft(cookie.value, id);
  assert.equal(draft?.scent, scent);
  assert.deepEqual(pure.shipForForm((await member(id)).shipTo as Record<string, string | null>, draft), { name: "Jules Marin", address1: "12 Palm Ave", address2: "Apt 4", city: "Van Nuys", province: "CA", zip: null, country: "US" });
  assert.equal((await member(id)).shipTo, null, "nothing half-typed is saved on the member");
  assert.equal((await svc.getShipRequests(id)).scent, null);

  // No scent tapped, full address: sent back with the address kept.
  assert.equal(await wentTo(actions.onboardScentAction(form({ ...typed, scent: "", zip: "91401" }))), "/key/onboarding?step=3&err=scent");
  assert.equal(pure.decodeShipDraft(jar.get(pure.SHIP_DRAFT_COOKIE)?.value, id)?.ship.zip, "91401");

  // Skip for now: one tap, nothing made, straight to Home; the scent can still be picked from My Card.
  assert.equal(await wentTo(actions.onboardScentAction(form({ skip: "1" }))), "/key");
  const done = await member(id);
  assert.equal(done.status, "active");
  assert.equal(done.onboardingStep, pathLib.SCENT_FLOW_DONE_STEP);
  assert.equal((await svc.getShipRequests(id)).scent, null);
  assert.equal((await svc.getPath(done)).scent.state, "pick", "still theirs to pick later");
  assert.equal(jar.has(pure.SHIP_DRAFT_COOKIE), false, "the draft is cleared on the way out");

  // My Card: the same, no ZIP sent back with what was typed kept; then sent for real.
  assert.equal(await wentTo(actions.pickScentAction(form(typed))), "/key/card?err=scentaddress#c-scent");
  assert.equal(pure.decodeShipDraft(jar.get(pure.SHIP_DRAFT_COOKIE)?.value, id)?.ship.address1, "12 Palm Ave");
  assert.equal(await wentTo(actions.pickScentAction(form({ ...typed, zip: "91401" }))), "/key/card?saved=scent");
  assert.equal((await svc.getShipRequests(id)).scent?.scent, scent);
  assert.equal(jar.has(pure.SHIP_DRAFT_COOKIE), false);
});

test("approved: picking a scent with a full address puts it on the list and lands on Home", { skip }, async () => {
  const token = await approvedToken("maya@example.com");
  const res = await ob.claimKeyWithLink({ token, clerkUserId: "t_maya", email: "maya@example.com", name: "Maya" });
  assert.ok(res.ok);
  signedIn = { userId: "t_maya", email: "maya@example.com", emailVerified: true, name: "Maya" };
  assert.equal(await wentTo(actions.onboardCodeAction()), "/key/onboarding?step=3");
  const scent = (await svc.getMonthScents())[1].name;
  assert.equal(await wentTo(actions.onboardScentAction(form({ scent, shipName: "Maya", address1: "3 Elm St", city: "Reseda", province: "CA", zip: "91335" }))), "/key");
  const m = await member(res.member.id);
  assert.equal(m.status, "active");
  assert.equal((await svc.getShipRequests(m.id)).scent?.scent, scent);
});

test("trial: the link screen's button enters the House directly; a posted scent is refused; their used code leaves Home", { skip }, async () => {
  const [t] = await db.select().from(s.keyMembers).where(eq(s.keyMembers.clerkUserId, "t_tara"));
  signedIn = { userId: "t_tara", email: "tara@example.com", emailVerified: true, name: "Tara" };
  // Even a stale scent form posted by hand makes nothing for a trial member.
  assert.equal(await wentTo(actions.onboardScentAction(form({ scent: (await svc.getMonthScents())[0].name, shipName: "T", address1: "1 A St", city: "LA", zip: "90001" }))), "/key");
  assert.equal((await svc.getShipRequests(t.id)).scent, null);
  const m = await member(t.id);
  assert.equal(m.status, "active");

  // Home's "Your $39 code" card: the application's end date, until the code is used on an order.
  const ends = await ob.trialCodeEndsAt(m);
  const [w] = await db.select().from(s.keyWaitlist).where(eq(s.keyWaitlist.email, "tara@example.com"));
  assert.deepEqual(ends, w.trialCodeEndsAt);
  assert.equal(pure.trialCodeCard(m, ends)?.code, m.trialCode);
  const own = await sales.attributeShopifyOrder({ id: 9101, name: "#9101", created_at: new Date().toISOString(), subtotal_price: "39.00", line_items: [{ id: 1, quantity: 1, price: "39.00", sku: "LBH-NV-50" }], discount_codes: [{ code: m.trialCode.toLowerCase() }] } as never);
  assert.equal(own.status, "unattributed", "their own bottle is not a sale");
  const used = await member(t.id);
  assert.equal((used.verified as Record<string, unknown>).trialCodeUsed, true);
  assert.equal((used.verified as Record<string, unknown>).email, true, "the rest of verified is kept");
  assert.equal(pure.trialCodeCard(used, ends), null);
});

test("approved through the action: a waitlist approval that opens onboarding without a member is claimed with its word", { skip }, async () => {
  const token = await approvedToken("rio@example.com");
  jar.clear();
  jar.set("lbh_key_invite", { value: token });
  signedIn = { userId: "t_rio", email: "rio@example.com", emailVerified: true, name: "Rio" };
  // Their first tap (Continue on the link screen) claims through onboardingMember() if the page had not.
  assert.equal(await wentTo(actions.onboardCodeAction()), "/key/onboarding?step=3");
  const m = await svc.getMemberByClerkId("t_rio");
  assert.equal(m?.vanity, "rio");
});
