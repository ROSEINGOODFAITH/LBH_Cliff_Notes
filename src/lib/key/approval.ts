/**
 * Pure waitlist-approval logic (no database, no network — both are injected):
 *
 *   1. approveWaitlistEntry — "Approve" / "Resend" on the Waitlist: make the
 *      one-time link, tie it to the application, email it once.
 *   2. applicationPrefill / onboardingHandleFields — what the person typed when
 *      they applied carries into onboarding (and the sign-up email).
 *   3. resolveAppOrigin — the public address that goes into the emailed link.
 *
 * Rules the tests pin down (tests/key-approval.test.ts):
 *   - a failed email never loses the approval or the link;
 *   - a double tap makes one link and sends one email;
 *   - one link is emailed at most once;
 *   - nothing here logs the token or the message.
 */
import { buildApprovalEmail, type KeyEmailAdapter } from "./adapters/email";
import type { ClerkInviteAdapter } from "./adapters/clerk-invite";

/** Recorded as the email "error" when the admin unticked "Email them now" (Add a creator). */
export const SENT_BY_HAND = "You chose to send this one yourself.";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (v: string | null | undefined): v is string => typeof v === "string" && UUID_RE.test(v);

/* ------------------------------------------------------------ approving */

export type InviteEmailStatus = "sending" | "sent" | "failed";

export interface WaitlistEntry {
  id: string;
  email: string;
  tiktokHandle: string | null;
  igHandle: string | null;
  status: string;
  inviteId: string | null;
  /** Set for a pre-built account ("Add a creator"): the email opens differently and shows their own code and rates. */
  prebuilt?: { code: string | null; linkRate: number | null; ultaRate: number | null } | null;
}

export interface ApprovalInvite {
  id: string;
  token: string;
  status: string;
  expiresAt: Date;
  usedAt?: Date | null;
  inviterId?: string | null;
  waitlistId: string | null;
  emailStatus: string | null;
  emailError: string | null;
  emailedAt: Date | null;
  /** ticket = Clerk invitation behind the link (no code at sign-up) | plain = normal sign-up | null = older link. */
  linkKind?: string | null;
  linkNote?: string | null;
  clerkInvitationId?: string | null;
}

export type InviteLinkKind = "ticket" | "plain";

/** Every method is ONE guarded statement in the real store (Neon HTTP has no transactions). */
export interface ApprovalStore {
  getWaitlist(id: string): Promise<WaitlistEntry | null>;
  getInvite(id: string): Promise<ApprovalInvite | null>;
  /** New one-time house link that knows which application it came from. */
  createInvite(entry: WaitlistEntry): Promise<ApprovalInvite>;
  /** Point the application at `next` and mark it invited — only if it still points at `expected`. True for the one winner. */
  swapInvite(waitlistId: string, expected: string | null, next: string): Promise<boolean>;
  /** Retire a link that lost the swap. It was never shown and never emailed. */
  retireInvite(inviteId: string): Promise<void>;
  /** Resend: retire every other still-open link for this application, so one link works. Returns what was retired. */
  retireOlderInvites(waitlistId: string, keepInviteId: string): Promise<Array<{ id: string; clerkInvitationId: string | null }>>;
  /** Write down what the link does at sign-up (and the Clerk invitation behind it, if any). */
  setLink(inviteId: string, link: { kind: InviteLinkKind; note: string | null; clerkInvitationId: string | null; clerkInvitationUrl: string | null }): Promise<void>;
  /** Claim the one email this link may ever get. True only for the first caller. */
  claimEmail(inviteId: string): Promise<boolean>;
  recordEmail(inviteId: string, result: { status: "sent" | "failed"; error: string | null; at: Date }): Promise<void>;
}

export type ApprovalResult =
  | { ok: false; reason: "not_found" }
  | {
      ok: true;
      inviteId: string;
      /** False when this tap changed nothing: someone (or the first tap) already did it. */
      created: boolean;
      email: "sent" | "failed" | "unchanged";
      emailError: string | null;
    };

export interface ApprovalDeps {
  store: ApprovalStore;
  mailer: KeyEmailAdapter;
  /** Makes the emailed link count as proof of the email (no code at sign-up). Optional: without it the link is a normal sign-up link. */
  clerk?: ClerkInviteAdapter;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Approve (or resend to) one waitlist entry.
 *
 * `expectedInviteId` is the link the admin's page was showing for this row
 * (null for a brand-new application, undefined if the page didn't say). The
 * swap only goes through if the row still looks like that, so a double tap —
 * or two people approving at once — produces one link and one email.
 */
export async function approveWaitlistEntry(args: { waitlistId: string; expectedInviteId?: string | null; origin: string }, deps: ApprovalDeps): Promise<ApprovalResult> {
  const { store, mailer } = deps;
  const now = deps.now ?? (() => new Date());
  if (!isUuid(args.waitlistId)) return { ok: false, reason: "not_found" };
  const entry = await store.getWaitlist(args.waitlistId);
  if (!entry) return { ok: false, reason: "not_found" };

  const expected = args.expectedInviteId === undefined ? entry.inviteId : isUuid(args.expectedInviteId) ? args.expectedInviteId : null;
  const current = entry.inviteId ? await store.getInvite(entry.inviteId) : null;
  // The page was stale (the first tap already went through), or they already joined: change nothing.
  if ((entry.inviteId ?? null) !== expected || (current && (current.status === "used" || current.usedAt))) {
    return entry.inviteId ? unchanged(entry.inviteId, deps) : { ok: false, reason: "not_found" };
  }

  const invite = await store.createInvite(entry);
  const won = await store.swapInvite(entry.id, expected, invite.id);
  if (!won) {
    await store.retireInvite(invite.id).catch(() => {});
    const fresh = await store.getWaitlist(entry.id);
    return fresh?.inviteId ? unchanged(fresh.inviteId, deps) : { ok: false, reason: "not_found" };
  }

  // From here the approval and the link are saved. Whatever Clerk or the email does, they stay.
  let email: "sent" | "failed" = "failed";
  let emailError: string | null = null;
  const clerk = deps.clerk;
  let link: { kind: InviteLinkKind; note: string | null; clerkInvitationId: string | null; clerkInvitationUrl: string | null } = { kind: "plain", note: null, clerkInvitationId: null, clerkInvitationUrl: null };
  try {
    if (!(await store.claimEmail(invite.id))) return unchanged(invite.id, deps);

    // Resend: one working link. Older links for this person stop working, and so do their Clerk invitations.
    try {
      for (const old of await store.retireOlderInvites(entry.id, invite.id)) if (old.clerkInvitationId && clerk?.live) await clerk.revoke(old.clerkInvitationId);
    } catch {
      /* best effort: the new link below still works */
    }

    // The no-code link only rides on a link we are about to EMAIL: clicking it is what proves the address.
    if (clerk?.live && mailer.live) {
      const made = await clerk.create({ email: entry.email, origin: args.origin });
      link = made.ok ? { kind: "ticket", note: null, clerkInvitationId: made.id, clerkInvitationUrl: made.url } : { kind: "plain", note: plainLinkNote(made.reason, made.message), clerkInvitationId: null, clerkInvitationUrl: null };
    }
    await store.setLink(invite.id, link);

    const msg = buildApprovalEmail({ link: `${args.origin.replace(/\/+$/, "")}/key/i/${invite.token}`, expiresAt: invite.expiresAt, handle: entry.tiktokHandle ?? entry.igHandle, prebuilt: entry.prebuilt });
    const res = await mailer.send({ to: entry.email, ...msg });
    if (res.sent) email = "sent";
    else emailError = res.reason;
  } catch {
    emailError = "The email step hit an unexpected error.";
  }
  // The email never went out, so nobody proved the address: the link (now sent by hand) goes back to the normal sign-up.
  if (email !== "sent" && link.kind === "ticket") {
    try {
      if (link.clerkInvitationId && clerk) await clerk.revoke(link.clerkInvitationId);
      link = { kind: "plain", note: "The email didn't go out, so this link uses the normal sign-up.", clerkInvitationId: null, clerkInvitationUrl: null };
      await store.setLink(invite.id, link);
    } catch {
      /* the page still shows the link; a stale ticket is harmless without the Key */
    }
  }
  try {
    await store.recordEmail(invite.id, { status: email, error: emailError, at: now() });
  } catch {
    /* the link is still saved and shown; the page reads "not confirmed" */
  }
  return { ok: true, inviteId: invite.id, created: true, email, emailError };
}

/** A tap that changed nothing. If the first tap is still mid-send, give it a moment so the page shows the real outcome. */
async function unchanged(inviteId: string, deps: ApprovalDeps): Promise<ApprovalResult> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let invite = await deps.store.getInvite(inviteId);
  for (let i = 0; i < 8 && invite?.emailStatus === "sending"; i++) {
    await sleep(500);
    invite = await deps.store.getInvite(inviteId);
  }
  return { ok: true, inviteId, created: false, email: "unchanged", emailError: invite?.emailError ?? null };
}

/** Why a link is a normal sign-up link, for the admin (null = nothing worth saying). */
export function plainLinkNote(reason: "off" | "has_login" | "error", message: string): string | null {
  if (reason === "off") return null; // switched off on purpose: every link is plain, no need to repeat it
  if (reason === "has_login") return "This email already has a login, so they'll sign in instead of making a new one.";
  return `Couldn't set up the no-code link (${message.replace(/\.$/, "")}).`;
}

/** One extra line for the Waitlist card, only when it matters: will this person be asked for a code? */
export function linkOutcome(invite: Pick<ApprovalInvite, "linkKind" | "linkNote" | "emailStatus">): string | null {
  if (invite.linkKind !== "plain" || !invite.linkNote) return null;
  if (/already has a login/.test(invite.linkNote)) return invite.linkNote;
  return `${invite.linkNote} They'll be asked for a code when they make their login.`;
}

/** What the Waitlist page says about the email for a link. */
export function emailOutcome(invite: Pick<ApprovalInvite, "emailStatus" | "emailError">, email: string): { tone: "ok" | "warn"; headline: string; detail: string | null } {
  if (invite.emailStatus === "sent") return { tone: "ok", headline: `Emailed to ${email}`, detail: null };
  if (invite.emailStatus === "failed" && invite.emailError === SENT_BY_HAND) return { tone: "warn", headline: "Not emailed — copy the link and send it yourself", detail: SENT_BY_HAND };
  if (invite.emailStatus === "failed") return { tone: "warn", headline: "Couldn't email — copy the link and send it yourself", detail: invite.emailError ?? "The email didn't go out." };
  if (invite.emailStatus === "sending") return { tone: "warn", headline: "Couldn't confirm the email — copy the link and send it yourself", detail: "The send started but never reported back. Check the Sent folder first." };
  return { tone: "warn", headline: "Not emailed — copy the link and send it yourself", detail: "This link was made before approval emails were switched on." };
}

/* ------------------------------------- the application → onboarding */

export interface ApplicationPrefill {
  tiktok: string | null;
  instagram: string | null;
  email: string | null;
}

/**
 * What the application gives onboarding. Only a house invite that was made
 * from a waitlist entry carries anything; a member's own "Share Key" link
 * (inviterId set) carries nothing.
 */
export function applicationPrefill(
  invite: { inviterId?: string | null; waitlistId?: string | null } | null | undefined,
  entry: { id: string; email?: string | null; tiktokHandle?: string | null; igHandle?: string | null } | null | undefined,
): ApplicationPrefill | null {
  if (!invite || !entry) return null;
  if (invite.inviterId || !invite.waitlistId || invite.waitlistId !== entry.id) return null;
  const tiktok = entry.tiktokHandle?.trim() || null;
  const instagram = entry.igHandle?.trim() || null;
  const email = entry.email?.trim().toLowerCase() || null;
  return tiktok || instagram || email ? { tiktok, instagram, email } : null;
}

/**
 * A waitlist approval already told us the handle, so onboarding does not ask
 * again: the handle is saved to the profile and they start on "Pick your scent".
 * Null = ask as usual (member invite, or an application with no handle).
 */
export function memberSeedFromApplication(prefill: ApplicationPrefill | null | undefined): { tiktokHandle: string | null; igHandle: string | null; onboardingStep: number } | null {
  if (!prefill || (!prefill.tiktok && !prefill.instagram)) return null;
  return { tiktokHandle: prefill.tiktok, igHandle: prefill.instagram, onboardingStep: 2 };
}

/**
 * Onboarding step numbers now live with the rest of the path (path.ts):
 * waitlist approvals skip "Create Your Profile" and see three steps (scent,
 * code, path); a Share Key invitee sees four (handles, scent, code, path).
 */
export { onboardingSteps } from "./path";

export interface HandleField {
  /** Value for the box, with the "@" (empty string = empty box). */
  value: string;
  /** True when the value came from the application (show "From your application"). */
  fromApplication: boolean;
  /** True when this box can be left empty because the other one is already filled from the application. */
  optional: boolean;
}

/**
 * Onboarding step 1 boxes. Handles the member already saved always win. If
 * they have saved none yet, the application fills its box and the other one
 * is optional (the rule is still "at least one handle").
 */
export function onboardingHandleFields(member: { tiktokHandle?: string | null; igHandle?: string | null } | null | undefined, prefill: ApplicationPrefill | null | undefined): { tiktok: HandleField; instagram: HandleField } {
  const at = (h: string | null | undefined) => (h ? `@${h.replace(/^@/, "")}` : "");
  if (member?.tiktokHandle || member?.igHandle || !prefill || (!prefill.tiktok && !prefill.instagram)) {
    return { tiktok: { value: at(member?.tiktokHandle), fromApplication: false, optional: false }, instagram: { value: at(member?.igHandle), fromApplication: false, optional: false } };
  }
  return {
    tiktok: { value: at(prefill.tiktok), fromApplication: Boolean(prefill.tiktok), optional: !prefill.tiktok },
    instagram: { value: at(prefill.instagram), fromApplication: Boolean(prefill.instagram), optional: !prefill.instagram },
  };
}

/* ------------------------------------------- where an opened Key link goes */

export type InviteDestination = { to: "invite_page" } | { to: "onboarding" } | { to: "sign_in" } | { to: "sign_up" } | { to: "clerk"; url: string };

type InviteDestinationInput = { validity: string; waitlistApproval: boolean; signedIn: boolean; linkKind: string | null; clerkUrl: string | null };

/**
 * Where a Key link takes someone once it is opened.
 *  - Not usable (used, expired, revoked, unknown) → the invite page, which says why.
 *  - A member's "Share Key" link → the invite page (the pitch screen stays for them).
 *  - A waitlist approval → straight on: onboarding if already signed in; sign-in
 *    if the email they applied with already has a login (Clerk would refuse it
 *    at sign-up); Clerk's invitation link if the Key has one (no code at
 *    sign-up); else the normal sign-up.
 */
export function inviteDestination(v: InviteDestinationInput & { hasLogin?: boolean | null }): InviteDestination {
  if (v.validity !== "ok" || !v.waitlistApproval) return { to: "invite_page" };
  if (v.signedIn) return { to: "onboarding" };
  if (v.hasLogin) return { to: "sign_in" };
  if (v.linkKind === "ticket" && v.clerkUrl) return { to: "clerk", url: v.clerkUrl };
  return { to: "sign_up" };
}

/**
 * inviteDestination with the "does this email already have a login?" check
 * passed in (the route asks Clerk). It is only asked when the answer matters —
 * a usable waitlist Key opened signed out — and a failed check counts as
 * "no login" (the sign-up path, as before).
 */
export async function resolveInviteDestination(v: InviteDestinationInput, hasLogin: () => Promise<boolean>): Promise<InviteDestination> {
  const base = inviteDestination(v);
  if (base.to !== "clerk" && base.to !== "sign_up") return base;
  let login = false;
  try {
    login = (await hasLogin()) === true;
  } catch {
    login = false;
  }
  return inviteDestination({ ...v, hasLogin: login });
}

/* ------------------------------------------------------ the public address */

const first = (v: string | null | undefined) => (v ?? "").split(",")[0].trim();
const isLocalHost = (host: string) => /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?$/i.test(host);

/**
 * The public origin that goes into invite links.
 *
 *   1. KEY_APP_URL, when it is a real http(s) address — except a leftover
 *      localhost value while the request clearly came in on a public host.
 *   2. The host this request came in on (the admin is on the live site when
 *      they tap Approve, so this is right in production with nothing set).
 *      One exception: on Vercel's production deployment, a one-off
 *      "*.vercel.app" deployment address is swapped for the project's real
 *      production address, so an emailed link never points at a throwaway URL.
 *   3. Vercel's own production address, if there is no request host at all.
 */
export function resolveAppOrigin(v: {
  fixed?: string | null;
  forwardedHost?: string | null;
  host?: string | null;
  forwardedProto?: string | null;
  vercelEnv?: string | null;
  vercelProductionUrl?: string | null;
}): string {
  const host = first(v.forwardedHost) || first(v.host);
  const hostOk = Boolean(host) && /^[A-Za-z0-9.\-:\[\]]+$/.test(host);
  const vercel = first(v.vercelProductionUrl).replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const vercelOk = /^[A-Za-z0-9.\-]+$/.test(vercel);
  let fixed: string | null = null;
  try {
    const u = new URL((v.fixed ?? "").trim());
    if ((u.protocol === "https:" || u.protocol === "http:") && /^[A-Za-z0-9.\-:\[\]]+$/.test(u.host)) fixed = `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    fixed = null;
  }
  if (fixed && !(hostOk && !isLocalHost(host) && isLocalHost(new URL(fixed).host))) return fixed;
  if (hostOk) {
    if (v.vercelEnv === "production" && vercelOk && /\.vercel\.app$/i.test(host) && host.toLowerCase() !== vercel.toLowerCase()) return `https://${vercel}`;
    // A public host is always https; only a local dev host may be plain http.
    const proto = isLocalHost(host) && first(v.forwardedProto) !== "https" ? "http" : "https";
    return `${proto}://${host}`;
  }
  if (vercelOk) return `https://${vercel}`;
  return "http://localhost:3000";
}
