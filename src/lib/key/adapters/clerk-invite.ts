/**
 * Clerk invitation adapter: makes the emailed "Open your Key" link count as
 * proof of the email address, so an approved creator is not sent a second
 * "verification code" email when they make their login.
 *
 * How: at approval we ask Clerk for an invitation for the SAME email the
 * application used, with Clerk's own email turned off (notify: false) and a
 * redirect back to this app's sign-up page. Clerk returns an accept URL.
 * The Key link (/key/i/<token>) sends an approved person through that URL;
 * Clerk brings them back to /key/sign-up with its ticket, and <SignUp />
 * takes the ticket instead of asking for a code.
 *
 * What this does NOT do: it never signs anyone in. Clerk still makes the
 * login, and the one-time Key invite is still needed to get into the app.
 *
 * REAL → Clerk Backend API through clerkClient() (needs CLERK_SECRET_KEY).
 * MOCK → no invitation; the link falls back to the normal sign-up (with a code).
 * Like the approval email, this is NOT held back by KEY_MOCK. Its own switch
 * is KEY_CLERK_INVITE=off (the repo-wide MOCK=1 also stops it).
 *
 * The request and the failure wording are pure and unit tested. Clerk itself
 * is never called in tests. The accept URL is a secret: it is never logged.
 */
import { KEY_CONFIG } from "../config";
import { envSet } from "./mode";

export type ClerkInviteResult = { ok: true; id: string; url: string } | { ok: false; reason: "off" | "has_login" | "error"; message: string };

export interface ClerkInviteAdapter {
  readonly live: boolean;
  /** Make an invitation for this email. Never throws. */
  create(args: { email: string; origin: string }): Promise<ClerkInviteResult>;
  /** Cancel an invitation made earlier (Resend, or the email never went out). Never throws. */
  revoke(invitationId: string): Promise<boolean>;
}

/* ------------------------------------------------------------- the gate */

export function clerkInviteOffReason(): string | null {
  if (process.env.NODE_ENV === "test") return "Off while tests run.";
  if ((process.env.KEY_CLERK_INVITE ?? "").trim().toLowerCase() === "off") return "The no-code sign-up link is switched off (KEY_CLERK_INVITE=off).";
  if (process.env.MOCK === "1") return "This site is in demo mode (MOCK=1).";
  if (!envSet("CLERK_SECRET_KEY")) return "Clerk isn't set up on this site.";
  return null;
}

/** KEY_MOCK alone does NOT turn this off. */
export function clerkInviteLive(): boolean {
  return clerkInviteOffReason() === null;
}

/* ------------------------------------------------------ pure: the request */

export const CLERK_SIGN_UP_PATH = "/key/sign-up";

/**
 * What we ask Clerk for.
 *  - notify: false        → Clerk sends nothing; our own email carries the link.
 *  - redirectUrl          → back to this app's creator sign-up, where <SignUp /> reads the ticket.
 *  - expiresInDays        → the same life as the Key link.
 *  - ignoreExisting: true → an older pending invitation for this address is not an error
 *                           (ours is revoked on Resend; a hand-made one in the Clerk dashboard is left alone).
 */
export function clerkInvitationRequest(args: { email: string; origin: string; expiresInDays?: number }) {
  return {
    emailAddress: args.email.trim().toLowerCase(),
    redirectUrl: `${args.origin.replace(/\/+$/, "")}${CLERK_SIGN_UP_PATH}`,
    notify: false,
    ignoreExisting: true,
    expiresInDays: args.expiresInDays ?? KEY_CONFIG.invites.expiryDays,
  };
}

/** Only an https Clerk accept URL (or a local one in development) is ever followed. */
export function safeClerkInvitationUrl(url: string | null | undefined): string | null {
  try {
    const u = new URL((url ?? "").trim());
    const local = /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
    return u.protocol === "https:" || (local && u.protocol === "http:") ? u.toString() : null;
  } catch {
    return null;
  }
}

/** One plain sentence for the admin. Never includes the address, the URL or Clerk's raw reply. */
export function clerkInviteFailureReason(err: unknown): string {
  const e = (err ?? {}) as { name?: string; status?: number; message?: string; errors?: Array<{ code?: string; message?: string; longMessage?: string }> };
  const detail = `${e.message ?? ""} ${(e.errors ?? []).map((x) => `${x.code ?? ""} ${x.message ?? ""} ${x.longMessage ?? ""}`).join(" ")}`;
  if (e.name === "KeyClerkTimeout") return "Clerk didn't answer in time.";
  if (/form_identifier_exists|already (exists|taken|been taken)|is taken/i.test(detail)) return "This email already has a login.";
  if (/not_allowed|restricted|allowlist|blocklist/i.test(detail)) return "Clerk's sign-up settings don't allow this email.";
  if (e.status === 401 || e.status === 403) return "Clerk refused the request (check the Clerk key).";
  if (e.status === 422 || e.status === 400) return "Clerk didn't accept the invitation request.";
  if (e.status === 429) return "Clerk is busy right now.";
  if (typeof e.status === "number" && e.status >= 500) return "Clerk had a problem on its side.";
  return "We couldn't reach Clerk.";
}

/* ---------------------------------------- orchestration over a tiny client */

/** The three Clerk calls this adapter needs, so the branching is tested without Clerk. */
export interface ClerkInviteClient {
  hasUserWithEmail(email: string): Promise<boolean>;
  createInvitation(req: ReturnType<typeof clerkInvitationRequest>): Promise<{ id: string; url?: string | null }>;
  revokeInvitation(id: string): Promise<void>;
}

const CLERK_TIMEOUT_MS = 10_000;
function timed<T>(p: Promise<T>): Promise<T> {
  const timeout = new Promise<never>((_, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error("timeout"), { name: "KeyClerkTimeout" })), CLERK_TIMEOUT_MS);
    (t as { unref?: () => void }).unref?.();
  });
  return Promise.race([p, timeout]);
}

export function clerkInviteAdapterFor(client: ClerkInviteClient): ClerkInviteAdapter {
  return {
    live: true,
    async create({ email, origin }) {
      try {
        // Someone who already has a login can't be invited to make one: they sign in instead.
        if (await timed(client.hasUserWithEmail(email))) return { ok: false, reason: "has_login", message: "This email already has a login." };
        const inv = await timed(client.createInvitation(clerkInvitationRequest({ email, origin })));
        const url = safeClerkInvitationUrl(inv?.url);
        if (!inv?.id || !url) {
          if (inv?.id) await client.revokeInvitation(inv.id).catch(() => {});
          return { ok: false, reason: "error", message: "Clerk didn't return an invitation link." };
        }
        return { ok: true, id: inv.id, url };
      } catch (e) {
        const message = clerkInviteFailureReason(e);
        return { ok: false, reason: message === "This email already has a login." ? "has_login" : "error", message };
      }
    },
    async revoke(invitationId) {
      try {
        await timed(client.revokeInvitation(invitationId));
        return true;
      } catch {
        return false; // already used, already revoked or expired: nothing left to cancel
      }
    },
  };
}

/* -------------------------------------------------------------- adapters */

export const mockClerkInvite: ClerkInviteAdapter = {
  live: false,
  async create() {
    return { ok: false, reason: "off", message: clerkInviteOffReason() ?? "Off." };
  },
  async revoke() {
    return false;
  },
};

/** The real Clerk Backend API (the installed @clerk/backend: invitations.createInvitation / revokeInvitation, users.getUserList). */
const realClerkClient: ClerkInviteClient = {
  async hasUserWithEmail(email) {
    const { clerkClient } = await import("@clerk/nextjs/server");
    const list = await (await clerkClient()).users.getUserList({ emailAddress: [email.trim().toLowerCase()], limit: 1 });
    return (list.totalCount ?? list.data.length) > 0;
  },
  async createInvitation(req) {
    const { clerkClient } = await import("@clerk/nextjs/server");
    const inv = await (await clerkClient()).invitations.createInvitation(req);
    return { id: inv.id, url: inv.url };
  },
  async revokeInvitation(id) {
    const { clerkClient } = await import("@clerk/nextjs/server");
    await (await clerkClient()).invitations.revokeInvitation(id);
  },
};

export const realClerkInvite: ClerkInviteAdapter = clerkInviteAdapterFor(realClerkClient);

/**
 * Does this email already have a Clerk login? Used when an approved Key is
 * opened signed out: a login → sign-in, not sign-up (Clerk refuses the email
 * there). Same lookup as the invitation check above. Never throws: off (tests,
 * MOCK=1, no Clerk key), a slow Clerk or an error all answer false, which
 * keeps the old sign-up path. The client is swappable for tests.
 */
export async function clerkEmailHasLogin(email: string | null | undefined, client: Pick<ClerkInviteClient, "hasUserWithEmail"> = realClerkClient): Promise<boolean> {
  const e = (email ?? "").trim().toLowerCase();
  if (!e || !e.includes("@")) return false;
  if (client === realClerkClient && (process.env.NODE_ENV === "test" || process.env.MOCK === "1" || !envSet("CLERK_SECRET_KEY"))) return false;
  try {
    return (await timed(client.hasUserWithEmail(e))) === true;
  } catch {
    return false;
  }
}

export function clerkInvite(): ClerkInviteAdapter {
  return clerkInviteLive() ? realClerkInvite : mockClerkInvite;
}
