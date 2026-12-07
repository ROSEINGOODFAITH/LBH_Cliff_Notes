"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeamMember } from "@/lib/auth";
import { reviewInStoreVideo } from "@/lib/key/instore-service";

/** Back Room: approve or decline one in-store video. Approving adds the bonus to the creator's earnings; nothing is paid here. */
export async function reviewInStoreVideoAction(fd: FormData) {
  const by = (await requireTeamMember()).email ?? "team";
  const str = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  // The hidden field is NOT called "id" on purpose: an input named "id" shadows the form's own
  // `id` property, and React then drops the pressed button's name/value (Approve vs Decline)
  // from the submitted data.
  const id = str("videoId");
  const res = id ? await reviewInStoreVideo(id, str("decision") === "approve", by, str("reason")) : { message: "Missing video." };
  revalidatePath("/key-admin/posts");
  revalidatePath("/key-admin/payouts");
  redirect(`/key-admin/posts?msg=${encodeURIComponent(res.message)}`);
}
