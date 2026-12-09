import { KEY_CONFIG } from "@/lib/key/config";
import { formatMoney } from "@/lib/key/money";
import { inviteBonusLabel, inviteOfferLive } from "@/lib/key/invite-bonus";
import { listInviteBonuses, syncInviteBonuses } from "@/lib/key/invite-bonus-service";
import { H2, day, no4 } from "../admin-shell";
import { reviewInviteBonusAction } from "./invite-bonus-actions";

const chip = { display: "inline-flex", alignItems: "center", height: 26, padding: "0 10px", borderRadius: 9999, border: "1px solid #e6c780", color: "#e6c780", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" } as const;

/**
 * Posts → invite bonuses. One row per invited creator whose first sale to a
 * brand-new customer qualified. Approve adds the bonus, in cash, to the
 * inviter's next payout (paid with the batch David signs off); Decline records
 * why. Older bonuses approved as store credit read as such. The signs of
 * self-dealing are shown, never acted on.
 */
export async function InviteBonusQueue() {
  await syncInviteBonuses(); // there is no timer: bonuses are found when the queue is opened
  const rows = await listInviteBonuses();
  const live = inviteOfferLive();
  if (!rows.length && !live) return null;
  const waiting = rows.filter((r) => r.b.status === "pending");
  const decided = rows.filter((r) => r.b.status !== "pending").slice(0, 20);
  const c = KEY_CONFIG.inviteBonus;
  return (
    <section id="invite-bonuses" aria-label="Invite bonuses" className="flex flex-col" style={{ gap: 14 }}>
      <H2 sub={`${inviteBonusLabel()} cash to the inviter, with their payout, when their invite sells 1 bottle to a new customer · one per invited creator · ${live ? (c.endsOn ? `offer ends ${c.endsOn} (Pacific)` : "no end date") : c.enabled ? "offer is not on right now" : "offer is switched off"} · you approve each one`}>
        Invite <span className="k-it">bonuses</span>
        {waiting.length ? <span className="a-warn" style={{ fontFamily: "Geist, sans-serif", fontSize: 14, marginLeft: 10 }}>{waiting.length} waiting</span> : null}
      </H2>
      {!rows.length && <p className="a-mute" style={{ fontSize: 14 }}>None yet. A row appears here once an invited creator&apos;s first sale to a new customer has passed its {KEY_CONFIG.pendingHoldDays}-day check. Ulta receipts do not count: they do not say who the buyer is.</p>}
      <ul className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 12 }}>
        {[...waiting, ...decided].map(({ b, inviter, invited, sale, signals, credit, legacyCredit }) => (
          <li key={b.id} className="a-card flex flex-wrap" style={{ gap: "14px 24px", padding: "18px 20px", overflowWrap: "anywhere" }}>
            <div className="flex flex-col" style={{ gap: 6, flex: "1 1 280px", minWidth: 0 }}>
              <div className="flex flex-wrap items-center" style={{ gap: 10 }}>
                <span style={chip}>Invite bonus · {inviteBonusLabel(b.bonusCents)} {legacyCredit ? "store credit" : "cash"}</span>
                {sale?.newCustomer === true && <span style={chip}>New customer</span>}
              </div>
              <span style={{ fontSize: 15 }}>
                <b>{inviter ? `${no4(inviter.memberNo)} · ${inviter.handle}` : "Inviter removed"}</b> <span className="a-mute">invited</span> <b>{invited ? `${no4(invited.memberNo)} · ${invited.handle}` : "a removed creator"}</b>
              </span>
              {invited && <span className="a-mute" style={{ fontSize: 13 }}>Joined {day(invited.joinedAt)}</span>}
              <span style={{ fontSize: 14 }}>
                First sale to a new customer:{" "}
                {sale
                  ? `${sale.source === "ulta_receipt" ? `Ulta receipt ${sale.receiptNumber ?? "?"}${sale.storeNumber ? ` · store ${sale.storeNumber}` : ""}` : `order ${sale.orderName ?? "?"} (${sale.matchedBy === "code" ? "code only" : "through their link"})`} · ${day(sale.orderedAt)} · ${sale.bottles} ${sale.bottles === 1 ? "bottle" : "bottles"} · ${formatMoney(sale.netCents)}`
                  : "sale no longer on file"}
              </span>
              {b.status === "pending" && sale && sale.newCustomer !== true && (
                <span className="a-warn" style={{ fontSize: 12 }}>
                  Found before the new-customer rule (Dec 8): {sale.source === "ulta_receipt" ? "an Ulta receipt says nothing about the buyer" : sale.newCustomer === false ? "this buyer had ordered before" : "we do not know if this buyer was new"}. Under today&apos;s rule it would not count.
                </span>
              )}
              {signals.length ? (
                <ul className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 3 }}>
                  {signals.map((x) => (
                    <li key={x} className="a-warn" style={{ fontSize: 12 }}>
                      Look at this: {x}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="a-dim" style={{ fontSize: 12 }}>Nothing unusual: the buyer does not match either creator, and they have other sales.</span>
              )}
            </div>
            {b.status === "pending" ? (
              <div className="flex flex-col" style={{ gap: 10, flex: "1 1 300px", minWidth: 0 }}>
                <span className="a-dim" style={{ fontSize: 12 }}>
                  Approving adds {inviteBonusLabel(b.bonusCents)} to {inviter?.handle ?? "the inviter"}&apos;s next payout{inviter?.email ? ` (${inviter.email})` : ""}, paid the way they get the rest of their money (PayPal or Venmo; store credit with the usual +{Math.round(KEY_CONFIG.payouts.storeCreditBonus * 100)}% if that is what they chose). Nothing moves until you sign off a payout batch.
                </span>
                <form action={reviewInviteBonusAction}>
                  <input type="hidden" name="bonusId" value={b.id} />
                  <button type="submit" name="decision" value="approve" className="a-btn a-btn-gold a-btn-lg">
                    Approve · {inviteBonusLabel(b.bonusCents)} cash
                  </button>
                </form>
                <form action={reviewInviteBonusAction} className="flex flex-wrap items-center" style={{ gap: 8 }}>
                  <input type="hidden" name="bonusId" value={b.id} />
                  <label className="k-sr" htmlFor={`ib-why-${b.id}`}>
                    Why it is declined (for your records)
                  </label>
                  <input id={`ib-why-${b.id}`} name="reason" className="a-input a-input-sm" style={{ flex: "1 1 200px", width: "auto", height: 44, fontSize: 16 }} placeholder="Why? For your records" maxLength={c.maxDeclineReasonChars} required />
                  <button type="submit" name="decision" value="decline" className="a-btn a-btn-warn a-btn-lg">
                    Decline
                  </button>
                </form>
              </div>
            ) : b.status === "approved" ? (
              <div className="flex flex-col" style={{ gap: 6, flex: "1 1 300px", minWidth: 0 }}>
                <span className="a-gold" style={{ fontSize: 15, fontWeight: 600 }}>
                  Approved · {inviteBonusLabel(b.bonusCents)} {legacyCredit ? "store credit added" : "added to their payout"}
                </span>
                <span style={{ fontSize: 13 }}>
                  {credit === "issued" ? "Paid in a payout batch." : credit === "in_batch" ? "In a payout batch: ready to pay by hand, or check the batch." : credit === "queued" ? "Pending payout: it is in the next batch you sign off." : "The payout line is missing."}
                </span>
                <span className="a-dim" style={{ fontSize: 12 }}>
                  {day(b.reviewedAt)} · by {b.reviewedBy ?? "team"}
                </span>
                {credit === "missing" && (
                  <form action={reviewInviteBonusAction}>
                    <input type="hidden" name="bonusId" value={b.id} />
                    <button type="submit" name="decision" value="approve" className="a-btn a-btn-gold">
                      Add the payout line
                    </button>
                  </form>
                )}
              </div>
            ) : (
              <div className="flex flex-col" style={{ gap: 6, flex: "1 1 300px", minWidth: 0 }}>
                <span className="a-warn" style={{ fontSize: 15, fontWeight: 600 }}>
                  Declined · nothing added
                </span>
                <span style={{ fontSize: 13 }}>Why: {b.note ?? "no reason recorded"}</span>
                <span className="a-dim" style={{ fontSize: 12 }}>
                  {day(b.reviewedAt)} · by {b.reviewedBy ?? "team"}
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
