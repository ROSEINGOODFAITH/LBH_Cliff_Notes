import { requireTeamMember } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { listDrops } from "@/lib/key/service";
import { closeDropAction, createDropAction } from "../actions";
import { KeyAdminShell } from "../admin-shell";

export const dynamic = "force-dynamic";

export default async function DropsPage({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const drops = await listDrops();
  return (
    <KeyAdminShell active="/key-admin/drops" msg={sp.err ? "Name and product are required." : null}>
      <Card>
        <CardContent className="p-5">
          <h2 className="mb-3 text-sm font-semibold">Drop builder</h2>
          <form action={createDropAction} className="grid gap-3 md:grid-cols-2">
            <Input name="name" placeholder="Drop name (e.g. Contact Sports)" required />
            <Input name="product" placeholder="Product / SKU" required />
            <textarea name="brief" placeholder="Brief for creators" className="min-h-24 rounded-ctrl border border-border bg-background p-2 text-sm md:col-span-2" />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="ultaOnly" /> Ulta-only drop</label>
            <label className="flex items-center gap-2 text-sm">Closes <Input type="date" name="closesAt" className="w-44" /></label>
            <div className="md:col-span-2"><Button type="submit">Open drop</Button></div>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-2 p-5">
          <h2 className="text-sm font-semibold">Drops</h2>
          {drops.map((d) => (
            <form key={d.id} action={closeDropAction} className="flex flex-wrap items-center gap-4 border-b border-border/50 py-2 text-sm">
              <input type="hidden" name="id" value={d.id} />
              <span className="font-medium">{d.name}</span>
              <span className="text-xs">{d.product}</span>
              {d.ultaOnly && <span className="text-xs">Ulta-only</span>}
              <span className="text-xs text-muted-foreground">{d.closesAt ? `closes ${d.closesAt.toISOString().slice(0, 10)}` : "no close date"}</span>
              <span className="text-xs">{d.status}</span>
              {d.status === "open" && <Button size="sm" variant="outline" type="submit">Close</Button>}
            </form>
          ))}
          {!drops.length && <p className="text-xs text-muted-foreground">No drops yet. The newest open drop shows on creators&apos; Submit screen.</p>}
        </CardContent>
      </Card>
    </KeyAdminShell>
  );
}
