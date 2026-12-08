import Link from "next/link";
import { Avatar, BigWinStamp, Cap, KeyShell, RankMark } from "@/components/key/key-ui";
import { KEY_CONFIG } from "@/lib/key/config";
import { daysLeftInQuarter } from "@/lib/key/bonus";
import { keyDay } from "@/lib/key/time";
import { requireKeyMember } from "@/lib/key/session";
import { activeMemberCount, armyLifetimeBottles, handleOf, leaderboard, standing } from "@/lib/key/service";
import { memberPot } from "@/lib/key/payout-service";
import { loungeUnread } from "@/lib/key/lounge-service";
import { HowPotWorks, PotHero, PotPayChip, PotStatus, PotSteps } from "@/components/key/pot";

export const dynamic = "force-dynamic";

/**
 * The Army: one idea — the pot. The LBH Funded Quarterly Bonus drawn as a
 * literal pot that fills as the army sells, then the leaderboard ("This
 * quarter" by default: the board the pot is split on, with an "All time"
 * toggle). The pot's rate is shown, as what Laurel Bath House adds on top.
 */
export default async function ArmyPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const { member } = await requireKeyMember();
  const sp = await searchParams;
  const period = sp.period === "all" ? "all" : "quarter";
  const now = new Date();
  const topN = KEY_CONFIG.quarterlyBonus.topN;
  const [board, members, army, pot, lounge] = await Promise.all([leaderboard(period, 25, now), activeMemberCount(), armyLifetimeBottles(), memberPot(member.id, now), loungeUnread(member)]);
  const me = standing(board, member.id);
  const mine = pot.standing;
  const q = pot.quarter;
  const tab = (p: "quarter" | "all", label: string) => (
    <Link
      href={p === "quarter" ? "/key/army" : "/key/army?period=all"}
      aria-current={period === p ? "true" : undefined}
      className="k-plain flex items-center"
      style={{ height: 44, padding: "0 13px", borderRadius: 9999, fontSize: 13, whiteSpace: "nowrap", ...(period === p ? { background: "#141210", color: "#e6c780", fontWeight: 600 } : { color: "#3a342d", fontWeight: 500 }) }}
    >
      {label}
    </Link>
  );

  return (
    <KeyShell active="/key/army" loungeNew={lounge.count}>
      <section className="flex flex-col" style={{ background: "linear-gradient(180deg,#000 0%,#0b0a09 74%,#3a2810 100%)", color: "#f2e8d5", padding: "8px 24px 24px", gap: 14 }}>
        <div className="flex items-center justify-between">
          <Cap style={{ color: "#b3a998" }}>
            The Army · {members.toLocaleString("en-US")} {members === 1 ? "member" : "members"}
          </Cap>
          <Link href="/key/details" className="k-cap k-goldt k-plain flex items-center" style={{ height: 44, color: "transparent" }}>
            See the details
          </Link>
        </div>
        <PotHero potCents={pot.potCents} level={pot.fillLevel} />
        <PotSteps />
        <PotPayChip paysOn={q.paysOn} daysLeft={daysLeftInQuarter(now)} />
        <PotStatus standing={mine} />
        {pot.lastQuarter && (
          <p style={{ margin: 0, fontSize: 13, lineHeight: "18px", color: "#cfc5b4", textAlign: "center" }}>
            Last quarter&apos;s pot is closed. It pays {keyDay(pot.lastQuarter.paysOn)}, after Laurel Bath House signs off.
          </p>
        )}
        <HowPotWorks paysOn={q.paysOn} lastDay={q.lastDay} />
      </section>

      <main className="flex flex-1 flex-col" style={{ padding: "18px 24px 14px", gap: 12 }}>
        <div className="flex flex-wrap items-center justify-between" style={{ gap: "8px 10px" }}>
          <h2 className="k-ser" style={{ fontSize: 30, lineHeight: "32px" }}>
            Leaderboard
          </h2>
          <div role="group" aria-label="Leaderboard period" className="flex" style={{ flexShrink: 0, padding: 3, borderRadius: 9999, background: "#ece6dc" }}>
            {tab("quarter", "This quarter")}
            {tab("all", "All time")}
          </div>
        </div>
        <div className="k-cap flex justify-between">
          <span className="k-cap-b">Rank · member</span>
          <span className="k-cap-b">Bottles</span>
        </div>
        <ol style={{ margin: 0, padding: 0, listStyle: "none" }}>
          {board.rows.map((r) => (
            <li key={r.memberId} style={{ display: "contents" }}>
              <div className="flex items-center" style={{ position: "relative", gap: 12, height: 50, borderTop: "1px solid #b9ae9e" }}>
                {period === "quarter" && r.rank <= topN && <span aria-hidden="true" style={{ position: "absolute", left: -12, top: r.rank === 1 ? 4 : -1, bottom: 0, width: 3, background: "#b8913f", borderRadius: r.rank === 1 ? "3px 3px 0 0" : 0 }} />}
                <span className="flex items-center" style={{ width: 44, lineHeight: 0 }}>
                  <RankMark rank={r.rank} />
                </span>
                <Avatar handle={r.handle} size={30} gold={r.memberId === member.id} />
                <span className="flex flex-1 items-center" style={{ gap: 8, fontSize: 14, fontWeight: 500, minWidth: 0 }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.memberId === member.id ? `You · ${r.handle}` : r.handle}</span>
                  {r.rising && (
                    <span className="k-rise">
                      <svg width="8" height="8" viewBox="0 0 8 8" fill="currentColor" aria-hidden="true">
                        <path d="M4 1 7.5 7h-7z" />
                      </svg>
                      Rising
                    </span>
                  )}
                </span>
                <span style={{ fontSize: 14, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{r.bottles.toLocaleString("en-US")}</span>
              </div>
              {period === "quarter" && (r.rank === topN || (r.rank === board.rows.length && r.rank < topN)) && (
                <div className="flex items-center" style={{ position: "relative", gap: 10, height: 36 }}>
                  <span aria-hidden="true" style={{ position: "absolute", left: -12, top: 0, width: 16, height: 3, background: "#b8913f", borderRadius: "0 3px 3px 3px" }} />
                  <span className="k-cap k-cap-b" style={{ color: "#8a6420" }}>
                    ↑ Sharing the pot · top {topN}
                  </span>
                  <span aria-hidden="true" className="k-gold" style={{ flex: 1, height: 2, borderRadius: 2 }} />
                </div>
              )}
            </li>
          ))}
          {!board.rows.length && (
            <li className="flex items-center" style={{ minHeight: 50, borderTop: "1px solid #b9ae9e", fontSize: 14, color: "#4f4840" }}>
              No bottles yet{period === "quarter" ? " this quarter" : ""}. The first bottle takes No. 1.
            </li>
          )}
        </ol>
        <div className="flex items-center" style={{ gap: 12, minHeight: 60, padding: "8px 14px", marginTop: 2, borderRadius: 18, background: "#0b0a09", color: "#f2e8d5" }}>
          <Cap gold style={{ minWidth: 44, flexShrink: 0, whiteSpace: "nowrap", fontSize: 12, letterSpacing: ".06em" }}>
            {me.rank ? `No. ${me.rank}` : "—"}
          </Cap>
          <Avatar handle={handleOf(member)} size={30} gold />
          <span className="flex flex-1 flex-col" style={{ gap: 1, minWidth: 0 }}>
            <span style={{ fontSize: 14, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>You · {handleOf(member)}</span>
            <span style={{ fontSize: 12, color: "#b3a998" }}>
              {period === "all" ? "Your bottles, all time" : mine.state === "in" ? "Sharing the pot" : mine.state === "chasing" ? `${mine.bottlesToTop.toLocaleString("en-US")} ${mine.bottlesToTop === 1 ? "bottle" : "bottles"} to reach the top ${topN}` : "Not in the pot yet"}
            </span>
          </span>
          <span style={{ fontSize: 14, fontWeight: 600, color: "#e6c780" }}>{me.bottles.toLocaleString("en-US")}</span>
        </div>
        <Link href="/key/lounge" className="k-u flex items-center justify-center" style={{ height: 44, fontSize: 14, fontWeight: 600 }}>
          Cheer them on in The Lounge →
        </Link>
        <div className="flex items-center" style={{ minHeight: 44, gap: 10, padding: "8px 2px 0", borderTop: "1px solid #b9ae9e", fontSize: 13, color: "#4f4840" }}>
          Army {KEY_CONFIG.terms.metric}, all time: <b style={{ color: "#1a1714" }}>{army.toLocaleString("en-US")}</b>
        </div>
        <Link id="a-bigwin" href="/key/big-win" className="k-plain flex items-center justify-between" style={{ minHeight: 44, gap: 10, padding: "0 2px", fontSize: 13 }}>
          <span style={{ fontWeight: 600, color: "#8a6420", whiteSpace: "nowrap" }}>{KEY_CONFIG.terms.bigWin} →</span>
          <BigWinStamp size="sm" />
        </Link>
      </main>
    </KeyShell>
  );
}
