import { BackLink, BigWinStamp, Cap, Chk, GoldKey, KeyShell, Notice, heroGradient } from "@/components/key/key-ui";
import { ShareMenu, SubmitOnce } from "@/components/key/key-client";
import { KEY_CONFIG } from "@/lib/key/config";
import { keyDay } from "@/lib/key/time";
import { inviteValidity, keyRequestLine } from "@/lib/key/invites";
import { requestsForInvites } from "@/lib/key/invite-request-service";
import { appOrigin, requireKeyMember } from "@/lib/key/session";
import { getMemberByClerkId, lineage, listInvites, reclaimExpiredInvites } from "@/lib/key/service";
import { loungeUnread } from "@/lib/key/lounge-service";
import { createInviteAction } from "../actions";
import { IconGift, KeyIconDefs } from "@/components/key/key-icons";
import { inviteBonusCopy, inviteBonusLabel, inviteOfferLive } from "@/lib/key/invite-bonus";
import { InviteHeadline, InviteOfferSteps } from "@/components/key/invite-offer";
import { inviteBonusStates, syncInviteBonuses } from "@/lib/key/invite-bonus-service";
import { PausedNote } from "@/components/key/filter-parts";

export const dynamic = "force-dynamic";

const Bolt = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
    <path d="M10 2 4 10h4l-1 6 6-8H9z" />
  </svg>
);
const Up = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
    <path d="M3 13l4-4 3 3 5-6M11 6h4v4" />
  </svg>
);

/** Share Key: 3 Keys per member, one-time links. Who used each Key shows on its row, with the state of the member's own invite bonus for that Key (never anyone else's money). */
export default async function SharePage({ searchParams }: { searchParams: Promise<{ new?: string; err?: string }> }) {
  const first = await requireKeyMember();
  await reclaimExpiredInvites(first.member.id);
  const member = (await getMemberByClerkId(first.user.userId)) ?? first.member;
  const sp = await searchParams;
  const now = new Date();
  // Invite bonus: find any that are due for this member's invites (safe to run every time), then read where each stands.
  await syncInviteBonuses(now, member.id);
  const [invites, line, origin, lounge, bonusStates] = await Promise.all([listInvites(member.id), lineage(member), appOrigin(), loungeUnread(member), inviteBonusStates(member.id)]);
  // Same rule as Home: a trial member has no Keys until the VIP List, and a paused member's link is held, so the $50 offer waits.
  const offerLive = inviteOfferLive(now) && member.vip && member.status !== "paused";
  /** Paused (David, Dec 8 2026): no new links and no sharing; the pause note stands where the buttons were. */
  const paused = member.status === "paused";
  // Paid in store credit? Their bonus is store credit too ($62.50 for $50), so the payoff says so.
  const offer = inviteBonusCopy(undefined, undefined, member.payoutMethod);
  /** The offer leads the screen, so the key ring (and the dark-to-gold fade behind it) sits this much lower. */
  const lift = offerLive ? 340 : 0;
  const live = invites.filter((i) => i.status !== "revoked");
  const sent = live.filter((i) => inviteValidity(i, now) === "ok");
  const usedCount = live.filter((i) => i.status === "used").length;
  const total = usedCount + sent.length + member.keysAvailable;
  // A Key that opened their account, or (since Dec 9 2026) a Key whose request David approved and who then joined.
  const pickFor = (inv: { id: string; usedById: string | null }) => line.picks.find((p) => p.inviteId === inv.id || (inv.usedById != null && p.id === inv.usedById));
  // Keys used by a friend's request that hasn't become an account yet: "Requested by @handle · waiting for approval".
  const requests = await requestsForInvites(live.filter((i) => i.status === "used" && !i.usedById).map((i) => i.id)).catch(() => new Map<string, { handle: string; status: string }>());
  const slots = [
    ...live.filter((i) => i.status === "used").map((i) => ({ kind: "used" as const, invite: i })),
    ...sent.map((i) => ({ kind: "sent" as const, invite: i })),
    ...Array.from({ length: member.keysAvailable }, () => ({ kind: "ready" as const, invite: null })),
  ];
  const ring = slots.slice(0, 3);
  const days = KEY_CONFIG.invites.expiryDays;
  /** "All 0 of your Keys are out" reads wrong: a trial member has none yet. */
  const noneLeft = total ? `All ${total} of your Keys are out.` : member.vip ? "No Keys right now." : "Your Keys unlock with your first sale.";

  return (
    <KeyShell loungeNew={lounge.count} background={heroGradient(187 + lift, [296, 421, 515, 577, 624].map((v) => v + lift) as [number, number, number, number, number])}>
      <KeyIconDefs />
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 18, color: "#f2e8d5" }}>
        <div className="flex items-center justify-between">
          <BackLink href="/key" label="Back to Home" light />
          <Cap style={{ color: "#b3a998" }}>Invite a creator</Cap>
        </div>
        {offerLive ? (
          <>
            {/* The offer leads: the headline, the one line, the three steps and the payoff, the terms. */}
            <div className="flex flex-col text-center" style={{ gap: 8 }}>
              <InviteHeadline as="h1" headline={offer.headline} style={{ fontSize: 44, lineHeight: "46px" }} />
              <p style={{ fontSize: 15, lineHeight: "21px", color: "#cfc5b4" }}>{offer.sub}</p>
            </div>
            <InviteOfferSteps copy={offer} />
            <div className="text-center" style={{ fontSize: 14, color: "#cfc5b4" }}>
              {member.keysAvailable ? `You have ${member.keysAvailable} ${member.keysAvailable === 1 ? "Key" : "Keys"} left. Choose well.` : noneLeft}
            </div>
          </>
        ) : (
          <div className="flex flex-col text-center" style={{ gap: 6 }}>
            <h1 className="k-ser" style={{ fontSize: 44, lineHeight: "46px" }}>
              Share your Key <span className="k-it">with another creator.</span>
            </h1>
            <div style={{ fontSize: 14, color: "#cfc5b4" }}>
              {paused ? "Your Keys wait until your link is back on." : member.keysAvailable ? `You have ${member.keysAvailable} left. Choose well.` : noneLeft}
            </div>
          </div>
        )}
        <div role="img" aria-label={`Your key ring: ${usedCount} used, ${sent.length} sent, ${member.keysAvailable} ready`} style={{ position: "relative", height: 270, width: 342, alignSelf: "center", filter: "drop-shadow(0 0 22px rgba(255,212,130,.5))" }}>
          <div className="k-gold" aria-hidden="true" style={{ position: "absolute", left: 131, top: 0, width: 80, height: 80, borderRadius: 9999 }} />
          <div aria-hidden="true" style={{ position: "absolute", left: 141, top: 10, width: 60, height: 60, borderRadius: 9999, background: "#050404" }} />
          {ring.map((slot, i) => {
            const pos = [
              { left: 101, top: 54, transform: "rotate(22deg)" },
              { left: 136, top: 60, transform: undefined },
              { left: 171, top: 54, transform: "rotate(-22deg)" },
            ][i];
            const name = slot.invite ? pickFor(slot.invite)?.handle.replace(/^@/, "").split(/[^a-z0-9]/i)[0] ?? null : null;
            return (
              <div key={i} style={{ position: "absolute", left: pos.left, top: pos.top, transform: pos.transform, transformOrigin: "35px 0" }}>
                <div style={{ opacity: slot.kind === "used" ? 0.28 : 1, lineHeight: 0 }}>
                  <GoldKey width={70} no={`0${i + 1}`} engraved={name} id={`rk${i}`} vertical decorative />
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex flex-col" style={{ color: "#1a1714", gap: 16 }}>
          {paused && <PausedNote reason={member.pauseReason} />}
          {sp.err === "nokeys" && <Notice tone="warn">No Keys left. When a link expires unused, its Key comes back.</Notice>}
          <section aria-label="Why share your Key" style={{ background: "#ece6dc", borderRadius: 20, padding: "6px 16px" }}>
            <div className="k-cap k-cap-b" style={{ padding: "12px 0 4px" }}>
              Why share
            </div>
            <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
              <li className="flex items-center" style={{ gap: 14, padding: "12px 0" }}>
                <span className="k-gold flex items-center justify-center" style={{ flexShrink: 0, width: 38, height: 38, borderRadius: 12 }}>
                  <Bolt />
                </span>
                <b style={{ fontSize: 15, lineHeight: "20px" }}>They skip the line.</b>
              </li>
              <li className="flex items-center" style={{ gap: 14, padding: "12px 0", borderTop: "1px solid #cfc6b8" }}>
                <span className="k-gold flex items-center justify-center" style={{ flexShrink: 0, width: 38, height: 38, borderRadius: 12 }}>
                  <Up />
                </span>
                <span className="flex flex-col items-start" style={{ gap: 6 }}>
                  <b style={{ fontSize: 15, lineHeight: "20px" }}>A bigger army means a bigger Big Win for everyone.</b>
                  <BigWinStamp size="sm" />
                </span>
              </li>
            </ul>
          </section>
          <section style={{ background: "#ece6dc", borderRadius: 20, padding: "4px 16px" }}>
            {slots.map((slot, i) => {
              const num = (
                <span className="k-ser k-it" style={{ fontSize: 20, color: "#8a6420", width: 22, flexShrink: 0 }}>
                  {i + 1}
                </span>
              );
              const top = i ? "1px solid #cfc6b8" : undefined;
              if (slot.kind === "used") {
                const pick = pickFor(slot.invite);
                const asked = pick ? undefined : requests.get(slot.invite.id);
                if (asked) {
                  return (
                    <div key={slot.invite.id} className="flex items-center" style={{ gap: 12, minHeight: 58, borderTop: top }}>
                      {num}
                      <div className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
                        <span style={{ fontSize: 14, fontWeight: 600 }}>{keyRequestLine(asked.handle, asked.status)}</span>
                        <span style={{ fontSize: 12, color: "#4f4840" }}>Asked {keyDay(slot.invite.usedAt ?? slot.invite.createdAt)}</span>
                      </div>
                    </div>
                  );
                }
                // Where this Key's invite bonus stands (the member's own money on their own screen).
                const bonus = pick ? bonusStates.get(pick.id) : undefined;
                return (
                  <div key={slot.invite.id} className="flex items-center" style={{ gap: 12, minHeight: 58, borderTop: top }}>
                    {num}
                    <div className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
                      <span style={{ fontSize: 14, fontWeight: 600 }}>{pick?.handle ?? "A creator"} · used</span>
                      {bonus ? (
                        <span style={{ fontSize: 12, fontWeight: 600, color: "#8a6420" }}>{bonus.state === "added" ? `${inviteBonusLabel(bonus.cents)} added to your payout` : `Sold to a new customer · ${inviteBonusLabel(bonus.cents)} pending`}</span>
                      ) : (
                        <span style={{ fontSize: 12, color: "#4f4840" }}>Joined {keyDay(pick?.joinedAt ?? slot.invite.usedAt ?? slot.invite.createdAt)}</span>
                      )}
                    </div>
                    {bonus ? (
                      <span className="flex items-center justify-center" style={{ flexShrink: 0, width: 30, height: 30, borderRadius: 9999, background: "#0b0a09", opacity: bonus.state === "added" ? 1 : 0.75 }}>
                        <IconGift label={bonus.state === "added" ? "Bonus added" : "Bonus pending"} size={17} />
                      </span>
                    ) : (
                      <Chk label="Joined" />
                    )}
                  </div>
                );
              }
              if (slot.kind === "sent") {
                const url = `${origin}/key/i/${slot.invite.token}`;
                return (
                  <div key={slot.invite.id} className="flex flex-col" style={{ gap: 8, padding: "12px 0", borderTop: top }}>
                    <div className="flex items-center" style={{ gap: 12 }}>
                      {num}
                      <div className="flex flex-1 flex-col" style={{ gap: 2 }}>
                        <span style={{ fontSize: 14, fontWeight: 600 }}>{paused ? "Link made · paused" : "Link made · not presented yet"}</span>
                        <span style={{ fontSize: 12, color: "#4f4840" }}>
                          {keyDay(slot.invite.createdAt)} · expires {keyDay(slot.invite.expiresAt)}
                        </span>
                      </div>
                    </div>
                    {!paused && (
                    <>
                    <div className="flex items-center justify-between" style={{ gap: 8, minHeight: 44, padding: "0 14px", borderRadius: 12, background: "#f5f1ea", border: "1px solid #cfc6b8" }}>
                      <span className="k-mono" style={{ fontSize: 12, letterSpacing: ".02em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{url.replace(/^https?:\/\//, "")}</span>
                      <span className="k-cap" style={{ color: "#8a6420", letterSpacing: ".1em", flexShrink: 0 }}>
                        1 use
                      </span>
                    </div>
                    <ShareMenu url={url} text="I'm sending you my Key to the Laurel Bath House creator army. It works once." note={`Send it any way you like. Works once, expires in ${days} days.`} />
                    </>
                    )}
                  </div>
                );
              }
              return (
                <div key={`ready-${i}`} className="flex items-center" style={{ gap: 12, minHeight: 58, borderTop: top }}>
                  {num}
                  <span className="flex-1" style={{ fontSize: 14, fontWeight: 600 }}>
                    {paused ? "Paused" : "Ready to share"}
                  </span>
                  {!paused && slots.findIndex((x) => x.kind === "ready") === i && (
                    <form action={createInviteAction}>
                      <SubmitOnce className="k-pill k-pill-sm" style={{ height: 44, padding: "0 16px" }}>
                        Make my link
                      </SubmitOnce>
                    </form>
                  )}
                </div>
              );
            })}
            {!slots.length && <div style={{ padding: "16px 0", fontSize: 14, color: "#4f4840" }}>No Keys right now.</div>}
          </section>
        </div>
      </main>
    </KeyShell>
  );
}
