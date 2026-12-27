import { NextResponse } from "next/server";
import { audiencePostSchema, checkAudienceAuth } from "@/lib/key/audience";
import { upsertAudienceChecks } from "@/lib/key/audience-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * THE KEY — audience check ratings from the daily Claude run (no Clerk session).
 *   POST /api/key/audience-checks
 *   Authorization: Bearer <KEY_AUDIENCE_TOKEN>
 *   { "checks": [{ "handle": "@jules", "platform": "tiktok", "rating": "green|yellow|red|unknown",
 *                  "reason": "6 of 10 commenters UGC", "details": { ... }, "source": "applicant" }] }   (1–50)
 *   → { ok: true, received, saved, inserted, updated }
 * One row per platform + handle (lowercase, no @); posting the same handle again replaces it.
 * 503 when KEY_AUDIENCE_TOKEN is not set, 401 for a wrong token, 400 for a bad body.
 */
export async function POST(req: Request) {
  const auth = checkAudienceAuth(req.headers.get("authorization"));
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Body must be JSON" }, { status: 400 });
  }
  const parsed = audiencePostSchema.safeParse(body);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 10).map((i) => `${i.path.join(".") || "body"}: ${i.message}`);
    return NextResponse.json({ ok: false, error: "Invalid body", issues }, { status: 400 });
  }
  const out = await upsertAudienceChecks(parsed.data.checks);
  return NextResponse.json({ ok: true, received: parsed.data.checks.length, ...out });
}
