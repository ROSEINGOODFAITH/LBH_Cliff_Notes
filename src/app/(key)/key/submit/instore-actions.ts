"use server";

import { revalidatePath } from "next/cache";
import { requireKeyMember } from "@/lib/key/session";
import { requestInStoreVideo } from "@/lib/key/instore-service";

export type InStoreFormState = { ok: boolean; message: string };

/** Creator: mark a post "Filmed inside Ulta" and send it in for the in-store video bonus. */
export async function requestInStoreVideoAction(_prev: InStoreFormState | null, fd: FormData): Promise<InStoreFormState> {
  const { member } = await requireKeyMember();
  const str = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" && v.trim() ? v.trim().slice(0, 100) : null;
  };
  const res = await requestInStoreVideo(member, str("postId"), str("storeNum"));
  revalidatePath("/key/submit");
  return { ok: res.ok, message: res.message };
}
