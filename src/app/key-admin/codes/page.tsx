import Link from "next/link";
import { requireTeamMember } from "@/lib/auth";
import { KEY_CONFIG } from "@/lib/key/config";
import { codesOverview } from "@/lib/key/sales-service";
import { rateLabel } from "@/lib/key/rates";
import { codeAction } from "../actions";
import { Empty, Info, KeyAdminShell, day, no4 } from "../admin-shell";

export const dynamic = "force-dynamic";

/** Code management: every code, its state, recent use — disable or rotate any of them. */
export default async function CodesPage({ searchParams }: { searchParams: Promise<{ msg?: string; q?: string; show?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const all = await codesOverview();
  const q = (sp.q ?? "").trim().toUpperCase();
  const rows = all.filter((r) => (sp.show === "all" || r.state === "active" || r.recent.total > 0) && (!q || r.link.code.includes(q) || r.handle.toUpperCase().includes(q)));
  return (
    <KeyAdminShell active="/key-admin/codes" eyebrow="People" msg={sp.msg} title={<>Codes.</>}>
      <Info label="Disable or rotate: what's the difference">
        <b style={{ color: "#f2e8d5" }}>Disable</b> switches a code off: no discount, and no credit from that moment. <b style={{ color: "#f2e8d5" }}>Rotate</b> switches the old code off and gives the same link a new code, so the creator keeps earning through their link. Per-post codes stop on their own {KEY_CONFIG.codes.perPostExpiryDays} days after they were made.
      </Info>
      {rows.some((r) => r.link.carriedFrom) && (
        <p className="a-mute" style={{ fontSize: 14, maxWidth: 760, lineHeight: "21px" }}>
          <b style={{ color: "#f2e8d5" }}>Carried over</b> marks a code a creator already used before The Key. The Key credits its sales but never creates, changes or switches it off in Shopify: Disable and Rotate only stop its credit here, and its discount keeps working at checkout until you switch it off in Shopify.
        </p>
      )}
      <form method="get" className="flex flex-wrap items-end" style={{ gap: 10 }}>
        <label className="a-label">
          Find a code or member
          <input className="a-input a-input-sm" style={{ width: 240 }} name="q" defaultValue={sp.q ?? ""} placeholder="JULES or @jules" />
        </label>
        <label className="flex items-center a-mute" style={{ gap: 8, fontSize: 13, minHeight: 40 }}>
          <input type="checkbox" name="show" value="all" defaultChecked={sp.show === "all"} /> Include expired and switched-off codes
        </label>
        <button type="submit" className="a-btn a-btn-gold a-btn-lg">Search</button>
      </form>
      {!rows.length ? (
        <Empty>No codes match.</Empty>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="b-stack" style={{ minWidth: 980 }}>
            <thead>
              <tr>
                <th>Code</th>
                <th>Link</th>
                <th>Member</th>
                <th>State</th>
                <th>In Shopify</th>
                <th className="a-num">Orders · {KEY_CONFIG.leakProtection.trailingDays}d</th>
                <th className="a-num">Code only</th>
                <th className="a-num">Held</th>
                <th className="a-num">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ link, handle, memberNo, state, recent }) => (
                <tr key={link.id}>
                  <td>
                    <Link href={`/key-admin/held?code=${link.code}#usage`}>{link.code}</Link>
                    {link.carriedFrom && <div className="a-gold" style={{ fontSize: 11, fontWeight: 600 }}>Carried over{link.carriedFrom === "simple_affiliate" ? " · from Simple Affiliate" : ""}</div>}
                  </td>
                  <td data-label="Link" className="a-mute k-mono" style={{ fontSize: 12 }}>/{link.slug}</td>
                  <td data-label="Creator">{no4(memberNo)} · {handle}</td>
                  <td data-label="State" className={state === "active" ? "a-gold" : "a-mute"} style={{ fontSize: 13 }}>
                    {state === "active" ? (link.expiresAt ? `Live until ${day(link.expiresAt)}` : "Live") : state === "expired" ? `Expired ${day(link.expiresAt)}` : `${link.disabledReason === "rotated" ? "Rotated" : "Disabled"} ${day(link.disabledAt)}`}
                  </td>
                  <td data-label="In Shopify" className="a-mute" style={{ fontSize: 12 }}>
                    {link.carriedFrom ? (
                      <>
                        already there · not made by The Key
                        {link.carriedPercentBps ? <div>{rateLabel(link.carriedPercentBps / 10_000)} off for customers</div> : null}
                        {link.carriedDiscountId ? <div className="k-mono" title={link.carriedDiscountId}>ID …{link.carriedDiscountId.replace(/^.*\//, "")}</div> : null}
                      </>
                    ) : link.shopifyDiscountId ? (
                      link.shopifyDiscountId.startsWith("mock-") ? "mock" : "yes"
                    ) : (
                      "not yet"
                    )}
                  </td>
                  <td data-label="Orders" className="a-num">{recent.total}</td>
                  <td data-label="Code only" className="a-num">{recent.codeOnly}</td>
                  <td data-label="Held" className={`a-num ${recent.held ? "a-warn" : ""}`}>{recent.held || "—"}</td>
                  <td className="a-num">
                    {state === "disabled" ? (
                      <span className="a-dim" style={{ fontSize: 12 }}>off</span>
                    ) : (
                      <form action={codeAction} className="flex justify-end" style={{ gap: 8 }}>
                        <input type="hidden" name="rowId" value={link.id} />
                        <button className="a-btn a-btn-gold" name="op" value="rotate" type="submit" aria-label={`Rotate ${link.code}`}>Rotate</button>
                        <button className="a-btn a-btn-warn" name="op" value="disable" type="submit" aria-label={`Disable ${link.code}`}>Disable</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </KeyAdminShell>
  );
}
