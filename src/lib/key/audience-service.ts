/** Audience check: the database side (see audience.ts for the rules). */
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { keyAudienceChecks } from "@/db/schema";
import { dedupeChecks, needsAudienceCheck, normalizeHandle, type AudienceCheckInput } from "./audience";
import { listWaitlist } from "./service";
import { isAwaitingDecision } from "./waitlist-queue";

export type AudienceCheck = typeof keyAudienceChecks.$inferSelect;

/** Insert or replace one row per platform + handle. Returns how many were new and how many replaced. */
export async function upsertAudienceChecks(input: AudienceCheckInput[], now: Date = new Date()): Promise<{ saved: number; inserted: number; updated: number }> {
  const checks = dedupeChecks(input);
  if (!checks.length) return { saved: 0, inserted: 0, updated: 0 };
  const values = checks.map((c) => ({
    platform: c.platform,
    handle: c.handle,
    rating: c.rating,
    reason: c.reason,
    details: c.details ?? null,
    source: c.source ?? null,
    checkedAt: c.checkedAt && c.checkedAt.getTime() <= now.getTime() ? c.checkedAt : now,
    updatedAt: now,
  }));
  const rows = await db
    .insert(keyAudienceChecks)
    .values(values)
    .onConflictDoUpdate({
      target: [keyAudienceChecks.platform, keyAudienceChecks.handle],
      set: {
        rating: sql`excluded.rating`,
        reason: sql`excluded.reason`,
        details: sql`excluded.details`,
        source: sql`coalesce(excluded.source, ${keyAudienceChecks.source})`,
        checkedAt: sql`excluded.checked_at`,
        updatedAt: sql`excluded.updated_at`,
      },
    })
    // xmax = 0 only on a freshly inserted row: tells new from replaced in one statement.
    .returning({ inserted: sql<boolean>`(xmax = 0)` });
  const inserted = rows.filter((r) => r.inserted === true || String(r.inserted) === "true").length;
  return { saved: rows.length, inserted, updated: rows.length - inserted };
}

/** Checks for these handles on one platform, keyed by normalized handle. */
export async function audienceChecksFor(handles: Array<string | null | undefined>, platform = "tiktok"): Promise<Map<string, AudienceCheck>> {
  const keys = [...new Set(handles.map(normalizeHandle).filter(Boolean))];
  if (!keys.length) return new Map();
  const rows = await db
    .select()
    .from(keyAudienceChecks)
    .where(and(eq(keyAudienceChecks.platform, platform), inArray(keyAudienceChecks.handle, keys)));
  return new Map(rows.map((r) => [r.handle, r]));
}

/**
 * Applicants the daily run should screen next: on the Waitlist (same rule as the page), with a TikTok
 * handle, and no check yet or one older than 30 days. Only the id, the handle and when they applied,
 * never an email or a name.
 */
export async function listUnratedApplicants(now: Date = new Date()): Promise<Array<{ waitlistId: string; tiktokHandle: string; appliedAt: string }>> {
  const rows = (await listWaitlist()).filter(isAwaitingDecision).filter((r) => normalizeHandle(r.tiktokHandle));
  const checks = await audienceChecksFor(rows.map((r) => r.tiktokHandle));
  return rows
    .filter((r) => needsAudienceCheck(checks.get(normalizeHandle(r.tiktokHandle))?.checkedAt, now))
    .map((r) => ({ waitlistId: r.id, tiktokHandle: normalizeHandle(r.tiktokHandle), appliedAt: r.createdAt.toISOString() }));
}
