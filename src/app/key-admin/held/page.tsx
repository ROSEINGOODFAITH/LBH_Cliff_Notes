import Link from "next/link";
import { requireTeamMember } from "@/lib/auth";
import { KEY_CONFIG } from "@/lib/key/config";
import { holdReasonLabel } from "@/lib/key/leak";
import { formatMoney } from "@/lib/key/money";
import { codeUsage, heldSalesCount, listHeldSales } from "@/lib/key/sales-service";
import { reviewHeldAction } from "../actions";
import { Card, Empty, H2, Info, KeyAdminShell, day, no4 } from "../admin-shell";

export const dynamic = "force-dynamic";

/** Per-code usage: daily code-only uses against the spike line, with the day a spike starts marked. */
async function CodeUsage({ code }: { code: string }) {
  const u = await codeUsage(code, 30);
  const max = Math.max(1, ...u.days.map((d) => Math.max(d.uses, d.threshold)));
  return (
    <Card title={`Code ${code}`} sub={u.spikeStart ? `Spike starts ${u.spikeStart}` : "No spike in the last 30 days"}>
      <div role="img" aria-label={`Daily code-only uses of ${code} over the last 30 days${u.spikeStart ? `; spike starts ${u.spikeStart}` : ""}`} className="flex items-end" style={{ gap: 3, height: 120 }}>
        {u.days.map((d) => (
          <div key={d.day} title={`${d.day}: ${d.uses} code-only · ${d.withLink} with link · normal up to ${d.threshold}`} style={{ flex: 1, height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", position: "relative" }}>
            <div style={{ position: "absolute", left: 0, right: 0, bottom: `${(d.threshold / max) * 100}%`, borderTop: "1px dashed #5a5148" }} />
            <div style={{ height: `${(d.uses / max) * 100}%`, minHeight: d.uses ? 2 : 0, borderRadius: 3, background: d.spike ? "#f0a58f" : "#e6c780", outline: d.day === u.spikeStart ? "2px solid #f0a58f" : undefined, outlineOffset: 2 }} />
          </div>
        ))}
      </div>
      <div className="flex justify-between a-dim" style={{ fontSize: 11 }}>
        <span>{u.days[0]?.day}</span>
        <span>days are UTC days, as the spike check counts them · dashed line = normal ceiling ({KEY_CONFIG.leakProtection.spikeMultiplier}× the {KEY_CONFIG.leakProtection.trailingDays}-day average, never under {KEY_CONFIG.leakProtection.spikeMinDailyUses}/day)</span>
        <span>{u.days[u.days.length - 1]?.day}</span>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table>
          <thead>
            <tr>
              <th>Day (UTC)</th>
              <th className="a-num">Code only</th>
              <th className="a-num">With link</th>
              <th className="a-num">Normal up to</th>
              <th className="a-num">Held</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {u.days.filter((d) => d.uses || d.withLink).reverse().map((d) => (
              <tr key={d.day}>
                <td>{d.day}</td>
                <td className={`a-num ${d.spike ? "a-warn" : ""}`}>{d.uses}</td>
                <td className="a-num">{d.withLink}</td>
                <td className="a-num a-mute">{d.threshold}</td>
                <td className="a-num">{d.held || "—"}</td>
                <td className="a-warn" style={{ fontSize: 12 }}>{d.day === u.spikeStart ? "Spike starts here" : d.spike ? "Spike" : ""}</td>
              </tr>
            ))}
            {!u.days.some((d) => d.uses || d.withLink) && <tr><td colSpan={6} className="a-mute">No orders on this code in the last 30 days.</td></tr>}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Held sales queue: code-only orders flagged by the leaked-code rules. Approve → credit. Reject → no credit. */
export default async function HeldPage({ searchParams }: { searchParams: Promise<{ msg?: string; code?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const [rows, count] = await Promise.all([listHeldSales(), heldSalesCount()]);
  const code = sp.code && /^[A-Z0-9]{3,30}$/.test(sp.code) ? sp.code : null;
  return (
    <KeyAdminShell active="/key-admin/held" eyebrow="Review" msg={sp.msg} badges={{ "/key-admin/held": count }} title={<>Held <span className="k-it">sales.</span></>}>
      <Info label="Why a sale gets held">
        The code gives the discount, the link gives the credit. Orders that came through a creator&apos;s link are credited automatically. Code-only orders are credited too, unless they look like a leak: the shopper came from a coupon site, or the code is suddenly being used far more than normal. Those wait here. Nothing held counts toward bottles, earnings, the leaderboard or the bonus until you approve it.
      </Info>
      <section className="flex flex-col" style={{ gap: 12 }}>
        <h2 className="b-h">{rows.length} waiting</h2>
        {!rows.length ? (
          <Empty>Nothing held. Every recent sale was credited.</Empty>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="b-stack" style={{ minWidth: 900 }}>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Member</th>
                  <th>Code</th>
                  <th>Why it was held</th>
                  <th>Came from</th>
                  <th className="a-num">Bottles</th>
                  <th className="a-num">Net</th>
                  <th className="a-num">Commission</th>
                  <th className="a-num">Decide</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ sale, handle, memberNo, reasons }) => (
                  <tr key={sale.id}>
                    <td>
                      {sale.orderName ?? `#${sale.externalId}`}
                      <div className="a-dim" style={{ fontSize: 12 }}>{day(sale.orderedAt)}</div>
                    </td>
                    <td data-label="Creator">{no4(memberNo)} · {handle}</td>
                    <td data-label="Code">{sale.code ? <Link href={`/key-admin/held?code=${sale.code}#usage`}>{sale.code}</Link> : "—"}</td>
                    <td data-label="Why it was held" className="a-warn" style={{ fontSize: 13 }}>{reasons.map((r, i) => <div key={i}>{holdReasonLabel(r)}</div>)}</td>
                    <td data-label="Came from" className="a-mute" style={{ fontSize: 12, maxWidth: 220, overflowWrap: "anywhere" }}>{sale.referrer ?? sale.landingSite ?? "unknown"}</td>
                    <td data-label="Bottles" className="a-num">{sale.bottles}</td>
                    <td data-label="Sale" className="a-num">{formatMoney(sale.netCents)}</td>
                    <td data-label="They would earn" className="a-num">{formatMoney(sale.commissionCents)}</td>
                    <td className="a-num">
                      <form action={reviewHeldAction} className="flex justify-end" style={{ gap: 8 }}>
                        <input type="hidden" name="rowId" value={sale.id} />
                        <button className="a-btn a-btn-gold a-btn-lg" name="decision" value="approve" type="submit" aria-label={`Approve ${sale.orderName ?? sale.externalId}: credit ${handle}`}>Count it</button>
                        <button className="a-btn a-btn-lg" name="decision" value="reject" type="submit" aria-label={`Reject ${sale.orderName ?? sale.externalId}: no credit`}>Don&apos;t count</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section id="usage" className="flex flex-col" style={{ gap: 12 }}>
        <H2 sub="Tap a code in the queue, or look one up">Code <span className="k-it">usage</span></H2>
        <form method="get" className="flex flex-wrap items-end" style={{ gap: 10 }}>
          <label className="a-label">
            Code
            <input className="a-input a-input-sm" style={{ width: 200, textTransform: "uppercase" }} name="code" defaultValue={code ?? ""} placeholder="JULES3" pattern="[A-Za-z0-9]{3,30}" />
          </label>
          <button type="submit" className="a-btn a-btn-gold a-btn-lg">Show usage</button>
          <Link href="/key-admin/codes" className="a-btn a-btn-lg">Disable or rotate a code →</Link>
        </form>
        {code && <CodeUsage code={code} />}
      </section>
    </KeyAdminShell>
  );
}
