import Link from "next/link";
import { requireTeamMember } from "@/lib/auth";
import { KEY_CONFIG } from "@/lib/key/config";
import { keyShopify } from "@/lib/key/adapters";
import { listGiftBoxes } from "@/lib/key/service";
import { giftBoxAction } from "../actions";
import { Empty, KeyAdminShell, day, no4 } from "../admin-shell";

export const dynamic = "force-dynamic";

const addr = (s: Record<string, string | null>) => [s.name, s.address1, s.address2, `${s.city ?? ""}, ${s.province ?? ""} ${s.zip ?? ""}`].filter(Boolean).join(" · ");

/** Gift boxes to send: the LBH TRAVELER GIFT BOX seeding queue. */
export default async function GiftBoxesPage({ searchParams }: { searchParams: Promise<{ tab?: string; msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const tab = sp.tab === "sent" ? "sent" : "requested";
  const rows = await listGiftBoxes(tab);
  const live = keyShopify().live;
  return (
    <KeyAdminShell active="/key-admin/gift-boxes" eyebrow="Gift boxes" msg={sp.msg} title={<>Gift boxes <span className="k-it">to send.</span></>}>
      <p className="a-mute" style={{ fontSize: 14, maxWidth: 760, lineHeight: "21px" }}>
        {KEY_CONFIG.giftBox.productTitle}: {KEY_CONFIG.giftBox.contents}. Members ask for it at sign-up or later from My Card. {live ? "“Create draft order” makes a free draft order in Shopify for your warehouse." : "Shopify isn't connected for this yet (mock), so ship from this list and mark each one sent."}
      </p>
      <nav aria-label="Gift box lists" className="flex" style={{ gap: 6 }}>
        <Link href="/key-admin/gift-boxes" className="a-chip" aria-current={tab === "requested" ? "true" : undefined}>To send</Link>
        <Link href="/key-admin/gift-boxes?tab=sent" className="a-chip" aria-current={tab === "sent" ? "true" : undefined}>Sent</Link>
      </nav>
      {!rows.length ? (
        <Empty>{tab === "sent" ? "None sent yet." : "No boxes waiting."}</Empty>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ minWidth: 860 }}>
            <thead><tr><th>Member</th><th>Ship to</th><th>Asked</th><th>Shopify</th><th className="a-num">{tab === "sent" ? "Sent" : "Action"}</th></tr></thead>
            <tbody>
              {rows.map(({ g, tiktokHandle, igHandle, vanity, memberNo, email }) => (
                <tr key={g.id}>
                  <td>
                    {no4(memberNo)} · @{tiktokHandle ?? igHandle ?? vanity ?? "member"}
                    <div className="a-dim" style={{ fontSize: 12 }}>{email}</div>
                  </td>
                  <td style={{ fontSize: 13 }}>{addr(g.shipTo as Record<string, string | null>)}</td>
                  <td className="a-mute" style={{ fontSize: 13 }}>{day(g.createdAt)} · {g.requestedFrom === "card" ? "My Card" : "sign-up"}</td>
                  <td className="a-mute" style={{ fontSize: 13 }}>{g.shopifyDraftOrderName ?? (g.shopifyDraftOrderId ? "draft made" : "—")}</td>
                  <td className="a-num">
                    {tab === "sent" ? (
                      <span className="a-mute" style={{ fontSize: 13 }}>{day(g.sentAt)}</span>
                    ) : (
                      <form action={giftBoxAction} className="flex justify-end" style={{ gap: 8 }}>
                        <input type="hidden" name="rowId" value={g.id} />
                        {!g.shopifyDraftOrderId && <button type="submit" name="op" value="draft" className="a-btn">Create draft order</button>}
                        <button type="submit" name="op" value="sent" className="a-btn a-btn-gold">Mark sent</button>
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
