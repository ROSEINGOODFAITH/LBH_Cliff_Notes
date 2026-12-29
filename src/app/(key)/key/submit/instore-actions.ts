"use server";

import { revalidatePath } from "next/cache";
import { requireKeyMember } from "@/lib/key/session";
import { requestInStoreVideo } from "@/lib/key/instore-service";

export type InStoreFormState = { ok: boolean; message: string };

/** Creator: send an in-store video (post link and/or uploaded file) in for the bonus, with the ad terms during the week. */
export async function requestInStoreVideoAction(_prev: InStoreFormState | null, fd: FormData): Promise<InStoreFormState> {
  const { member } = await requireKeyMember();
  const str = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" && v.trim() ? v.trim().slice(0, 100) : null;
  };
  const video = fd.get("videoPath");
  const res = await requestInStoreVideo(member, {
    postId: str("postId"),
    storeNum: str("storeNum"),
    videoPath: typeof video === "string" && video.trim() ? video.trim().slice(0, 300) : null,
    // The ad terms box. Whether it is required is decided on the server (inStoreOffer), never by the form.
    acceptedTerms: fd.get("acceptTerms") === "yes",
  });
  revalidatePath("/key/submit");
  return { ok: res.ok, message: res.message };
}
