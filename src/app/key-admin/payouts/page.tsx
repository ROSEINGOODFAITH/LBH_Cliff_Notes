import { requireTeamMember } from "@/lib/auth";
import { KEY_CONFIG } from "@/lib/key/config";
import { pctLabel } from "@/lib/key/bigwin";
import { formatMoney } from "@/lib/key/money";
import { payoutsLive } from "@/lib/key/adapters";
import { listBatchItems, listBatches, payoutPreview } from "@/lib/key/payout-service";
import { lastPayoutReminders } from "@/lib/key/payout-reminder-service";
import { earningsBreakdown } from "@/lib/key/instore-service";
import { membersWithOwnRates } from "@/lib/key/prebuilt-store";
import { ratesSummary } from "@/lib/key/rates";
import { approvePayAllAction, markPaidAction, refreshBatchAction } from "../actions";
import { Card, Empty, H2, KeyAdminShell, day } from "../admin-shell";
import { PayoutEditor } from "../payout-editor";

export const dynamic = "force-dynamic";

const METHOD: Record<string, string> = { paypal: "PayPal", venmo: "Venmo", store_credit: "Store credit" };
const STATUS: Record<string, string> = { sent: "Sent", ready: "Ready — pay by hand", failed: "Failed", approved: "Approved", pending: "Waiting" };

/** Payouts: the batch waiting for sign-off, then every batch with its per-item status. */
export default async function PayoutsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const [all, batches] = await Promise.all([payoutPreview(), listBatches()]);
  // Nothing usable on file (never chose, or PayPal/Venmo with no working destination): "Approve & pay all" skips them and their money waits.
  const waiting = all.filter((r) => r.hold && r.cashCents > 0);
  // The batch: everyone payable. A held member is only in it for an older invite bonus (flat store credit, no choice needed); their cash is not.
  const rows = all.filter((r) => !r.hold || r.inviteCreditCents > 0).map((r) => (r.hold ? { ...r, commissionCents: 0, bonusCents: 0, inviteCashCents: 0, cashCents: 0, creditCents: r.inviteCreditCents, orderIds: [], bonusItems: [] } : r));
  const waitingCash = waiting.reduce((s, r) => s + r.cashCents, 0);
  const [items, split, ownRates, reminded] = await Promise.all([listBatchItems(batches.map((b) => b.id)), earningsBreakdown(rows.flatMap((r) => r.orderIds)), membersWithOwnRates(rows.map((r) => r.memberId)), lastPayoutReminders(waiting.map((r) => r.memberId))]);
  const cash = rows.reduce((s, r) => s + r.cashCents, 0);
  const inviteCash = rows.reduce((s, r) => s + r.inviteCashCents, 0);
  const inviteCount = rows.reduce((s, r) => s + r.bonusItems.filter((b) => b.kind === "invite_bonus").length, 0);
  const quarterly = rows.reduce((s, r) => s + r.bonusCents, 0) - inviteCash;
  // What the batch is made of: link/code sales at the link rate, Ulta receipts at the receipt rate, in-store video bonuses, quarterly bonus.
  const parts = [
    // Each sale is paid at the rate it was credited at. With a member on their own rate in the batch, show the real total, not "15% of".
    ownRates.size ? `${formatMoney(split.linkCents)} on ${formatMoney(split.linkNetCents)} in link sales (${pctLabel(KEY_CONFIG.commissionRate)} standard · ${ownRates.size} on their own rate)` : `${pctLabel(KEY_CONFIG.commissionRate)} of ${formatMoney(split.linkNetCents)} in link sales`,
    ...(split.receiptCents ? [`${formatMoney(split.receiptCents)} on ${formatMoney(split.receiptNetCents)} in Ulta receipts (${pctLabel(KEY_CONFIG.ultaReceiptCommissionRate)} on receipts approved since the change)`] : []),
    ...(split.videoCents ? [`${formatMoney(split.videoCents)} in-store video ${split.videoByMember.size === 1 ? "bonus" : "bonuses"}`] : []),
    ...(split.rightsCents ? [`${formatMoney(split.rightsCents)} ad rights`] : []),
    ...(quarterly ? [`${formatMoney(quarterly)} quarterly bonus`] : []),
    ...(inviteCash ? [`${formatMoney(inviteCash)} invite ${inviteCount === 1 ? "bonus" : "bonuses"}`] : []),
  ];
  const inviteCredit = rows.reduce((s, r) => s + r.inviteCreditCents, 0);
  const live = payoutsLive();
  return (
    <KeyAdminShell active="/key-admin/payouts" eyebrow="Payouts" msg={sp.msg} title={<>Approve &amp; <span className="k-it">pay.</span></>}>
      <section className="a-card flex flex-wrap items-center justify-between" style={{ gap: 16, padding: "20px 22px" }}>
        <div className="flex flex-col" style={{ gap: 4 }}>
          <span className="a-mute" style={{ fontSize: 13 }}>Batch payout · needs your sign-off</span>
          <span style={{ fontSize: 18 }}>
            <b>{rows.length} {rows.length === 1 ? "member" : "members"} · {formatMoney(cash)}</b> · {parts.join(" + ")}{inviteCredit ? ` · plus ${formatMoney(inviteCredit)} older invite bonus store credit` : ""} · {rows.filter((r) => r.method !== "store_credit" && !r.hold).length} cash, {rows.filter((r) => r.method === "store_credit" || r.hold).length} store credit (+{pctLabel(KEY_CONFIG.payouts.storeCreditBonus)})
          </span>
          <span className={live ? "a-gold" : "a-dim"} style={{ fontSize: 12 }}>
            {live ? "LIVE: approving sends cash through PayPal Payouts (PayPal + Venmo) and store credit through Shopify." : "Live payouts are off (KEY_PAYOUTS_LIVE is not “true”): approving records each item as “ready — pay by hand”. No money moves."}
          </span>
          {waiting.length ? (
            <span className="a-warn" style={{ fontSize: 13, fontWeight: 600 }}>
              {waiting.length} {waiting.length === 1 ? "creator is" : "creators are"} waiting on payout info ({formatMoney(waitingCash)}): approving skips them, keeps their money waiting and emails them a reminder. Set it below first if they told you.
            </span>
          ) : null}
        </div>
        <form action={approvePayAllAction}>
          <button type="submit" className="k-pill k-gold k-pill-gold" style={{ padding: "0 28px", width: "auto" }} disabled={!rows.length && !waiting.length}>Approve &amp; pay all</button>
        </form>
      </section>
      {waiting.length ? (
        <section className="flex flex-col" style={{ gap: 12 }}>
          <H2 sub="Not in the batch. Their money stays unpaid and goes out with the next batch once they pick, reply, or you set it here. Reminded by email at most once a day when you approve.">Waiting on <span className="k-it">payout info</span></H2>
          {waiting.map((r) => (
            <Card key={r.memberId}>
              <div className="flex flex-wrap items-start justify-between" style={{ gap: 12 }}>
                <span style={{ fontSize: 15 }}>
                  Waiting on payout info: <b>{r.handle}</b> · <b>{formatMoney(r.cashCents)}</b> · {reminded.get(r.memberId) ? `reminder sent ${day(reminded.get(r.memberId)!)}` : r.email ? "no reminder sent yet" : "no email on file: no reminder can go"}
                  {r.inviteCreditCents ? <span className="a-dim" style={{ fontSize: 12 }}> · their {formatMoney(r.inviteCreditCents)} older invite bonus (store credit) still goes out</span> : null}
                </span>
                <PayoutEditor key={sp.msg ?? ""} memberId={r.memberId} handle={r.handle} member={{ payoutMethod: r.method, payoutHandle: r.payoutHandle, verified: r.verified }} back="/key-admin/payouts" />
              </div>
            </Card>
          ))}
        </section>
      ) : null}
      <section className="flex flex-col" style={{ gap: 12 }}>
        <H2 sub={`Sales past the ${KEY_CONFIG.pendingHoldDays}-day hold · approved in-store video bonuses · approved quarterly and invite bonuses · refunds already netted out · under ${formatMoney(KEY_CONFIG.payouts.minPayoutCents)} rolls over`}>In this <span className="k-it">batch</span></H2>
        {!rows.length ? (
          <Empty>Nothing payable right now.</Empty>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ minWidth: 980 }}>
              <thead><tr><th>Member</th><th>How</th><th>To</th><th className="a-num">Earnings</th><th className="a-num">Bonuses</th><th className="a-num">Cash</th><th className="a-num">As credit</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.memberId}>
                    <td>
                      {r.handle}
                      {ownRates.has(r.memberId) ? <div className="a-gold" style={{ fontSize: 12 }}>Own rate: {ratesSummary(ownRates.get(r.memberId))}</div> : null}
                    </td>
                    <td>
                      {r.hold ? "Older invite bonus only" : METHOD[r.method] ?? r.method}
                      <PayoutEditor key={sp.msg ?? ""} memberId={r.memberId} handle={r.handle} member={{ payoutMethod: r.method, payoutHandle: r.payoutHandle, verified: r.verified }} back="/key-admin/payouts" />
                    </td>
                    <td className="a-mute" style={{ fontSize: 13 }}>{r.method === "store_credit" || r.hold ? r.email ?? "no email" : r.payoutHandle}</td>
                    <td className="a-num">
                      {formatMoney(r.commissionCents)}
                      {split.videoByMember.get(r.memberId) ? <div className="a-gold" style={{ fontSize: 12 }}>incl. {formatMoney(split.videoByMember.get(r.memberId)!)} in-store video</div> : null}
                      {split.rightsByMember.get(r.memberId) ? <div className="a-gold" style={{ fontSize: 12 }}>incl. {formatMoney(split.rightsByMember.get(r.memberId)!)} ad rights</div> : null}
                    </td>
                    <td className="a-num">
                      {r.bonusCents ? formatMoney(r.bonusCents) : "—"}
                      {r.inviteCashCents ? <div className="a-gold" style={{ fontSize: 12 }}>incl. {formatMoney(r.inviteCashCents)} invite bonus</div> : null}
                    </td>
                    <td className="a-num" style={{ fontWeight: 600 }}>{formatMoney(r.cashCents)}</td>
                    <td className="a-num">
                      {r.creditCents ? formatMoney(r.creditCents) : "—"}
                      {r.inviteCreditCents ? <div className="a-gold" style={{ fontSize: 12 }}>incl. {formatMoney(r.inviteCreditCents)} older invite bonus, store credit</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="flex flex-col" style={{ gap: 16 }}>
        <H2>Past <span className="k-it">batches</span></H2>
        {!batches.length && <Empty>No batches yet.</Empty>}
        {batches.map((b) => {
          const mine = items.filter((i) => i.p.batchId === b.id);
          return (
            <Card key={b.id}>
              <div className="flex flex-wrap items-center justify-between" style={{ gap: 12 }}>
                <span style={{ fontSize: 15 }}>
                  <b>{day(b.approvedAt)}</b> · {b.itemCount} members · {formatMoney(b.totalCashCents)} · <span className={b.status === "sent" ? "a-gold" : b.status === "failed" || b.status === "partial" ? "a-warn" : "a-mute"}>{b.status === "manual" ? "pay by hand" : b.status}</span>
                  <span className="a-dim" style={{ fontSize: 12 }}> · by {b.approvedBy}{b.providerBatchId ? ` · PayPal batch ${b.providerBatchId}` : ""}</span>
                </span>
                {b.providerBatchId && (
                  <form action={refreshBatchAction}>
                    <input type="hidden" name="rowId" value={b.id} />
                    <button type="submit" className="a-btn">Refresh PayPal status</button>
                  </form>
                )}
              </div>
              <div style={{ overflowX: "auto" }}>
                <table style={{ minWidth: 760 }}>
                  <thead><tr><th>Member</th><th>What</th><th>How</th><th className="a-num">Amount</th><th>Status</th><th className="a-num">Action</th></tr></thead>
                  <tbody>
                    {mine.map(({ p, tiktokHandle, igHandle, vanity }) => (
                      <tr key={p.id}>
                        <td>@{tiktokHandle ?? igHandle ?? vanity}</td>
                        <td className="a-mute" style={{ fontSize: 13 }}>{p.kind === "quarterly_bonus" ? `Quarterly bonus ${p.period ?? ""}` : p.kind === "invite_bonus" ? (p.cashCents > 0 ? "Invite bonus" : "Invite bonus · store credit") : "Earnings"}</td>
                        <td style={{ fontSize: 13 }}>{METHOD[p.method] ?? p.method}{p.handle && p.method !== "store_credit" ? ` · ${p.handle}` : ""}</td>
                        <td className="a-num">{p.method === "store_credit" ? `${formatMoney(p.creditCents)} credit` : formatMoney(p.cashCents)}</td>
                        <td className={p.status === "failed" ? "a-warn" : p.status === "sent" ? "a-gold" : ""} style={{ fontSize: 13 }}>
                          {STATUS[p.status] ?? p.status}
                          {p.message && <div className="a-dim" style={{ fontSize: 12 }}>{p.message}</div>}
                        </td>
                        <td className="a-num">
                          {p.status === "ready" || p.status === "failed" ? (
                            <form action={markPaidAction}>
                              <input type="hidden" name="rowId" value={p.id} />
                              <button type="submit" className="a-btn a-btn-gold">I paid this</button>
                            </form>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          );
        })}
      </section>
    </KeyAdminShell>
  );
}
