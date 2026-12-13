/**
 * Stored images (apply proofs, Ulta receipt photos, Lounge photos) live in a PRIVATE Vercel Blob
 * store. This is the only way to see one: signed in, and allowed for that kind of image
 * (imageAccess: Lounge photos = any member or the team; proofs and receipts = the team only).
 */
import { getTeamUser } from "@/lib/auth";
import { imageAccess } from "@/lib/key/adapters/storage";
import { getKeyUser, getMemberForUser } from "@/lib/key/session";

export const dynamic = "force-dynamic";

const notFound = () => new Response("Not found", { status: 404 });

export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const pathname = (path ?? []).map((p) => decodeURIComponent(p)).join("/");
  const need = imageAccess(pathname);
  if (!need) return notFound();

  const team = await getTeamUser().catch(() => null);
  let allowed = Boolean(team?.allowed);
  if (!allowed && need === "member") {
    const user = await getKeyUser().catch(() => null);
    allowed = Boolean(user && (await getMemberForUser(user).catch(() => null)));
  }
  if (!allowed) return notFound(); // never say whether the file exists

  try {
    const { get } = await import("@vercel/blob");
    const res = await get(pathname, { access: "private" });
    if (!res || res.statusCode !== 200) return notFound();
    const type = res.blob.contentType ?? "application/octet-stream";
    return new Response(res.stream, {
      headers: {
        "content-type": type.startsWith("image/") ? type : "application/octet-stream",
        ...(type.startsWith("image/") ? {} : { "content-disposition": "attachment" }),
        "cache-control": "private, max-age=3600",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    console.error(`[key.storage] image read failed: ${e instanceof Error ? e.message : e}`);
    return notFound();
  }
}
