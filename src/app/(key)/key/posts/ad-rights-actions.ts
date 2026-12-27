"use server";

import { revalidatePath } from "next/cache";
import { requireKeyMember } from "@/lib/key/session";
import { acceptAdRights, declineAdRights } from "@/lib/key/ad-rights-service";

export type AdRightsState = { ok: boolean; message: string };

/** Creator: accept (or send a new file), or say no. The member comes from the session, never from the form. */
export async function answerAdRightsAction(_prev: AdRightsState | null, fd: FormData): Promise<AdRightsState> {
  const { member } = await requireKeyMember();
  const str = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  const id = str("offerId");
  const res = str("answer") === "no" ? await declineAdRights(member.id, id) : await acceptAdRights(member.id, id, fd.get("agree") === "yes", str("file"));
  if (res.ok) {
    revalidatePath("/key/posts");
    revalidatePath("/key");
  }
  return res;
}
