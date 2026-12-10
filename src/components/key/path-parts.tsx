import "./path.css";
import Link from "next/link";
import type { ReactNode } from "react";
import { Chk } from "./key-ui";
import { IconBottle, IconChevron, IconGift, IconVideo, LockGauge } from "./key-icons";
import { KEY_CONFIG } from "@/lib/key/config";
import { boxCount, pathCopy, pathFigures, type MonthScent, type PathState } from "@/lib/key/path";
import { FindYourStore, InStoreFinePrint } from "./gift-key-points";

/**
 * "Your path" building blocks, shared by onboarding, /key/path and My Card so
 * the three stops look and read the same everywhere:
 *   ScentCards   the month's scents, two by two (radio cards)
 *   ShipToBlock  the address on file, or the fields to type one
 *   PathStops    the stops (three, or two without the scent) with the line between them; detail opens on tap
 *   ScentPickForm / ClaimBoxForm   the two small forms (My Card, /key/path)
 * No client JavaScript: picking is a radio input, opening is <details>.
 */

type Ship = Record<string, string | null | undefined>;

/* ------------------------------------------------------------ scent cards */

export function ScentCards({ scents, picked, small, required }: { scents: MonthScent[]; picked?: string | null; small?: boolean; /** The browser asks for a pick before sending (the server checks again). */ required?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Pick your scent" className="p-scents">
      {scents.map((s) => (
        <label key={s.name} style={{ display: "block" }}>
          <input className="k-sr" type="radio" name="scent" value={s.name} defaultChecked={picked?.toLowerCase() === s.name.toLowerCase()} required={required} />
          <span className={`p-scent ${small ? "p-scent-sm" : ""}`}>
            {s.image ? (
              // A plain <img>: the Back Room can point a scent at any image address, which next/image would refuse.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={s.image} alt="" width={230} height={320} decoding="async" />
            ) : (
              <span className="flex items-center justify-center" style={{ height: small ? 96 : 132 }}>
                <IconBottle label={s.name} quiet size={56} tone="deep" strokeWidth={1} />
              </span>
            )}
            <span className="p-scent-name">{s.name}</span>
            <Chk />
          </span>
        </label>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- ship to */

/**
 * The address on file with an "Edit" that opens the fields, or just the fields when there is none yet. Field names match My Card.
 * `required`: the browser asks for street, city and a ZIP before sending (the server checks again and keeps what was typed).
 */
export function ShipToBlock({ ship, memberName, note, bare, required }: { ship: Ship; memberName?: string | null; note?: ReactNode; bare?: boolean; required?: boolean }) {
  const has = Boolean(ship.address1 && ship.city && ship.zip);
  const need: Record<string, boolean> = required ? { required: true } : {};
  const field = (name: string, label: string, value: string | null | undefined, extra: Record<string, string | number | boolean> = {}) => (
    <label className="p-field">
      {label}
      <input className="k-input" name={name} defaultValue={value ?? ""} {...extra} />
    </label>
  );
  return (
    <div className="p-ship flex flex-col" style={bare ? { gap: 8 } : { background: "#ece6dc", borderRadius: 20, padding: "14px 16px", gap: 8 }}>
      <span className="k-cap k-cap-b">Ship to</span>
      {has && (
        <div className="flex items-center justify-between" style={{ gap: 10 }}>
          <div style={{ fontSize: 15, lineHeight: "21px", minWidth: 0, overflowWrap: "anywhere" }}>
            {ship.name}
            <br />
            {ship.address1}
            {ship.address2 ? `, ${ship.address2}` : ""}
            <br />
            {ship.city}, {ship.province} {ship.zip}
          </div>
          <Chk label="On file" />
        </div>
      )}
      <details open={!has}>
        <summary style={{ color: "#8a6420", fontSize: 14, fontWeight: 600, minHeight: 44, display: has ? "flex" : "none", alignItems: "center" }}>Edit</summary>
        <div className="flex flex-col" style={{ gap: 8, paddingTop: 2 }}>
          {field("shipName", "Full name", ship.name ?? memberName, { autoComplete: "name" })}
          {field("address1", "Street address", ship.address1, { autoComplete: "address-line1", ...need })}
          {field("address2", "Apt, suite (optional)", ship.address2, { autoComplete: "address-line2" })}
          {field("city", "City", ship.city, { autoComplete: "address-level2", ...need })}
          <div className="grid grid-cols-2" style={{ gap: 8 }}>
            {field("province", "State", ship.province, { autoComplete: "address-level1", maxLength: 2 })}
            {field("zip", "ZIP", ship.zip, { autoComplete: "postal-code", inputMode: "numeric", ...(required ? { required: true, pattern: "[0-9]{5}(-[0-9]{4})?", title: "5-digit ZIP" } : {}) })}
          </div>
          <input type="hidden" name="country" value={ship.country ?? "US"} />
        </div>
      </details>
      {note && <div style={{ fontSize: 12, color: "#4f4840" }}>{note}</div>}
    </div>
  );
}

/* ------------------------------------------------------------- small forms */

/** Pick the scent later (My Card): the same cards, the address, one button. `picked` = what they tapped before the form came back. */
export function ScentPickForm({ scents, ship, memberName, action, picked }: { scents: MonthScent[]; ship: Ship; memberName?: string | null; action: (fd: FormData) => void | Promise<void>; picked?: string | null }) {
  return (
    <form action={action} className="flex flex-col" style={{ gap: 12 }}>
      <ScentCards scents={scents} small picked={picked} required />
      <ShipToBlock ship={ship} memberName={memberName} bare required />
      <button type="submit" className="k-pill k-pill-sm" style={{ alignSelf: "flex-end", height: 48 }}>
        Send it
      </button>
    </form>
  );
}

/** Claim the VIP box: confirm where it goes, one gold button. The server checks the count again. */
export function ClaimBoxForm({ ship, memberName, action, back }: { ship: Ship; memberName?: string | null; action: (fd: FormData) => void | Promise<void>; back: "card" | "path" }) {
  return (
    <form action={action} className="flex flex-col" style={{ gap: 12 }}>
      <input type="hidden" name="back" value={back} />
      <ShipToBlock ship={ship} memberName={memberName} bare />
      <button type="submit" className="k-pill k-gold k-pill-gold" style={{ height: 52 }}>
        Claim my VIP box
      </button>
    </form>
  );
}

/* ------------------------------------------------------------ the 3 stops */

function Stop({ id, done, open, orb, title, sub, note, chip, children }: { id: string; done?: boolean; open?: boolean; orb: ReactNode; title: string; sub: string; note?: string; chip: ReactNode; children: ReactNode }) {
  return (
    <li className={`p-stop ${done ? "is-done" : ""}`}>
      <details id={id} open={open}>
        <summary>
          {orb}
          <span className="p-text">
            <span className="p-title">{title}</span>
            <span className="p-sub">{sub}</span>
            {note && <span className="k-cap p-note">{note}</span>}
          </span>
          {chip}
          <IconChevron label="More" quiet size={18} tone="current" className="p-chev" style={{ color: "#8a6420" }} />
        </summary>
        <div className="p-body">{children}</div>
      </details>
    </li>
  );
}

/**
 * The three stops. `state` says where this member is; the three `…Body` slots
 * let a page put a form or a link behind a stop (the claim form, "Pick your
 * scent", "Open Submit"). Without a slot the stop shows its plain detail.
 */
export function PathStops({
  state,
  scentImage,
  open,
  scentBody,
  boxBody,
  videoBody,
}: {
  state: PathState;
  /** Bottle shot of the scent they picked, if we still have it on this month's list. */
  scentImage?: string | null;
  open?: "scent" | "box" | "video";
  scentBody?: ReactNode;
  boxBody?: ReactNode;
  videoBody?: ReactNode;
}) {
  const copy = pathCopy();
  const f = pathFigures();
  const { scent, box } = state;
  const scentLocked = scent.state === "vip_locked";
  const scentDone = scent.state !== "pick" && !scentLocked;
  const boxMine = box.state === "on_its_way" || box.state === "sent";
  const vipLock = KEY_CONFIG.vip.locked;
  return (
    <ol className="p-stops" aria-label="Your path">
      {/* No scent stop for a member the free scent is not offered to (David: "Only offer it to new people"). */}
      {scent.state !== "none" && (
        <Stop
          id="p-scent"
          done={scentDone}
          open={open === "scent"}
          orb={
            <span className="p-orb">
              <IconBottle label="Your scent" quiet size={22} />
              {scentDone && <Chk label="Done" />}
            </span>
          }
          title={copy.scent.title}
          sub={scent.state === "on_its_way" || scent.state === "sent" ? `${scent.scent}. ${scent.state === "sent" ? "Sent." : "On its way."}` : scentLocked ? vipLock : copy.scent.sub}
          chip={scentDone ? null : scentLocked ? <span className="p-chip is-plain">Locked</span> : <span className="p-chip is-plain">Pick</span>}
        >
          {scentLocked ? (
            <span>
              <b>{vipLock}.</b> {KEY_CONFIG.apply.trial.vipLine}
            </span>
          ) : scent.state === "on_its_way" || scent.state === "sent" ? (
            <div className="flex items-center" style={{ gap: 12 }}>
              {scentImage && (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="p-thumb" src={scentImage} alt="" width={64} height={64} />
            )}
            <span>
              <b>{scent.scent}</b>, on the House. {scent.state === "sent" ? "We sent it." : "We are packing it."}
            </span>
          </div>
        ) : (
          scentBody ?? <span>Pick it any time from My Card. On the House.</span>
        )}
      </Stop>
      )}
      <Stop
        id="p-box"
        done={boxMine}
        open={open === "box"}
        orb={
          boxMine ? (
            <span className="p-orb">
              <IconGift label={KEY_CONFIG.path.vipBoxName} quiet size={22} />
              <Chk label="Done" />
            </span>
          ) : box.state === "claim" ? (
            <span className="p-orb is-gold">
              <IconGift label={KEY_CONFIG.path.vipBoxName} quiet size={22} tone="current" />
            </span>
          ) : (
            <span className="p-orb">
              <LockGauge progress={box.progress} label={`Locked. ${boxCount(box)} bottles`} size={24} tone="gold" id="p-lock" />
            </span>
          )
        }
        title={copy.box.title}
        sub={boxMine ? `Your ${KEY_CONFIG.path.vipBoxName}. ${box.state === "sent" ? "Sent." : "On its way."}` : box.state === "claim" ? `Your ${KEY_CONFIG.path.vipBoxName} is unlocked.` : state.vipLocked ? `${copy.box.sub} ${KEY_CONFIG.vip.badge} only.` : copy.box.sub}
        chip={boxMine ? null : box.state === "claim" ? <span className="p-chip is-plain is-gold">Claim</span> : <span className="p-chip is-plain">{boxCount(box)}</span>}
      >
        <div className="flex items-center" style={{ gap: 12 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="p-thumb p-thumb-cover" src={KEY_CONFIG.giftBox.image} alt="" width={64} height={64} />
          <span>
            <b>{KEY_CONFIG.path.vipBoxName}.</b> {copy.boxDetail}
          </span>
        </div>
        {!boxMine && box.state === "locked" && (
          <div className="flex items-center" style={{ gap: 10, marginTop: 10 }}>
            <div role="progressbar" aria-label="Bottles sold toward your VIP box" aria-valuemin={0} aria-valuemax={box.goal} aria-valuenow={box.bottles} aria-valuetext={`${boxCount(box)} bottles`} className="k-bar" style={{ flex: 1 }}>
              <div className="k-gold" style={{ width: `${box.progress * 100}%`, height: "100%", borderRadius: 9999 }} />
            </div>
            <b style={{ fontSize: 13, color: "#1a1714", whiteSpace: "nowrap" }}>{boxCount(box)}</b>
          </div>
        )}
        {boxBody && <div style={{ marginTop: 12 }}>{boxBody}</div>}
      </Stop>
      <Stop
        id="p-video"
        done={state.videoDone}
        open={open === "video"}
        orb={
          <span className="p-orb">
            <IconVideo label="Film inside Ulta" quiet size={22} />
            {state.videoDone && <Chk label="Done" />}
          </span>
        }
        title={copy.video.title}
        sub={state.video === "approved" ? "Your video is approved." : state.video === "in_review" ? "Your video is with us." : `Get paid ${f.videoBonus} per video shot inside an Ulta.`}
        note="Only approved videos are paid"
        chip={state.video === "approved" ? null : <span className="p-chip is-plain">{state.video === "in_review" ? "In review" : f.videoBonus}</span>}
      >
        <FindYourStore />
        <InStoreFinePrint label="The rules" open />
        {videoBody && <div style={{ marginTop: 4 }}>{videoBody}</div>}
      </Stop>
    </ol>
  );
}

/** A quiet link row used behind a stop ("Open Submit", "Pick it on My Card"). 44px tall. */
export function PathLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="k-u flex items-center" style={{ minHeight: 44, fontSize: 14, fontWeight: 600 }}>
      {children}
    </Link>
  );
}
