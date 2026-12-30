import { payoutAdminLabel, payoutState } from "@/lib/key/payout-choice";
import { SubmitOnce } from "@/components/key/key-client";
import { setMemberPayoutAction } from "./actions";

/**
 * Back Room: how one creator is paid, and a small form to set it for them (Dec 29 2026).
 * The "your video is approved" email lets a creator just reply with their PayPal email or Venmo
 * @handle; this is where the team types it in. Same rules as the creator's own form (payout-choice.ts).
 * `back` is the Back Room page to return to.
 */
export function PayoutEditor({ memberId, handle, member, back }: { memberId: string; handle: string; member: { payoutMethod: string; payoutHandle: string | null; verified?: unknown }; back: "/key-admin/posts" | "/key-admin/members" | "/key-admin/payouts" }) {
  const label = payoutAdminLabel(member);
  const state = payoutState(member);
  return (
    <div className="flex flex-col" style={{ gap: 8 }}>
      <span className={label.warn ? "a-warn" : "a-mute"} style={{ fontSize: 14, fontWeight: label.warn ? 600 : 400, overflowWrap: "anywhere" }}>
        Paid by: {label.text}
      </span>
      <details>
        <summary className={state.needsChoice ? "a-btn a-btn-gold" : "a-btn a-btn-sm"} style={{ display: "inline-flex" }} aria-label={`Set payout for ${handle}`}>
          {state.needsChoice ? "Set payout info" : "Change payout"}
        </summary>
        <form action={setMemberPayoutAction} className="flex flex-col" style={{ gap: 8, paddingTop: 10, maxWidth: 340 }}>
          <input type="hidden" name="rowId" value={memberId} />
          <input type="hidden" name="back" value={back} />
          <select name="payoutMethod" className="a-input a-input-sm" defaultValue={state.needsChoice && state.method === "store_credit" ? "paypal" : state.method} aria-label={`Payout method for ${handle}`}>
            <option value="paypal">PayPal</option>
            <option value="venmo">Venmo</option>
            <option value="store_credit">Store credit</option>
          </select>
          <input className="a-input a-input-sm" name="payoutHandle" defaultValue={state.method === "store_credit" ? "" : state.handle ?? ""} autoComplete="off" autoCapitalize="none" placeholder="PayPal email, or Venmo phone / @handle" aria-label={`PayPal email or Venmo phone or handle for ${handle}`} />
          <span className="a-dim" style={{ fontSize: 11, lineHeight: "15px" }}>For when they reply to the approval email. Store credit needs nothing typed.</span>
          <SubmitOnce className="a-btn a-btn-gold">Save payout</SubmitOnce>
        </form>
      </details>
    </div>
  );
}
