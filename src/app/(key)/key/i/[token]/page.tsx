import Link from "next/link";
import { GoldKey, KeyShell } from "@/components/key/key-ui";
import { KEY_CONFIG } from "@/lib/key/config";
import { inviteValidity, isWellFormedToken } from "@/lib/key/invites";
import { getInviteByToken } from "@/lib/key/service";
import { acceptInviteAction } from "../../actions";

export const dynamic = "force-dynamic";

const DEAD: Record<string, string> = {
  not_found: "This Key doesn't open anything.",
  used: "Someone already used this Key.",
  revoked: "This Key was taken back.",
  expired: "This Key expired.",
  malformed: "This Key doesn't open anything.",
};

export default async function InviteLanding({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = isWellFormedToken(token) ? await getInviteByToken(token) : null;
  const validity = isWellFormedToken(token) ? inviteValidity(invite) : "malformed";
  const from = invite?.inviterHandle ? `@${invite.inviterHandle}` : invite?.inviterName ?? "Laurel Bath House";
  const pct = (v: number) => `${Math.round(v * 100)}%`;

  return (
    <KeyShell nav={false}>
      <main className="k-hero flex min-h-screen flex-col gap-6 px-6 pb-10 pt-8">
        <span className="k-cap" style={{ color: "#b3a998" }}>
          Laurel Bath House · The Key
        </span>
        <div className="mt-6 flex justify-center">
          <GoldKey width={280} id="inv" label="INVITE" />
        </div>
        {validity === "ok" ? (
          <>
            <div className="flex flex-col gap-2" style={{ color: "#f2e8d5" }}>
              <span className="k-cap k-goldt">{from} sent you a Key</span>
              <h1 className="k-ser text-[44px] leading-[46px] italic">You&apos;re invited to the army.</h1>
            </div>
            <div className="mt-auto flex flex-col gap-4">
              <ul className="flex flex-col gap-2 text-[14px]" style={{ color: "#1a1714" }}>
                <li>· {pct(KEY_CONFIG.commissionRate)} of every sale you drive. Ulta receipts count 2× {KEY_CONFIG.terms.metric}.</li>
                <li>· Your shoppers get {pct(KEY_CONFIG.shopperDiscountRate)} off with your code.</li>
                <li>· A quarterly {KEY_CONFIG.terms.armyPool} and {KEY_CONFIG.terms.bigWinPool}.</li>
                <li>· A free bottle of your scent to start.</li>
              </ul>
              <form action={acceptInviteAction}>
                <input type="hidden" name="token" value={token} />
                <button className="k-pill" type="submit">
                  Accept my Key
                </button>
              </form>
              <p className="k-cap text-center" style={{ color: "#4f4840" }}>
                One-time link · expires {invite!.expiresAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
              </p>
            </div>
          </>
        ) : (
          <div className="mt-auto flex flex-col gap-4">
            <h1 className="k-ser text-[40px] leading-[42px] italic">{DEAD[validity]}</h1>
            <p className="text-[14px]">Ask the person who sent it for a fresh one, or join the waitlist.</p>
            <Link href="/key/apply" className="k-pill">
              Join the waitlist
            </Link>
          </div>
        )}
      </main>
    </KeyShell>
  );
}
