import { SignUp } from "@clerk/nextjs";
import { GoldKey } from "@/components/key/key-ui";

/** Creators create their login here after accepting a Key (invite cookie is already set). */
export default function KeySignUpPage() {
  return (
    <main className="k-hero flex min-h-screen flex-col items-center justify-center gap-6 p-6">
      <GoldKey width={200} id="su" />
      <h1 className="k-ser text-[34px] italic" style={{ color: "#f2e8d5" }}>
        Make your login.
      </h1>
      <SignUp path="/key/sign-up" signInUrl="/key/sign-in" forceRedirectUrl="/key/onboarding" />
    </main>
  );
}
