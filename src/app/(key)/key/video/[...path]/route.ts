/**
 * Stored in-store videos (key-instore/<member id>/…) live in the PRIVATE Vercel Blob store.
 * This is the only way to watch one: the team only (Back Room → Posts). A sibling of
 * /key/img; listed in the middleware matcher the same way, so Clerk runs here.
 */
import { getTeamUser } from "@/lib/auth";
import { isInstoreVideoPath } from "@/lib/key/instore-upload";

export const dynamic = "force-dynamic";

const notFound = () => new Response("Not found", { status: 404 });

export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const pathname = (path ?? []).map((p) => decodeURIComponent(p)).join("/");
  if (!isInstoreVideoPath(pathname)) return notFound();
  const team = await getTeamUser().catch(() => null);
  if (!team?.allowed) return notFound(); // never say whether the file exists
  try {
    const { get } = await import("@vercel/blob");
    const res = await get(pathname, { access: "private" });
    if (!res || res.statusCode !== 200) return notFound();
    const type = res.blob.contentType ?? "application/octet-stream";
    const download = new URL(req.url).searchParams.has("download");
    return new Response(res.stream, {
      headers: {
        "content-type": type.startsWith("video/") ? type : "application/octet-stream",
        "content-disposition": download || !type.startsWith("video/") ? `attachment; filename="${pathname.split("/").pop()}"` : "inline",
        "cache-control": "private, max-age=3600",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    console.error(`[key.storage] video read failed: ${e instanceof Error ? e.message : e}`);
    return notFound();
  }
}
