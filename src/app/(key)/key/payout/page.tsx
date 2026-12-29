import { BackLink, Cap, KeyShell } from "@/components/key/key-ui";
import { KEY_CONFIG, type PayoutMethod } from "@/lib/key/config";
import { inStoreOffer } from "@/lib/key/instore";
import { loungeUnread } from "@/lib/key/lounge-service";
import { formatMoney, storeCreditValue } from "@/lib/key/money";
import { isPayoutMethod, payoutState } from "@/lib/key/payout-choice";
import { requireKeyMember } from "@/lib/key/session";
import { PayoutForm } from "./payout-form";
import "./payout.css";

export const dynamic = "force-dynamic";

const money = (cents: number) => formatMoney(cents, { whole: cents % 100 === 0 });

/**
 * How should we pay you? (Dec 29 2026). The page the "your video is approved" email opens:
 * /key/payout?m=paypal | venmo | store_credit arrives with that option already picked.
 * Three big cards, one box (PayPal email, or Venmo phone / @handle), Save, done.
 * Signed-out visitors go through sign-in and come straight back (middleware keeps ?m=).
 * Saving uses the same rules as My Card (payout-choice.ts).
 */
export default async function PayoutPage({ searchParams }: { searchParams: Promise<{ m?: string; from?: string }> }) {
  const { member } = await requireKeyMember();
  const sp = await searchParams;
  const lounge = await loungeUnread(member).catch(() => ({ count: 0 }));
  const state = payoutState(member);
  const asked = isPayoutMethod(sp.m) ? sp.m : null;
  const start: PayoutMethod | null = asked ?? (state.needsChoice ? null : state.method);
  const example = inStoreOffer().bonusCents;
  const pct = Math.round(KEY_CONFIG.payouts.storeCreditBonus * 100);
  const back = sp.from === "home" ? { href: "/key", label: "Back to Home" } : { href: "/key/endcaps", label: "Back to Endcaps" };
  return (
    <KeyShell active="/key" loungeNew={lounge.count}>
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 14 }}>
        <div className="flex items-center justify-between">
          <BackLink href={back.href} label={back.label} />
          <Cap className="k-mute">Getting paid</Cap>
        </div>
        <h1 className="k-ser" style={{ fontSize: 42, lineHeight: "44px" }}>
          How should we <span className="k-it">pay you?</span>
        </h1>
        <PayoutForm
          start={start}
          current={state.needsChoice ? null : { method: state.method, handle: state.handle }}
          paypalHandle={state.method === "paypal" ? state.handle : null}
          venmoHandle={state.method === "venmo" ? state.handle : null}
          suggestedEmail={member.email ?? null}
          cash={money(example)}
          credit={money(storeCreditValue(example))}
          pct={pct}
          back={back}
        />
      </main>
    </KeyShell>
  );
}
