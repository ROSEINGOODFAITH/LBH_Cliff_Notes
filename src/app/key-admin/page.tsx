import { requireTeamMember } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { KEY_CONFIG } from "@/lib/key/config";
import { formatMoney } from "@/lib/key/money";
import { bigWinHeadline, bigWinStatus, parseQuarter, pctLabel, quarterOf } from "@/lib/key/pools";
import { adminStats, armyQuarterPreview, bigWinLedger, listPoolSnapshots } from "@/lib/key/service";
import { approveQuarterAction, snapshotQuarterAction } from "./actions";
import { KeyAdminShell, Stat } from "./admin-shell";

export const dynamic = "force-dynamic";

export default async function KeyAdminHome({ searchParams }: { searchParams: Promise<{ period?: string; msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const q = parseQuarter(sp.period ?? "") ?? quarterOf(new Date());
  const [stats, preview, ledger, snaps] = await Promise.all([adminStats(), armyQuarterPreview(q), bigWinLedger(), listPoolSnapshots()]);
  const big = bigWinStatus(ledger.totalBottles);
  const snap = snaps.find((s) => s.kind === "army_quarter" && s.period === q.label);
  const handleFor = new Map(ledger.rows.map((r) => [r.memberId, r.handle]));

  return (
    <KeyAdminShell active="/key-admin" msg={sp.msg}>
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Active members" value={stats.all.members.toLocaleString()} sub={`${stats.waitlist} on waitlist`} />
        <Stat label={`${KEY_CONFIG.terms.metric} · month`} value={stats.month.bottles.toLocaleString()} sub={`${formatMoney(stats.month.netCents, { whole: true })} net`} />
        <Stat label={`${KEY_CONFIG.terms.metric} · lifetime`} value={stats.all.bottles.toLocaleString()} sub={`${formatMoney(stats.all.netCents, { whole: true })} net`} />
        <Stat label="Commission owed (lifetime)" value={formatMoney(stats.all.commissionCents + stats.all.kickerCents, { whole: true })} sub={`incl. ${formatMoney(stats.all.kickerCents, { whole: true })} invite kickers`} />
        <Stat label="Receipts to review" value={String(stats.pendingReceipts)} />
        <Stat label="Posts to review" value={String(stats.pendingPosts)} />
        <Stat label={`${KEY_CONFIG.terms.armyPool} · ${stats.q.label}`} value={formatMoney(Math.round(stats.quarter.netCents * KEY_CONFIG.armyPool.rate), { whole: true })} sub={`${pctLabel(KEY_CONFIG.armyPool.rate)} of ${formatMoney(stats.quarter.netCents, { whole: true })}`} />
        <Stat label={KEY_CONFIG.terms.bigWinPool} value={big.locked ? "Locked" : pctLabel(big.pct)} sub={bigWinHeadline(big)} />
      </section>

      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Quarterly pool calculator · {KEY_CONFIG.terms.armyPool}</h2>
              <p className="text-xs text-muted-foreground">
                {pctLabel(KEY_CONFIG.armyPool.rate)} of army net sales, split by share of {KEY_CONFIG.terms.metric} (Ulta 2×). Pays ~{q.paysOn.toISOString().slice(0, 10)} after you approve.
              </p>
            </div>
            <form className="flex items-center gap-2" action="/key-admin">
              <input name="period" defaultValue={q.label} className="h-8 w-28 rounded-ctrl border border-border bg-background px-2 text-xs" aria-label="Quarter (e.g. 2026-Q4)" />
              <Button size="sm" variant="secondary" type="submit">
                Load
              </Button>
            </form>
          </div>
          <div className="grid grid-cols-3 gap-3 text-sm">
            <div>Army net: <b className="tnum">{formatMoney(preview.armyNetCents)}</b></div>
            <div>Pool: <b className="tnum">{formatMoney(preview.poolCents)}</b></div>
            <div>{KEY_CONFIG.terms.metric}: <b className="tnum">{preview.totalBottles.toLocaleString()}</b></div>
          </div>
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr><th className="p-2">Member</th><th className="p-2">Bottles</th><th className="p-2">Share</th><th className="p-2">Payout</th></tr>
            </thead>
            <tbody>
              {preview.shares.sort((a, b) => b.cents - a.cents).slice(0, 50).map((s) => (
                <tr key={s.memberId} className="border-b border-border/50">
                  <td className="p-2">{handleFor.get(s.memberId) ?? s.memberId.slice(0, 8)}</td>
                  <td className="tnum p-2">{s.bottles}</td>
                  <td className="tnum p-2">{pctLabel(s.share, 2)}</td>
                  <td className="tnum p-2">{formatMoney(s.cents)}</td>
                </tr>
              ))}
              {!preview.shares.length && <tr><td className="p-2 text-xs text-muted-foreground" colSpan={4}>No sales in {q.label}.</td></tr>}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center gap-2">
            <form action={snapshotQuarterAction}>
              <input type="hidden" name="period" value={q.label} />
              <Button size="sm" variant="outline" type="submit" disabled={snap?.status === "approved"}>
                Save preview snapshot
              </Button>
            </form>
            <form action={approveQuarterAction}>
              <input type="hidden" name="period" value={q.label} />
              <Button size="sm" type="submit" disabled={!snap || snap.status !== "preview" || q.end > new Date()}>
                Approve {q.label} pool
              </Button>
            </form>
            <span className="text-xs text-muted-foreground">
              Snapshot: {snap ? `${snap.status} · ${formatMoney(snap.poolCents)}${snap.approvedBy ? ` · by ${snap.approvedBy}` : ""}` : "none"}
              {q.end > new Date() ? " · quarter still open — approve after it ends" : ""}
            </span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-5">
          <h2 className="text-sm font-semibold">{KEY_CONFIG.terms.bigWinPool} ledger (display only — never pays automatically)</h2>
          <p className="text-xs text-muted-foreground">
            Army lifetime {KEY_CONFIG.terms.metric}: <b>{ledger.totalBottles.toLocaleString()}</b> · {big.locked ? "locked" : `unlocked at ${pctLabel(big.pct)}`} · {bigWinHeadline(big)} · ladder{" "}
            {KEY_CONFIG.bigWinPool.ladder.map((r) => `${r.bottles.toLocaleString()}→${pctLabel(r.pct)}`).join(", ")} (cap {pctLabel(KEY_CONFIG.bigWinPool.hardCapPct)})
          </p>
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr><th className="p-2">#</th><th className="p-2">Member</th><th className="p-2">Lifetime bottles</th><th className="p-2">Share of pool</th><th className="p-2">Effective %</th></tr>
            </thead>
            <tbody>
              {ledger.rows.slice(0, 100).map((r) => (
                <tr key={r.memberId} className="border-b border-border/50">
                  <td className="tnum p-2">{String(r.memberNo).padStart(4, "0")}</td>
                  <td className="p-2">{r.handle}</td>
                  <td className="tnum p-2">{r.bottles.toLocaleString()}</td>
                  <td className="tnum p-2">{pctLabel(r.share, 2)}</td>
                  <td className="tnum p-2">{pctLabel(r.share * big.pct, 3)}</td>
                </tr>
              ))}
              {!ledger.rows.length && <tr><td className="p-2 text-xs text-muted-foreground" colSpan={5}>No sales yet.</td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </KeyAdminShell>
  );
}
