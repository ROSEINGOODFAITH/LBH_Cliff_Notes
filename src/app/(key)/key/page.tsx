import Link from "next/link";
import { Avatar, Cap, GoldKey, KeyShell, RankKey } from "@/components/key/key-ui";
import { KEY_CONFIG } from "@/lib/key/config";
import { daysLeftInQuarter, quarterOf } from "@/lib/key/bonus";
import { keyDay, ruleDay } from "@/lib/key/time";
import { formatMoney } from "@/lib/key/money";
import { firstName, requireKeyMember } from "@/lib/key/session";
import { leaderboard, memberBottles, memberEarnings, memberNoLabel, monthStart, standing } from "@/lib/key/service";
import { bonusAmountCents } from "@/lib/key/payout-service";
import { loungeUnread } from "@/lib/key/lounge-service";

export const dynamic = "force-dynamic";

/** Home. Creator-facing rule: own counts, dollars and rank only — no percentages, no formulas. */
export default async function KeyHome() {
  const { member } = await requireKeyMember();
  const now = new Date();
  const q = quarterOf(now);
  const [monthBottles, earnings, board, bonus, lounge] = await Promise.all([
    memberBottles(member.id, monthStart(now)),
    memberEarnings(member.id, now),
    leaderboard("quarter", 3, now),
    bonusAmountCents(q),
    loungeUnread(member),
  ]);
  const me = standing(board, member.id);
  const topN = KEY_CONFIG.quarterlyBonus.topN;
  const keys = member.keysAvailable;

  return (
    <KeyShell active="/key" loungeNew={lounge.count}>
      <section className="k-top flex flex-col" style={{ padding: "20px 24px 22px", gap: 14 }}>
        <div className="flex items-center justify-between">
          <Cap style={{ color: "#b3a998" }}>Laurel Bath House</Cap>
          <Cap gold>Member No. {memberNoLabel(member.memberNo)}</Cap>
        </div>
        <div className="flex flex-col" style={{ gap: 2, marginTop: 8 }}>
          <h1 className="k-ser" style={{ fontSize: 22, lineHeight: "28px", color: "#f2e8d5" }}>
            {firstName(member)}, <span className="k-it">your dashboard</span>
          </h1>
          <span style={{ fontSize: 14, color: "#cfc5b4", marginTop: 6 }}>Your {KEY_CONFIG.terms.metric} this month</span>
          <span className="k-ser" style={{ fontSize: 80, lineHeight: "78px" }}>
            {monthBottles.toLocaleString("en-US")}
          </span>
        </div>
        <div className="flex items-baseline" style={{ gap: 10, borderTop: "1px solid #2a2622", paddingTop: 12 }}>
          <span style={{ fontSize: 14, color: "#cfc5b4" }}>Total earned</span>
          <span className="k-goldt" style={{ fontSize: 26, lineHeight: "30px", fontWeight: 600 }}>
            {formatMoney(earnings.totalCents, { whole: true })}
          </span>
          <span style={{ marginLeft: "auto", fontSize: 12, color: "#b3a998" }}>Pending {formatMoney(earnings.pendingCents, { whole: true })}</span>
        </div>
      </section>

      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 18px", gap: 16 }}>
        <section aria-label="Quarterly bonus" className="k-dark flex flex-col" style={{ gap: 12 }}>
          <div className="flex items-center justify-between">
            <Cap gold className="k-cap-b">
              {KEY_CONFIG.terms.quarterlyBonus}
            </Cap>
            <span className="k-live">
              <span className="k-dot" aria-hidden="true" />
              Live
            </span>
          </div>
          <div className="flex flex-col" style={{ gap: 2 }}>
            <span className="k-ser k-goldt" style={{ fontSize: bonus === null ? 34 : 52, lineHeight: "52px" }}>
              {bonus === null ? "Announced soon" : formatMoney(bonus, { whole: true })}
            </span>
            <span style={{ fontSize: 14, lineHeight: "20px", color: "#cfc5b4" }}>
              The top {topN} sellers split it. Pays {ruleDay(q.paysOn)}.
            </span>
          </div>
          <div className="flex items-baseline justify-between" style={{ borderTop: "1px solid #2a2622", paddingTop: 12 }}>
            <span style={{ fontSize: 16, lineHeight: "21px", fontWeight: 600 }}>{me.rank ? `You're No. ${me.rank}` : "You're not on the board yet"}</span>
            <span style={{ fontSize: 14, fontWeight: 600, color: "#e6c780" }}>{daysLeftInQuarter(now)} days left</span>
          </div>
          {!me.inTop && (
            <span style={{ fontSize: 13, color: "#b3a998", marginTop: -6 }}>
              {me.toTop.toLocaleString("en-US")} {me.toTop === 1 ? "bottle" : "bottles"} to reach the top {topN}
            </span>
          )}
          <div className="flex flex-col">
            <div className="flex items-center justify-between" style={{ height: 32 }}>
              <span className="k-cap" style={{ color: "#b3a998", letterSpacing: ".12em" }}>
                Top 3 right now
              </span>
              <Link href="/key/army" className="k-plain k-u flex items-center" style={{ height: 32, fontSize: 13, fontWeight: 600, color: "#e6c780" }}>
                Leaderboard →
              </Link>
            </div>
            <ol style={{ margin: 0, padding: 0, listStyle: "none" }}>
              {board.rows.map((r) => (
                <li key={r.memberId} className="flex items-center" style={{ gap: 10, height: 30, borderTop: "1px solid #2a2622" }}>
                  <span style={{ width: 36, lineHeight: 0 }}>
                    <RankKey rank={r.rank} />
                  </span>
                  <span style={{ flex: 1, fontSize: 14 }}>{r.memberId === member.id ? `You · ${r.handle}` : r.handle}</span>
                </li>
              ))}
              {!board.rows.length && (
                <li className="flex items-center" style={{ height: 30, borderTop: "1px solid #2a2622", fontSize: 14, color: "#b3a998" }}>
                  Nobody yet. First bottle takes No. 1.
                </li>
              )}
            </ol>
          </div>
        </section>

        <Link href="/key/big-win" className="k-plain flex items-center" style={{ gap: 12, padding: "14px 16px", background: "#ece6dc", color: "#1a1714", borderRadius: 18 }}>
          <div style={{ lineHeight: 0 }}>
            <GoldKey width={64} id="hbw" decorative />
          </div>
          <div className="flex flex-1 flex-col" style={{ gap: 3 }}>
            <span className="k-cap k-cap-b" style={{ color: "#8a6420" }}>
              {KEY_CONFIG.terms.bigWin}
            </span>
            <span style={{ fontSize: 14, lineHeight: "20px" }}>If Laurel Bath House is ever sold, the army shares in that sale.</span>
            <span style={{ fontSize: 13, fontWeight: 600, color: "#8a6420" }}>How it works →</span>
          </div>
        </Link>

        <Link href="/key/lounge" className="k-plain flex items-center" style={{ gap: 12, padding: "14px 16px", background: "#ece6dc", color: "#1a1714", borderRadius: 20 }}>
          {lounge.faces.length > 0 && (
            <span className="flex">
              {lounge.faces.map((f, i) => (
                <span key={f} style={{ marginLeft: i ? -8 : 0, lineHeight: 0 }}>
                  <Avatar handle={f} size={28} ring={i ? "#ece6dc" : undefined} />
                </span>
              ))}
            </span>
          )}
          <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
            <span style={{ fontSize: 15 }}>
              <b>The Lounge</b>
              {lounge.count > 0 ? ` · ${lounge.count} new` : ""}
            </span>
            <span style={{ fontSize: 12, color: "#4f4840" }}>
              {lounge.alert?.dropName ? (
                <>
                  <span className="k-gold" style={{ display: "inline-block", padding: "1px 6px", borderRadius: 6, fontSize: 10, fontWeight: 600, letterSpacing: ".06em", marginRight: 4 }}>
                    NEW DROP
                  </span>
                  {lounge.alert.dropName}
                  {lounge.alert.closesAt ? ` · post by ${keyDay(lounge.alert.closesAt)}` : ""}
                </>
              ) : lounge.alert ? (
                <>
                  <span className="k-gold" style={{ display: "inline-block", padding: "1px 6px", borderRadius: 6, fontSize: 10, fontWeight: 600, letterSpacing: ".06em", marginRight: 4 }}>
                    NEW
                  </span>
                  From Laurel Bath House
                </>
              ) : (
                "The whole army, one room"
              )}
            </span>
          </span>
          <span aria-hidden="true" style={{ color: "#8a6420" }}>
            →
          </span>
        </Link>

        <Link href="/key/share" className="k-plain flex items-center justify-between" style={{ gap: 14, padding: 16, background: "#0b0a09", color: "#f2e8d5", borderRadius: 20 }}>
          <span className="flex flex-1 flex-col" style={{ gap: 3 }}>
            <Cap gold>Invite a creator</Cap>
            <span style={{ fontSize: 15 }}>Personally invite a creator. They skip the line and join.</span>
            <span style={{ fontSize: 12, color: "#e6c780" }}>
              <b>
                {keys} {keys === 1 ? "Key" : "Keys"} left
              </b>
            </span>
          </span>
          <span className="flex flex-col" style={{ gap: 3 }} aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <div key={i} style={{ opacity: i < Math.max(0, 3 - keys) ? 0.28 : 1, lineHeight: 0 }}>
                <GoldKey width={56} id={`hk${i}`} decorative />
              </div>
            ))}
          </span>
        </Link>
      </main>
    </KeyShell>
  );
}
