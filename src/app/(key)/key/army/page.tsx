import Link from "next/link";
import { Avatar, Cap, KeyShell, RankMark } from "@/components/key/key-ui";
import { KEY_CONFIG } from "@/lib/key/config";
import { quarterOf } from "@/lib/key/bonus";
import { ruleDay } from "@/lib/key/time";
import { formatMoney } from "@/lib/key/money";
import { requireKeyMember } from "@/lib/key/session";
import { activeMemberCount, armyLifetimeBottles, handleOf, leaderboard, standing } from "@/lib/key/service";
import { bonusAmountCents } from "@/lib/key/payout-service";
import { loungeUnread } from "@/lib/key/lounge-service";

export const dynamic = "force-dynamic";

/** The Army: leaderboard, "This quarter" by default (the board the bonus is split on) with an "All time" toggle. */
export default async function ArmyPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const { member } = await requireKeyMember();
  const sp = await searchParams;
  const period = sp.period === "all" ? "all" : "quarter";
  const now = new Date();
  const q = quarterOf(now);
  const topN = KEY_CONFIG.quarterlyBonus.topN;
  const [board, members, army, bonus, lounge] = await Promise.all([leaderboard(period, 25, now), activeMemberCount(), armyLifetimeBottles(), bonusAmountCents(q), loungeUnread(member)]);
  const me = standing(board, member.id);
  const tab = (p: "quarter" | "all", label: string) => (
    <Link
      href={p === "quarter" ? "/key/army" : "/key/army?period=all"}
      aria-current={period === p ? "true" : undefined}
      className="k-plain flex items-center"
      style={{ height: 36, padding: "0 12px", borderRadius: 9999, fontSize: 13, whiteSpace: "nowrap", ...(period === p ? { background: "#141210", color: "#e6c780", fontWeight: 600 } : { color: "#3a342d", fontWeight: 500 }) }}
    >
      {label}
    </Link>
  );

  return (
    <KeyShell active="/key/army" loungeNew={lounge.count}>
      <section className="flex flex-col" style={{ background: "linear-gradient(180deg,#000 0%,#0b0a09 62%,#3a2810 100%)", color: "#f2e8d5", padding: "20px 24px 24px", gap: 14 }}>
        <div className="flex items-center justify-between">
          <Cap style={{ color: "#b3a998" }}>
            The Army · {members.toLocaleString("en-US")} {members === 1 ? "member" : "members"}
          </Cap>
          <Link href="/key/details" className="k-cap k-goldt k-plain flex items-center" style={{ height: 44, color: "transparent" }}>
            See the details
          </Link>
        </div>
        <h1 className="k-ser" style={{ fontSize: 46, lineHeight: "46px" }}>
          The <span className="k-it">Army.</span>
        </h1>
        <div className="flex flex-col" style={{ gap: 2 }}>
          <span style={{ fontSize: 14, color: "#cfc5b4" }}>Army {KEY_CONFIG.terms.metric}, all time</span>
          <span className="k-ser" style={{ fontSize: 56, lineHeight: "56px" }}>
            {army.toLocaleString("en-US")}
          </span>
        </div>
        <div className="flex flex-col" style={{ gap: 6, padding: "14px 16px", borderRadius: 18, background: "#0b0a09", border: "1px solid #c39a4c", boxShadow: "0 0 18px rgba(255,212,130,.3)" }}>
          <span className="flex items-center" style={{ gap: 6 }}>
            <span className="k-dot" aria-hidden="true" />
            <Cap gold className="k-cap-b">
              This quarter&apos;s bonus pool
            </Cap>
          </span>
          <span className="k-ser k-goldt" style={{ fontSize: bonus === null ? 30 : 44, lineHeight: "44px" }}>
            {bonus === null ? "Announced soon" : formatMoney(bonus, { whole: true })}
          </span>
          <span style={{ fontSize: 14, lineHeight: "20px", color: "#f2e8d5" }}>
            Top {topN} split it · pays {ruleDay(q.paysOn)}
          </span>
        </div>
        <p className="k-ser k-it" style={{ fontSize: 20, lineHeight: "24px", color: "#f2e8d5" }}>
          Grow it together. Split it together.
        </p>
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
              <div className="flex items-center" style={{ gap: 12, height: 50, borderTop: "1px solid #b9ae9e" }}>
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
                <div className="flex items-center" style={{ gap: 10, height: 36 }}>
                  <span aria-hidden="true" className="k-gold" style={{ flex: 1, height: 2, borderRadius: 2 }} />
                  <span className="k-cap k-cap-b" style={{ color: "#8a6420" }}>
                    Top {topN} split the bonus
                  </span>
                  <span aria-hidden="true" className="k-gold" style={{ flex: 1, height: 2, borderRadius: 2 }} />
                </div>
              )}
            </li>
          ))}
          {!board.rows.length && (
            <li className="flex items-center" style={{ minHeight: 50, borderTop: "1px solid #b9ae9e", fontSize: 14, color: "#4f4840" }}>
              No bottles yet {period === "quarter" ? "this quarter" : ""}. The first sale takes No. 1.
            </li>
          )}
        </ol>
        <div className="flex items-center" style={{ gap: 12, minHeight: 60, padding: "8px 14px", marginTop: 2, borderRadius: 18, background: "#0b0a09", color: "#f2e8d5" }}>
          <Cap gold style={{ width: 44, fontSize: 12, letterSpacing: ".06em" }}>
            {me.rank ? `No. ${me.rank}` : "—"}
          </Cap>
          <Avatar handle={handleOf(member)} size={30} gold />
          <span className="flex flex-1 flex-col" style={{ gap: 1, minWidth: 0 }}>
            <span style={{ fontSize: 14, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>You · {handleOf(member)}</span>
            <span style={{ fontSize: 12, color: "#b3a998" }}>
              {period === "all" ? "Your bottles, all time" : me.inTop ? `You're in the top ${topN}` : `${me.toTop.toLocaleString("en-US")} ${me.toTop === 1 ? "bottle" : "bottles"} to reach the top ${topN}`}
            </span>
          </span>
          <span style={{ fontSize: 14, fontWeight: 600, color: "#e6c780" }}>{me.bottles.toLocaleString("en-US")}</span>
        </div>
        <Link href="/key/lounge" className="k-u flex items-center justify-center" style={{ height: 44, fontSize: 14, fontWeight: 600 }}>
          Cheer them on in The Lounge →
        </Link>
      </main>
    </KeyShell>
  );
}
