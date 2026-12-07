import Link from "next/link";
import { Bar, Cap, GoldKey, KeyShell, RankKey, TopBar } from "@/components/key/key-ui";
import { KEY_CONFIG } from "@/lib/key/config";
import { formatMoney } from "@/lib/key/money";
import { armyPoolCents, bigWinHeadline, bigWinMemberShare, bigWinStatus, daysLeftInQuarter, pctLabel, quarterOf } from "@/lib/key/pools";
import { requireKeyMember } from "@/lib/key/session";
import { armyTotals, leaderboard, memberBottles, memberEarnings } from "@/lib/key/service";

export const dynamic = "force-dynamic";

export default async function KeyHome() {
  const { member } = await requireKeyMember();
  const now = new Date();
  const q = quarterOf(now);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const [monthBottles, quarterBottles, lifetimeBottles, earnings, qArmy, lifeArmy, board] = await Promise.all([
    memberBottles(member.id, monthStart),
    memberBottles(member.id, q.start, q.end),
    memberBottles(member.id),
    memberEarnings(member.id, now),
    armyTotals({ from: q.start, to: q.end }),
    armyTotals(),
    leaderboard("month", 50),
  ]);

  const pool = armyPoolCents(qArmy.netCents);
  const myQShare = qArmy.bottles > 0 ? quarterBottles / qArmy.bottles : 0;
  const quarterSpan = q.end.getTime() - q.start.getTime();
  const quarterProgress = (now.getTime() - q.start.getTime()) / quarterSpan;
  const big = bigWinStatus(lifeArmy.bottles);
  const bigShare = bigWinMemberShare(lifetimeBottles, lifeArmy.bottles);
  const me = board.find((r) => r.memberId === member.id);
  const top3 = board.slice(0, 3);
  const handle = member.tiktokHandle ?? member.igHandle ?? member.vanity ?? "you";
  const short = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <KeyShell active="/key">
      <section className="k-top flex flex-col gap-3 px-6 pb-6 pt-5">
        <TopBar right={<Cap gold>Member No. {String(member.memberNo).padStart(4, "0")}</Cap>} />
        <div className="mt-2 flex flex-col gap-0.5">
          <span className="k-ser text-[22px] leading-7">
            {member.name?.split(" ")[0] ?? `@${handle}`}, <i>your dashboard</i>
          </span>
          <span className="mt-1.5 text-[14px]" style={{ color: "#cfc5b4" }}>
            {KEY_CONFIG.terms.metric} this month
          </span>
          <span className="k-ser text-[80px] leading-[78px]">{monthBottles.toLocaleString("en-US")}</span>
          <span className="text-[13px]" style={{ color: "#d8c08a" }}>
            Ulta receipts count 2× · online orders 1×
          </span>
        </div>
      </section>

      <div className="flex flex-col gap-4 px-6 pb-6 pt-5">
        <div className="k-dark flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <Cap gold className="font-semibold">
              {KEY_CONFIG.terms.armyPool} · Q{q.q}
            </Cap>
            <span className="k-live">
              <span className="k-dot" aria-hidden="true" />
              Live
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="k-ser k-goldt text-[56px] leading-[56px]">{formatMoney(pool, { whole: true })}</span>
            <span className="text-[13px]" style={{ color: "#cfc5b4" }}>
              in the pool so far
            </span>
          </div>
          <span className="text-[13px]" style={{ color: "#b3a998" }}>
            {pctLabel(KEY_CONFIG.armyPool.rate)} of {formatMoney(qArmy.netCents, { whole: true })} army sales this quarter
          </span>
          <Bar dark value={quarterProgress} label="Quarter progress to payout" />
          <div className="flex justify-between text-[12px]" style={{ color: "#b3a998" }}>
            <span>{short(q.start)}</span>
            <span style={{ color: "#e6c780", fontWeight: 600 }}>{daysLeftInQuarter(now)} days left</span>
            <span>{short(new Date(q.end.getTime() - 86_400_000))}</span>
          </div>
          <div className="flex items-end justify-between border-t pt-3" style={{ borderColor: "#2a2622" }}>
            <div className="flex flex-col">
              <span className="text-[12px]" style={{ color: "#b3a998" }}>
                You drove {pctLabel(myQShare, 1)} of army {KEY_CONFIG.terms.metric}
              </span>
              <span className="text-[22px] font-semibold">Your share ≈ {formatMoney(Math.round(pool * myQShare), { whole: true })}</span>
            </div>
            <div className="flex flex-col items-end">
              <Cap className="text-[#b3a998]">Needs approval</Cap>
              <span className="text-[14px] font-semibold" style={{ color: "#e6c780" }}>
                Pays ~{short(q.paysOn)}
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5 border-b pb-3.5" style={{ borderColor: "#b9ae9e" }}>
          <Stat label="Earned" value={formatMoney(earnings.earnedCents, { whole: true })} />
          <Stat label="As credit" value={formatMoney(earnings.asCreditCents, { whole: true })} gold />
          <Stat label="Pending" value={formatMoney(earnings.pendingCents, { whole: true })} />
        </div>
        <div className="-mt-1.5 flex items-center justify-between gap-3">
          <span className="text-[13px] leading-[18px]" style={{ color: "#3a342d" }}>
            Pending = being checked ({KEY_CONFIG.pendingHoldDays} days). Store credit pays +{pctLabel(KEY_CONFIG.payouts.storeCreditBonus)}.
          </span>
          <Link href="/key/card" className="flex h-11 items-center text-[13px] font-semibold">
            Change
          </Link>
        </div>

        <Link href="/key/army" className="k-card flex items-center gap-3" style={{ color: "#1a1714", textDecoration: "none" }}>
          <GoldKey width={48} id="bw" />
          <div className="flex flex-1 flex-col gap-0.5">
            <Cap className="font-semibold text-[#8a6420]">Long term · {KEY_CONFIG.terms.bigWinPool}</Cap>
            <span className="text-[14px]">
              <b>{lifetimeBottles.toLocaleString("en-US")} {KEY_CONFIG.terms.metric}</b> · {pctLabel(bigShare, 1)} of the pool
            </span>
            <span className="text-[12px] k-mute">
              {big.locked ? "Locked" : `Pool at ${pctLabel(big.pct)}`} · {bigWinHeadline(big)}
            </span>
            <div className="mt-1">
              <Bar value={big.progressToNext} label={`Army progress: ${bigWinHeadline(big)}`} />
            </div>
          </div>
        </Link>

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <Cap className="font-semibold">The Army · this month</Cap>
            <Link href="/key/army" className="flex h-8 items-center text-[13px] font-semibold">
              Leaderboard →
            </Link>
          </div>
          <ol className="m-0 list-none p-0">
            {top3.map((r) => (
              <li key={r.memberId} className="k-row">
                <span className="w-9 leading-none">
                  <RankKey rank={r.rank} />
                </span>
                <span className="flex-1 text-[14px]">{r.handle}</span>
                <span className="text-[14px] font-semibold">{r.bottles}</span>
              </li>
            ))}
            {!top3.length && <li className="k-row text-[13px] k-mute">No sales yet this month — be first.</li>}
            {(!me || me.rank > 3) && (
              <li className="k-row" style={{ background: "#ece6dc" }}>
                <span className="k-cap w-9 text-center">{me?.rank ?? "—"}</span>
                <span className="flex-1 text-[14px] font-semibold">You · @{handle}</span>
                <span className="text-[14px] font-semibold">{monthBottles}</span>
              </li>
            )}
          </ol>
        </section>

        <Link href="/key/share" className="k-card flex items-center justify-between" style={{ color: "#1a1714", textDecoration: "none" }}>
          <div className="flex flex-col">
            <Cap className="font-semibold text-[#8a6420]">Your Keys</Cap>
            <span className="text-[14px]">
              <b>{member.keysAvailable}</b> left to pass on · earn {pctLabel(KEY_CONFIG.invites.kickerRate)} of their commission for {KEY_CONFIG.invites.kickerWindowDays} days
            </span>
          </div>
          <span aria-hidden="true">→</span>
        </Link>

        <a href={KEY_CONFIG.loungeUrl} target="_blank" rel="noreferrer" className="k-pill">
          Say hi in The Lounge
        </a>
      </div>
    </KeyShell>
  );
}

function Stat({ label, value, gold }: { label: string; value: string; gold?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <Cap className="font-semibold">{label}</Cap>
      <span className="text-[20px] font-semibold" style={gold ? { color: "#8a6420" } : undefined}>
        {value}
      </span>
    </div>
  );
}
