import { currentUser } from "@clerk/nextjs/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { resolveAppOrigin } from "./approval";
import { getMemberByClerkId, type KeyMember } from "./service";

/** Cookie set by the invite landing page so onboarding knows which Key to claim. */
export const INVITE_COOKIE = "lbh_key_invite";

export interface KeyUser {
  userId: string;
  email: string | null;
  name: string | null;
}

export async function getKeyUser(): Promise<KeyUser | null> {
  const u = await currentUser();
  if (!u) return null;
  const email = u.primaryEmailAddress?.emailAddress?.toLowerCase() ?? null;
  const name = [u.firstName, u.lastName].filter(Boolean).join(" ") || null;
  return { userId: u.id, email, name };
}

/** Creator pages: signed in + a finished member record, else route to onboarding. */
export async function requireKeyMember(): Promise<{ user: KeyUser; member: KeyMember }> {
  const user = await getKeyUser();
  if (!user) redirect("/key/sign-in");
  const member = await getMemberByClerkId(user.userId);
  if (!member || member.status === "onboarding") redirect("/key/onboarding");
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
    fixed: process.env.KEY_APP_URL,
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
