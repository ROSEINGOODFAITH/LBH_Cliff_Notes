/**
 * Audience check against a real (in-memory) Postgres: migration 0023, upsert by platform + handle,
 * and the unrated list (Waitlist rule, TikTok handle, no check or older than 30 days, no personal data).
 *
 * Uses PGlite when it is installed; without it these tests are skipped, never failed.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

type Schema = typeof import("../src/db/schema");
type Svc = typeof import("../src/lib/key/audience-service");

let pglite: { PGlite: new () => { exec(sql: string): Promise<unknown>; close(): Promise<void> } } | null = null;
try {
  pglite = require("@electric-sql/pglite");
} catch {
  pglite = null;
}
const skip = pglite ? false : "PGlite is not installed (npm install --no-save @electric-sql/pglite)";

const DAY = 86_400_000;
let db: any;
let s: Schema;
let svc: Svc;
let pg: { exec(sql: string): Promise<unknown> };

before(async () => {
  if (!pglite) return;
  const { drizzle } = require("drizzle-orm/pglite");
  s = require("../src/db/schema");
  pg = new pglite.PGlite();
  db = drizzle(pg, { schema: s });
  const dir = path.join(__dirname, "..", "drizzle");
  for (const f of fs.readdirSync(dir).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort()) {
    for (const stmt of fs.readFileSync(path.join(dir, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt);
  }
  // 0023 is safe to run twice.
  for (const stmt of fs.readFileSync(path.join(dir, "0023_key_audience_checks.sql"), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt);
  const dbModule = require.resolve("../src/db/index.ts");
  require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: { db, schema: s, ...s }, children: [], paths: [] } as unknown as NodeJS.Module;
  svc = require("../src/lib/key/audience-service");
});

test("upsert: one row per platform + handle; posting again replaces it; the counts say which", { skip }, async () => {
  const now = new Date("2026-12-26T18:00:00Z");
  const first = await svc.upsertAudienceChecks(
    [
      { handle: "jules", platform: "tiktok", rating: "yellow", reason: "4 of 10 commenters UGC", source: "applicant" },
      { handle: "mara", platform: "tiktok", rating: "green", reason: "1 of 10 commenters UGC", details: { videosChecked: 5 } },
    ],
    now,
  );
  assert.deepEqual(first, { saved: 2, inserted: 2, updated: 0 });
  const later = new Date(now.getTime() + DAY);
  const second = await svc.upsertAudienceChecks([{ handle: "jules", platform: "tiktok", rating: "red", reason: "8 of 10 commenters UGC", details: { notes: "pod" } }], later);
  assert.deepEqual(second, { saved: 1, inserted: 0, updated: 1 });
  const map = await svc.audienceChecksFor(["@JULES", "Mara", "nobody", null]);
  assert.equal(map.size, 2);
  const j = map.get("jules")!;
  assert.equal(j.rating, "red");
  assert.deepEqual(j.details, { notes: "pod" });
  assert.equal(j.source, "applicant", "a post without a source keeps the one already there");
  assert.equal(j.checkedAt.getTime(), later.getTime());
  await assert.rejects(pg.exec(`insert into key_audience_checks (handle, rating, reason) values ('x', 'blue', 'r')`), "the rating check constraint holds");
});

test("unrated: waiting applicants with a TikTok handle and no check (or a stale one), id + handle + date only", { skip }, async () => {
  const now = new Date();
  await db.insert(s.keyWaitlist).values([
    { email: "a@example.com", name: "A", tiktokHandle: "@NewOne", status: "new" },
    { email: "b@example.com", tiktokHandle: "Jules", status: "new" }, // rated above (fresh)
    { email: "c@example.com", tiktokHandle: "stale", status: "new" },
    { email: "d@example.com", tiktokHandle: "invited", status: "invited" }, // pending sign-up: not on the Waitlist
    { email: "e@example.com", tiktokHandle: "spammy", status: "spam" },
    { email: "f@example.com", igHandle: "igonly", status: "new" },
  ]);
  await svc.upsertAudienceChecks([{ handle: "jules", platform: "tiktok", rating: "red", reason: "8 of 10" }], now);
  await svc.upsertAudienceChecks([{ handle: "stale", platform: "tiktok", rating: "green", reason: "fine", checkedAt: new Date(now.getTime() - 31 * DAY) }], now);
  const out = await svc.listUnratedApplicants(now);
  assert.deepEqual(out.map((r) => r.tiktokHandle).sort(), ["newone", "stale"]);
  for (const r of out) assert.deepEqual(Object.keys(r).sort(), ["appliedAt", "tiktokHandle", "waitlistId"]);
});
