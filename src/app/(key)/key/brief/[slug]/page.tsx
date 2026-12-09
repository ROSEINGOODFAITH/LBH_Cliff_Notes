import { notFound } from "next/navigation";
import { BriefView } from "@/components/key/brief-view";
import { loadBrief } from "@/lib/key/briefs-service";
import { requireKeyMember } from "@/lib/key/session";
import { loungeUnread } from "@/lib/key/lounge-service";

export const dynamic = "force-dynamic";

/** One creator brief by its slug (see BRIEFS in src/lib/key/briefs.ts). Members only; trial and paused members can read it too, and so can a member still in onboarding (it is linked from the last step). */
export default async function BriefPage({ params }: { params: Promise<{ slug: string }> }) {
  const { member } = await requireKeyMember({ allowOnboarding: true });
  const { slug } = await params;
  const [brief, lounge] = await Promise.all([loadBrief(slug), loungeUnread(member)]);
  if (!brief) notFound();
  return <BriefView brief={brief} loungeNew={lounge.count} onboarding={member.status === "onboarding"} />;
}
