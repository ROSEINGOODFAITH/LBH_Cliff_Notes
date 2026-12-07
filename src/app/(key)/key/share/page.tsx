import { BackLink, Cap, Chk, GoldKey, KeyShell, Notice, heroGradient } from "@/components/key/key-ui";
import { ShareMenu } from "@/components/key/key-client";
import { KEY_CONFIG } from "@/lib/key/config";
import { shortDate } from "@/lib/key/bonus";
import { inviteValidity } from "@/lib/key/invites";
import { appOrigin, requireKeyMember } from "@/lib/key/session";
import { getMemberByClerkId, lineage, listInvites, memberNoLabel, reclaimExpiredInvites } from "@/lib/key/service";
import { loungeUnread } from "@/lib/key/lounge-service";
import { createInviteAction } from "../actions";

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

/** Share Key: 3 Keys per member, one-time links, the lineage (names only — never money). */
export default async function SharePage({ searchParams }: { searchParams: Promise<{ new?: string; err?: string }> }) {
  const first = await requireKeyMember();
  await reclaimExpiredInvites(first.member.id);
  const member = (await getMemberByClerkId(first.user.userId)) ?? first.member;
  const sp = await searchParams;
  const [invites, line, origin, lounge] = await Promise.all([listInvites(member.id), lineage(member), appOrigin(), loungeUnread(member)]);
  const now = new Date();
  const live = invites.filter((i) => i.status !== "revoked");
  const sent = live.filter((i) => inviteValidity(i, now) === "ok");
  const usedCount = live.filter((i) => i.status === "used").length;
  const total = usedCount + sent.length + member.keysAvailable;
  const pickFor = (inviteId: string) => line.picks.find((p) => p.inviteId === inviteId);
  const slots = [
    ...live.filter((i) => i.status === "used").map((i) => ({ kind: "used" as const, invite: i })),
    ...sent.map((i) => ({ kind: "sent" as const, invite: i })),
    ...Array.from({ length: member.keysAvailable }, () => ({ kind: "ready" as const, invite: null })),
  ];
  const ring = slots.slice(0, 3);
  const days = KEY_CONFIG.invites.expiryDays;

  return (
    <KeyShell loungeNew={lounge.count} background={heroGradient(187, [296, 421, 515, 577, 624])}>
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 18, color: "#f2e8d5" }}>
        <div className="flex items-center justify-between">
          <BackLink href="/key" label="Back to Home" light />
          <Cap style={{ color: "#b3a998" }}>Invite a creator</Cap>
        </div>
        <div className="flex flex-col text-center" style={{ gap: 6 }}>
          <h1 className="k-ser" style={{ fontSize: 44, lineHeight: "46px" }}>
            Share your Key <span className="k-it">with another creator.</span>
          </h1>
          <div style={{ fontSize: 14, color: "#cfc5b4" }}>
            {member.keysAvailable ? `You have ${member.keysAvailable} left. Choose well.` : `All ${total} of your Keys are out.`}
          </div>
        </div>
        <div role="img" aria-label={`Your key ring: ${usedCount} used, ${sent.length} sent, ${member.keysAvailable} ready`} style={{ position: "relative", height: 270, width: 342, alignSelf: "center", filter: "drop-shadow(0 0 22px rgba(255,212,130,.5))" }}>
          <div className="k-gold" aria-hidden="true" style={{ position: "absolute", left: 131, top: 0, width: 80, height: 80, borderRadius: 9999 }} />
          <div aria-hidden="true" style={{ position: "absolute", left: 141, top: 10, width: 60, height: 60, borderRadius: 9999, background: "#050404" }} />
          {ring.map((slot, i) => {
            const pos = [
              { left: 101, top: 54, transform: "rotate(22deg)" },
              { left: 136, top: 60, transform: undefined },
              { left: 171, top: 54, transform: "rotate(-22deg)" },
            ][i];
            const name = slot.invite ? pickFor(slot.invite.id)?.handle.replace(/^@/, "").split(/[^a-z0-9]/i)[0] ?? null : null;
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
                <b style={{ fontSize: 15, lineHeight: "20px" }}>A bigger army means a bigger Big Win for everyone.</b>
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
                const pick = pickFor(slot.invite.id);
                return (
                  <div key={slot.invite.id} className="flex items-center" style={{ gap: 12, minHeight: 58, borderTop: top }}>
                    {num}
                    <div className="flex flex-1 flex-col" style={{ gap: 2 }}>
                      <span style={{ fontSize: 14, fontWeight: 600 }}>{pick?.handle ?? "A creator"} · used</span>
                      <span style={{ fontSize: 12, color: "#4f4840" }}>Joined {shortDate(pick?.joinedAt ?? slot.invite.usedAt ?? slot.invite.createdAt)}</span>
                    </div>
                    <Chk label="Joined" />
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
                        <span style={{ fontSize: 14, fontWeight: 600 }}>Link made · not presented yet</span>
                        <span style={{ fontSize: 12, color: "#4f4840" }}>
                          {shortDate(slot.invite.createdAt)} · expires {shortDate(slot.invite.expiresAt)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between" style={{ gap: 8, minHeight: 44, padding: "0 14px", borderRadius: 12, background: "#f5f1ea", border: "1px solid #cfc6b8" }}>
                      <span className="k-mono" style={{ fontSize: 12, letterSpacing: ".02em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{url.replace(/^https?:\/\//, "")}</span>
                      <span className="k-cap" style={{ color: "#8a6420", letterSpacing: ".1em", flexShrink: 0 }}>
                        1 use
                      </span>
                    </div>
                    <ShareMenu url={url} text="I'm sending you my Key to the Laurel Bath House creator army. It works once." note={`Send it any way you like. Works once, expires in ${days} days.`} />
                  </div>
                );
              }
              return (
                <div key={`ready-${i}`} className="flex items-center" style={{ gap: 12, minHeight: 58, borderTop: top }}>
                  {num}
                  <span className="flex-1" style={{ fontSize: 14, fontWeight: 600 }}>
                    Ready to share
                  </span>
                  {slots.findIndex((x) => x.kind === "ready") === i && (
                    <form action={createInviteAction}>
                      <button type="submit" className="k-pill k-pill-sm" style={{ height: 44, padding: "0 16px" }}>
                        Make my link
                      </button>
                    </form>
                  )}
                </div>
              );
            })}
            {!slots.length && <div style={{ padding: "16px 0", fontSize: 14, color: "#4f4840" }}>No Keys right now.</div>}
          </section>

          <section aria-label="Your lineage" className="flex flex-col items-center" style={{ paddingTop: 4 }}>
            <div className="k-cap k-cap-b" style={{ alignSelf: "flex-start", marginBottom: 10 }}>
              The lineage
            </div>
            <div style={{ padding: "6px 14px", borderRadius: 9999, border: "1px solid #1a1714", fontSize: 13 }}>{line.inviter ? `${line.inviter} · sent you` : "Laurel Bath House · sent you"}</div>
            <div aria-hidden="true" style={{ width: 1, height: 14, background: "#1a1714" }} />
            <div style={{ padding: "8px 18px", borderRadius: 9999, background: "#141210", color: "#e6c780", fontSize: 14, fontWeight: 600 }}>You · No. {memberNoLabel(member.memberNo)}</div>
            <div aria-hidden="true" style={{ width: 1, height: 12, background: "#1a1714" }} />
            <ul className="grid w-full grid-cols-3" style={{ margin: 0, padding: 0, listStyle: "none", gap: 8, borderTop: "1px solid #1a1714", paddingTop: 12 }}>
              {line.picks.map((p) => (
                <li key={p.id} className="flex flex-col items-center" style={{ minWidth: 0 }}>
                  <div style={{ padding: "6px 4px", width: "100%", textAlign: "center", borderRadius: 9999, background: "#1a1714", color: "#f2e8d5", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.handle}</div>
                  {p.picks.map((h) => (
                    <div key={h} className="flex w-full flex-col items-center">
                      <div aria-hidden="true" style={{ width: 1, height: 10, background: "#4f4840" }} />
                      <div style={{ padding: "5px 4px", width: "100%", textAlign: "center", borderRadius: 9999, border: "1px dashed #4f4840", color: "#4f4840", fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h}</div>
                    </div>
                  ))}
                </li>
              ))}
              {sent.map((i) => (
                <li key={i.id} style={{ padding: "6px 4px", height: 30, textAlign: "center", borderRadius: 9999, border: "1px solid #1a1714", fontSize: 12 }}>
                  sent
                </li>
              ))}
              {Array.from({ length: member.keysAvailable }, (_, i) => (
                <li key={`open-${i}`} style={{ padding: "6px 4px", height: 30, textAlign: "center", borderRadius: 9999, border: "1px dashed #4f4840", color: "#4f4840", fontSize: 12 }}>
                  open Key
                </li>
              ))}
            </ul>
            <div className="text-center" style={{ marginTop: 10, fontSize: 12, lineHeight: "17px", color: "#4f4840" }}>
              {line.picks.length ? "Your picks, and theirs." : "Your picks show up here once they present their Key."}
            </div>
          </section>
        </div>
      </main>
    </KeyShell>
  );
}
