"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeamMember } from "@/lib/auth";
import { reviewInviteBonus } from "@/lib/key/invite-bonus-service";

/** Back Room: approve or decline one invite bonus. Approving queues store credit for the inviter; nothing is issued here. */
export async function reviewInviteBonusAction(fd: FormData) {
  const by = (await requireTeamMember()).email ?? "team";
  const str = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  // Not called "id": an input named "id" shadows the form's own `id`, and React then drops the pressed button's value.
  const id = str("bonusId");
  const res = id ? await reviewInviteBonus(id, str("decision") === "approve", by, str("reason")) : { message: "Missing bonus." };
  revalidatePath("/key-admin/posts");
  revalidatePath("/key-admin/payouts");
  redirect(`/key-admin/posts?msg=${encodeURIComponent(res.message)}#invite-bonuses`);
}
