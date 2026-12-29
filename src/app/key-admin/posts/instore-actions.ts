"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireTeamMember } from "@/lib/auth";
import { reviewInStoreVideoAndEmail } from "@/lib/key/instore-approved-email-service";

/**
 * Back Room: approve or decline one in-store video. Approving adds the bonus to the creator's earnings; nothing is paid here.
 * The first approval of a video also emails the creator ("your video is approved", with their payout options),
 * after this response (never in the way of the click, and a mail problem never fails the approval).
 */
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
  const res = id ? await reviewInStoreVideoAndEmail(id, str("decision") === "approve", by, str("reason"), { defer: (task) => after(task) }) : { message: "Missing video." };
  revalidatePath("/key-admin/posts");
  revalidatePath("/key-admin/payouts");
  redirect(`/key-admin/posts?msg=${encodeURIComponent(res.message)}`);
}
