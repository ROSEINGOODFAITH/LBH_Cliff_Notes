/**
 * What the invite page (/key/i/<token>) says when a Key can't be used.
 *
 * Rule: someone who may already have a login is never left with "join the
 * waitlist" as the only way forward. The emailed link is often opened in a
 * different browser (phones), so a used Key leads to Sign in, not a dead end.
 *
 * Pure. Unit tested in tests/key-invite-landing.test.ts.
 */
import { KEY_SIGN_IN_PATH } from "./sign-in-redirect";

export interface InviteLink {
  label: string;
  href: string;
}

export interface InviteProblemView {
  /** Headline, plain part. */
  lead: string;
  /** Headline, italic part. */
  italic: string;
  body: string;
  /** The big button. */
  primary: InviteLink;
  /** The small link under it. */
  secondary: InviteLink;
}

const SIGN_IN: InviteLink = { label: "Sign in", href: KEY_SIGN_IN_PATH };
const SIGN_IN_SMALL: InviteLink = { label: "Already a member? Sign in", href: KEY_SIGN_IN_PATH };
const WAITLIST: InviteLink = { label: "Join the waitlist", href: "/key/apply" };

const WHY: Record<string, string> = {
  malformed: "That link doesn't look right.",
  not_found: "We couldn't find that Key.",
  revoked: "That Key was taken back.",
  expired: "That Key expired. Keys last 7 days.",
};

/**
 * @param validity      inviteValidity (or "malformed").
 * @param waitlistKey   the Key came from a waitlist approval or a trial (house Key with a waitlist entry),
 *                      not a member's Share Key.
 */
export function inviteProblemView(validity: string, opts: { waitlistKey: boolean }): InviteProblemView {
  if (validity === "used") {
    return {
      lead: "This Key is",
      italic: "already yours.",
      body: "Each Key works once, and this one has been used. Sign in to open it.",
      primary: SIGN_IN,
      secondary: { label: "Not yours? Apply to join", href: "/key/apply" },
    };
  }
  if (validity === "expired" && opts.waitlistKey) {
    return {
      lead: "This link",
      italic: "expired.",
      body: "Apply again with the same email and we'll send a fresh one.",
      primary: { label: "Apply again", href: "/key/apply" },
      secondary: SIGN_IN_SMALL,
    };
  }
  if (validity === "revoked" && opts.waitlistKey) {
    return {
      lead: "This Key",
      italic: "won’t turn.",
      body: "That Key was replaced by a newer one. Open the latest email from us.",
      primary: SIGN_IN,
      secondary: { label: "No new email? Apply again with the same email", href: "/key/apply" },
    };
  }
  return {
    lead: "This Key",
    italic: "won’t turn.",
    body: `${WHY[validity] ?? WHY.not_found} Ask whoever sent it for a fresh one, or join the waitlist.`,
    primary: WAITLIST,
    secondary: SIGN_IN_SMALL,
  };
}
