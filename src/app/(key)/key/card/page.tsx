import "../home.css";
import "./card.css";
import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { BackLink, Cap, Chk, KeyShell, LinkText, Notice } from "@/components/key/key-ui";
import { IconAt, IconBag, IconBanknote, IconBottle, IconCamera, IconChevron, IconForm, IconGift, IconKey, IconLink, IconMail, IconPhone, IconPin, IconReceipt, KeyIconDefs } from "@/components/key/key-icons";
import { ReceiptLinkPanel } from "@/components/key/receipt-link";
import { qrSvg } from "@/lib/key/qr";
import { KEY_CONFIG, type PayoutMethod } from "@/lib/key/config";
import { pctLabel } from "@/lib/key/bigwin";
import { formatMoney, storeCreditValue } from "@/lib/key/money";
import { requireKeyMember } from "@/lib/key/session";
import { decodeShipDraft, isShipDraftError, SHIP_DRAFT_COOKIE, shipForForm } from "@/lib/key/onboarding";
import { getMonthScents, getPath, mainLink, memberEarnings, memberNoLabel } from "@/lib/key/service";
import { CopyButton } from "@/components/key/key-client";
import { GuideIcon } from "@/components/key/guide-icons";
import { FIRST_BRIEF } from "@/lib/key/briefs";
import { displayLink, fullLink, receiptDisplayLink, receiptLink, receiptPostLine } from "@/lib/key/vanity";
import { loungeUnread } from "@/lib/key/lounge-service";
import { claimVipBoxAction, pickScentAction, saveCardAction } from "../actions";
import { ClaimBoxForm, ScentPickForm } from "@/components/key/path-parts";
import { boxCount, findMonthScent, pathCopy, scentReachOut } from "@/lib/key/path";

export const dynamic = "force-dynamic";

const ERR: Record<string, string> = {
  paypal: "PayPal needs an email address.",
  venmo: "Venmo needs a US phone number or your @handle.",
  handle: "Keep at least one handle.",
  address: "We need a street, city and ZIP.",
  boxaddress: "We need a street, city and ZIP to send your box.",
  boxlocked: "Not unlocked yet. Keep selling: it opens on its own.",
  scent: "Tap a scent first.",
  scentaddress: "We need a street, city and ZIP to send your scent.",
  scentpicked: "Your scent is already picked.",
  scentnew: "The free scent is for new members.",
  scentvip: `${KEY_CONFIG.vip.locked}.`,
};

/** Which row an error belongs to, so it opens with the message showing. */
const ERR_ROW: Record<string, string> = { paypal: "c-pay", venmo: "c-pay", handle: "c-handles", address: "ship", boxaddress: "c-box", boxlocked: "c-box", scent: "c-scent", scentaddress: "c-scent", scentpicked: "c-scent", scentnew: "c-scent", scentvip: "c-scent" };

/** ok = gold check, fix = "Fix" badge (hoisted to the top), add = a badge ("Add" unless the row names its own, like "Pick" or "Claim"), none = nothing to do. */
type RowState = "ok" | "fix" | "add" | "none";

/** One row: icon, short label, current value, state. Tapping it opens its form in place (one row open at a time). */
function Row({ id, icon, label, value, state, badge, open, children }: { id: string; icon: ReactNode; label: string; value: ReactNode; state: RowState; badge?: string; open?: boolean; children: ReactNode }) {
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
        {state === "add" && <span className="c-badge">{badge ?? "Add"}</span>}
        <IconChevron label="More" quiet size={18} tone="current" className="h-chev" style={{ color: "#8a6420" }} />
      </summary>
      <div className="c-body">{children}</div>
    </details>
  );
}

const Fix = () => <span className="k-fix">Needs a fix</span>;

/** My Card: every row shows its state at a glance. Store credit "+25%" is one of the few places a percentage is allowed. */
export default async function CardPage({ searchParams }: { searchParams: Promise<{ saved?: string; err?: string; open?: string }> }) {
  const { member } = await requireKeyMember();
  const sp = await searchParams;
  const [path, scents, earnings, lounge, link] = await Promise.all([getPath(member), getMonthScents(), memberEarnings(member.id), loungeUnread(member), mainLink(member)]);
  const onFile = (member.shipTo ?? {}) as Record<string, string | null>;
  const hasAddress = Boolean(onFile.address1 && onFile.city && onFile.zip);
  // Sent back from the address or scent form: what they typed comes back (a short-lived cookie, this member only).
  const draft = isShipDraftError(sp.err) ? decodeShipDraft((await cookies()).get(SHIP_DRAFT_COOKIE)?.value, member.id) : null;
  const ship = shipForForm(onFile, draft);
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
  const openRow = sp.err ? ERR_ROW[sp.err] : sp.open === "c-scent" || sp.open === "c-box" || sp.open === "c-receipt" ? sp.open : undefined;
  const methodLabel = opts.find((o) => o.id === method)?.label ?? "Store credit";
  const handles = [member.tiktokHandle, member.igHandle].filter((h): h is string => Boolean(h)).map((h) => `@${h}`);
  const address = hasAddress ? `${onFile.address1}, ${onFile.city}` : null;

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

  // The Ulta receipt link: link + Copy, a QR to screenshot for in-store videos, a line to post.
  if (member.vanity) {
    const info = { link: receiptLink(member.vanity), shown: receiptDisplayLink(member.vanity), postLine: receiptPostLine(member.vanity), qr: await qrSvg(receiptLink(member.vanity), { light: "#ffffff" }) };
    rows.push({
      key: "receipt",
      state: "none",
      node: (
        <Row key="receipt" id="c-receipt" icon={<IconReceipt label="Ulta receipt link" quiet size={20} />} label="Ulta receipt link" value={<LinkText link={info.shown} />} state="none" open={openRow === "c-receipt"}>
          <ReceiptLinkPanel info={info} qrId="c-receipt-qr" />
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

  const shipState: RowState = hasAddress ? "ok" : "fix";
  rows.push({
    key: "ship",
    state: shipState,
    node: (
      <Row
        key="ship"
        id="ship"
        icon={<IconPin label="Ship to" quiet size={20} />}
        label="Ship to"
        value={address ?? "No address yet"}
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
          <button type="submit" className="k-pill k-pill-sm" style={{ alignSelf: "flex-end" }}>
            Save
          </button>
        </form>
      </Row>
    ),
  });

  // Your path, stop 1: the scent we send. Skipped at onboarding? Pick it here (one per creator).
  // New people only: no row for a member it is not offered to (state "none", dropped below).
  // Once picked it is shown as it is; a switch goes through us ("Reach out before it ships").
  const copy = pathCopy();
  const scentLocked = path.scent.state === "vip_locked";
  const scentDone = path.scent.state !== "pick" && !scentLocked;
  const scentShot = path.scent.state === "on_its_way" || path.scent.state === "sent" ? findMonthScent(scents, path.scent.scent)?.image : null;
  const reach = scentReachOut(member.memberNo);
  rows.push({
    key: "scent",
    state: scentDone ? "ok" : scentLocked ? "none" : "add",
    node: (
      <Row
        key="scent"
        id="c-scent"
        icon={<IconBottle label="Your scent" quiet size={20} />}
        label="Your scent"
        value={path.scent.state === "on_its_way" || path.scent.state === "sent" ? `${path.scent.scent} · ${path.scent.state === "sent" ? "sent" : "on its way"}` : scentLocked ? KEY_CONFIG.vip.locked : "Not picked yet"}
        state={scentDone ? "ok" : scentLocked ? "none" : "add"}
        badge="Pick"
        open={openRow === "c-scent"}
      >
        {scentLocked ? (
          <span style={{ fontSize: 13, lineHeight: "19px", color: "#4f4840" }}>
            <b>{KEY_CONFIG.vip.locked}.</b> {KEY_CONFIG.apply.trial.vipLine}
          </span>
        ) : path.scent.state !== "on_its_way" && path.scent.state !== "sent" ? (
          <ScentPickForm scents={scents} ship={ship} memberName={member.name} action={pickScentAction} picked={draft?.scent} />
        ) : (
          <div className="flex items-center" style={{ gap: 12 }}>
            {scentShot && (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="p-thumb" src={scentShot} alt="" width={64} height={64} />
            )}
            <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>{path.scent.scent}</span>
              <span style={{ fontSize: 12, lineHeight: "17px", color: "#4f4840" }}>{path.scent.state === "sent" ? "Sent. On the House." : "On its way. On the House."}</span>
              {path.scent.state === "on_its_way" && (
                <span style={{ fontSize: 12, lineHeight: "17px", color: "#4f4840" }}>
                  {reach.line}{" "}
                  <a href={reach.href} className="k-u" style={{ fontWeight: 600, overflowWrap: "anywhere" }}>
                    {reach.email}
                  </a>
                </span>
              )}
            </span>
          </div>
        )}
      </Row>
    ),
  });

  // Your path, stop 2: the VIP Ulta box. Locked until the unlock count, then "Claim", then on its way / sent.
  const box = path.box;
  const boxMine = box.state === "on_its_way" || box.state === "sent";
  rows.push({
    key: "box",
    state: boxMine ? "ok" : box.state === "claim" ? "add" : "none",
    node: (
      <Row
        key="box"
        id="c-box"
        icon={<IconGift label={KEY_CONFIG.path.vipBoxName} quiet size={20} />}
        label={KEY_CONFIG.path.vipBoxName}
        value={box.state === "locked" ? (path.vipLocked ? KEY_CONFIG.vip.locked : `Locked · ${boxCount(box)} bottles`) : box.state === "claim" ? "Unlocked" : box.state === "sent" ? "Sent" : "On its way"}
        state={boxMine ? "ok" : box.state === "claim" ? "add" : "none"}
        badge="Claim"
        open={openRow === "c-box"}
      >
        <div className="flex items-center" style={{ gap: 12 }}>
          <Image className="p-thumb p-thumb-cover" src={KEY_CONFIG.giftBox.image} alt="" width={128} height={128} style={{ width: 64, height: 64 }} />
          <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{box.state === "locked" ? copy.box.title : boxMine ? (box.state === "sent" ? "Sent. Enjoy it." : "On the list. Ships soon.") : "Unlocked. It's yours."}</span>
            <span style={{ fontSize: 12, lineHeight: "17px", color: "#4f4840" }}>{copy.boxDetail}</span>
          </span>
        </div>
        {box.state === "locked" && (
          <div className="flex items-center" style={{ gap: 10, marginTop: 10 }}>
            <div role="progressbar" aria-label="Bottles sold toward your VIP box" aria-valuemin={0} aria-valuemax={box.goal} aria-valuenow={box.bottles} aria-valuetext={`${boxCount(box)} bottles`} className="k-bar" style={{ flex: 1 }}>
              <div className="k-gold" style={{ width: `${box.progress * 100}%`, height: "100%", borderRadius: 9999 }} />
            </div>
            <b style={{ fontSize: 13, whiteSpace: "nowrap" }}>{boxCount(box)}</b>
          </div>
        )}
        {box.state === "claim" && (
          <div style={{ marginTop: 12 }}>
            <ClaimBoxForm ship={onFile} memberName={member.name} action={claimVipBoxAction} back="card" />
          </div>
        )}
      </Row>
    ),
  });

  const toFix = rows.filter((r) => r.state === "fix");
  const rest = rows.filter((r) => r.state !== "fix" && !(r.key === "scent" && path.scent.state === "none"));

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
        {sp.saved && <Notice tone="ok">{sp.saved === "box" ? "Your VIP box is on the list. We'll ship it soon." : sp.saved === "scent" ? "Your scent is on the list. We'll send it soon." : "Saved."}</Notice>}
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
        {/* The first brief and the "What not to do" guide: link rows in the same style as the rows above. */}
        <section aria-label="The brief and the guide" className="c-group">
          <Link href="/key/brief" className="k-plain flex items-center" style={{ gap: 12, minHeight: 66, padding: "4px 0" }}>
            <span className="h-orb c-orb">
              <IconCamera label="Your first brief" quiet size={20} />
            </span>
            <span className="c-text">
              <span className="c-label">Your first brief</span>
              <span className="c-val">{FIRST_BRIEF.title}</span>
            </span>
            <IconChevron label="Open the brief" quiet size={18} tone="current" style={{ color: "#8a6420", transform: "rotate(-90deg)" }} />
          </Link>
          <Link href="/key/guide?from=card" className="k-plain flex items-center" style={{ gap: 12, minHeight: 66, padding: "4px 0", borderTop: "1px solid var(--k-line-2)" }}>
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
