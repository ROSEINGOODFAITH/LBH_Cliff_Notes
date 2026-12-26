/**
 * Who the Waitlist shows (Dec 11 2026). Kept here, outside the admin pages, so the audience-check API
 * (/api/key/audience-checks/unrated) uses the exact same rule as the page.
 */

/** Decided and not joined yet: approved (Key sent) or sent the trial. These live on Members & Keys, not the Waitlist. */
export function isPendingSignup(r: { status: string; joined: boolean }): boolean {
  return !r.joined && (r.status === "invited" || r.status === "trial");
}

/** Still waiting for a decision: not joined and not pending sign-up. The Waitlist page shows only these. */
export function isAwaitingDecision(r: { status: string; joined: boolean }): boolean {
  return !r.joined && !isPendingSignup(r);
}
