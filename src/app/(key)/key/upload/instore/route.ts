/**
 * In-store video uploads (endcap week): hands the phone a short-lived token to upload ONE video
 * straight to the PRIVATE Vercel Blob store. Signed-in members only, only a path under
 * key-instore/<their member id>/, only video/*, only up to the size limit (instore-upload.ts).
 * The file never passes through this server. No upload-finished callback: the submit action
 * checks the file itself when the creator sends it in.
 */
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { uploadTokenRules } from "@/lib/key/instore-upload";
import { getKeyUser, getMemberForUser } from "@/lib/key/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  // Only token requests are served here (no upload-finished callback is ever set up).
  if (body?.type !== "blob.generate-client-token") return NextResponse.json({ error: "Bad request." }, { status: 400 });
  try {
    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const user = await getKeyUser();
        const member = user ? await getMemberForUser(user) : null;
        const ok = member && member.status !== "removed" && member.status !== "onboarding";
        const verdict = uploadTokenRules(pathname, ok ? member.id : null);
        if (!verdict.ok) throw new Error(verdict.message);
        return verdict.rules;
      },
    });
    return NextResponse.json(json);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    // Only our own plain refusals are shown; anything else (no blob store set up, network) gets one line.
    const plain = msg === "Sign in first." || msg === "That upload isn't allowed." ? msg : "Upload isn't working right now. Paste your post link instead.";
    console.error(`[key.instore-upload] ${msg.slice(0, 200)}`);
    return NextResponse.json({ error: plain }, { status: 400 });
  }
}
