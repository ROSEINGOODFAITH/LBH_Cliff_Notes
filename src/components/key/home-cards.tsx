import Link from "next/link";
import type { ReactNode } from "react";
import { Avatar, Chk, GoldKey, RankKey } from "./key-ui";
import { IconBanknote, IconBottle, IconChat, IconChevron, IconClock, IconKey, IconLock, IconPodium, IconPot, IconTrophy, IconUnlock, LockGauge } from "./key-icons";
import { KEY_CONFIG } from "@/lib/key/config";
import { potRateLabel } from "@/lib/key/bonus";
import { keyDay } from "@/lib/key/time";
import type { BigWinStatus } from "@/lib/key/bigwin";
import { formatMoney } from "@/lib/key/money";
import type { LeaderRow } from "@/lib/key/service";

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

/** Same three lines as The Big Win screen (kept word for word). */
const BIG_WIN_POINTS = ["It's our combined efforts. Every bottle the army sells counts together.", "The more the army sells, the bigger the army's share.", "The more you sold, the bigger your cut."];

export function BigWinCard({ army, status }: { army: number; status: BigWinStatus }) {
  const goal = status.unlockBottles;
  return (
    <details id="h-bigwin" className="h-d h-light" style={{ background: "#ece6dc", color: "#1a1714", borderRadius: 20 }}>
      <summary style={{ padding: "14px 16px" }}>
        <div className="flex items-center" style={{ gap: 12 }}>
          <span style={{ lineHeight: 0 }}>
            <GoldKey width={64} id="hbw" />
          </span>
          <span className="k-cap k-cap-b" style={{ color: "#8a6420" }}>
            {KEY_CONFIG.terms.bigWin}
          </span>
          <IconChevron label="More" quiet size={18} tone="current" className="h-chev" style={{ marginLeft: "auto", color: "#8a6420" }} />
        </div>
        <div className="flex items-center" style={{ gap: 10, marginTop: 12 }}>
          <LockGauge progress={status.progress} label={status.unlocked ? "Unlocked" : "Locked"} size={26} id="hbw-lock" />
          <div
            role="progressbar"
            aria-label="Army bottles toward the unlock"
            aria-valuemin={0}
            aria-valuemax={goal}
            aria-valuenow={Math.min(army, goal)}
            aria-valuetext={`${num(army)} of ${num(goal)} bottles`}
            className="k-bar"
            style={{ flex: 1 }}
          >
            <div className="k-gold k-fill" style={{ width: `${status.progress * 100}%`, height: "100%", borderRadius: 9999 }} />
          </div>
          <IconUnlock label={`Unlocks at ${num(goal)} bottles`} size={20} tone="deep" style={{ opacity: status.unlocked ? 1 : 0.55 }} />
        </div>
        <div style={{ marginTop: 8, fontSize: 13, color: "#3a342d" }}>
          {status.unlocked ? (
            <>
              <b>Unlocked</b> · {num(army)} army bottles
            </>
          ) : (
            <>
              <b>{num(army)}</b> of {num(goal)} army bottles
            </>
          )}
        </div>
      </summary>
      <div className="h-more" style={{ padding: "2px 16px 10px" }}>
        <p className="k-ser" style={{ fontSize: 21, lineHeight: "26px" }}>
          If Laurel Bath House is ever sold, in whole or in part, <span className="k-it">the creator army gets a share of that sale.</span>
        </p>
        <ul style={{ margin: "10px 0 0", padding: 0, listStyle: "none" }}>
          {BIG_WIN_POINTS.map((p) => (
            <li key={p} className="flex items-start" style={{ gap: 12, padding: "10px 0", borderTop: "1px solid #cfc6b8" }}>
              <Chk />
              <span style={{ fontSize: 14, lineHeight: "21px" }}>{p}</span>
            </li>
          ))}
        </ul>
        <p className="k-cap" style={{ padding: "10px 0 6px", borderTop: "1px solid #cfc6b8", color: "#4f4840", letterSpacing: ".1em", lineHeight: "16px" }}>
          Not stock. Pays in cash only if Laurel Bath House is sold. Terms apply.
        </p>
        <Link href="/key/big-win" className="h-go" style={{ borderTop: "1px solid #cfc6b8" }}>
          <span className="flex items-center" style={{ gap: 10 }}>
            <IconKey label={KEY_CONFIG.terms.bigWin} quiet size={20} tone="deep" />
            {KEY_CONFIG.terms.bigWin}
          </span>
          <IconChevron label="Open" quiet size={18} tone="current" style={{ transform: "rotate(-90deg)" }} />
        </Link>
      </div>
    </details>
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

/* ------------------------------------------------------------------- invite */

/**
 * Invite row for a member who still sees Start here (the round Invite action takes over after their first sale).
 * `bonus` is set only while the limited-time invite bonus is on: a gold amount badge by the title and the one
 * full sentence underneath. Without it the row is exactly what it was.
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
      {bonus && <span style={{ fontSize: 13, lineHeight: "18px", color: "#cfc5b4" }}>{bonus.line}</span>}
    </Link>
  );
}
