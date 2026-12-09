import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { brandConfig } from "@/lib/brand";
import { isTeamEmail, primaryEmailOf } from "@/lib/clerk-email";

/**
 * Single-team auth. Clerk handles identity; the team allowlist in brand.config
 * decides who actually gets in. (Also set Clerk Dashboard → Restrictions →
 * Allowlist for defense-in-depth so strangers can't even create an account.)
 * Access is decided by the VERIFIED primary email only, never the Clerk user
 * id, so moving to a new Clerk instance (new user ids) does not lock anyone out.
 */
export interface TeamUser {
  userId: string;
  email: string | null;
  allowed: boolean;
}

export async function getTeamUser(): Promise<TeamUser | null> {
  const user = await currentUser();
  if (!user) return null;
  const { email } = primaryEmailOf(user);
  return { userId: user.id, email, allowed: isTeamEmail(user, brandConfig.teamEmails) };
}

/** Use at the top of any protected page/server action. */
export async function requireTeamMember(): Promise<TeamUser> {
  const t = await getTeamUser();
  if (!t) redirect("/sign-in");
  if (!t.allowed) redirect("/not-authorized");
  return t;
}
