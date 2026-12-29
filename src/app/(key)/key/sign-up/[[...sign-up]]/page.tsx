import { SignUp } from "@clerk/nextjs";
import { cookies, headers } from "next/headers";
import { GoldKey } from "@/components/key/key-ui";
import { isWellFormedToken } from "@/lib/key/invites";
import { applicationForInvite } from "@/lib/key/service";
import { INVITE_COOKIE } from "@/lib/key/session";
import { safeRedirectPath } from "@/lib/key/sign-in-redirect";
import { passSecret, passTokenFromPath, verifyPass } from "@/lib/key/endcap-pass";

/**
 * Creators create their login here after accepting a Key (invite cookie is already set).
 * If the Key came from a waitlist approval, the email they applied with is filled in
 * for them. It is only a starting value: Clerk still verifies the address and makes the
 * login, and they can change it.
 * Afterwards: ?redirect_url= when it is a page on this site (safeRedirectPath), else onboarding.
 */
export default async function KeySignUpPage({ searchParams }: { searchParams: Promise<{ redirect_url?: string | string[] }> }) {
  const sp = await searchParams;
  const h = await headers();
  const to = safeRedirectPath(sp.redirect_url, { host: h.get("x-forwarded-host") ?? h.get("host") }) ?? "/key/onboarding";
  let email: string | null = null;
  try {
    const token = (await cookies()).get(INVITE_COOKIE)?.value;
    if (isWellFormedToken(token)) email = (await applicationForInvite({ token, mustBeOpen: true }))?.email ?? null;
    // Coming from an endcap fast pass: the email it was sent to.
    const pass = verifyPass(passTokenFromPath(to), passSecret());
    if (pass.ok) email = pass.email;
  } catch {
    email = null; // never block sign-up over a prefill
  }
  return (
    <main className="k-hero flex min-h-screen flex-col items-center justify-center gap-6 p-6">
      <GoldKey width={200} id="su" />
      <h1 className="k-ser text-[34px] italic" style={{ color: "#f2e8d5" }}>
        Make your login.
      </h1>
      <SignUp path="/key/sign-up" signInUrl={passTokenFromPath(to) ? `/key/sign-in?redirect_url=${encodeURIComponent(to)}` : "/key/sign-in"} forceRedirectUrl={to} initialValues={email ? { emailAddress: email } : undefined} />
    </main>
  );
}
