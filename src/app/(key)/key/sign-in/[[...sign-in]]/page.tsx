import { SignIn } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { GoldKey } from "@/components/key/key-ui";
import { isWellFormedToken } from "@/lib/key/invites";
import { applicationForInvite } from "@/lib/key/service";
import { INVITE_COOKIE } from "@/lib/key/session";
import { safeRedirectPath } from "@/lib/key/sign-in-redirect";
import { passSecret, passTokenFromPath, verifyPass } from "@/lib/key/endcap-pass";

/**
 * Creator sign-in. Comes back to ?redirect_url= when it is a page on this site
 * (safeRedirectPath), else The Key home. An approved Key whose email already has
 * a login is sent here (redirect_url=/key/onboarding, where the Key is claimed),
 * so that email is filled in for them, like on sign-up.
 */
export default async function KeySignInPage({ searchParams }: { searchParams: Promise<{ redirect_url?: string | string[] }> }) {
  const sp = await searchParams;
  const h = await headers();
  const to = safeRedirectPath(sp.redirect_url, { host: h.get("x-forwarded-host") ?? h.get("host") }) ?? "/key";
  // Already signed in (the server sees the session): straight on, never the form.
  if ((await auth()).userId) redirect(to);
  let email: string | null = null;
  try {
    const token = (await cookies()).get(INVITE_COOKIE)?.value;
    if (isWellFormedToken(token)) email = (await applicationForInvite({ token, mustBeOpen: true }))?.email ?? null;
    // Coming from an endcap fast pass: the email it was sent to.
    const pass = verifyPass(passTokenFromPath(to), passSecret());
    if (pass.ok) email = pass.email;
  } catch {
    email = null; // never block sign-in over a prefill
  }
  return (
    <main className="k-hero flex min-h-screen flex-col items-center justify-center gap-6 p-6">
      <GoldKey width={200} id="si" />
      <h1 className="k-ser text-[34px] italic" style={{ color: "#f2e8d5" }}>
        Welcome back.
      </h1>
      <SignIn path="/key/sign-in" signUpUrl={passTokenFromPath(to) ? `/key/sign-up?redirect_url=${encodeURIComponent(to)}` : "/key/sign-up"} forceRedirectUrl={to} withSignUp={Boolean(passTokenFromPath(to))} initialValues={email ? { emailAddress: email } : undefined} />
    </main>
  );
}
