import type { ReactNode } from "react";
import { BackLink, Cap, Chk, KeyShell, LinkText, Notice } from "@/components/key/key-ui";
import { KEY_CONFIG, type PayoutMethod } from "@/lib/key/config";
import { pctLabel } from "@/lib/key/bigwin";
import { formatMoney, storeCreditValue } from "@/lib/key/money";
import { requireKeyMember } from "@/lib/key/session";
import { getGiftBox, mainLink, memberEarnings, memberNoLabel } from "@/lib/key/service";
import { CopyButton } from "@/components/key/key-client";
import { displayLink, fullLink } from "@/lib/key/vanity";
import { loungeUnread } from "@/lib/key/lounge-service";
import { requestGiftBoxAction, saveCardAction } from "../actions";
import Link from "next/link";
import { GuideIcon } from "@/components/key/guide-icons";

export const dynamic = "force-dynamic";

const ERR: Record<string, string> = {
  paypal: "PayPal needs an email address.",
  handle: "Keep at least one handle.",
  address: "We need a street, city and ZIP.",
  boxaddress: "Add your ship-to address first, then ask for the box.",
};

function Section({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="flex flex-col" style={{ background: "#ece6dc", borderRadius: 20, padding: "6px 16px 4px" }}>
      <div className="k-cap k-cap-b" style={{ padding: "10px 0 8px" }}>
        {title}
      </div>
      {children}
    </section>
  );
}

const Fix = () => <span className="k-fix">Needs a fix</span>;

/** My Card: "Check it. Fix it." Store credit "+25%" is one of the few places a percentage is allowed. */
export default async function CardPage({ searchParams }: { searchParams: Promise<{ saved?: string; err?: string }> }) {
  const { member } = await requireKeyMember();
  const sp = await searchParams;
  const [box, earnings, lounge, link] = await Promise.all([getGiftBox(member.id), memberEarnings(member.id), loungeUnread(member), mainLink(member)]);
  const ship = (member.shipTo ?? {}) as Record<string, string | null>;
  const hasAddress = Boolean(ship.address1 && ship.city && ship.zip);
  const method = member.payoutMethod as PayoutMethod;
  const needsDest = method !== "store_credit" && !member.payoutHandle;
  const verified = (member.verified ?? {}) as Record<string, boolean>;
  const needsW9 = !verified.w9 && earnings.paidCents + earnings.payableCents >= KEY_CONFIG.payouts.taxFormThresholdCents;
  const fixes = [needsDest, !member.tiktokHandle && !member.igHandle, !hasAddress, needsW9].filter(Boolean).length;
  const bonus = pctLabel(KEY_CONFIG.payouts.storeCreditBonus);
  const opts: Array<{ id: PayoutMethod; label: string; note: string }> = [
    { id: "paypal", label: "PayPal", note: "Cash" },
    { id: "venmo", label: "Venmo", note: "Cash" },
    { id: "store_credit", label: "Store credit", note: `+${bonus} on top` },
  ];

  return (
    <KeyShell active="/key/card" loungeNew={lounge.count}>
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 14 }}>
        <div className="flex items-center justify-between">
          <BackLink href="/key" label="Back to Home" />
          <Cap className="k-mute">My Card · No. {memberNoLabel(member.memberNo)}</Cap>
        </div>
        <div className="flex flex-col" style={{ gap: 6 }}>
          <h1 className="k-ser" style={{ fontSize: 42, lineHeight: "44px" }}>
            Check it. <span className="k-it">Fix it.</span>
          </h1>
          <p style={{ fontSize: 14, lineHeight: "20px", color: "#3a342d" }}>
            A full card keeps you on the PR list. {fixes ? `${fixes} ${fixes === 1 ? "thing needs" : "things need"} you before the next payout.` : "Everything checks out."}
          </p>
        </div>
        {sp.saved && <Notice tone="ok">{sp.saved === "box" ? "Your gift box is on the list. We'll ship it soon." : "Saved."}</Notice>}
        {sp.err && <Notice tone="warn">{ERR[sp.err] ?? "Something went wrong. Try again."}</Notice>}

        {member.vanity && (
          <Section title="Your link and code">
            <div className="k-row" style={{ borderTop: 0 }}>
              <span className="flex flex-col" style={{ gap: 2, minWidth: 0 }}>
                <span className="k-mono" style={{ fontSize: 14, overflowWrap: "anywhere" }}>
                  <LinkText link={displayLink(member.vanity)} />
                </span>
                <span style={{ fontSize: 12, color: "#4f4840" }}>{link ? `Code ${link.code} · the link gives you the credit` : "Your code is being replaced. Your link still works."}</span>
              </span>
              <CopyButton text={fullLink(member.vanity)} label="Copy" className="k-pill k-pill-sm" style={{ height: 44, padding: "0 16px", flexShrink: 0 }} />
            </div>
          </Section>
        )}

        <Section title="Getting paid">
          <form action={saveCardAction} className="flex flex-col" style={{ gap: 8, padding: "4px 0 12px" }}>
            <input type="hidden" name="section" value="pay" />
            <div role="radiogroup" aria-label="How you get paid" className="grid grid-cols-3" style={{ gap: 6 }}>
              {opts.map((o) => (
                <label key={o.id} style={{ display: "block" }}>
                  <input className="k-sr" type="radio" name="payoutMethod" value={o.id} defaultChecked={method === o.id} />
                  <span className="k-pay">
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{o.label}</span>
                    <span style={{ fontSize: 11 }}>{o.note}</span>
                  </span>
                </label>
              ))}
            </div>
            <div style={{ fontSize: 12, color: "#4f4840" }}>
              Cash goes out after sign-off. Store credit: {formatMoney(10_000, { whole: true })} earned = {formatMoney(storeCreditValue(10_000), { whole: true })} in LBH store credit.
            </div>
            <label className="flex flex-col" style={{ gap: 4, fontSize: 12, color: "#4f4840" }}>
              PayPal email, or Venmo phone / @handle
              <input name="payoutHandle" className="k-input" style={{ height: 46, borderRadius: 12, fontSize: 15, background: "#f5f1ea" }} defaultValue={member.payoutHandle ?? ""} placeholder="you@email.com" autoCapitalize="none" autoCorrect="off" />
            </label>
            <div className="flex items-center justify-between">
              {needsDest ? <Fix /> : <span style={{ fontSize: 12, color: "#4f4840" }}>{method === "store_credit" ? `Credit goes to ${member.email ?? "your account email"}` : "Looks good"}</span>}
              <button type="submit" className="k-pill k-pill-sm">
                Save
              </button>
            </div>
          </form>
          <div className="k-row">
            <span className="flex flex-col" style={{ gap: 2 }}>
              <span style={{ fontSize: 14 }}>Tax form (W-9)</span>
              <span style={{ fontSize: 12, color: "#4f4840" }}>Needed before payouts pass {formatMoney(KEY_CONFIG.payouts.taxFormThresholdCents, { whole: true })} a year</span>
            </span>
            {verified.w9 ? <Chk label="On file" /> : needsW9 ? <Fix /> : <span style={{ fontSize: 12, color: "#4f4840", flexShrink: 0 }}>Not yet</span>}
          </div>
        </Section>

        <Section title="Handles">
          <form action={saveCardAction} className="flex flex-col" style={{ gap: 8, padding: "4px 0 12px", borderTop: "1px solid #cfc6b8" }}>
            <input type="hidden" name="section" value="handles" />
            {(
              [
                ["tiktok", "TikTok", member.tiktokHandle],
                ["instagram", "Instagram", member.igHandle],
              ] as const
            ).map(([name, label, value]) => (
              <label key={name} className="flex flex-col" style={{ gap: 4, fontSize: 12, color: "#4f4840", paddingTop: 8 }}>
                <span className="flex items-center justify-between">
                  <span style={{ fontSize: 14, color: "#1a1714" }}>{label}</span>
                  {value ? <Chk label="On file" /> : <span style={{ fontSize: 12 }}>Optional</span>}
                </span>
                <input name={name} className="k-input" style={{ height: 46, borderRadius: 12, fontSize: 15, background: "#f5f1ea" }} defaultValue={value ? `@${value}` : ""} placeholder="@yourhandle" autoCapitalize="none" autoCorrect="off" />
              </label>
            ))}
            <button type="submit" className="k-pill k-pill-sm" style={{ alignSelf: "flex-end" }}>
              Save
            </button>
          </form>
        </Section>

        <Section title="Ship to and your Bag" id="ship">
          <div className="k-row">
            <span style={{ fontSize: 14 }}>{hasAddress ? `${ship.address1}${ship.address2 ? `, ${ship.address2}` : ""}, ${ship.city}` : "No ship-to address yet"}</span>
            {hasAddress ? <Chk label="On file" /> : <Fix />}
          </div>
          <details open={!hasAddress}>
            <summary style={{ color: "#8a6420", fontSize: 14, fontWeight: 600, minHeight: 44, display: "flex", alignItems: "center", borderTop: "1px solid #cfc6b8" }}>Edit address and scent</summary>
            <form action={saveCardAction} className="flex flex-col" style={{ gap: 8, paddingBottom: 12 }}>
              <input type="hidden" name="section" value="ship" />
              {(
                [
                  ["shipName", "Full name", ship.name ?? member.name, "name"],
                  ["address1", "Street address", ship.address1, "address-line1"],
                  ["address2", "Apt, suite (optional)", ship.address2, "address-line2"],
                  ["city", "City", ship.city, "address-level2"],
                  ["province", "State", ship.province, "address-level1"],
                  ["zip", "ZIP", ship.zip, "postal-code"],
                ] as const
              ).map(([name, label, value, ac]) => (
                <label key={name} className="flex flex-col" style={{ gap: 4, fontSize: 12, color: "#4f4840" }}>
                  {label}
                  <input name={name} className="k-input" style={{ height: 46, borderRadius: 12, fontSize: 15, background: "#f5f1ea" }} defaultValue={value ?? ""} autoComplete={ac} />
                </label>
              ))}
              <label className="flex flex-col" style={{ gap: 4, fontSize: 12, color: "#4f4840" }}>
                Signature scent
                <select name="scent" className="k-input" style={{ height: 46, borderRadius: 12, fontSize: 15, background: "#f5f1ea" }} defaultValue={member.scentPick ?? ""}>
                  <option value="">Not picked yet</option>
                  {KEY_CONFIG.scents.map((x) => (
                    <option key={x.name} value={x.name}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="k-pill k-pill-sm" style={{ alignSelf: "flex-end" }}>
                Save
              </button>
            </form>
          </details>
          <div className="k-row">
            <span style={{ fontSize: 14 }}>Signature scent · {member.scentPick ?? "not picked yet"}</span>
            {member.scentPick ? <Chk label="On file" /> : null}
          </div>
          <div className="k-row" style={{ alignItems: "center" }}>
            <span className="flex flex-col" style={{ gap: 2 }}>
              <span style={{ fontSize: 14 }}>{KEY_CONFIG.giftBox.displayName}</span>
              <span style={{ fontSize: 12, color: "#4f4840" }}>{box ? (box.status === "sent" ? "Sent. Enjoy it." : "On the list. Ships soon.") : KEY_CONFIG.giftBox.contents}</span>
            </span>
            {box ? (
              <Chk label={box.status === "sent" ? "Sent" : "Requested"} />
            ) : (
              <form action={requestGiftBoxAction}>
                <button type="submit" className="k-pill k-pill-sm" style={{ height: 44, padding: "0 16px", whiteSpace: "nowrap", flexShrink: 0 }}>
                  Send me the box
                </button>
              </form>
            )}
          </div>
        </Section>

        <Link href="/key/guide?from=card" className="k-plain flex items-center" style={{ gap: 12, minHeight: 60, padding: "8px 14px", borderRadius: 18, background: "#0b0a09", color: "#f2e8d5", boxShadow: "inset 0 0 0 1px rgba(195,154,76,.6)" }}>
          <GuideIcon name="book" size={24} />
          <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
            <span style={{ fontSize: 15, fontWeight: 600 }}>What not to do</span>
            <span style={{ fontSize: 12, color: "#b3a998" }}>The guide. Hooks and angles.</span>
          </span>
          <GuideIcon name="chevron" size={16} />
        </Link>
      </main>
    </KeyShell>
  );
}
