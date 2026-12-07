import { SignUp } from "@clerk/nextjs";
import { cookies } from "next/headers";
import { GoldKey } from "@/components/key/key-ui";
import { isWellFormedToken } from "@/lib/key/invites";
import { applicationForInvite } from "@/lib/key/service";
import { INVITE_COOKIE } from "@/lib/key/session";

/**
 * Creators create their login here after accepting a Key (invite cookie is already set).
 * If the Key came from a waitlist approval, the email they applied with is filled in
 * for them. It is only a starting value: Clerk still verifies the address and makes the
 * login, and they can change it.
 */
export default async function KeySignUpPage() {
  let email: string | null = null;
  try {
    const token = (await cookies()).get(INVITE_COOKIE)?.value;
    if (isWellFormedToken(token)) email = (await applicationForInvite({ token, mustBeOpen: true }))?.email ?? null;
  } catch {
    email = null; // never block sign-up over a prefill
  }
  return (
    <main className="k-hero flex min-h-screen flex-col items-center justify-center gap-6 p-6">
      <GoldKey width={200} id="su" />
      <h1 className="k-ser text-[34px] italic" style={{ color: "#f2e8d5" }}>
        Make your login.
      </h1>
      <SignUp path="/key/sign-up" signInUrl="/key/sign-in" forceRedirectUrl="/key/onboarding" initialValues={email ? { emailAddress: email } : undefined} />
    </main>
  );
}
