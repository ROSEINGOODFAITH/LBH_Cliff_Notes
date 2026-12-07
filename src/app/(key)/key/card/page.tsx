import "../home.css";
import "./card.css";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { BackLink, Cap, Chk, KeyShell, LinkText, Notice } from "@/components/key/key-ui";
import { IconAt, IconBag, IconBanknote, IconChevron, IconForm, IconGift, IconKey, IconLink, IconMail, IconPhone, IconPin, KeyIconDefs } from "@/components/key/key-icons";
import { KEY_CONFIG, type PayoutMethod } from "@/lib/key/config";
import { pctLabel } from "@/lib/key/bigwin";
import { formatMoney, storeCreditValue } from "@/lib/key/money";
import { requireKeyMember } from "@/lib/key/session";
import { getGiftBox, mainLink, memberEarnings, memberNoLabel } from "@/lib/key/service";
import { CopyButton } from "@/components/key/key-client";
import { GuideIcon } from "@/components/key/guide-icons";
import { displayLink, fullLink } from "@/lib/key/vanity";
import { loungeUnread } from "@/lib/key/lounge-service";
import { requestGiftBoxAction, saveCardAction } from "../actions";

export const dynamic = "force-dynamic";

const ERR: Record<string, string> = {
  paypal: "PayPal needs an email address.",
  handle: "Keep at least one handle.",
  address: "We need a street, city and ZIP.",
  boxaddress: "Add your ship-to address first, then ask for the box.",
};

/** Which row an error belongs to, so it opens with the message showing. */
const ERR_ROW: Record<string, string> = { paypal: "c-pay", handle: "c-handles", address: "ship", boxaddress: "ship" };

/** ok = gold check, fix = "Fix" badge (hoisted to the top), add = "Add" badge, none = nothing to do. */
type RowState = "ok" | "fix" | "add" | "none";

/** One row: icon, short label, current value, state. Tapping it opens its form in place (one row open at a time). */
function Row({ id, icon, label, value, state, open, children }: { id: string; icon: ReactNode; label: string; value: ReactNode; state: RowState; open?: boolean; children: ReactNode }) {
  return (
    <details id={id} name="card-row" className="c-row" open={open}>
      <summary>
        <span className="h-orb c-orb">{icon}</span>
        <span className="c-text">
          <span className="c-label">{label}</span>
          <span className="c-val">{value}</span>
        </span>
        {state === "ok" && <Chk label="Done" />}
        {state === "fix" && <span className="c-badge c-fix">Fix</span>}
        {state === "add" && <span className="c-badge">Add</span>}
        <IconChevron label="More" quiet size={18} tone="current" className="h-chev" style={{ color: "#8a6420" }} />
      </summary>
      <div className="c-body">{children}</div>
    </details>
  );
}

const Fix = () => <span className="k-fix">Needs a fix</span>;

/** My Card: every row shows its state at a glance. Store credit "+25%" is one of the few places a percentage is allowed. */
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
  const noHandle = !member.tiktokHandle && !member.igHandle;
  const fixes = [needsDest, noHandle, !hasAddress, needsW9].filter(Boolean).length;
  const bonus = pctLabel(KEY_CONFIG.payouts.storeCreditBonus);
  const opts: Array<{ id: PayoutMethod; label: string; note: string; icon: ReactNode }> = [
    { id: "paypal", label: "PayPal", note: "Cash", icon: <IconMail label="Paid by email" quiet size={22} tone="current" /> },
    { id: "venmo", label: "Venmo", note: "Cash", icon: <IconPhone label="Paid to your phone" quiet size={22} tone="current" /> },
    { id: "store_credit", label: "Store credit", note: `+${bonus} in credit`, icon: <IconBag label="Store credit" quiet size={22} tone="current" /> },
  ];
  const openRow = sp.err ? ERR_ROW[sp.err] : undefined;
  const methodLabel = opts.find((o) => o.id === method)?.label ?? "Store credit";
  const handles = [member.tiktokHandle, member.igHandle].filter((h): h is string => Boolean(h)).map((h) => `@${h}`);
  const address = hasAddress ? `${ship.address1}, ${ship.city}` : null;

  const rows: Array<{ key: string; state: RowState; node: ReactNode }> = [];

  if (member.vanity) {
    rows.push({
      key: "link",
      state: "ok",
      node: (
        <Row key="link" id="c-link" icon={<IconLink label="Your link" quiet size={20} />} label="Your link" value={<LinkText link={displayLink(member.vanity)} />} state="ok" open={openRow === "c-link"}>
          <div className="flex items-center justify-between" style={{ gap: 10 }}>
            <span style={{ fontSize: 13, lineHeight: "18px", color: "#4f4840" }}>{link ? `Code ${link.code} · the link gives you the credit` : "Your code is being replaced. Your link still works."}</span>
            <CopyButton text={fullLink(member.vanity)} label="Copy" className="k-pill k-pill-sm" style={{ height: 44, padding: "0 16px", flexShrink: 0 }} />
          </div>
        </Row>
      ),
    });
  }

  const payState: RowState = needsDest ? "fix" : "ok";
  rows.push({
    key: "pay",
    state: payState,
    node: (
      <Row
        key="pay"
        id="c-pay"
        icon={<IconBanknote label="Getting paid" quiet size={20} />}
        label="Getting paid"
        value={method === "store_credit" ? methodLabel : needsDest ? `${methodLabel} · no ${method === "paypal" ? "email" : "phone or @handle"} yet` : `${methodLabel} · ${member.payoutHandle}`}
        state={payState}
        open={openRow === "c-pay"}
      >
        <form action={saveCardAction} className="c-pay flex flex-col" style={{ gap: 8 }}>
          <input type="hidden" name="section" value="pay" />
          <div role="radiogroup" aria-label="How you get paid" className="grid grid-cols-3" style={{ gap: 6 }}>
            {opts.map((o) => (
              <label key={o.id} style={{ display: "block" }}>
                <input className="k-sr" type="radio" name="payoutMethod" value={o.id} defaultChecked={method === o.id} />
                <span className="k-pay">
                  {o.icon}
                  <span style={{ fontSize: 14, fontWeight: 600 }}>{o.label}</span>
                  <span style={{ fontSize: 11 }}>{o.note}</span>
                </span>
              </label>
            ))}
          </div>
          <div style={{ fontSize: 12, color: "#4f4840" }}>
            Cash goes out after sign-off. Store credit: {formatMoney(10_000, { whole: true })} earned = {formatMoney(storeCreditValue(10_000), { whole: true })} in LBH store credit.
          </div>
          {/* Nothing on file yet: the box starts with their login email as a suggestion. A starting value only; nothing is saved until they tap Save. */}
          <label className="c-field c-when-cash">
            PayPal email, or Venmo phone / @handle
            <input name="payoutHandle" className="k-input" defaultValue={member.payoutHandle ?? member.email ?? ""} placeholder="you@email.com" autoCapitalize="none" autoCorrect="off" />
            {!member.payoutHandle && member.email && <span style={{ color: "#8a6420" }}>Suggested from your login email. Change it if your PayPal is different, then tap Save.</span>}
          </label>
          <div className="flex items-center justify-between" style={{ gap: 10 }}>
            <span style={{ fontSize: 12, color: "#4f4840", minWidth: 0 }}>
              <span className="c-when-cash">{member.payoutHandle ? "Looks good" : <Fix />}</span>
              <span className="c-when-credit">Credit goes to {member.email ?? "your account email"}</span>
            </span>
            <button type="submit" className="k-pill k-pill-sm" style={{ flexShrink: 0 }}>
              Save
            </button>
          </div>
        </form>
      </Row>
    ),
  });

  const taxState: RowState = verified.w9 ? "ok" : needsW9 ? "fix" : "none";
  rows.push({
    key: "tax",
    state: taxState,
    node: (
      <Row key="tax" id="c-tax" icon={<IconForm label="Tax form" quiet size={20} />} label="Tax form (W-9)" value={verified.w9 ? "On file" : needsW9 ? "Needed now" : "Not needed yet"} state={taxState} open={openRow === "c-tax"}>
        <p style={{ fontSize: 13, lineHeight: "19px", color: "#4f4840" }}>Needed before payouts pass {formatMoney(KEY_CONFIG.payouts.taxFormThresholdCents, { whole: true })} a year.</p>
      </Row>
    ),
  });

  const handleState: RowState = noHandle ? "fix" : "ok";
  rows.push({
    key: "handles",
    state: handleState,
    node: (
      <Row key="handles" id="c-handles" icon={<IconAt label="Handles" quiet size={20} />} label="Handles" value={handles.length ? handles.join(" · ") : "No handle yet"} state={handleState} open={openRow === "c-handles"}>
        <form action={saveCardAction} className="flex flex-col" style={{ gap: 10 }}>
          <input type="hidden" name="section" value="handles" />
          {(
            [
              ["tiktok", "TikTok", member.tiktokHandle],
              ["instagram", "Instagram", member.igHandle],
            ] as const
          ).map(([name, label, value]) => (
            <label key={name} className="c-field">
              <span className="flex items-center justify-between" style={{ minHeight: 22 }}>
                <span style={{ fontSize: 14, color: "#1a1714" }}>{label}</span>
                {value ? <Chk label="On file" /> : <span style={{ fontSize: 12 }}>Optional</span>}
              </span>
              <input name={name} className="k-input" defaultValue={value ? `@${value}` : ""} placeholder="@yourhandle" autoCapitalize="none" autoCorrect="off" />
            </label>
          ))}
          <button type="submit" className="k-pill k-pill-sm" style={{ alignSelf: "flex-end" }}>
            Save
          </button>
        </form>
      </Row>
    ),
  });

  const shipState: RowState = !hasAddress ? "fix" : member.scentPick ? "ok" : "add";
  rows.push({
    key: "ship",
    state: shipState,
    node: (
      <Row
        key="ship"
        id="ship"
        icon={<IconPin label="Ship to" quiet size={20} />}
        label="Ship to"
        value={address ? (member.scentPick ? address : "Pick your signature scent") : "No address yet"}
        state={shipState}
        open={openRow === "ship"}
      >
        <form action={saveCardAction} className="flex flex-col" style={{ gap: 8 }}>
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
            <label key={name} className="c-field">
              {label}
              <input name={name} className="k-input" defaultValue={value ?? ""} autoComplete={ac} />
            </label>
          ))}
          <label className="c-field">
            Signature scent
            <select name="scent" className="k-input" defaultValue={member.scentPick ?? ""}>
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
      </Row>
    ),
  });

  const boxState: RowState = box ? "ok" : "add";
  rows.push({
    key: "box",
    state: boxState,
    node: (
      <Row key="box" id="c-box" icon={<IconGift label="Gift box" quiet size={20} />} label="Gift box" value={box ? (box.status === "sent" ? "Sent" : "On the list") : "Not asked for yet"} state={boxState} open={openRow === "c-box"}>
        <div className="flex items-center" style={{ gap: 12 }}>
          <Image src={KEY_CONFIG.giftBox.image} alt={KEY_CONFIG.giftBox.displayName} width={72} height={72} style={{ width: 72, height: 72, flexShrink: 0, borderRadius: 14, objectFit: "cover" }} />
          <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{KEY_CONFIG.giftBox.displayName}</span>
            <span style={{ fontSize: 12, lineHeight: "17px", color: "#4f4840" }}>{box ? (box.status === "sent" ? "Sent. Enjoy it." : "On the list. Ships soon.") : KEY_CONFIG.giftBox.contents}</span>
          </span>
        </div>
        {!box && (
          <form action={requestGiftBoxAction} className="flex justify-end" style={{ marginTop: 10 }}>
            <button type="submit" className="k-pill k-pill-sm" style={{ height: 44, padding: "0 16px", whiteSpace: "nowrap", flexShrink: 0 }}>
              Send me the box
            </button>
          </form>
        )}
      </Row>
    ),
  });

  const toFix = rows.filter((r) => r.state === "fix");
  const rest = rows.filter((r) => r.state !== "fix");

  return (
    <KeyShell active="/key/card" loungeNew={lounge.count}>
      <KeyIconDefs />
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 14 }}>
        <div className="flex items-center justify-between">
          <BackLink href="/key" label="Back to Home" />
          <span className="flex items-center" style={{ gap: 7 }}>
            <IconKey label="Member number" size={18} tone="deep" />
            <Cap className="k-mute">No. {memberNoLabel(member.memberNo)}</Cap>
          </span>
        </div>
        <div className="flex flex-wrap items-end justify-between" style={{ gap: "6px 12px" }}>
          <h1 className="k-ser" style={{ fontSize: 42, lineHeight: "44px" }}>
            My <span className="k-it">Card.</span>
          </h1>
          {fixes ? (
            <span className="c-status c-fix" style={{ marginBottom: 6 }}>
              {fixes} to fix
            </span>
          ) : (
            <span className="c-status" style={{ marginBottom: 6 }}>
              <Chk />
              All set
            </span>
          )}
        </div>
        {sp.saved && <Notice tone="ok">{sp.saved === "box" ? "Your gift box is on the list. We'll ship it soon." : "Saved."}</Notice>}
        {sp.err && <Notice tone="warn">{ERR[sp.err] ?? "Something went wrong. Try again."}</Notice>}

        {/* Anything that needs a fix comes first, in its own gold-ringed group. */}
        {toFix.length > 0 && (
          <section aria-label="Needs a fix" className="c-group c-group-fix">
            {toFix.map((r) => r.node)}
          </section>
        )}
        {rest.length > 0 && (
          <section aria-label={toFix.length ? "Everything else" : "Your card"} className="c-group">
            {rest.map((r) => r.node)}
          </section>
        )}
        {/* The "What not to do" guide: a link row in the same style as the rows above. */}
        <section aria-label="The guide" className="c-group">
          <Link href="/key/guide?from=card" className="k-plain flex items-center" style={{ gap: 12, minHeight: 66, padding: "4px 0" }}>
            <span className="h-orb c-orb">
              <GuideIcon name="book" size={20} />
            </span>
            <span className="c-text">
              <span className="c-label">What not to do</span>
              <span className="c-val">The guide. Hooks and angles.</span>
            </span>
            <IconChevron label="Open the guide" quiet size={18} tone="current" style={{ color: "#8a6420", transform: "rotate(-90deg)" }} />
          </Link>
        </section>
      </main>
    </KeyShell>
  );
}
