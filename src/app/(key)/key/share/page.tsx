import { headers } from "next/headers";
import { Cap, GoldKey, KeyShell, Notice } from "@/components/key/key-ui";
import { CopyButton, ShareButton } from "@/components/key/key-client";
import { KEY_CONFIG } from "@/lib/key/config";
import { formatMoney } from "@/lib/key/money";
import { inviteValidity } from "@/lib/key/invites";
import { pctLabel } from "@/lib/key/pools";
import { requireKeyMember } from "@/lib/key/session";
import { lineage, listInvites } from "@/lib/key/service";
import { createInviteAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function ShareKeyPage({ searchParams }: { searchParams: Promise<{ new?: string; err?: string }> }) {
  const { member } = await requireKeyMember();
  const sp = await searchParams;
  const [invites, kids] = await Promise.all([listInvites(member.id), lineage(member.id)]);
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host") ?? "localhost:3000"}`;
  const now = new Date();
  const milestone = KEY_CONFIG.invites.freshKeyMilestones[0];

  return (
    <KeyShell active="/key/share">
      <section className="k-hero flex flex-col items-center gap-4 px-6 pb-8 pt-8">
        <Cap className="text-[#b3a998]">Share Key</Cap>
        <GoldKey width={260} id="sh" label="PASS IT ON" />
        <h1 className="k-ser text-center text-[44px] leading-[46px] italic">
          You hold {member.keysAvailable} {member.keysAvailable === 1 ? "Key" : "Keys"}.
        </h1>
        <form action={createInviteAction} className="w-full">
          <button className="k-pill" type="submit" disabled={member.keysAvailable <= 0}>
            Make an invite link
          </button>
        </form>
      </section>
      <main className="flex flex-col gap-5 px-6 pb-8 pt-2">
        {sp.err === "nokeys" && <Notice>No Keys left. You get {milestone?.keys ?? 3} fresh Keys at {milestone?.bottles ?? 40} {KEY_CONFIG.terms.metric}.</Notice>}
        {sp.new && <Notice>New one-time link made. It works once and expires in {KEY_CONFIG.invites.expiryDays} days.</Notice>}

        <section className="flex flex-col gap-2">
          <Cap className="font-semibold">Your invite links</Cap>
          {invites.map((inv) => {
            const state = inviteValidity(inv, now);
            const url = `${origin}/key/i/${inv.token}`;
            return (
              <div key={inv.id} className="k-card flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="truncate text-[13px] font-medium">/key/i/{inv.token.slice(0, 10)}…</span>
                  <span className={state === "ok" ? "k-chip" : "k-chip k-chip-off"}>{state === "ok" ? `Open · ${inv.expiresAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : state}</span>
                </div>
                {state === "ok" && (
                  <div className="flex gap-2">
                    <ShareButton url={url} title="A Key to Laurel Bath House" text="I saved you a Key to the LBH creator army." className="k-pill k-pill-sm" />
                    <CopyButton text={url} className="k-pill k-pill-sm k-ghost" label="Copy" />
                  </div>
                )}
              </div>
            );
          })}
          {!invites.length && <p className="text-[13px] k-mute">No links yet.</p>}
        </section>

        <section className="flex flex-col gap-1">
          <Cap className="font-semibold">Your lineage</Cap>
          {kids.map((k) => (
            <div key={k.id} className="k-row text-[14px]">
              <span className="flex-1">@{k.handle ?? k.ig ?? k.vanity ?? "new member"}</span>
              <span className="k-cap k-mute">joined {k.joinedAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
            </div>
          ))}
          {!kids.length && <p className="text-[13px] k-mute">Nobody yet — pass a Key.</p>}
        </section>

        <section className="k-card flex flex-col gap-2 text-[14px]">
          <Cap className="font-semibold text-[#8a6420]">What a Key gets you</Cap>
          <span>· {pctLabel(KEY_CONFIG.invites.kickerRate)} of each invitee&apos;s commission for {KEY_CONFIG.invites.kickerWindowDays} days, up to {formatMoney(KEY_CONFIG.invites.kickerCapCents, { whole: true })} per invite. LBH pays it — it never comes out of their cut.</span>
          <span>· One level only: you earn on people you invite, not on who they invite.</span>
          <span>· {milestone?.keys ?? 3} fresh Keys when you hit {milestone?.bottles ?? 40} {KEY_CONFIG.terms.metric}.</span>
          <span>· Their sales grow the {KEY_CONFIG.terms.armyPool} and {KEY_CONFIG.terms.bigWinPool} for everyone.</span>
        </section>
      </main>
    </KeyShell>
  );
}
