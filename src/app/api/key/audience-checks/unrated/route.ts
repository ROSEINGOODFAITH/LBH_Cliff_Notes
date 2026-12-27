import { NextResponse } from "next/server";
import { checkAudienceAuth } from "@/lib/key/audience";
import { listUnratedApplicants } from "@/lib/key/audience-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * THE KEY — who the daily audience check should screen next (no Clerk session).
 *   GET /api/key/audience-checks/unrated
 *   Authorization: Bearer <KEY_AUDIENCE_TOKEN>
 *   → { ok: true, applicants: [{ waitlistId, tiktokHandle, appliedAt }] }
 * Waitlist applicants still waiting for a decision (same rule as the page) with a TikTok handle and no
 * check, or one older than 30 days. Never an email, a name or anything else about them.
 */
export async function GET(req: Request) {
  const auth = checkAudienceAuth(req.headers.get("authorization"));
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  const applicants = await listUnratedApplicants();
  return NextResponse.json({ ok: true, applicants }, { headers: { "cache-control": "no-store" } });
}
