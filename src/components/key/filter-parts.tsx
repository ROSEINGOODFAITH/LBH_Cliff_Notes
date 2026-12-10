import type { ReactNode } from "react";
import { BigWinStamp } from "./key-ui";
import { IconBanknote, IconGift, IconKey, IconLock, IconPeople, IconReceipt, IconVideo } from "./key-icons";
import { PotArt } from "./pot";
import { KEY_CONFIG } from "@/lib/key/config";
import { pathFigures } from "@/lib/key/path";
import { inviteBonusCopy, inviteOfferLive } from "@/lib/key/invite-bonus";

/**
 * The door's filter, on screen: the "Built for the long term" block (apply
 * page), the two-way-deal line (first onboarding screen), the member
 * benefits (trial screen), the VIP List line and the paused note. Every word
 * comes from KEY_CONFIG.apply / .vip / .useItOrLoseIt / .onboardingCopy.
 */

/** A. Before the form. ✓ in gold, ✗ muted. Skimmable in two seconds. */
export function LongTermBlock() {
  const c = KEY_CONFIG.apply.longTerm;
  return (
    <section aria-labelledby="lt-h" className="flex flex-col" style={{ gap: 10, padding: "16px 16px 14px", borderRadius: 20, background: "#0b0a09", border: "1.5px solid #5a4a2c", color: "#f2e8d5" }}>
      <h2 id="lt-h" className="k-ser" style={{ fontSize: 28, lineHeight: "30px" }}>
        {c.headline.replace(/\.$/, "")}
        <span className="k-it k-goldt">.</span>
      </h2>
      {c.line && <p style={{ fontSize: 14, lineHeight: "20px", color: "#cfc5b4" }}>{c.line}</p>}
      <ul aria-label="Who it is for" className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 6 }}>
        {c.yes.map((t) => (
          <li key={t} className="flex items-start" style={{ gap: 10, fontSize: 15, lineHeight: "20px", fontWeight: 600 }}>
            <span aria-hidden="true" className="k-goldt" style={{ width: 16, flexShrink: 0, fontWeight: 700 }}>
              ✓
            </span>
            {t}
          </li>
        ))}
      </ul>
      <ul aria-label="Not for" className="flex flex-col" style={{ margin: 0, padding: "8px 0 0", listStyle: "none", gap: 6, borderTop: "1px solid #2e2820" }}>
        {c.no.map((t) => (
          <li key={t} className="flex items-start" style={{ gap: 10, fontSize: 14, lineHeight: "19px", color: "#8f8676" }}>
            <span aria-hidden="true" style={{ width: 16, flexShrink: 0 }}>
              ✗
            </span>
            <span>
              <span className="k-sr">Not for: </span>
              {t}
            </span>
          </li>
        ))}
      </ul>
      {c.bold && <p style={{ fontSize: 16, lineHeight: "20px", fontWeight: 700 }}>{c.bold}</p>}
    </section>
  );
}

/** F. The first onboarding screen's line (and the trial line under it). */
export function TwoWayDeal({ trial }: { trial?: boolean }) {
  const c = KEY_CONFIG.onboardingCopy;
  return (
    <div role="note" className="flex flex-col" style={{ gap: 4, padding: "12px 14px", borderRadius: 16, background: "#ece6dc", color: "#1a1714" }}>
      <span style={{ fontSize: 15, lineHeight: "21px", fontWeight: 600 }}>{c.twoWay}</span>
      {trial && <span style={{ fontSize: 14, lineHeight: "20px", color: "#8a6420", fontWeight: 600 }}>{c.trialLine}</span>}
    </div>
  );
}

/** The trial screen: what every member gets, one line each, icons first. The Big Win carries its stamp. */
export function MemberBenefits() {
  const f = pathFigures();
  /** "Invite a creator. Get $50." — the same words as everywhere the invite bonus shows. */
  const invite = inviteOfferLive() ? inviteBonusCopy().headline : null;
  const rows: Array<{ icon: ReactNode; text: ReactNode }> = [
    { icon: <IconBanknote label="Paid per bottle" quiet size={22} tone="deep" />, text: <><b>{f.linkRate}</b> on every bottle through your link</> },
    { icon: <IconReceipt label="Ulta receipts" quiet size={22} tone="deep" />, text: <><b>{f.ultaRate}</b> on Ulta receipts</> },
    { icon: <IconVideo label="Ulta video" quiet size={22} tone="deep" />, text: <><b>{f.videoBonus}</b> per approved Ulta video</> },
    {
      icon: <PotArt level={2} width={30} id="tb-pot" />,
      text: <>The quarterly pot: Laurel Bath House adds <b>{f.potRate}</b> of army sales. Top {f.topN} split it.</>,
    },
    ...(invite ? [{ icon: <IconPeople label="Invite bonus" quiet size={22} tone="deep" />, text: <b>{invite}</b> }] : []),
  ];
  return (
    <section aria-labelledby="tb-h" className="flex flex-col" style={{ gap: 10 }}>
      <h2 id="tb-h" className="k-cap k-cap-b">
        {KEY_CONFIG.apply.trial.benefitsTitle}
      </h2>
      <ul className="flex flex-col" style={{ margin: 0, padding: "12px 14px", listStyle: "none", gap: 0, borderRadius: 18, background: "#ece6dc", color: "#1a1714" }}>
        {rows.map((r, i) => (
          <li key={i} className="flex items-center" style={{ gap: 12, minHeight: 44, fontSize: 15, lineHeight: "20px", borderTop: i ? "1px solid #cfc6b8" : undefined }}>
            <span className="flex items-center justify-center" style={{ width: 30, flexShrink: 0, lineHeight: 0 }}>
              {r.icon}
            </span>
            <span>{r.text}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-col" style={{ gap: 6, padding: "12px 14px", borderRadius: 18, background: "#0b0a09", border: "1.5px solid #5a4a2c" }}>
        <span className="flex flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <span className="flex items-center" style={{ gap: 10 }}>
            <IconKey label="The Big Win" size={20} />
            <b className="k-goldt" style={{ fontSize: 15 }}>
              {KEY_CONFIG.terms.bigWin}
            </b>
          </span>
          <BigWinStamp size="sm" onDark />
        </span>
        <span style={{ fontSize: 13, lineHeight: "19px", color: "#cfc5b4" }}>A share of the company sale if Laurel Bath House is ever sold.</span>
      </div>
    </section>
  );
}

/** Home / Lounge: the VIP List celebration line (a first sale put them there). */
export function VipCelebration() {
  return (
    <p role="status" className="flex items-center" style={{ gap: 10, margin: 0, padding: "10px 14px", borderRadius: 16, background: "#0b0a09", border: "1.5px solid #5a4a2c", color: "#f2e8d5", fontSize: 14, lineHeight: "19px" }}>
      <IconGift label="VIP List" size={20} />
      <span>
        <b className="k-goldt">{KEY_CONFIG.vip.celebrate.split(".")[0]}.</b>
        {KEY_CONFIG.vip.celebrate.slice(KEY_CONFIG.vip.celebrate.indexOf(".") + 1)}
      </span>
    </p>
  );
}

/**
 * Home: "You made it. You're on the VIP List." for a while after joining it (KEY_CONFIG.vip.celebrateDays),
 * with "Pick your free scent" until a scent is picked (scentHref null hides the button).
 */
export function VipBanner({ title, scentHref, button }: { title: string; scentHref: string | null; button: string }) {
  const dot = title.indexOf(". ");
  return (
    <section id="h-vip" role="status" aria-label={title} className="flex flex-col" style={{ gap: 12, margin: 0, padding: "16px 16px", borderRadius: 18, background: "#0b0a09", border: "1.5px solid #b08a3e", color: "#f2e8d5" }}>
      <span className="flex items-center" style={{ gap: 10 }}>
        <IconGift label="VIP List" size={24} />
        <span className="k-ser" style={{ fontSize: 22, lineHeight: "26px" }}>
          {dot > 0 ? (
            <>
              {title.slice(0, dot + 1)} <i className="k-goldt">{title.slice(dot + 2)}</i>
            </>
          ) : (
            <i className="k-goldt">{title}</i>
          )}
        </span>
      </span>
      <span style={{ fontSize: 14, lineHeight: "19px", color: "#cfc5b4" }}>{KEY_CONFIG.vip.celebrate.slice(KEY_CONFIG.vip.celebrate.indexOf(".") + 1).trim()}</span>
      {scentHref && (
        <a href={scentHref} id="h-vip-scent" className="k-pill k-pill-sm k-gold k-pill-gold" style={{ alignSelf: "flex-start", height: 44 }}>
          {button}
        </a>
      )}
    </section>
  );
}

/** Home / Lounge: a trial member's clock ("Make your first sale in 30 days to join the VIP List"). */
export function TrialLine({ daysLeft }: { daysLeft: number }) {
  return (
    <p role="note" className="flex items-center" style={{ gap: 10, margin: 0, padding: "10px 14px", borderRadius: 16, background: "#ece6dc", color: "#1a1714", fontSize: 14, lineHeight: "19px" }}>
      <IconLock label="Trial" quiet size={20} tone="deep" />
      <span>
        <b>Trial.</b> {KEY_CONFIG.onboardingCopy.trialLine} <span style={{ color: "#8a6420", fontWeight: 600 }}>{daysLeft === 1 ? "1 day left." : `${daysLeft} days left.`}</span>
      </span>
    </p>
  );
}

/** Home / Lounge: the kind paused note. */
export function PausedNote({ reason }: { reason?: string | null }) {
  const email = KEY_CONFIG.contact.creatorEmail;
  return (
    <p role="status" style={{ margin: 0, padding: "12px 14px", borderRadius: 16, background: "#f3e3d6", border: "1px solid #c9a089", color: "#3a2218", fontSize: 14, lineHeight: "20px" }}>
      {reason === "no_sale_30d" ? KEY_CONFIG.useItOrLoseIt.note : KEY_CONFIG.useItOrLoseIt.noteByTeam}{" "}
      <a className="k-u" href={`mailto:${email}?subject=${encodeURIComponent("Turn my Key back on")}`} style={{ fontWeight: 600, overflowWrap: "anywhere" }}>
        {email}
      </a>
    </p>
  );
}
