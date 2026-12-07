import { BackLink, Cap, KeyShell, Notice } from "@/components/key/key-ui";
import { IconKey, KeyIconDefs } from "@/components/key/key-icons";
import { ClaimBoxForm, PathLink, PathStops } from "@/components/key/path-parts";
import { findMonthScent } from "@/lib/key/path";
import { requireKeyMember } from "@/lib/key/session";
import { getMonthScents, getPath, memberNoLabel } from "@/lib/key/service";
import { loungeUnread } from "@/lib/key/lounge-service";
import { claimVipBoxAction } from "../actions";

export const dynamic = "force-dynamic";

const ERR: Record<string, string> = {
  boxlocked: "Not unlocked yet. Keep selling: it opens on its own.",
  boxaddress: "We need a street, city and ZIP to send your box.",
};

/** "Your path" in full: the same stops as onboarding and the Home strip (two for members the scent is not offered to), with this member's progress. */
export default async function PathPage({ searchParams }: { searchParams: Promise<{ claim?: string; saved?: string; err?: string }> }) {
  const { member } = await requireKeyMember();
  const sp = await searchParams;
  const [path, scents, lounge] = await Promise.all([getPath(member), getMonthScents(), loungeUnread(member)]);
  const ship = (member.shipTo ?? {}) as Record<string, string | null>;
  const picked = path.scent.state === "on_its_way" || path.scent.state === "sent" ? findMonthScent(scents, path.scent.scent) : null;
  const claimable = path.box.state === "claim";
  return (
    <KeyShell loungeNew={lounge.count}>
      <KeyIconDefs />
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 14 }}>
        <div className="flex items-center justify-between">
          <BackLink href="/key" label="Back to Home" />
          <span className="flex items-center" style={{ gap: 7 }}>
            <IconKey label="Member number" size={18} tone="deep" />
            <Cap className="k-mute">No. {memberNoLabel(member.memberNo)}</Cap>
          </span>
        </div>
        <h1 className="k-ser" style={{ fontSize: 42, lineHeight: "44px" }}>
          Your <span className="k-it">path.</span>
        </h1>
        {sp.saved === "box" && <Notice tone="ok">Your VIP box is on the list. We&apos;ll ship it soon.</Notice>}
        {sp.err && <Notice tone="warn">{ERR[sp.err] ?? "Something went wrong. Try again."}</Notice>}
        <PathStops
          state={path}
          scentImage={picked?.image}
          open={claimable || sp.err ? "box" : undefined}
          scentBody={
            <>
              <span>On the House. One scent per creator.</span>
              <PathLink href="/key/card?open=c-scent#c-scent">Pick your scent</PathLink>
            </>
          }
          boxBody={claimable ? <ClaimBoxForm ship={ship} memberName={member.name} action={claimVipBoxAction} back="path" /> : undefined}
          videoBody={path.video === "open" ? <PathLink href="/key/submit">Filmed it? Send it in on Submit</PathLink> : <PathLink href="/key/submit">See it on Submit</PathLink>}
        />
      </main>
    </KeyShell>
  );
}
