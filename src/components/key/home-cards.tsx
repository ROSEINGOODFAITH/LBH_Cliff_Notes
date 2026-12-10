import Link from "next/link";
import type { ReactNode } from "react";
import { Avatar, BigWinStamp, GoldKey, RankKey } from "./key-ui";
import { IconBanknote, IconBottle, IconCamera, IconChat, IconChevron, IconClock, IconKey, IconLock, IconPodium, IconPot, IconTrophy } from "./key-icons";
import { KEY_CONFIG } from "@/lib/key/config";
import { potRateLabel } from "@/lib/key/bonus";
import { keyDay } from "@/lib/key/time";
import { formatMoney } from "@/lib/key/money";
import type { LeaderRow } from "@/lib/key/service";
import { headlineParts, type InviteBonusCopy } from "@/lib/key/invite-bonus";
import { CopyButton } from "./key-client";

/**
 * Home dashboard cards. One idea per card: an icon, one number or status, and a
 * few words. Everything else sits inside the card and opens in place (<details>).
 * Creator-facing rule: counts, dollars and rank. The one percentage here is the
 * pot's rate (David, Dec 2026), shown as what Laurel Bath House adds on top.
 */

const num = (v: number) => v.toLocaleString("en-US");

function Row({ icon, label, value }: { icon: ReactNode; label: string; value: ReactNode }) {
  return (
    <div className="h-row">
      {icon}
      <span>{label}</span>
      <span className="h-val">{value}</span>
    </div>
  );
}

/* ----------------------------------------------------------- quarterly bonus */

/**
 * One seat per seller who splits the pot (topN from config: five). Taken seats
 * are filled; the member's own seat glows. Outside the group, their marker
 * sits past a dotted gap.
 */
function Seats({ topN, taken, rank }: { topN: number; taken: number; rank: number | null }) {
  const inside = rank !== null && rank <= topN;
  const label = rank === null ? `${Math.min(taken, topN)} of ${topN} bonus seats taken. You are not on the board yet.` : inside ? `You hold seat ${rank} of the top ${topN}.` : `You are No. ${rank}, outside the top ${topN}.`;
  return (
    <div role="img" aria-label={label} className="h-seats" style={{ marginTop: 14, minHeight: 22 }}>
      {Array.from({ length: topN }, (_, i) => i + 1).map((seat) => (
        <span key={seat} className={`h-seat ${seat === rank ? "is-you" : seat <= taken ? "is-taken" : ""}`} />
      ))}
      {rank !== null && !inside && (
        <>
          <span className="h-gap" />
          <span className="h-you" />
        </>
      )}
    </div>
  );
}

export function BonusCard({
  potCents,
  rank,
  inTop,
  toTop,
  taken,
  daysLeft,
  paysOn,
  lastPotPaysOn,
  top3,
  memberId,
}: {
  /** Dollars in the pot right now (0 = nothing in it yet). */
  potCents: number;
  /** The member's rank this quarter; null = no Bottle Sold this quarter yet. */
  rank: number | null;
  inTop: boolean;
  toTop: number;
  /** How many sellers are ranked this quarter. */
  taken: number;
  daysLeft: number;
  paysOn: Date;
  /** Set for the first days of a new quarter while last quarter's pot is still waiting to be paid. */
  lastPotPaysOn?: Date | null;
  top3: LeaderRow[];
  memberId: string;
}) {
  const topN = KEY_CONFIG.quarterlyBonus.topN;
  const amount = formatMoney(Math.max(0, potCents), { whole: true });
  const line = (icon: ReactNode, text: string) => (
    <li className="flex items-center" style={{ gap: 10, minHeight: 36, fontSize: 14, lineHeight: "20px" }}>
      {icon}
      <span>{text}</span>
    </li>
  );
  return (
    <details id="h-bonus" className="h-d k-dark" style={{ padding: 0 }}>
      <summary style={{ padding: "16px 18px 14px" }}>
        <div className="flex items-center" style={{ gap: 14 }}>
          <IconPot label={potCents > 0 ? KEY_CONFIG.terms.quarterlyBonus : `${KEY_CONFIG.terms.quarterlyBonus}, empty`} empty={potCents <= 0} size={52} strokeWidth={1} />
          <span className="flex flex-col" style={{ minWidth: 0 }}>
            <span className="k-ser k-goldt" style={{ fontSize: amount.length > 8 ? 36 : amount.length > 6 ? 44 : 52, lineHeight: "50px", whiteSpace: "nowrap" }}>
              {amount}
            </span>
            <span style={{ fontSize: 14, color: "#cfc5b4" }}>in the pot</span>
          </span>
        </div>
        <Seats topN={topN} taken={taken} rank={rank} />
        <div className="flex items-center justify-between" style={{ gap: 8, marginTop: 10, color: "#cfc5b4" }}>
          <span style={{ fontSize: 14 }}>Top {topN} split it</span>
          <span className="h-chip">
            <IconClock label="Time left this quarter" size={14} tone="current" />
            {num(daysLeft)} {daysLeft === 1 ? "day" : "days"}
          </span>
        </div>
        {lastPotPaysOn && (
          <div style={{ marginTop: 10, fontSize: 13, lineHeight: "18px", color: "#cfc5b4" }}>
            Last quarter&apos;s pot is closed. It pays {keyDay(lastPotPaysOn)}, after Laurel Bath House signs off.
          </div>
        )}
        <div className="flex items-center justify-between" style={{ gap: 8, marginTop: 12 }}>
          {rank === null ? (
            <span className="h-chip h-chip-lg">
              <IconLock label="Locked" size={16} tone="current" />
              Sell 1 bottle to get in
            </span>
          ) : inTop ? (
            <span className="h-chip h-chip-lg h-chip-in">
              <IconTrophy label="In the top group" size={16} tone="current" />
              You&apos;re in · No. {num(rank)}
            </span>
          ) : (
            <span className="h-chip h-chip-lg">
              <IconPodium label="Your rank" size={16} tone="current" />
              No. {num(rank)}
            </span>
          )}
          <IconChevron label="More" quiet size={18} tone="current" className="h-chev" style={{ color: "#e6c780" }} />
        </div>
      </summary>
      <div className="h-more">
        <div className="k-cap k-cap-b k-goldt" style={{ borderTop: "1px solid #2a2622", paddingTop: 14 }}>
          {KEY_CONFIG.terms.quarterlyBonus}
        </div>
        <ul style={{ margin: 0, padding: "6px 0 8px", listStyle: "none" }}>
          {line(<IconBottle label="Bottles Sold" quiet size={20} />, `Every bottle sold adds ${potRateLabel()} to the pot.`)}
          {line(<IconPot label="The pot" quiet size={20} />, "Laurel Bath House pays it, on top of what you earn.")}
          {line(<IconPodium label="Top sellers" quiet size={20} />, `Top ${topN} sellers split it.`)}
          {line(<IconBanknote label="Pay date" quiet size={20} />, `Pays ${keyDay(paysOn)}.`)}
        </ul>
        {rank !== null && !inTop && <Row icon={<IconBottle label="Bottles" quiet size={20} />} label={`To reach the top ${topN}`} value={`${num(toTop)} ${toTop === 1 ? "bottle" : "bottles"}`} />}
        {top3.length > 0 && (
          <div style={{ borderTop: "1px solid #2a2622", paddingTop: 12 }}>
            <span className="k-cap" style={{ color: "#b3a998", letterSpacing: ".12em" }}>
              Top 3 right now
            </span>
            <ol style={{ margin: "4px 0 0", padding: 0, listStyle: "none" }}>
              {top3.map((r) => (
                <li key={r.memberId} className="flex items-center" style={{ gap: 10, minHeight: 36, fontSize: 14 }}>
                  <span style={{ width: 36, lineHeight: 0 }}>
                    <RankKey rank={r.rank} />
                  </span>
                  <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.memberId === memberId ? `You · ${r.handle}` : r.handle}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
        <Link href="/key/army" className="h-go" style={{ borderTop: "1px solid #2a2622", marginTop: top3.length ? 6 : 0 }}>
          <span className="flex items-center" style={{ gap: 10 }}>
            <IconPodium label="Leaderboard" quiet size={20} />
            Leaderboard
          </span>
          <IconChevron label="Open" quiet size={18} tone="current" style={{ transform: "rotate(-90deg)" }} />
        </Link>
      </div>
    </details>
  );
}

/* ------------------------------------------------------------- the big win */

/**
 * The Big Win on Home: one quiet row at the bottom (it is not live), with its
 * stamp. Everything about it lives on its own screen, so nothing is repeated here.
 */
export function BigWinRow() {
  return (
    <Link href="/key/big-win" id="h-bigwin" className="k-plain flex items-center" style={{ gap: 12, minHeight: 68, padding: "12px 14px 12px 12px", background: "#ece6dc", color: "#1a1714", borderRadius: 20 }}>
      <span aria-hidden="true" style={{ lineHeight: 0, opacity: KEY_CONFIG.bigWin.stamp ? 0.55 : 1, flexShrink: 0 }}>
        <GoldKey width={56} id="hbw" decorative />
      </span>
      <span className="flex flex-1 flex-col items-start" style={{ gap: 6, minWidth: 0 }}>
        <b style={{ fontSize: 15 }}>{KEY_CONFIG.terms.bigWin}</b>
        <BigWinStamp size="sm" />
      </span>
      <IconChevron label="Open" quiet size={18} tone="current" style={{ transform: "rotate(-90deg)", color: "#8a6420" }} />
    </Link>
  );
}

/* --------------------------------------------------------------- the lounge */

/** Cut a line to a few words for the preview (the row also ellipsizes, as a safety net). */
function fewWords(text: string, max = 34): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const at = cut.lastIndexOf(" ");
  return `${cut.slice(0, at > 12 ? at : max).replace(/[\s.,;:!?-]+$/, "")}…`;
}

export function LoungeRow({ count, alert, faces, latest }: { count: number; alert: { dropName: string | null } | null; faces: string[]; latest: { author: string; body: string } | null }) {
  const tag = (text: string) => (
    <span className="k-gold" style={{ display: "inline-block", padding: "1px 6px", borderRadius: 6, fontSize: 10, fontWeight: 600, letterSpacing: ".06em", marginRight: 6 }}>
      {text}
    </span>
  );
  return (
    <Link href="/key/lounge" id="h-lounge" className="k-plain flex items-center" style={{ gap: 12, minHeight: 68, padding: "12px 14px 12px 16px", background: "#ece6dc", color: "#1a1714", borderRadius: 20 }}>
      <span className="h-orb" style={{ width: 44, height: 44, boxShadow: "none" }}>
        <IconChat label="The Lounge" size={22} />
        {count > 0 && (
          <span className="h-badge">
            {count > 99 ? "99+" : count}
            <span className="k-sr"> new</span>
          </span>
        )}
      </span>
      <span className="flex flex-1 flex-col" style={{ gap: 3, minWidth: 0 }}>
        <span className="flex items-center justify-between" style={{ gap: 8, minHeight: 26 }}>
          <b aria-hidden="true" style={{ fontSize: 15 }}>
            The Lounge
          </b>
          {faces.length > 0 && (
            <span className="flex" style={{ flexShrink: 0 }}>
              {faces.map((f, i) => (
                <span key={f} style={{ marginLeft: i ? -8 : 0, lineHeight: 0 }}>
                  <Avatar handle={f} size={26} ring={i ? "#ece6dc" : undefined} />
                </span>
              ))}
            </span>
          )}
        </span>
        <span style={{ display: alert || latest?.body ? undefined : "none", fontSize: 13, color: "#4f4840", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {alert?.dropName ? (
            <>
              {tag("NEW DROP")}
              {alert.dropName}
            </>
          ) : alert ? (
            <>
              {tag("NEW")}
              From Laurel Bath House
            </>
          ) : latest?.body ? (
            fewWords(latest.body)
          ) : null}
        </span>
      </span>
      <IconChevron label="Open" quiet size={18} tone="current" style={{ transform: "rotate(-90deg)", color: "#8a6420" }} />
    </Link>
  );
}

/* ---------------------------------------------------------------- the brief */

/** "Your first brief": one line and "Read the brief →", in the Lounge row's style. Evergreen; it opens /key/brief. */
export function BriefRow({ title }: { title: string }) {
  return (
    <Link href="/key/brief" id="h-brief" className="k-plain flex items-center" style={{ gap: 12, minHeight: 68, padding: "12px 14px 12px 16px", background: "#ece6dc", color: "#1a1714", borderRadius: 20 }}>
      <span className="h-orb" style={{ width: 44, height: 44, boxShadow: "none" }}>
        <IconCamera label="Your first brief" size={22} />
      </span>
      <span className="flex flex-1 flex-col" style={{ gap: 3, minWidth: 0 }}>
        <span className="k-cap k-cap-b" style={{ color: "#8a6420" }}>
          Your first brief
        </span>
        <b className="k-ser k-it" style={{ fontSize: 21, lineHeight: "24px", fontWeight: 400 }}>
          {title}
        </b>
        <span style={{ fontSize: 13, fontWeight: 600, color: "#8a6420" }}>Read the brief →</span>
      </span>
    </Link>
  );
}

/* ------------------------------------------------------------------- invite */

/**
 * The invite offer, as a banner high on Home (after the tiles and actions, before Your path), only
 * while the offer is on: "Invite a creator. Get $50.", the one-line condition, the $50 coin with a
 * key, and one button into Share Key. The words come from KEY_CONFIG.inviteBonus.copy.
 */
export function InviteBanner({ copy }: { copy: InviteBonusCopy }) {
  const [lead, gold] = headlineParts(copy.headline);
  return (
    <section id="h-offer" aria-labelledby="h-offer-title" className="h-offer">
      <div className="flex flex-col" style={{ minWidth: 0 }}>
        <h2 id="h-offer-title" className="k-ser h-offer-head">
          {lead}
          {gold && (
            <>
              {" "}
              <span className="k-goldt">{gold}</span>
            </>
          )}
        </h2>
        <p className="h-offer-sub">{copy.sub}</p>
      </div>
      <span className="h-offer-art" aria-hidden="true">
        <span className="h-offer-coin k-gold">{copy.amount}</span>
        <span className="h-offer-key">
          <GoldKey width={34} vertical decorative id="hk-offer" />
        </span>
      </span>
      <Link href="/key/share" id="h-offer-go" className="k-pill k-gold k-pill-gold h-offer-go">
        <IconKey label="Invite a creator" quiet size={18} tone="current" />
        {copy.button}
      </Link>
    </section>
  );
}

/**
 * Invite row for a member who still sees Start here (the round Invite action takes over after their first sale).
 * `bonus` is set only while the invite bonus is on: a gold amount badge by the title (the banner above says the rest).
 */
export function InviteRow({ keys, bonus }: { keys: number; bonus?: { label: string; line: string } | null }) {
  return (
    <Link href="/key/share" id="h-invite" className="k-plain flex flex-col" style={{ gap: 10, minHeight: 68, padding: "12px 14px 12px 16px", justifyContent: "center", background: "#0b0a09", color: "#f2e8d5", borderRadius: 20, ...(bonus ? { boxShadow: "inset 0 0 0 1px rgba(195,154,76,.6)" } : {}) }}>
      <span className="flex items-center" style={{ gap: 12 }}>
        <span className="h-orb" style={{ width: 44, height: 44 }}>
          <IconKey label="Keys to invite a creator" quiet size={22} />
        </span>
        <span className="flex flex-1 flex-wrap items-center" style={{ gap: "4px 8px", minWidth: 0 }}>
          <b style={{ fontSize: 15 }}>Invite a creator</b>
          {bonus && (
            <span className="k-gold" style={{ display: "inline-flex", alignItems: "center", height: 22, padding: "0 8px", borderRadius: 9999, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}>
              {bonus.label}
              <span className="k-sr"> {bonus.line}</span>
            </span>
          )}
        </span>
        <span role="img" aria-label={`${num(keys)} ${keys === 1 ? "Key" : "Keys"} left`} className="flex items-center" style={{ gap: 2 }}>
          {Array.from({ length: Math.max(KEY_CONFIG.invites.keysPerMember, Math.min(keys, 5)) }, (_, i) => (
            <IconKey key={i} label="Key" quiet size={20} style={{ opacity: i < keys ? 1 : 0.28 }} />
          ))}
        </span>
        <IconChevron label="Open" quiet size={18} tone="current" style={{ transform: "rotate(-90deg)", color: "#e6c780" }} />
      </span>
    </Link>
  );
}

/* -------------------------------------------------------------- trial code */

/**
 * A trial member's one-time code, small, near the top of Home while it is
 * unused and not expired: "Your $39 code · TRIAL-… · Buy now". Buy now opens
 * the store with the code already applied; the code can be copied too.
 */
export function TrialCodeCard({ title, code, href, button }: { title: string; code: string; href: string; button: string }) {
  return (
    <section id="h-trial-code" aria-label={title} className="flex items-center" style={{ gap: 12, padding: "12px 12px 12px 16px", borderRadius: 18, background: "#ece6dc", color: "#1a1714" }}>
      <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
        <span className="k-cap k-cap-b" style={{ color: "#8a6420" }}>
          {title}
        </span>
        <span className="flex items-center" style={{ gap: 4, minWidth: 0 }}>
          <span className="k-mono" style={{ fontSize: 15, fontWeight: 600, letterSpacing: ".06em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {code}
          </span>
          <CopyButton text={code} label="Copy" className="k-link" style={{ height: 36, flexShrink: 0, fontSize: 13 }} />
        </span>
      </span>
      <a href={href} id="h-trial-buy" className="k-pill k-pill-sm k-gold k-pill-gold" style={{ flexShrink: 0, height: 44 }}>
        {button}
      </a>
    </section>
  );
}
