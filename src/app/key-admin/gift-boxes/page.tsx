import Link from "next/link";
import { requireTeamMember } from "@/lib/auth";
import { KEY_CONFIG } from "@/lib/key/config";
import { isOrderName, keyShopify } from "@/lib/key/adapters";
import { draftBeingMade, draftMade, getMonthScents, listShipRequests, shipCounts } from "@/lib/key/service";
import { scentChoices } from "@/lib/key/path";
import { changeScentAction, giftBoxAction, saveMonthScentsAction } from "../actions";
import { Card, Empty, KeyAdminShell, day, no4 } from "../admin-shell";

export const dynamic = "force-dynamic";

const addr = (s: Record<string, string | null>) => [s.name, s.address1, s.address2, `${s.city ?? ""}, ${s.province ?? ""} ${s.zip ?? ""}`].filter(Boolean).join(" · ");

const TABS = [
  { id: "scents", label: "Scents to send" },
  { id: "boxes", label: "VIP boxes to send" },
  { id: "sent", label: "Sent" },
  { id: "month", label: "This month's scents" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const FROM: Record<string, string> = { onboarding: "sign-up", card: "My Card", path: "Your path" };

/**
 * Ship list: what to send, and to whom.
 *   Scents to send     the scent a creator picked at sign-up (or later from My Card).
 *                      Creators cannot change a pick in the app; "Change scent" here
 *                      is the only way, and only until it is marked sent.
 *                      Its free Shopify draft order is made automatically after the pick
 *                      (and updated if the scent or address changes); the button is the fallback.
 *   VIP boxes to send  the VIP Ulta box, claimed after the unlock count of Bottles Sold (draft orders by hand)
 *   This month's scents  the four scents the "Pick your scent" screen offers
 */
export default async function ShipListPage({ searchParams }: { searchParams: Promise<{ tab?: string; msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const tab: Tab = TABS.some((t) => t.id === sp.tab) ? (sp.tab as Tab) : "scents";
  const live = keyShopify().live;
  const [counts, rows, scents] = await Promise.all([
    shipCounts(),
    tab === "month" ? Promise.resolve([]) : listShipRequests(tab === "scents" ? "scent" : tab === "boxes" ? "vip_box" : null, tab === "sent" ? "sent" : "requested"),
    getMonthScents(),
  ]);
  const badge: Record<string, number> = { scents: counts.scents, boxes: counts.boxes };
  const goal = KEY_CONFIG.path.vipBoxUnlockBottles;
  return (
    <KeyAdminShell active="/key-admin/gift-boxes" eyebrow="Ship list" msg={sp.msg} title={<>Ship <span className="k-it">list.</span></>}>
      <nav aria-label="Ship list sections" className="flex flex-wrap" style={{ gap: 6 }}>
        {TABS.map((t) => (
          <Link key={t.id} href={t.id === "scents" ? "/key-admin/gift-boxes" : `/key-admin/gift-boxes?tab=${t.id}`} className="a-chip" aria-current={tab === t.id ? "true" : undefined}>
            {t.label}
            {badge[t.id] ? <span style={{ marginLeft: 6, color: tab === t.id ? "#1a1206" : "#f0a58f", fontWeight: 600 }}>· {badge[t.id]}</span> : null}
          </Link>
        ))}
      </nav>

      {tab === "month" ? (
        <Card title="This month's scents" sub={`Up to ${KEY_CONFIG.path.scentSlots}. Shown on “Pick your scent” in this order.`} style={{ maxWidth: 980 }}>
          <p className="a-mute" style={{ fontSize: 14, lineHeight: "21px" }}>
            New creators pick one of these and we send it. Changing the list changes what the next person sees; requests already made keep the scent they picked. Leave a name empty to show fewer than {KEY_CONFIG.path.scentSlots}.
          </p>
          <form action={saveMonthScentsAction} className="flex flex-col" style={{ gap: 14 }}>
            {Array.from({ length: KEY_CONFIG.path.scentSlots }, (_, i) => {
              const s = scents[i];
              const known = KEY_CONFIG.path.scentImages.some((x) => x.image === s?.image);
              return (
                <fieldset key={i} className="flex flex-wrap items-end a-line" style={{ gap: 12, border: 0, margin: 0, padding: "14px 0 0" }}>
                  <legend className="k-sr">Scent {i + 1}</legend>
                  <span aria-hidden="true" style={{ width: 56, height: 56, flexShrink: 0, borderRadius: 12, background: "#ece6dc", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                    {s?.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={s.image} alt="" width={56} height={56} style={{ width: 56, height: 56, objectFit: "contain" }} />
                    ) : (
                      <span className="k-ser" style={{ color: "#8a6420", fontSize: 24 }}>{i + 1}</span>
                    )}
                  </span>
                  <label className="a-label" style={{ flex: "1 1 170px", minWidth: 0 }}>
                    Scent {i + 1} · name
                    <input className="a-input a-input-sm" name={`name${i}`} defaultValue={s?.name ?? ""} maxLength={40} placeholder="Empty slot" />
                  </label>
                  <label className="a-label" style={{ flex: "1 1 170px", minWidth: 0 }}>
                    Bottle picture
                    <select className="a-input a-input-sm" name={`image${i}`} defaultValue={known ? (s?.image ?? "") : ""}>
                      <option value="">{s?.image && !known ? "Use the address on the right" : "No picture"}</option>
                      {KEY_CONFIG.path.scentImages.map((x) => (
                        <option key={x.image} value={x.image}>
                          {x.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="a-label" style={{ flex: "1 1 200px", minWidth: 0 }}>
                    Or a picture address (https://…)
                    <input className="a-input a-input-sm" name={`custom${i}`} defaultValue={s?.image && !known ? s.image : ""} placeholder="Optional" inputMode="url" autoCapitalize="none" autoCorrect="off" />
                  </label>
                  <label className="a-label" style={{ flex: "1 1 170px", minWidth: 0 }}>
                    Shopify variant ID
                    <input className="a-input a-input-sm" name={`variant${i}`} defaultValue={s?.shopifyVariantId ?? ""} placeholder="Optional" inputMode="numeric" autoCapitalize="none" autoCorrect="off" />
                  </label>
                </fieldset>
              );
            })}
            <div className="flex flex-wrap items-center justify-between a-line" style={{ gap: 12, paddingTop: 14 }}>
              <span className="a-dim" style={{ fontSize: 12, lineHeight: "18px", maxWidth: 560 }}>
                The variant ID is only used for the free draft order when Shopify is connected. {live ? "Shopify is connected." : "Shopify isn't connected (mock), so it is saved and not used yet."}
              </span>
              <button type="submit" className="a-btn a-btn-gold a-btn-lg">Save this month&apos;s scents</button>
            </div>
          </form>
        </Card>
      ) : (
        <>
          <p className="a-mute" style={{ fontSize: 14, maxWidth: 760, lineHeight: "21px" }}>
            {tab === "scents" && "One scent per creator, picked at sign-up or later from My Card. Creators can't change it in the app: if one writes in before it ships, use Change scent. "}
            {tab === "boxes" && `${KEY_CONFIG.giftBox.productTitle} (${KEY_CONFIG.giftBox.contents}). A creator can claim it after ${goal} lifetime Bottles Sold; boxes asked for before that rule are here too. `}
            {tab === "sent" && "Everything marked sent, newest first. "}
            {tab === "scents" && (live ? "Each scent's free order is placed in Shopify automatically when the creator picks it, and goes straight into Orders (it never sits in Drafts). “Create order” / “Place order” is only the fallback, for one that didn't go through. A scent or address change after the order is placed is fixed on that order in Shopify." : "Shopify isn't connected (mock), so nothing is created there: ship from this list and mark each one sent.")}
            {tab === "boxes" && (live ? "“Create order” places a free order in Shopify for your warehouse, straight into Orders (VIP boxes are not made automatically)." : "Shopify isn't connected (mock), so nothing is created there: ship from this list and mark each one sent.")}
          </p>
          {!rows.length ? (
            <Empty>{tab === "sent" ? "Nothing sent yet." : tab === "scents" ? "No scents waiting." : "No VIP boxes waiting."}</Empty>
          ) : (
            <ul className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 10, maxWidth: 1180 }}>
              {rows.map(({ g, tiktokHandle, igHandle, vanity, memberNo, email }) => (
                <li key={g.id} className="a-card flex flex-wrap items-center" style={{ gap: "10px 20px", padding: "14px 18px", borderRadius: 16 }}>
                  <div style={{ flex: "1 1 190px", minWidth: 0 }}>
                    <div style={{ overflowWrap: "anywhere" }}>
                      {no4(memberNo)} · @{tiktokHandle ?? igHandle ?? vanity ?? "member"}
                    </div>
                    <div className="a-dim" style={{ fontSize: 12, overflowWrap: "anywhere" }}>{email}</div>
                  </div>
                  <div style={{ flex: "1 1 150px", minWidth: 0 }}>
                    <div className="a-dim" style={{ fontSize: 11 }}>Send</div>
                    <div className="a-gold" style={{ fontWeight: 600 }}>{g.kind === "scent" ? (g.scent ?? "Scent") : "VIP Ulta box"}</div>
                    {g.note && <div className="a-dim" style={{ fontSize: 11, lineHeight: "15px", overflowWrap: "anywhere" }}>{g.note}</div>}
                  </div>
                  <div style={{ flex: "2 1 260px", minWidth: 0 }}>
                    <div className="a-dim" style={{ fontSize: 11 }}>Ship to</div>
                    <div style={{ fontSize: 13, lineHeight: "19px", overflowWrap: "anywhere" }}>{addr(g.shipTo as Record<string, string | null>)}</div>
                  </div>
                  <div style={{ flex: "0 1 150px", minWidth: 0 }}>
                    <div className="a-dim" style={{ fontSize: 11 }}>{tab === "sent" ? "Sent" : "Asked"}</div>
                    <div className="a-mute" style={{ fontSize: 13 }}>
                      {tab === "sent" ? day(g.sentAt) : day(g.createdAt)} · {FROM[g.requestedFrom] ?? g.requestedFrom}
                    </div>
                    {draftMade(g.shopifyDraftOrderId) && g.shopifyDraftOrderName && <div className="a-dim" style={{ fontSize: 12 }}>{isOrderName(g.shopifyDraftOrderName) ? "Order" : "Draft"} {g.shopifyDraftOrderName}</div>}
                    {tab !== "sent" && draftBeingMade(g.shopifyDraftOrderId) && <div className="a-dim" style={{ fontSize: 12 }}>Placing the order…</div>}
                  </div>
                  {tab !== "sent" && g.kind === "scent" && g.status === "requested" && (
                    <form action={changeScentAction} className="flex items-end" style={{ gap: 8 }}>
                      <input type="hidden" name="rowId" value={g.id} />
                      <label className="a-label" style={{ minWidth: 0 }}>
                        Change scent
                        <select className="a-input a-input-sm" name="scent" defaultValue={g.scent ?? ""} style={{ width: 150 }}>
                          {scentChoices(scents, g.scent).map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button type="submit" className="a-btn a-btn-lg">Save</button>
                    </form>
                  )}
                  {tab !== "sent" && (
                    <form action={giftBoxAction} className="flex flex-wrap justify-end" style={{ gap: 8, marginLeft: "auto" }}>
                      <input type="hidden" name="rowId" value={g.id} />
                      <input type="hidden" name="tab" value={tab} />
                      {live && !draftMade(g.shopifyDraftOrderId) && !draftBeingMade(g.shopifyDraftOrderId) && <button type="submit" name="op" value="draft" className="a-btn a-btn-lg">Create order</button>}
                      {live && draftMade(g.shopifyDraftOrderId) && !isOrderName(g.shopifyDraftOrderName) && <button type="submit" name="op" value="draft" className="a-btn a-btn-lg">Place order</button>}
                      <button type="submit" name="op" value="sent" className="a-btn a-btn-gold a-btn-lg">Mark sent</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </KeyAdminShell>
  );
}
