import Link from "next/link";
import { getKeyUser, getMemberForUser } from "@/lib/key/session";

/**
 * "You're already a member." on top of /key/apply for a signed-in member.
 * It never blocks the page (the team opens it to test); anyone else sees nothing.
 */
export async function MemberBanner() {
  let member = false;
  try {
    const user = await getKeyUser();
    const m = user ? await getMemberForUser(user) : null;
    member = Boolean(m && m.status !== "removed");
  } catch {
    member = false; // never break the apply page over this
  }
  if (!member) return null;
  return (
    <p role="status" className="flex flex-wrap items-center justify-center rounded-[14px] px-4 py-3 text-[14px] leading-5" style={{ background: "#ece6dc", color: "#1a1714", margin: 0, gap: 6 }}>
      You&apos;re already a member.
      <Link href="/key" className="k-u" style={{ fontWeight: 600 }}>
        Open your Key &rarr;
      </Link>
    </p>
  );
}
