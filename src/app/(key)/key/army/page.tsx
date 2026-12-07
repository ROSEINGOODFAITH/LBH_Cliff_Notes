import Link from "next/link";
import { Bar, Cap, KeyShell, RankKey } from "@/components/key/key-ui";
import { KEY_CONFIG } from "@/lib/key/config";
import { bigWinHeadline, bigWinMemberShare, bigWinStatus, pctLabel } from "@/lib/key/pools";
import { requireKeyMember } from "@/lib/key/session";
import { armyTotals, leaderboard, memberBottles } from "@/lib/key/service";

export const dynamic = "force-dynamic";

export default async function ArmyPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const { member } = await requireKeyMember();
  const period = (await searchParams).period === "all" ? "all" : "month";
  const [rows, life, mine] = await Promise.all([leaderboard(period, 100), armyTotals(), memberBottles(member.id)]);
  const big = bigWinStatus(life.bottles);
  const me = rows.find((r) => r.memberId === member.id);

  return (
    <KeyShell active="/key/army">
      <section className="k-top flex flex-col gap-3 px-6 pb-6 pt-6">
        <Cap className="text-[#b3a998]">The Army · {life.members.toLocaleString("en-US")} members</Cap>
        <h1 className="k-ser text-[44px] leading-[46px] italic">Leaderboard</h1>
        <div className="flex flex-col gap-1.5">
          <div className="flex justify-between text-[13px]" style={{ color: "#cfc5b4" }}>
            <span>
              <b style={{ color: "#f2e8d5" }}>{KEY_CONFIG.terms.bigWinPool}</b> · {life.bottles.toLocaleString("en-US")} army {KEY_CONFIG.terms.metric}
            </span>
            <span>{big.locked ? "Locked" : pctLabel(big.pct)}</span>
          </div>
          <Bar dark value={big.progressToNext} label={bigWinHeadline(big)} />
          <span className="text-[12px]" style={{ color: "#d8c08a" }}>
            {bigWinHeadline(big)} · your share {pctLabel(bigWinMemberShare(mine, life.bottles), 1)} · display only, never pays automatically
          </span>
        </div>
      </section>
      <main className="flex flex-col gap-4 px-6 pb-8 pt-5">
        <div className="flex gap-2" role="tablist">
          {(["month", "all"] as const).map((p) => (
            <Link key={p} role="tab" aria-selected={period === p} href={`/key/army?period=${p}`} className={period === p ? "k-chip" : "k-chip k-chip-off"}>
              {p === "month" ? "This month" : "All time"}
            </Link>
          ))}
        </div>
        <ol className="m-0 list-none p-0">
          {rows.map((r) => (
            <li key={r.memberId} className="k-row" style={r.memberId === member.id ? { background: "#ece6dc" } : undefined}>
              <span className="w-9 leading-none">{r.rank <= 3 ? <RankKey rank={r.rank} /> : <span className="k-cap">{r.rank}</span>}</span>
              <span className="flex-1 text-[14px]">
                {r.handle}
                {r.memberId === member.id ? " · you" : ""}
              </span>
              <span className="text-[14px] font-semibold">{r.bottles.toLocaleString("en-US")}</span>
            </li>
          ))}
          {!rows.length && <li className="k-row text-[13px] k-mute">No {KEY_CONFIG.terms.metric} yet.</li>}
        </ol>
        {!me && <p className="text-[13px] k-mute">You&apos;ll show up here after your first sale.</p>}
        <div className="k-card flex flex-col gap-2">
          <Cap className="font-semibold">The ladder</Cap>
          {KEY_CONFIG.bigWinPool.ladder.map((r) => (
            <div key={r.bottles} className="flex justify-between text-[13px]" style={{ fontWeight: big.pct >= r.pct ? 600 : 400 }}>
              <span>{r.bottles.toLocaleString("en-US")} army bottles</span>
              <span>{pctLabel(r.pct)}</span>
            </div>
          ))}
          <p className="text-[12px] k-mute">Hard cap {pctLabel(KEY_CONFIG.bigWinPool.hardCapPct)}. Your share = your lifetime bottles ÷ army lifetime bottles. Numbers are placeholders.</p>
        </div>
      </main>
    </KeyShell>
  );
}
