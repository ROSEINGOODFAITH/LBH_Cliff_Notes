import { SignIn } from "@clerk/nextjs";
import { GoldKey } from "@/components/key/key-ui";

export default function KeySignInPage() {
  return (
    <main className="k-hero flex min-h-screen flex-col items-center justify-center gap-6 p-6">
      <GoldKey width={200} id="si" />
      <h1 className="k-ser text-[34px] italic" style={{ color: "#f2e8d5" }}>
        Welcome back.
      </h1>
      <SignIn path="/key/sign-in" signUpUrl="/key/sign-up" forceRedirectUrl="/key" />
    </main>
  );
}
