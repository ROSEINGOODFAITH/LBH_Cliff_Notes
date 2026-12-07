import { requireTeamMember } from "@/lib/auth";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { KEY_CONFIG } from "@/lib/key/config";
import { formatMoney } from "@/lib/key/money";
import { listReceipts } from "@/lib/key/service";
import { reviewReceiptAction } from "../actions";
import { KeyAdminShell } from "../admin-shell";

export const dynamic = "force-dynamic";
const TABS = ["pending", "approved", "rejected", "duplicate"] as const;

export default async function ReceiptQueuePage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const status = (TABS as readonly string[]).includes(sp.status ?? "") ? sp.status! : "pending";
  const rows = await listReceipts(status);
  return (
    <KeyAdminShell active="/key-admin/receipts">
      <Card>
        <CardContent className="space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Receipt review · {status}</h2>
            <div className="flex gap-1">
              {TABS.map((t) => (
                <Link key={t} href={`/key-admin/receipts?status=${t}`} className={`rounded-full px-3 py-1 text-xs ${t === status ? "bg-secondary" : "text-muted-foreground"}`}>{t}</Link>
              ))}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Auto-approve: complete receipts at or under {formatMoney(KEY_CONFIG.receipts.autoApproveMaxCents)} that aren&apos;t duplicates (dedupe = receipt # + store + date). Approving credits 1× cash and {KEY_CONFIG.ultaBottleMultiplier}× {KEY_CONFIG.terms.metric}. OCR is a stub — read the photo.
          </p>
          {rows.map(({ r, vanity }) => (
            <form key={r.id} action={reviewReceiptAction} className="flex flex-wrap items-center gap-3 border-b border-border/50 py-2 text-sm">
              <input type="hidden" name="id" value={r.id} />
              {r.imageUrl.startsWith("mock://") ? <span className="w-28 text-xs text-muted-foreground">mock image</span> : <a href={r.imageUrl} target="_blank" rel="noreferrer" className="w-28 text-xs underline">View photo</a>}
              <span className="w-24 font-medium">/{vanity}</span>
              <span className="flex-1 text-xs">#{r.receiptNumber ?? "?"} · store {r.storeNumber ?? "?"} · {r.purchaseDate ?? "no date"} · {r.totalCents != null ? formatMoney(r.totalCents) : "no total"} · {r.bottles} bottle(s) · mini {r.miniPick} · {r.shopperEmail}</span>
              {r.autoApproved && <span className="text-xs text-muted-foreground">auto</span>}
              {status === "pending" && (
                <>
                  <Button size="sm" name="decision" value="approve" type="submit">Approve</Button>
                  <Button size="sm" variant="outline" name="decision" value="reject" type="submit">Reject</Button>
                </>
              )}
            </form>
          ))}
          {!rows.length && <p className="text-xs text-muted-foreground">Nothing here.</p>}
        </CardContent>
      </Card>
    </KeyAdminShell>
  );
}
