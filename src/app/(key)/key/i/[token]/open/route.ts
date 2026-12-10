import { auth } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";
import { clerkEmailHasLogin, safeClerkInvitationUrl } from "@/lib/key/adapters";
import { resolveInviteDestination } from "@/lib/key/approval";
import { inviteValidity, isWellFormedToken } from "@/lib/key/invites";
import { applicationForInvite, getInviteByToken } from "@/lib/key/service";
import { INVITE_COOKIE } from "@/lib/key/session";
import { keySignInRedirect } from "@/lib/key/sign-in-redirect";

export const dynamic = "force-dynamic";

/**
 * Where "Open your Key" in the approval email ends up (the invite page sends
 * waitlist approvals here, skipping the pitch screen).
 *
 * It remembers the one-time Key in a cookie — exactly what "Present your Key"
 * does — and moves them on: to onboarding if they are already signed in, to
 * sign-in (then onboarding) if the email they applied with already has a
 * login, to Clerk's own invitation link if this Key has one (so sign-up needs
 * no code), otherwise to the normal sign-up. It never signs anyone in and never uses up
 * the Key: Clerk still makes the login, and the Key is claimed in onboarding.
 * Anything wrong with the link goes back to the invite page, which says why.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const to = (path: string) => NextResponse.redirect(new URL(path, req.url));
  if (!isWellFormedToken(token)) return to("/key/apply?err=not_found");
  const invite = await getInviteByToken(token);
  const { userId } = await auth();
  const dest = await resolveInviteDestination(
    { validity: inviteValidity(invite), waitlistApproval: Boolean(invite && !invite.inviterId && invite.waitlistId), signedIn: Boolean(userId), linkKind: invite?.linkKind ?? null, clerkUrl: safeClerkInvitationUrl(invite?.clerkInvitationUrl) },
    async () => clerkEmailHasLogin((await applicationForInvite({ token, mustBeOpen: true }))?.email),
  );
  if (dest.to === "invite_page") return to(`/key/i/${token}`);
  const res =
    dest.to === "clerk" ? NextResponse.redirect(dest.url) : to(dest.to === "onboarding" ? "/key/onboarding" : dest.to === "sign_in" ? keySignInRedirect("/key/onboarding") : "/key/sign-up");
  res.cookies.set(INVITE_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: true, maxAge: 7 * 86_400, path: "/" });
  return res;
}
