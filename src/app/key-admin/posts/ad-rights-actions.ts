"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeamMember } from "@/lib/auth";
import { askForNewFile, confirmAdRights, offerAdRights, withdrawAdRights } from "@/lib/key/ad-rights-service";

/** Back Room: offer, take back, ask for a new file, or confirm. Confirming adds the price to earnings; nothing is paid here. */
export async function adRightsAction(fd: FormData) {
  const by = (await requireTeamMember()).email ?? "team";
  const str = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  // Not called "id": see instore-actions.ts.
  const id = str("offerId");
  const step = str("step");
  const res =
    step === "offer" ? await offerAdRights(str("postId"), str("price"), by)
    : step === "confirm" ? await confirmAdRights(id, by)
    : step === "newfile" ? await askForNewFile(id, str("note"))
    : step === "withdraw" ? await withdrawAdRights(id)
    : { message: "Nothing changed." };
  revalidatePath("/key-admin/posts");
  revalidatePath("/key-admin/payouts");
  redirect(`/key-admin/posts?msg=${encodeURIComponent(res.message)}`);
}
