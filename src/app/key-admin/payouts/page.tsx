import { requireTeamMember } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatMoney } from "@/lib/key/money";
import { listBatches, payoutPreview } from "@/lib/key/service";
import { approvePayAllAction } from "../actions";
import { KeyAdminShell } from "../admin-shell";

export const dynamic = "force-dynamic";

export default async function PayoutsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const [rows, batches] = await Promise.all([payoutPreview(), listBatches()]);
  const cash = rows.reduce((s, r) => s + r.cashCents, 0);
  return (
    <KeyAdminShell active="/key-admin/payouts" msg={sp.msg}>
      <Card>
        <CardContent className="space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Payout batch preview · {rows.length} members · {formatMoney(cash)} cash value</h2>
              <p className="text-xs text-muted-foreground">Commission + invite kickers past the hold window, plus approved {`Army Bonus Pool`} shares. Refunds net out automatically. Sending is a stub — the batch is a record; pay by hand.</p>
            </div>
            <form action={approvePayAllAction}>
              <Button type="submit" disabled={!rows.length}>Approve &amp; pay all</Button>
            </form>
          </div>
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr><th className="p-2">Member</th><th className="p-2">Method</th><th className="p-2">Commission</th><th className="p-2">Kicker</th><th className="p-2">Pool</th><th className="p-2">Cash</th><th className="p-2">As credit</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.memberId} className="border-b border-border/50">
                  <td className="p-2">{r.handle}</td>
                  <td className="p-2 text-xs">{r.method}{r.payoutHandle ? ` · ${r.payoutHandle}` : ""}</td>
                  <td className="tnum p-2">{formatMoney(r.commissionCents)}</td>
                  <td className="tnum p-2">{formatMoney(r.kickerCents)}</td>
                  <td className="tnum p-2">{formatMoney(r.poolCents)}</td>
                  <td className="tnum p-2 font-medium">{formatMoney(r.cashCents)}</td>
                  <td className="tnum p-2">{r.creditCents ? formatMoney(r.creditCents) : "—"}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={7} className="p-2 text-xs text-muted-foreground">Nothing payable right now.</td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-2 p-5">
          <h2 className="text-sm font-semibold">Batches</h2>
          {batches.map((b) => (
            <div key={b.id} className="flex flex-wrap gap-4 border-b border-border/50 py-1.5 text-xs">
              <span className="font-mono">{b.id.slice(0, 8)}</span>
              <span>{b.approvedAt.toISOString().slice(0, 10)}</span>
              <span>{b.itemCount} members</span>
              <span>{formatMoney(b.totalCashCents)} cash</span>
              <span>{formatMoney(b.totalCreditCents)} credit</span>
              <span>{b.status}</span>
              <span className="text-muted-foreground">by {b.approvedBy}</span>
            </div>
          ))}
          {!batches.length && <p className="text-xs text-muted-foreground">No batches yet.</p>}
        </CardContent>
      </Card>
    </KeyAdminShell>
  );
}
