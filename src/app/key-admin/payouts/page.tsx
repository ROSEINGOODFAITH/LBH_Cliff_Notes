import { requireTeamMember } from "@/lib/auth";
import { KEY_CONFIG } from "@/lib/key/config";
import { pctLabel } from "@/lib/key/bigwin";
import { formatMoney } from "@/lib/key/money";
import { payoutsLive } from "@/lib/key/adapters";
import { listBatchItems, listBatches, payoutPreview } from "@/lib/key/payout-service";
import { approvePayAllAction, markPaidAction, refreshBatchAction } from "../actions";
import { Card, Empty, H2, KeyAdminShell, day } from "../admin-shell";

export const dynamic = "force-dynamic";

const METHOD: Record<string, string> = { paypal: "PayPal", venmo: "Venmo", store_credit: "Store credit" };
const STATUS: Record<string, string> = { sent: "Sent", ready: "Ready — pay by hand", failed: "Failed", approved: "Approved", pending: "Waiting" };

/** Payouts: the batch waiting for sign-off, then every batch with its per-item status. */
export default async function PayoutsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const [rows, batches] = await Promise.all([payoutPreview(), listBatches()]);
  const items = await listBatchItems(batches.map((b) => b.id));
  const cash = rows.reduce((s, r) => s + r.cashCents, 0);
  const sales = rows.reduce((s, r) => s + r.salesNetCents, 0);
  const live = payoutsLive();
  return (
    <KeyAdminShell active="/key-admin/payouts" eyebrow="Payouts" msg={sp.msg} title={<>Approve &amp; <span className="k-it">pay.</span></>}>
      <section className="a-card flex flex-wrap items-center justify-between" style={{ gap: 16, padding: "20px 22px" }}>
        <div className="flex flex-col" style={{ gap: 4 }}>
          <span className="a-mute" style={{ fontSize: 13 }}>Batch payout · needs your sign-off</span>
          <span style={{ fontSize: 18 }}>
            <b>{rows.length} {rows.length === 1 ? "member" : "members"} · {formatMoney(cash)}</b> · {pctLabel(KEY_CONFIG.commissionRate)} of {formatMoney(sales)} in sales{rows.some((r) => r.bonusCents) ? ` + ${formatMoney(rows.reduce((s, r) => s + r.bonusCents, 0))} quarterly bonus` : ""} · {rows.filter((r) => r.method !== "store_credit").length} cash, {rows.filter((r) => r.method === "store_credit").length} store credit (+{pctLabel(KEY_CONFIG.payouts.storeCreditBonus)})
          </span>
          <span className={live ? "a-gold" : "a-dim"} style={{ fontSize: 12 }}>
            {live ? "LIVE: approving sends cash through PayPal Payouts (PayPal + Venmo) and store credit through Shopify." : "Live payouts are off (KEY_PAYOUTS_LIVE is not “true”): approving records each item as “ready — pay by hand”. No money moves."}
          </span>
        </div>
        <form action={approvePayAllAction}>
          <button type="submit" className="k-pill k-gold k-pill-gold" style={{ padding: "0 28px", width: "auto" }} disabled={!rows.length}>Approve &amp; pay all</button>
        </form>
      </section>
      <section className="flex flex-col" style={{ gap: 12 }}>
        <H2 sub={`Sales past the ${KEY_CONFIG.pendingHoldDays}-day hold · refunds already netted out · under ${formatMoney(KEY_CONFIG.payouts.minPayoutCents)} rolls over`}>In this <span className="k-it">batch</span></H2>
        {!rows.length ? (
          <Empty>Nothing payable right now.</Empty>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ minWidth: 820 }}>
              <thead><tr><th>Member</th><th>How</th><th>To</th><th className="a-num">Commission</th><th className="a-num">Bonus</th><th className="a-num">Cash</th><th className="a-num">As credit</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.memberId}>
                    <td>{r.handle}</td>
                    <td>{METHOD[r.method] ?? r.method}</td>
                    <td className={r.method !== "store_credit" && !r.payoutHandle ? "a-warn" : "a-mute"} style={{ fontSize: 13 }}>{r.method === "store_credit" ? r.email ?? "no email" : r.payoutHandle ?? "nothing on file — will be pay by hand"}</td>
                    <td className="a-num">{formatMoney(r.commissionCents)}</td>
                    <td className="a-num">{r.bonusCents ? formatMoney(r.bonusCents) : "—"}</td>
                    <td className="a-num" style={{ fontWeight: 600 }}>{formatMoney(r.cashCents)}</td>
                    <td className="a-num">{r.creditCents ? formatMoney(r.creditCents) : "—"}</td>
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
                        <td className="a-mute" style={{ fontSize: 13 }}>{p.kind === "quarterly_bonus" ? `Quarterly bonus ${p.period ?? ""}` : "Earnings"}</td>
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
