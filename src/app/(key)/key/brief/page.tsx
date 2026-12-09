import { notFound } from "next/navigation";
import { BriefView } from "@/components/key/brief-view";
import { FIRST_BRIEF } from "@/lib/key/briefs";
import { loadBrief } from "@/lib/key/briefs-service";
import { requireKeyMember } from "@/lib/key/session";
import { loungeUnread } from "@/lib/key/lounge-service";

export const dynamic = "force-dynamic";

/** "Your first brief". Members only; trial and paused members can read it too, and so can a member still in onboarding (it is linked from the last step). Every brief also lives at /key/brief/[slug]. */
export default async function FirstBriefPage() {
  const { member } = await requireKeyMember({ allowOnboarding: true });
  const [brief, lounge] = await Promise.all([loadBrief(FIRST_BRIEF.slug), loungeUnread(member)]);
  if (!brief) notFound();
  return <BriefView brief={brief} loungeNew={lounge.count} onboarding={member.status === "onboarding"} />;
}
