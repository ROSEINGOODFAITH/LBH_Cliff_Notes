import { currentUser } from "@clerk/nextjs/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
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

/** Public origin of this app (for invite links): KEY_APP_URL, else the request host. */
export async function appOrigin(): Promise<string> {
  const fixed = process.env.KEY_APP_URL?.trim().replace(/\/+$/, "");
  if (fixed) return fixed;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export function firstName(member: KeyMember): string {
  const n = (member.name ?? "").trim().split(/\s+/)[0];
  if (n) return n;
  const h = (member.tiktokHandle ?? member.igHandle ?? member.vanity ?? "").split(/[^a-zA-Z]+/).filter(Boolean)[0] ?? "";
  return h ? h[0].toUpperCase() + h.slice(1) : "Hey";
}
