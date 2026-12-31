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
import { SubmitOnce } from "@/components/key/key-client";
import { approvePayAllAction, markPaidAction, memberPaidByHandAction, refreshBatchAction, undoPaidByHandAction } from "../actions";
import { Card, Empty, Info, KeyAdminShell, day } from "../admin-shell";
import { PayoutEditor } from "../payout-editor";

export const dynamic = "force-dynamic";

const METHOD: Record<string, string> = { paypal: "PayPal", venmo: "Venmo", store_credit: "Store credit" };
const STATUS: Record<string, string> = { sent: "Sent", ready: "Ready — pay by hand", failed: "Failed", approved: "Approved", pending: "Waiting", undone: "Undone" };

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
  const cashCount = rows.filter((r) => r.method !== "store_credit" && !r.hold).length;
  const creditCount = rows.filter((r) => r.method === "store_credit" || r.hold).length;
  return (
    <KeyAdminShell active="/key-admin/payouts" eyebrow="Pay" msg={sp.msg} title={<>Pay <span className="k-it">creators.</span></>}>
      <section className="b-item" aria-label="Ready to pay">
        <div className="flex flex-col" style={{ gap: 6 }}>
          <span className="b-h">Ready to pay</span>
          <span className="b-big" style={{ fontSize: 56 }}>{formatMoney(cash)}</span>
          <span className="b-ctx">
            {rows.length ? `${rows.length} ${rows.length === 1 ? "creator" : "creators"} · ${cashCount} by PayPal or Venmo, ${creditCount} as store credit` : "Nothing to pay right now."}
          </span>
          {waiting.length ? (
            <span className="a-warn" style={{ fontSize: 15, fontWeight: 600 }}>
              {waiting.length} more {waiting.length === 1 ? "is" : "are"} waiting on payout info ({formatMoney(waitingCash)}). They are skipped and get a reminder email.
            </span>
          ) : null}
        </div>
        <form action={approvePayAllAction}>
          <button type="submit" className="b-btn b-btn-yes" style={{ minHeight: 60, fontSize: 17 }} disabled={!rows.length && !waiting.length}>Approve &amp; pay all</button>
        </form>
        <span className={live ? "a-gold" : "a-dim"} style={{ fontSize: 13 }}>
          {live ? "Live: this sends real money through PayPal (PayPal + Venmo) and store credit through Shopify." : "Test mode: no money moves. Each one is marked “ready — pay by hand”."}
        </span>
        <Info label="What's in this total">
          {parts.join(" + ")}
          {inviteCredit ? ` · plus ${formatMoney(inviteCredit)} older invite bonus store credit` : ""}. Store credit gets +{pctLabel(KEY_CONFIG.payouts.storeCreditBonus)}. Counted: sales past the {KEY_CONFIG.pendingHoldDays}-day hold, approved in-store video bonuses, approved quarterly and invite bonuses, refunds already netted out. Under {formatMoney(KEY_CONFIG.payouts.minPayoutCents)} rolls over.
        </Info>
      </section>
      {waiting.length ? (
        <section className="flex flex-col" style={{ gap: 12 }}>
          <h2 className="b-h">Waiting on payout info</h2>
          {waiting.map((r) => (
            <div key={r.memberId} className="b-item b-urgent">
              <div className="flex flex-wrap items-baseline justify-between" style={{ gap: "4px 12px" }}>
                <span className="b-who">{r.handle}</span>
                <span className="k-ser" style={{ fontSize: 30, lineHeight: 1 }}>{formatMoney(r.cashCents)}</span>
              </div>
              <span className="b-ctx">
                {/* Waiting on payout info: their money stays unpaid until they pick, reply, or you set it here. */}
                {reminded.get(r.memberId) ? `Reminder sent ${day(reminded.get(r.memberId)!)}` : r.email ? "No reminder sent yet" : "No email on file: no reminder can go"}
                {r.inviteCreditCents ? <span className="a-dim" style={{ fontSize: 13 }}> · their {formatMoney(r.inviteCreditCents)} older invite bonus (store credit) still goes out</span> : null}
              </span>
              <PayoutEditor key={sp.msg ?? ""} memberId={r.memberId} handle={r.handle} member={{ payoutMethod: r.method, payoutHandle: r.payoutHandle, verified: r.verified }} back="/key-admin/payouts" />
            </div>
          ))}
          <Info label="What happens to their money">Not in the batch. Their money stays unpaid and goes out with the next batch once they pick, reply, or you set it here. Reminded by email at most once a day when you approve.</Info>
        </section>
      ) : null}
      <section className="flex flex-col" style={{ gap: 12 }}>
        <h2 className="b-h">In this batch</h2>
        {!rows.length ? (
          <Empty>Nothing payable right now.</Empty>
        ) : (
          <ul className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 10 }}>
            {rows.map((r) => (
              <li key={r.memberId} className="b-item" style={{ gap: 8 }}>
                <div className="flex flex-wrap items-baseline justify-between" style={{ gap: "4px 12px" }}>
                  <b style={{ fontSize: 18 }}>{r.handle}</b>
                  <span className="k-ser a-gold" style={{ fontSize: 30, lineHeight: 1 }}>{(r.method === "store_credit" || r.hold) && r.creditCents ? `${formatMoney(r.creditCents)} credit` : formatMoney(r.cashCents)}</span>
                </div>
                <span className="b-ctx" style={{ fontSize: 14 }}>
                  {r.hold ? "Older invite bonus only" : METHOD[r.method] ?? r.method} · {r.method === "store_credit" || r.hold ? r.email ?? "no email" : r.payoutHandle}
                </span>
                {ownRates.has(r.memberId) ? <span className="a-gold" style={{ fontSize: 13 }}>Own rate: {ratesSummary(ownRates.get(r.memberId))}</span> : null}
                {!r.hold && (
                  <form action={memberPaidByHandAction}>
                    <input type="hidden" name="rowId" value={r.memberId} />
                    <input type="hidden" name="cashCents" value={r.cashCents} />
                    <input type="hidden" name="creditCents" value={r.creditCents} />
                    <SubmitOnce className="a-btn">I already paid this</SubmitOnce>
                  </form>
                )}
                <details className="b-more">
                  <summary>Details</summary>
                  <div className="b-more-body">
                    <div className="b-kv">
                      <div>
                        <span>Earnings</span>
                        {formatMoney(r.commissionCents)}
                        {split.videoByMember.get(r.memberId) ? <span className="a-gold" style={{ fontSize: 12 }}>incl. {formatMoney(split.videoByMember.get(r.memberId)!)} in-store video</span> : null}
                        {split.rightsByMember.get(r.memberId) ? <span className="a-gold" style={{ fontSize: 12 }}>incl. {formatMoney(split.rightsByMember.get(r.memberId)!)} ad rights</span> : null}
                      </div>
                      <div>
                        <span>Bonuses</span>
                        {r.bonusCents ? formatMoney(r.bonusCents) : "—"}
                        {r.inviteCashCents ? <span className="a-gold" style={{ fontSize: 12 }}>incl. {formatMoney(r.inviteCashCents)} invite bonus</span> : null}
                      </div>
                      <div>
                        <span>Cash</span>
                        <b>{formatMoney(r.cashCents)}</b>
                      </div>
                      <div>
                        <span>As credit</span>
                        {r.creditCents ? formatMoney(r.creditCents) : "—"}
                        {r.inviteCreditCents ? <span className="a-gold" style={{ fontSize: 12 }}>incl. {formatMoney(r.inviteCreditCents)} older invite bonus, store credit</span> : null}
                      </div>
                    </div>
                    <PayoutEditor key={sp.msg ?? ""} memberId={r.memberId} handle={r.handle} member={{ payoutMethod: r.method, payoutHandle: r.payoutHandle, verified: r.verified }} back="/key-admin/payouts" />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="flex flex-col" style={{ gap: 16 }}>
        <h2 className="b-h">Past batches</h2>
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
                <table className="b-stack" style={{ minWidth: 760 }}>
                  <thead><tr><th>Member</th><th>What</th><th>How</th><th className="a-num">Amount</th><th>Status</th><th className="a-num">Action</th></tr></thead>
                  <tbody>
                    {mine.map(({ p, tiktokHandle, igHandle, vanity }) => (
                      <tr key={p.id}>
                        <td style={{ fontWeight: 600 }}>@{tiktokHandle ?? igHandle ?? vanity}</td>
                        <td className="a-mute" style={{ fontSize: 13 }} data-label="What">{p.kind === "quarterly_bonus" ? `Quarterly bonus ${p.period ?? ""}` : p.kind === "invite_bonus" ? (p.cashCents > 0 ? "Invite bonus" : "Invite bonus · store credit") : "Earnings"}</td>
                        <td style={{ fontSize: 13 }} data-label="How">{METHOD[p.method] ?? p.method}{p.handle && p.method !== "store_credit" ? ` · ${p.handle}` : ""}</td>
                        <td className="a-num" data-label="Amount">{p.method === "store_credit" ? `${formatMoney(p.creditCents)} credit` : formatMoney(p.cashCents)}</td>
                        <td className={p.status === "failed" ? "a-warn" : p.status === "sent" ? "a-gold" : ""} style={{ fontSize: 13 }} data-label="Status">
                          {STATUS[p.status] ?? p.status}
                          {p.message && <div className="a-dim" style={{ fontSize: 12 }}>{p.message}</div>}
                        </td>
                        <td className="a-num">
                          {p.status === "ready" || p.status === "failed" ? (
                            <form action={markPaidAction}>
                              <input type="hidden" name="rowId" value={p.id} />
                              <button type="submit" className="a-btn a-btn-gold">I paid this</button>
                            </form>
                          ) : p.status === "sent" && p.kind === "earnings" && p.message?.startsWith("Paid by hand · ") ? (
                            <form action={undoPaidByHandAction}>
                              <input type="hidden" name="rowId" value={p.id} />
                              <SubmitOnce className="a-btn">Undo: I didn&apos;t pay this</SubmitOnce>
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
