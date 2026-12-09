import Link from "next/link";
import { requireTeamMember } from "@/lib/auth";
import { KEY_CONFIG } from "@/lib/key/config";
import { pctLabel } from "@/lib/key/bigwin";
import { potRateLabel } from "@/lib/key/bonus";
import { keyDay } from "@/lib/key/time";
import { formatMoney } from "@/lib/key/money";
import { listDrops, nextDropNumber } from "@/lib/key/service";
import { closeDropAction, createDropAction } from "../actions";
import { Empty, H2, KeyAdminShell } from "../admin-shell";
import { SubmitOnce } from "@/components/key/key-client";

export const dynamic = "force-dynamic";

function Legend({ n, children }: { n: number; children: string }) {
  return (
    <legend className="flex items-baseline" style={{ paddingBottom: 12, gap: 10 }}>
      <span className="k-ser k-it k-goldt" style={{ fontSize: 22 }}>{n}</span>
      <span style={{ fontSize: 15, fontWeight: 600, color: "#f2e8d5" }}>{children}</span>
    </legend>
  );
}
const fs = (first?: boolean) => ({ margin: 0, padding: first ? 0 : "20px 0 0", border: 0, borderTop: first ? undefined : "1px solid #2a2622" }) as const;

/** Drop Builder: "Seal a new Drop." Sealing pins it in The Lounge and lights the alert badge. */
export default async function DropsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const [drops, nextNo] = await Promise.all([listDrops(), nextDropNumber()]);
  const no = String(nextNo).padStart(2, "0");
  const c = KEY_CONFIG;
  return (
    <KeyAdminShell active="/key-admin/drops" eyebrow="Drop Builder" msg={sp.msg} title={<>Seal a <span className="k-it">new Drop.</span></>} aside={<span className="a-mute" style={{ fontSize: 13 }}>Plug-and-play for every launch and Ulta push</span>}>
      <div className="flex flex-wrap items-start" style={{ gap: 32 }}>
        <form action={createDropAction} className="flex flex-col" style={{ flex: "999 1 560px", minWidth: 0, gap: 26 }}>
          <fieldset style={fs(true)}>
            <Legend n={1}>Product</Legend>
            <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
              {c.scents.map((s, i) => (
                <label key={s.name} style={{ display: "block" }}>
                  <input className="k-sr" type="radio" name="product" value={s.name} defaultChecked={i === 0} required />
                  <span className="a-pick">
                    <span className="k-ser k-it" style={{ fontSize: 22 }}>{s.name}</span>
                    <span className="a-mute" style={{ fontSize: 12 }}>Ulta + DTC</span>
                  </span>
                </label>
              ))}
            </div>
            <label className="a-label" style={{ paddingTop: 12 }}>
              Drop name (optional — defaults to the product)
              <input className="a-input" name="name" placeholder="Ulta Holiday" maxLength={60} />
            </label>
          </fieldset>
          <fieldset style={fs()}>
            <Legend n={2}>The money</Legend>
            <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
              <label className="a-label">Commission %<input className="a-input" value={`${pctLabel(c.commissionRate)} link · ${pctLabel(c.ultaReceiptCommissionRate)} Ulta receipt`} readOnly aria-describedby="rules" /></label>
              <label className="a-label">Budget cap<input className="a-input" name="budgetCap" placeholder="$6,000" inputMode="decimal" /></label>
              <label className="a-label">Store credit bonus<input className="a-input" value={`+${pctLabel(c.payouts.storeCreditBonus)}`} readOnly aria-describedby="rules" /></label>
            </div>
            <div id="rules" className="a-mute" style={{ marginTop: 12, padding: "14px 16px", borderRadius: 14, background: "#141210", fontSize: 13, lineHeight: "19px" }}>
              <b style={{ color: "#f2e8d5" }}>Program rules · same for every Drop.</b> Commission and the store credit bonus come from the config file. The pot (quarterly bonus): {potRateLabel()} of army sales plus any top-up you add, split among the top {c.quarterlyBonus.topN} sellers who sold at least one bottle. The Big Win: unlocks at {c.bigWin.unlockBottles.toLocaleString("en-US")} army bottles, cap {pctLabel(c.bigWin.hardCapPct)}. One Ulta receipt bottle = one bottle. The budget cap is a note for you — it does not stop payouts.
            </div>
          </fieldset>
          <fieldset className="flex flex-col" style={{ ...fs(), gap: 12 }}>
            <Legend n={3}>Where and who</Legend>
            <div className="flex items-center justify-between" style={{ gap: 16, padding: "16px 18px", borderRadius: 18, background: "#141210" }}>
              <div className="flex flex-col" style={{ gap: 3 }}>
                <span id="ulta-only" style={{ fontSize: 15, fontWeight: 600 }}>Ulta push</span>
                <span className="a-mute" style={{ fontSize: 13 }}>Tells members to film it at Ulta and send fans to the Receipt Drop. Link orders still count.</span>
              </div>
              <span className="a-switch"><input type="checkbox" name="ultaOnly" role="switch" aria-labelledby="ulta-only" defaultChecked /><span /></span>
            </div>
            <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
              <label className="a-label">Keys to release<input className="a-input" name="keysToRelease" placeholder="25" inputMode="numeric" /></label>
              <label className="a-label">Release near<input className="a-input" name="releaseNear" placeholder="Doors with no member in 10 mi" /></label>
              <label className="a-label">Open to<input className="a-input" name="openTo" defaultValue="All members" /></label>
              <label className="a-label">Closes (end of that day, Pacific)<input className="a-input" type="date" name="closesAt" /></label>
            </div>
            <span className="a-dim" style={{ fontSize: 12 }}>Keys to release and Release near are notes for now. Grant the Keys from Members &amp; Keys.</span>
          </fieldset>
          <fieldset className="flex flex-col" style={{ ...fs(), gap: 12 }}>
            <Legend n={4}>Brief and 3 hooks</Legend>
            <label className="a-label">Brief<textarea className="a-input" name="brief" rows={3} placeholder="Fresh sweat, clean towel. Film it in the Ulta aisle. Show your Key QR for 2 sec. #ad." /></label>
            {[1, 2, 3].map((i) => (
              <label key={i} className="a-label">Hook {i}<input className="a-input" name={`hook${i}`} maxLength={200} placeholder={["POV: you smell like you won.", "Blind sniff test at Ulta.", "Locker room, but luxury."][i - 1]} /></label>
            ))}
          </fieldset>
          <SubmitOnce className="k-pill k-gold k-pill-gold">Seal &amp; launch Drop</SubmitOnce>
          <span className="a-dim text-center" style={{ fontSize: 12 }}>Launching posts it to The Lounge, pins it, and lights the alert badge for every member.</span>
        </form>
        <aside className="flex flex-col" style={{ flex: "1 1 340px", minWidth: 0, gap: 16 }}>
          <span className="a-mute" style={{ fontSize: 13 }}>Preview · what members see</span>
          <div className="flex flex-col items-center text-center" style={{ borderRadius: 24, overflow: "hidden", background: "linear-gradient(180deg,#000 0%,#060504 30%,#3a2810 45%,#a77d3a 58%,#cdb185 68%,#d9d2c7 82%)", padding: "26px 22px 22px", gap: 14 }}>
            <span className="k-cap k-goldt">Drop No. {no}</span>
            <span className="k-ser" style={{ fontSize: 42, lineHeight: "42px" }}>Your <span className="k-it">Drop</span></span>
            <div className="k-gold flex items-center justify-center" aria-hidden="true" style={{ width: 88, height: 88, borderRadius: 9999, boxShadow: "0 0 28px rgba(255,212,130,.55)" }}>
              <span className="k-ser" style={{ fontSize: 36, color: "#4a3510" }}>{no}</span>
            </div>
            <span style={{ fontSize: 13, color: "#1a1714" }}>Brief · 3 hooks · closes on your date</span>
            <span className="k-pill" style={{ width: "100%", height: 48 }}>I&apos;m in</span>
          </div>
          <div className="flex flex-col a-line" style={{ paddingTop: 14, gap: 6, fontSize: 14, lineHeight: "20px" }}>
            <span className="a-mute" style={{ fontSize: 13 }}>The math</span>
            <span>At {pctLabel(c.commissionRate)}, a {formatMoney(6_100)} link order pays {formatMoney(Math.round(6_100 * c.commissionRate))}. At {pctLabel(c.ultaReceiptCommissionRate)}, a {formatMoney(6_100)} Ulta receipt pays {formatMoney(Math.round(6_100 * c.ultaReceiptCommissionRate))}. A $6,000 budget covers about <b>{Math.floor(600_000 / Math.round(6_100 * c.commissionRate)).toLocaleString("en-US")} link orders</b> or <b>{Math.floor(600_000 / Math.round(6_100 * c.ultaReceiptCommissionRate)).toLocaleString("en-US")} Ulta receipts</b>.</span>
            <span className="a-mute">Payouts still wait for your sign-off.</span>
          </div>
        </aside>
      </div>
      <section className="flex flex-col" style={{ gap: 12 }}>
        <H2>Sealed <span className="k-it">Drops</span></H2>
        {!drops.length ? (
          <Empty>No Drops yet.</Empty>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ minWidth: 640 }}>
              <thead><tr><th>No.</th><th>Drop</th><th>Product</th><th>Closes</th><th>Status</th><th className="a-num">Action</th></tr></thead>
              <tbody>
                {drops.map((d) => (
                  <tr key={d.id}>
                    <td>{String(d.number ?? 0).padStart(2, "0")}</td>
                    <td><Link href={`/key/drop/${d.id}`}>{d.name}</Link>{d.ultaOnly ? <span className="a-dim" style={{ fontSize: 12 }}> · Ulta push</span> : null}</td>
                    <td className="a-mute">{d.product}</td>
                    <td className="a-mute">{d.closesAt ? keyDay(d.closesAt) : "—"}</td>
                    <td className={d.status === "open" ? "a-gold" : "a-mute"}>{d.status}</td>
                    <td className="a-num">
                      {d.status === "open" && (
                        <form action={closeDropAction}>
                          <input type="hidden" name="rowId" value={d.id} />
                          <button type="submit" className="a-btn">Close</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </KeyAdminShell>
  );
}
