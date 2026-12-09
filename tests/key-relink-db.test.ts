/**
 * Clerk relink against a real (in-memory) Postgres: the email lookup, the
 * guarded swap (IS NOT DISTINCT FROM, so a null Clerk id works too), the
 * unique index, and the full "find my member" path with Clerk mocked.
 *
 * Uses PGlite when it is installed (`npm install --no-save @electric-sql/pglite`);
 * without it these tests are skipped, never failed. Every id and email is invented.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

(process.env as Record<string, string>).NODE_ENV = "test";
process.env.KEY_MOCK = "1";

type Svc = typeof import("../src/lib/key/service");
type Relink = typeof import("../src/lib/key/relink");
type Schema = typeof import("../src/db/schema");
type Pg = { exec(sql: string): Promise<unknown>; close(): Promise<void> };

let pglite: { PGlite: new () => Pg } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

const DIR = path.join(__dirname, "..", "drizzle");
const migrations = () => fs.readdirSync(DIR).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort();

let pg: Pg;
let db: any;
let s: Schema;
let svc: Svc;
let relink: Relink;
let eq: (a: unknown, b: unknown) => unknown;
const ids: Record<string, string> = {};

/** Clerk, mocked: which old ids still exist in "this instance"; anything listed as error fails with a 500. */
const clerk = { live: new Set<string>(), broken: new Set<string>(), asked: [] as string[] };
const clerkUserExists = async (id: string) =>
  relink.clerkUserExistsVia(async (x) => {
    clerk.asked.push(x);
    if (clerk.broken.has(x)) throw { status: 500 };
    if (!clerk.live.has(x)) throw { status: 404, errors: [{ code: "resource_not_found" }] };
    return { id: x };
  }, id);
const logs: string[] = [];
const find = (user: { userId: string; email: string | null; emailVerified: boolean }) =>
  relink.memberForLogin(user, { byClerkId: svc.getMemberByClerkId, findByEmail: svc.findMembersByEmailForRelink, clerkUserExists, swap: svc.swapMemberClerkId, log: (l) => logs.push(l) });
const clerkIdOf = async (id: string) => (await db.select().from(s.keyMembers).where(eq(s.keyMembers.id, id)))[0].clerkUserId;

before(async () => {
  if (!pglite) return;
  const { drizzle } = require("drizzle-orm/pglite");
  eq = require("drizzle-orm").eq;
  s = require("../src/db/schema");
  pg = new pglite.PGlite();
  db = drizzle(pg as never, { schema: s });
  for (const f of migrations()) for (const stmt of fs.readFileSync(path.join(DIR, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt);
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  svc = require("../src/lib/key/service");
  relink = require("../src/lib/key/relink");

  const rows: Array<[string, string | null, string | null]> = [
    ["jules", "user_dev_jules", "Jules@Example.com"],
    ["nullid", null, "nullid@example.com"],
    ["live", "user_live_other", "live@example.com"],
    ["broken", "user_dev_broken", "broken@example.com"],
    ["twinA", "user_dev_twin_a", "twin@example.com"],
    ["twinB", "user_dev_twin_b", " TWIN@example.com"],
    ["noemail", "user_dev_noemail", null],
  ];
  let no = 1;
  for (const [key, clerkUserId, email] of rows) {
    const [m] = await db.insert(s.keyMembers).values({ clerkUserId, email, memberNo: no++, status: "active", onboardingStep: 4 }).returning();
    ids[key] = m.id;
  }
  clerk.live.add("user_live_other");
  clerk.broken.add("user_dev_broken");
});

after(async () => {
  if (pg) await pg.close();
});

test("a member found by Clerk id is returned as-is: no email lookup, no Clerk call", { skip }, async () => {
  clerk.asked.length = 0;
  const m = await find({ userId: "user_live_other", email: "someone-else@example.com", emailVerified: true });
  assert.equal(m?.id, ids.live);
  assert.deepEqual(clerk.asked, []);
});

test("new production login, old dev login gone (404): relinked once, then found by the new id", { skip }, async () => {
  const m = await find({ userId: "user_prod_jules", email: "jules@example.com", emailVerified: true });
  assert.equal(m?.id, ids.jules);
  assert.equal(m?.clerkUserId, "user_prod_jules");
  assert.equal(await clerkIdOf(ids.jules), "user_prod_jules");
  assert.ok(logs.some((l) => l.includes(`relinked member ${ids.jules}`) && l.includes("user_dev_jules") && l.includes("user_prod_jules")));
  // A second request goes straight through by id.
  clerk.asked.length = 0;
  assert.equal((await find({ userId: "user_prod_jules", email: "jules@example.com", emailVerified: true }))?.id, ids.jules);
  assert.deepEqual(clerk.asked, []);
});

test("a row with a null Clerk id: the guarded swap matches null and relinks", { skip }, async () => {
  const m = await find({ userId: "user_prod_nullid", email: "NullId@example.com", emailVerified: true });
  assert.equal(m?.id, ids.nullid);
  assert.equal(await clerkIdOf(ids.nullid), "user_prod_nullid");
});

test("unverified email: never relinked", { skip }, async () => {
  const [m] = await db.insert(s.keyMembers).values({ clerkUserId: "user_dev_unv", email: "unv@example.com", memberNo: 100 }).returning();
  assert.equal(await find({ userId: "user_prod_unv", email: "unv@example.com", emailVerified: false }), null);
  assert.equal(await clerkIdOf(m.id), "user_dev_unv");
});

test("two rows with the same email (any case/spacing): never relinked", { skip }, async () => {
  assert.equal(await find({ userId: "user_prod_twin", email: "twin@example.com", emailVerified: true }), null);
  assert.equal(await clerkIdOf(ids.twinA), "user_dev_twin_a");
  assert.equal(await clerkIdOf(ids.twinB), "user_dev_twin_b");
});

test("old login still exists in this Clerk instance: not taken over", { skip }, async () => {
  assert.equal(await find({ userId: "user_prod_intruder", email: "live@example.com", emailVerified: true }), null);
  assert.equal(await clerkIdOf(ids.live), "user_live_other");
});

test("Clerk lookup fails (not a 404): not relinked", { skip }, async () => {
  assert.equal(await find({ userId: "user_prod_broken", email: "broken@example.com", emailVerified: true }), null);
  assert.equal(await clerkIdOf(ids.broken), "user_dev_broken");
});

test("no matching email: nothing changes", { skip }, async () => {
  assert.equal(await find({ userId: "user_prod_nobody", email: "nobody@example.com", emailVerified: true }), null);
});

test("the swap is guarded: a stale old id moves nothing", { skip }, async () => {
  const [m] = await db.insert(s.keyMembers).values({ clerkUserId: "user_dev_race", email: "race@example.com", memberNo: 101 }).returning();
  assert.equal(await svc.swapMemberClerkId(m.id, "user_dev_SOMETHING_ELSE", "user_prod_race"), false);
  assert.equal(await svc.swapMemberClerkId(m.id, null, "user_prod_race"), false, "null does not match a set id");
  assert.equal(await clerkIdOf(m.id), "user_dev_race");
  assert.equal(await svc.swapMemberClerkId(m.id, "user_dev_race", "user_prod_race"), true);
  assert.equal(await svc.swapMemberClerkId(m.id, "user_dev_race", "user_prod_race2"), false, "a second swap from the same old id loses");
  assert.equal(await clerkIdOf(m.id), "user_prod_race");
});

test("the unique index still holds: a swap onto an id another member has fails and is reported as not moved", { skip }, async () => {
  const [m] = await db.insert(s.keyMembers).values({ clerkUserId: null, email: "dupe@example.com", memberNo: 102 }).returning();
  await assert.rejects(svc.swapMemberClerkId(m.id, null, "user_prod_jules"), /unique|duplicate/i);
  const out = await relink.relinkByVerifiedEmail(
    { userId: "user_prod_jules", email: "dupe@example.com", emailVerified: true },
    { findByEmail: svc.findMembersByEmailForRelink, clerkUserExists, swap: svc.swapMemberClerkId },
  );
  assert.deepEqual(out, { kind: "skipped", reason: "lost_race" });
  assert.equal(await clerkIdOf(m.id), null);
});
