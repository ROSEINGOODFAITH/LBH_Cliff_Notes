import Link from "next/link";
import { BackLink, Cap, KeyShell } from "@/components/key/key-ui";
import { Countdown } from "@/components/key/countdown";
import { KEY_CONFIG } from "@/lib/key/config";
import { ENDCAP_DOORS } from "@/lib/key/endcap-doors";
import { inStoreAdLinkLine, inStoreBonusLabel, inStoreOffer, weekEndsLabel } from "@/lib/key/instore";
import { memberLinkRateLabel } from "@/lib/key/instore-service";
import { loungeUnread } from "@/lib/key/lounge-service";
import { requireKeyMember } from "@/lib/key/session";
import { EndcapFinder } from "./finder";

export const dynamic = "force-dynamic";

/**
 * Endcaps (Dec 28 2026): which Ulta stores have the Laurel Bath House endcap this week, a
 * countdown to the end of the week (KEY_CONFIG.inStoreVideo.week.endsAt), and a straight path
 * to sending the video in. Linked from Home, the in-store video step and the fast pass.
 */
export default async function EndcapsPage() {
  const { member } = await requireKeyMember();
  const now = new Date();
  const offer = inStoreOffer(now);
  const week = offer.coversAds;
  const lounge = await loungeUnread(member);
  return (
    <KeyShell active="/key" loungeNew={lounge.count}>
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 16 }}>
        <div className="flex items-center justify-between">
          <BackLink href="/key" label="Back to Home" />
          <Cap className="k-mute">Endcaps · {ENDCAP_DOORS.length} stores</Cap>
        </div>
        <h1 className="k-ser" style={{ fontSize: 42, lineHeight: "44px" }}>
          Find an <span className="k-it">endcap.</span>
        </h1>

        {week ? (
          <section aria-label="Time left" className="flex flex-col" style={{ gap: 10, padding: "14px 16px", borderRadius: 20, background: "#0b0a09", color: "#f2e8d5" }}>
            <Cap gold>Ends in</Cap>
            <Countdown endsAt={KEY_CONFIG.inStoreVideo.week.endsAt} serverNow={now.getTime()} dark />
            <span style={{ fontSize: 12, color: "#b3a998" }}>Last day: {weekEndsLabel()}</span>
            <span style={{ fontSize: 15, lineHeight: "21px", fontWeight: 600 }}>{inStoreBonusLabel(offer.bonusCents)} per approved video.</span>
            <span style={{ fontSize: 13, lineHeight: "19px", color: "#e6dccb" }}>{inStoreAdLinkLine(memberLinkRateLabel(member))}</span>
          </section>
        ) : (
          <p style={{ margin: 0, fontSize: 14, lineHeight: "20px", color: "#3a342d" }}>The endcap week is over. In-store videos are {inStoreBonusLabel(offer.bonusCents)} now.</p>
        )}

        <p role="note" className="flex items-center" style={{ margin: 0, gap: 8, padding: "10px 14px", borderRadius: 14, background: "#f3e2d8", fontSize: 14, lineHeight: "20px", fontWeight: 600, color: "#3a342d" }}>
          <span aria-hidden="true">☎</span> Call the store before you go. Some endcaps go up late.
        </p>

        <EndcapFinder />

        <p role="note" style={{ margin: 0, padding: "12px 14px", borderRadius: 14, background: "#f5f1ea", fontSize: 14, lineHeight: "20px", color: "#1a1714" }}>
          <b>No endcap near you?</b> Film at any Ulta that carries us, next to our shelf. Same {inStoreBonusLabel(offer.bonusCents)} per approved video. Pick your store when you send it.
        </p>

        <Link href="/key/submit#instore" className="k-pill" style={{ marginTop: 6 }}>
          Send your video
        </Link>
      </main>
    </KeyShell>
  );
}
