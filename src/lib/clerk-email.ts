/**
 * A Clerk user's primary email, lower-cased, and whether Clerk has verified it.
 * Pure (no Clerk import) so the middleware, the team gate and The Key share it.
 */
export interface ClerkEmailUser {
  primaryEmailAddress?: { emailAddress: string; verification?: { status?: string | null } | null } | null;
}

export function primaryEmailOf(user: ClerkEmailUser | null | undefined): { email: string | null; verified: boolean } {
  const p = user?.primaryEmailAddress;
  const email = p?.emailAddress?.trim().toLowerCase() || null;
  return { email, verified: Boolean(email && p?.verification?.status === "verified") };
}

/** Team access: by verified primary email only (never by Clerk user id), so a new Clerk instance keeps working. */
export function isTeamEmail(user: ClerkEmailUser | null | undefined, teamEmails: readonly string[]): boolean {
  const { email, verified } = primaryEmailOf(user);
  if (!email || !verified) return false;
  return teamEmails.some((e) => e.trim().toLowerCase() === email);
}
