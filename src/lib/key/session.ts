import { clerkClient, currentUser } from "@clerk/nextjs/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { primaryEmailOf } from "@/lib/clerk-email";
import { resolveAppOrigin } from "./approval";
import { fixedAppUrl } from "./canonical-host";
import { clerkUserExistsVia, memberForLogin } from "./relink";
import { findMembersByEmailForRelink, getMemberByClerkId, swapMemberClerkId, type KeyMember } from "./service";

/** Cookie set by the invite landing page so onboarding knows which Key to claim. */
export const INVITE_COOKIE = "lbh_key_invite";

export interface KeyUser {
  userId: string;
  email: string | null;
  /** Clerk has verified the primary email (the relink below needs this). */
  emailVerified: boolean;
  name: string | null;
}

export async function getKeyUser(): Promise<KeyUser | null> {
  const u = await currentUser();
  if (!u) return null;
  const { email, verified } = primaryEmailOf(u);
  const name = [u.firstName, u.lastName].filter(Boolean).join(" ") || null;
  return { userId: u.id, email, emailVerified: verified, name };
}

/**
 * The signed-in login's member row. By Clerk id first; if there is none (a new
 * Clerk instance gives everyone a new id), a safe relink by verified email —
 * see src/lib/key/relink.ts for the exact rules. Use this, not
 * getMemberByClerkId, wherever the current member is resolved.
 */
export async function getMemberForUser(user: KeyUser): Promise<KeyMember | null> {
  return memberForLogin(user, {
    byClerkId: getMemberByClerkId,
    findByEmail: findMembersByEmailForRelink,
    clerkUserExists: async (id) => clerkUserExistsVia(async (x) => (await clerkClient()).users.getUser(x), id),
    swap: swapMemberClerkId,
    log: (line) => console.info(line),
  });
}

/**
 * Creator pages: signed in + a finished member record, else route to onboarding.
 * `allowOnboarding` lets a member who is still in onboarding through (the brief,
 * linked from onboarding's last step); without a member record it still routes to onboarding.
 */
export async function requireKeyMember(opts?: { allowOnboarding?: boolean }): Promise<{ user: KeyUser; member: KeyMember }> {
  const user = await getKeyUser();
  if (!user) redirect("/key/sign-in");
  const member = await getMemberForUser(user);
  if (!member || (member.status === "onboarding" && !opts?.allowOnboarding)) redirect("/key/onboarding");
  if (member.status === "removed") redirect("/key/apply");
  return { user, member };
}

/**
 * Public origin of this app (for invite links, including the emailed one):
 * KEY_APP_URL when it is a usable address, else the host this request came in
 * on, else Vercel's production address. The rule itself is resolveAppOrigin
 * (src/lib/key/approval.ts), which is unit tested.
 */
export async function appOrigin(): Promise<string> {
  let h: Awaited<ReturnType<typeof headers>> | null = null;
  try {
    h = await headers();
  } catch {
    h = null; // no request in scope (a background job)
  }
  return resolveAppOrigin({
    fixed: fixedAppUrl(),
    forwardedHost: h?.get("x-forwarded-host"),
    host: h?.get("host"),
    forwardedProto: h?.get("x-forwarded-proto"),
    vercelEnv: process.env.VERCEL_ENV,
    vercelProductionUrl: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  });
}

export function firstName(member: KeyMember): string {
  const n = (member.name ?? "").trim().split(/\s+/)[0];
  if (n) return n;
  const h = (member.tiktokHandle ?? member.igHandle ?? member.vanity ?? "").split(/[^a-zA-Z]+/).filter(Boolean)[0] ?? "";
  return h ? h[0].toUpperCase() + h.slice(1) : "Hey";
}
