"use server";

import { redirect, RedirectType } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireKeyMember } from "@/lib/key/session";
import { postsHref, postsView } from "@/lib/key/posts";
import { endPostLink, resumePostLink } from "@/lib/key/posts-service";

const text = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim().slice(0, 200) : "";
};

/** The list view the form was sent from (tab, sort, rows loaded). postsView() checks each value, so nothing else rides along. */
const viewOf = (fd: FormData) => postsView({ tab: text(fd, "tab"), sort: text(fd, "sort"), n: text(fd, "n") });

/** Land back on the list without stacking a Back-button stop per tap. */
const back = (href: string): never => redirect(href, RedirectType.replace);

/**
 * "End link" on one of the member's own posts. The member comes from the
 * session, never from the form; the service checks the post is hers.
 */
export async function endPostLinkAction(fd: FormData) {
  const { member } = await requireKeyMember();
  const res = await endPostLink(member.id, text(fd, "postId"));
  revalidatePath("/key/posts");
  revalidatePath("/key/submit");
  back(postsHref(viewOf(fd), res.ok ? { ended: String(res.postNumber) } : { err: res.reason }));
}

/** "Turn back on": undo the member's own End link. */
export async function resumePostLinkAction(fd: FormData) {
  const { member } = await requireKeyMember();
  const res = await resumePostLink(member.id, text(fd, "postId"));
  revalidatePath("/key/posts");
  revalidatePath("/key/submit");
  back(postsHref(viewOf(fd), res.ok ? { on: String(res.postNumber) } : { err: res.reason }));
}
