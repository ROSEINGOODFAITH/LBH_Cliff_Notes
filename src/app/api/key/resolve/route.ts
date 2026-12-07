import { NextResponse } from "next/server";
import { resolveSlug } from "@/lib/key/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * THE KEY — public lookup for the storefront (Hydrogen).
 *   GET /api/key/resolve?slug=jules      → { ok, slug, code: "JULES", active }
 *   GET /api/key/resolve?slug=jules/3    → { ok, slug, code: "JULES3", active }
 * The storefront uses it to apply the right code for laurelbathhouse.com/[word]
 * and /[word]/[n] — it follows rotations and reports an expired per-post code
 * as inactive. Returns nothing private: a slug's code is public by design.
 */
export async function GET(req: Request) {
  const slug = (new URL(req.url).searchParams.get("slug") ?? "").trim().toLowerCase().replace(/^\/+|\/+$/g, "");
  if (!/^[a-z]{3,20}(\/\d{1,4})?$/.test(slug)) return NextResponse.json({ ok: false, error: "Bad slug" }, { status: 400 });
  const hit = await resolveSlug(slug);
  if (!hit) return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true, ...hit }, { headers: { "cache-control": "public, max-age=60" } });
}
