/**
 * Clerk relink: when Clerk moves to a new instance (development → production)
 * every login gets a NEW Clerk user id, so key_members.clerk_user_id no longer
 * finds anyone. This ties a signed-in login back to its member row by email,
 * and only when it is safe:
 *
 *   - the login's PRIMARY email is verified by Clerk,
 *   - exactly one key_members row has that email (case-insensitive),
 *   - that row has no Clerk id, or its old Clerk id no longer exists in this
 *     Clerk instance (Clerk answers 404). Any other Clerk error = no relink.
 *
 * The swap itself is one guarded UPDATE (WHERE id = ? AND clerk_user_id IS NOT
 * DISTINCT FROM old), so two requests can never both move the row.
 *
 * Pure: the database and Clerk come in as deps, so every branch is unit tested.
 */

export interface RelinkUser {
  userId: string;
  email: string | null;
  emailVerified: boolean;
}

export interface RelinkDeps {
  /** Up to two key_members rows whose email matches (case-insensitive). Two = ambiguous. */
  findByEmail(email: string): Promise<Array<{ id: string; clerkUserId: string | null }>>;
  /** true = this Clerk id is a login in the current instance, false = Clerk says 404. Throws on anything else. */
  clerkUserExists(clerkUserId: string): Promise<boolean>;
  /** The guarded swap. true = this request moved the row. */
  swap(memberId: string, oldClerkUserId: string | null, newClerkUserId: string): Promise<boolean>;
  log?(line: string): void;
}

export type RelinkSkip = "no_email" | "unverified" | "no_match" | "ambiguous" | "old_login_active" | "clerk_error" | "lost_race";
export type RelinkOutcome = { kind: "relinked"; memberId: string; previousClerkUserId: string | null } | { kind: "skipped"; reason: RelinkSkip };

export async function relinkByVerifiedEmail(user: RelinkUser, deps: RelinkDeps): Promise<RelinkOutcome> {
  const skip = (reason: RelinkSkip): RelinkOutcome => ({ kind: "skipped", reason });
  const email = (user.email ?? "").trim().toLowerCase();
  if (!email) return skip("no_email");
  if (!user.emailVerified) return skip("unverified");

  const rows = await deps.findByEmail(email);
  if (rows.length === 0) return skip("no_match");
  if (rows.length > 1) {
    deps.log?.(`[key] relink skipped for clerk ${user.userId}: more than one member has this email`);
    return skip("ambiguous");
  }
  const row = rows[0];
  if (row.clerkUserId === user.userId) return skip("lost_race"); // already ours (another request got there first)

  if (row.clerkUserId) {
    let exists: boolean;
    try {
      exists = await deps.clerkUserExists(row.clerkUserId);
    } catch {
      deps.log?.(`[key] relink skipped for member ${row.id}: Clerk lookup of the old login failed`);
      return skip("clerk_error");
    }
    if (exists) {
      deps.log?.(`[key] relink skipped for member ${row.id}: the old login still exists in this Clerk instance`);
      return skip("old_login_active");
    }
  }

  const moved = await deps.swap(row.id, row.clerkUserId, user.userId).catch(() => false);
  if (!moved) return skip("lost_race");
  deps.log?.(`[key] relinked member ${row.id}: clerk ${row.clerkUserId ?? "(none)"} -> ${user.userId}`);
  return { kind: "relinked", memberId: row.id, previousClerkUserId: row.clerkUserId };
}

/** Clerk's "no such user": a 404 from the Backend API. Nothing else counts as gone. */
export function isClerkNotFound(err: unknown): boolean {
  return (err as { status?: unknown } | null)?.status === 404;
}

/** Wraps a Clerk getUser call: true = exists, false = 404, anything else is thrown on. */
export async function clerkUserExistsVia(getUser: (id: string) => Promise<unknown>, clerkUserId: string): Promise<boolean> {
  try {
    await getUser(clerkUserId);
    return true;
  } catch (e) {
    if (isClerkNotFound(e)) return false;
    throw e;
  }
}

/**
 * The current member for a login: by Clerk id, else the relink above, then by
 * Clerk id again. session.ts wires this to the real database and Clerk.
 */
export async function memberForLogin<M>(user: RelinkUser, deps: RelinkDeps & { byClerkId(clerkUserId: string): Promise<M | null> }): Promise<M | null> {
  const member = await deps.byClerkId(user.userId);
  if (member) return member;
  const out = await relinkByVerifiedEmail(user, deps);
  return out.kind === "relinked" || out.reason === "lost_race" ? deps.byClerkId(user.userId) : null;
}
