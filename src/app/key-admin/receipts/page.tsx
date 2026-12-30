import Link from "next/link";
import { requireTeamMember } from "@/lib/auth";
import { KEY_CONFIG } from "@/lib/key/config";
import { formatMoney } from "@/lib/key/money";
import { pctLabel } from "@/lib/key/bigwin";
import { rateLabel } from "@/lib/key/rates";
import { miniRoute, REVIEW_REASON_LABEL } from "@/lib/key/receipts";
import { isRenderableImage, UPLOAD_FAILED, keyShopify } from "@/lib/key/adapters";
import { ImageViewer } from "../image-viewer";
import { listReceipts, miniBudgetNow, minisToShip } from "@/lib/key/sales-service";
import { miniClaimAction, miniShippedAction, reviewReceiptAction } from "../actions";
import { Empty, KeyAdminShell, Stat, day } from "../admin-shell";

export const dynamic = "force-dynamic";

const TABS = ["pending", "minis", "approved", "rejected", "duplicate"] as const;
const addr = (s: Record<string, string | null> | null) => (s && miniRoute(s) === "hand_ship" ? [s.name, s.address1, s.address2, `${s.city ?? ""}, ${s.province ?? ""} ${s.zip ?? ""}`].filter(Boolean).join(" · ") : "Shopper adds it at Shopify checkout");

/** Ulta receipts: review queue, and the minis to ship. */
export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<{ tab?: string; msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const tab = (TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as (typeof TABS)[number]) : "pending";
  const [budget, rows, minis] = await Promise.all([miniBudgetNow(), tab === "minis" ? Promise.resolve([]) : listReceipts(tab), tab === "minis" ? minisToShip() : Promise.resolve([])]);
  return (
    <KeyAdminShell active="/key-admin/receipts" eyebrow="Review" msg={sp.msg} title={<>Ulta <span className="k-it">receipts.</span></>}>
      <nav aria-label="Receipt lists" className="b-subs">
        {TABS.map((t) => (
          <Link key={t} href={`/key-admin/receipts?tab=${t}`} className="a-chip" aria-current={tab === t ? "true" : undefined}>
            {t === "pending" ? "To review" : t === "minis" ? "Minis" : t[0].toUpperCase() + t.slice(1)}
          </Link>
        ))}
      </nav>
      {tab === "minis" ? (
        !minis.length ? (
          <Empty>No minis waiting.</Empty>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="b-stack" style={{ minWidth: 760 }}>
              <thead><tr><th>Mini</th><th>How it reaches them</th><th>Email</th><th>Approved</th><th className="a-num">Action</th></tr></thead>
              <tbody>
                {minis.map((r) => {
                  const handShip = miniRoute(r.shipTo) === "hand_ship";
                  return (
                    <tr key={r.id}>
                      <td>{r.miniPick ?? "—"}</td>
                      <td data-label="How it reaches them" style={{ fontSize: 13 }}>
                        {handShip ? (
                          <>Ship by hand · {addr(r.shipTo as Record<string, string | null> | null)}</>
                        ) : (
                          <span className="flex flex-col" style={{ gap: 2 }}>
                            <span>{r.miniInvoiceUrl ? `Claim link ${r.miniDraftOrderName ?? "made"} · ${r.miniEmailedAt ? `emailed ${day(r.miniEmailedAt)}` : "not emailed yet"}` : "No claim link yet"}</span>
                            {r.miniNote && <span className="a-warn" style={{ fontSize: 12 }}>{r.miniNote}</span>}
                          </span>
                        )}
                      </td>
                      <td data-label="Email" className="a-mute" style={{ fontSize: 13 }}>{r.shopperEmail}</td>
                      <td data-label="Approved" className="a-mute" style={{ fontSize: 13 }}>{day(r.reviewedAt)}</td>
                      <td className="a-num">
                        <span className="flex flex-wrap justify-end" style={{ gap: 6 }}>
                          {!handShip && !r.miniEmailedAt && (
                            <form action={miniClaimAction}>
                              <input type="hidden" name="rowId" value={r.id} />
                              <button className="a-btn" type="submit">{r.miniInvoiceUrl ? "Email the link" : "Make link + email"}</button>
                            </form>
                          )}
                          <form action={miniShippedAction}>
                            <input type="hidden" name="rowId" value={r.id} />
                            <button className="a-btn a-btn-gold" type="submit">{handShip ? "Mark shipped" : "Done"}</button>
                          </form>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : !rows.length ? (
        <Empty>Nothing here.</Empty>
      ) : (
        <ul className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 16 }}>
          {rows.map(({ r, handle, reasons, earnedCents, earnedOnCents, wouldEarnCents, wouldEarnRate }) => {
            const ocr = (r.ocr ?? {}) as { provider?: string; confidence?: number; lbhItems?: Array<{ description: string; quantity: number }> };
            return (
              <li key={r.id} className="a-card flex flex-wrap" style={{ gap: "14px 24px", overflowWrap: "anywhere" }}>
                <div className="flex flex-col" style={{ gap: 6, flex: "1 1 260px", minWidth: 0 }}>
                  <b className="b-who">For {handle}</b>
                  <span className="a-mute" style={{ fontSize: 13 }}>
                    Receipt {r.receiptNumber ?? "?"} · store {r.storeNumber ?? "?"} · {r.purchaseDate ?? "no date"}
                  </span>
                  <span style={{ fontSize: 14 }}>
                    {r.bottles} {r.bottles === 1 ? "bottle" : "bottles"} · {r.totalCents != null ? formatMoney(r.totalCents) : "no price"}
                  </span>
                  {tab === "pending" && (
                    <span className="a-gold" style={{ fontSize: 13 }}>
                      Approve and {handle} earns {formatMoney(wouldEarnCents)} ({rateLabel(wouldEarnRate)}{wouldEarnRate !== KEY_CONFIG.ultaReceiptCommissionRate ? ", their own rate," : ""} of {r.totalCents != null ? "the receipt" : `${formatMoney(r.bottles * KEY_CONFIG.receipts.fallbackBottleNetCents)}, the stand-in price`})
                    </span>
                  )}
                  {tab === "approved" && earnedCents != null && (
                    <span className="a-gold" style={{ fontSize: 13 }}>
                      {handle} earned {formatMoney(earnedCents)}{earnedOnCents ? ` (${pctLabel(earnedCents / earnedOnCents)} of ${formatMoney(earnedOnCents)})` : ""}
                    </span>
                  )}
                  <span className="a-dim" style={{ fontSize: 12 }}>
                    Reader: {ocr.provider === "claude" ? `Claude, ${Math.round((ocr.confidence ?? 0) * 100)}% sure${ocr.lbhItems?.length ? ` · saw ${ocr.lbhItems.map((i) => `${i.quantity}× ${i.description}`).join(", ")}` : " · saw no LBH item"}` : "off — read the photo"}
                  </span>
                  {isRenderableImage(r.imageUrl) ? (
                    <span style={{ fontSize: 13 }}><ImageViewer url={r.imageUrl} label="Receipt photo">Open the photo →</ImageViewer></span>
                  ) : (
                    <span className="a-dim" style={{ fontSize: 12 }}>{r.imageUrl === UPLOAD_FAILED ? "Photo didn't upload: ask the shopper for it before approving" : "Photo not stored (mock storage)"}</span>
                  )}
                </div>
                <div className="flex flex-col" style={{ gap: 6, flex: "1 1 260px", minWidth: 0 }}>
                  <span style={{ fontSize: 13 }}>Mini: {r.miniPick ?? "—"} · {r.miniStatus === "to_ship" ? (miniRoute(r.shipTo) === "hand_ship" ? "will ship" : "claim link on approval") : r.miniStatus === "invited" ? `claim link ${r.miniEmailedAt ? "emailed" : "made"}` : r.miniStatus === "shipped" ? "shipped" : "no mini"}</span>
                  <span className="a-mute" style={{ fontSize: 13 }}>{addr(r.shipTo as Record<string, string | null> | null)}</span>
                  <span className="a-mute" style={{ fontSize: 13 }}>{r.shopperEmail}</span>
                  {reasons.map((x) => (
                    <span key={x} className="a-warn" style={{ fontSize: 12 }}>Why it needs you: {REVIEW_REASON_LABEL[x] ?? x}</span>
                  ))}
                  {r.autoApproved && <span className="a-dim" style={{ fontSize: 12 }}>Auto-approved</span>}
                </div>
                {tab === "pending" && (
                  <form action={reviewReceiptAction} className="flex flex-wrap items-center" style={{ gap: 8 }}>
                    <input type="hidden" name="rowId" value={r.id} />
                    <label className="flex items-center a-mute" style={{ gap: 6, fontSize: 12 }}>
                      Bottles
                      <input name="bottles" type="number" min={1} max={20} className="a-input a-input-sm" style={{ width: 64 }} defaultValue={r.bottles} />
                    </label>
                    <label className="flex items-center a-mute" style={{ gap: 6, fontSize: 12 }}>
                      LBH $
                      <input name="total" inputMode="decimal" className="a-input a-input-sm" style={{ width: 90 }} defaultValue={r.totalCents != null ? (r.totalCents / 100).toFixed(2) : ""} placeholder="38.00" />
                    </label>
                    <label className="flex items-center a-mute" style={{ gap: 6, fontSize: 12 }}>
                      Mini
                      <select name="mini" className="a-input a-input-sm" style={{ width: 160 }} defaultValue={r.miniStatus === "to_ship" ? "ship" : "none"}>
                        <option value="ship">{miniRoute(r.shipTo) === "hand_ship" ? "Ship it" : "Email claim link"}</option>
                        <option value="none">No mini</option>
                      </select>
                    </label>
                    <span className="b-actions" style={{ flex: "1 1 100%" }}>
                      <button className="b-btn b-btn-yes" name="decision" value="approve" type="submit">Approve</button>
                      <button className="b-btn" name="decision" value="reject" type="submit">Reject</button>
                    </span>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <details className="b-more">
        <summary>Receipt rules and mini budget</summary>
        <section className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 24 }}>
          <Stat label="Mini budget · this month" value={budget.capCents ? formatMoney(budget.leftCents, { whole: true }) : "No cap"} sub={budget.capCents ? `left of ${formatMoney(budget.capCents, { whole: true })} · ${formatMoney(KEY_CONFIG.receipts.miniCostCents)} per mini` : "set receipts.monthlyMiniBudgetCents"} />
          <Stat label="Auto-approve" value={formatMoney(KEY_CONFIG.receipts.autoApproveMaxCents, { whole: true })} sub="complete receipts at or under this clear on their own" />
          <Stat label="Rules" value="1 × 1" sub="one per receipt, one mini per person (by email)" />
          <Stat label="Mini claim links" value={keyShopify().live ? "Live" : "On hold"} sub={keyShopify().live ? "approved receipts get a $0 Shopify link by email" : "Shopify is mocked: no link is made and no email goes out"} />
          <Stat label="Creator earns" value={pctLabel(KEY_CONFIG.ultaReceiptCommissionRate)} sub={`of the receipt amount, credited when you approve · link and code sales stay ${pctLabel(KEY_CONFIG.commissionRate)}`} />
        </section>
      </details>
    </KeyAdminShell>
  );
}
