import { requireTeamMember } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { listPostQueue } from "@/lib/key/service";
import { reviewPostAction } from "../actions";
import { KeyAdminShell } from "../admin-shell";

export const dynamic = "force-dynamic";

export default async function PostQueuePage() {
  await requireTeamMember(); // gate before any data loads
  const rows = await listPostQueue();
  return (
    <KeyAdminShell active="/key-admin/posts">
      <Card>
        <CardContent className="space-y-3 p-5">
          <h2 className="text-sm font-semibold">Post queue · {rows.length} submitted</h2>
          <p className="text-xs text-muted-foreground">Check the post, confirm the #ad disclosure, then approve. Sales attribute either way — approval is the compliance record.</p>
          {rows.map(({ p, vanity, tt }) => (
            <form key={p.id} action={reviewPostAction} className="flex flex-wrap items-center gap-3 border-b border-border/50 py-2 text-sm">
              <input type="hidden" name="id" value={p.id} />
              <span className="w-40 font-medium">@{tt ?? vanity} · post {p.postNumber}</span>
              <span className="flex flex-1 flex-col text-xs">
                {p.tiktokUrl && <a className="underline" href={p.tiktokUrl} target="_blank" rel="noreferrer">{p.tiktokUrl}</a>}
                {p.igUrl && <a className="underline" href={p.igUrl} target="_blank" rel="noreferrer">{p.igUrl}</a>}
              </span>
              <select name="ad" defaultValue={p.adFlag === null ? "" : p.adFlag ? "yes" : "no"} className="h-8 rounded-ctrl border border-border bg-background px-2 text-xs" aria-label="#ad disclosure">
                <option value="">#ad ?</option>
                <option value="yes">#ad found</option>
                <option value="no">#ad missing</option>
              </select>
              <input name="note" placeholder="Note" className="h-8 w-40 rounded-ctrl border border-border bg-background px-2 text-xs" />
              <Button size="sm" name="decision" value="approve" type="submit">Approve</Button>
              <Button size="sm" variant="outline" name="decision" value="reject" type="submit">Reject</Button>
            </form>
          ))}
          {!rows.length && <p className="text-xs text-muted-foreground">Queue is empty.</p>}
        </CardContent>
      </Card>
    </KeyAdminShell>
  );
}
