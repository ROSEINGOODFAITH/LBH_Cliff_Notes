import { requireTeamMember } from "@/lib/auth";
import { headers } from "next/headers";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { listWaitlist } from "@/lib/key/service";
import { inviteWaitlistAction } from "../actions";
import { KeyAdminShell } from "../admin-shell";

export const dynamic = "force-dynamic";

export default async function WaitlistPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const rows = await listWaitlist();
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host") ?? "localhost:3000"}`;
  return (
    <KeyAdminShell active="/key-admin/waitlist" msg={sp.token ? `Invite link (send it yourself — nothing is emailed): ${origin}/key/i/${sp.token}` : null}>
      <Card>
        <CardContent className="space-y-2 p-5">
          <h2 className="text-sm font-semibold">Waitlist · {rows.length}</h2>
          {rows.map((w) => (
            <form key={w.id} action={inviteWaitlistAction} className="flex flex-wrap items-center gap-4 border-b border-border/50 py-2 text-sm">
              <input type="hidden" name="id" value={w.id} />
              <span className="w-56 font-medium">{w.name ?? "—"} · {w.email}</span>
              <span className="text-xs">{w.tiktokHandle ? `TT @${w.tiktokHandle}` : ""} {w.igHandle ? `IG @${w.igHandle}` : ""}</span>
              <span className="flex-1 truncate text-xs text-muted-foreground">{w.why}</span>
              <span className="text-xs">{w.status}</span>
              {w.status === "new" && <Button size="sm" type="submit">Make invite</Button>}
            </form>
          ))}
          {!rows.length && <p className="text-xs text-muted-foreground">Nobody yet. Public page: /key/apply</p>}
        </CardContent>
      </Card>
    </KeyAdminShell>
  );
}
