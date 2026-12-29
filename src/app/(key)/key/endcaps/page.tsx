import Link from "next/link";
import { BackLink, Cap, KeyShell } from "@/components/key/key-ui";
import { Countdown } from "@/components/key/countdown";
import { KEY_CONFIG } from "@/lib/key/config";
import { ENDCAP_DOORS, ENDCAP_HOOKS, ENDCAP_MUST_HAVES } from "@/lib/key/endcap-doors";
import { ULTA_DOORS } from "@/lib/key/ulta-doors";
import { inStoreAdLinkLine, inStoreBonusLabel, inStoreOffer, inStorePerVideoLine, inStoreUsedLine, weekEndsLabel } from "@/lib/key/instore";
import { memberInStore, memberLinkRateLabel } from "@/lib/key/instore-service";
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
  const [lounge, inStore] = await Promise.all([loungeUnread(member), memberInStore(member.id, now).catch(() => null)]);
  /** Up to 5 paid in-store videos per creator: say how many are used, and stop asking once all are. */
  const used = inStore?.used ?? 0;
  const full = inStore ? !inStore.canSend : false;
  const approved = inStore?.approved ?? 0;
  const waiting = inStore?.waiting ?? 0;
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
        <p style={{ margin: 0, fontSize: 15, lineHeight: "21px", color: "#3a342d" }}>
          We&apos;re in {ULTA_DOORS.length} Ulta stores, but only {ENDCAP_DOORS.length} of them have our endcap. These are the endcap stores.{" "}
          <Link href="/key/submit?instore=1#instore" className="k-u" style={{ fontWeight: 600, color: "#1a1714" }}>
            No endcap near you? Pick any Ulta →
          </Link>
        </p>

        {used > 0 && (
          <p role="status" style={{ margin: 0, padding: "10px 14px", borderRadius: 14, background: "#f3e2d8", fontSize: 14, lineHeight: "20px", fontWeight: 600, color: "#1a1714" }}>
            {[approved ? `${approved} approved` : "", waiting ? `${waiting} with us` : ""].filter(Boolean).join(" · ")}. {inStoreUsedLine(used)}.{full ? " That's all of them." : ""}
          </p>
        )}

        {week ? (
          <section aria-label="Time left" className="flex flex-col" style={{ gap: 10, padding: "14px 16px", borderRadius: 20, background: "#0b0a09", color: "#f2e8d5" }}>
            <Cap gold>Ends in</Cap>
            <Countdown endsAt={KEY_CONFIG.inStoreVideo.week.endsAt} serverNow={now.getTime()} dark />
            <span style={{ fontSize: 12, color: "#b3a998" }}>Last day: {weekEndsLabel()}</span>
            <span style={{ fontSize: 15, lineHeight: "21px", fontWeight: 600 }}>{inStorePerVideoLine(offer.bonusCents)}</span>
            <span style={{ fontSize: 13, lineHeight: "19px", color: "#e6dccb" }}>{inStoreAdLinkLine(memberLinkRateLabel(member))}</span>
          </section>
        ) : (
          <p style={{ margin: 0, fontSize: 14, lineHeight: "20px", color: "#3a342d" }}>The endcap week is over. In-store videos are {inStoreBonusLabel(offer.bonusCents)} now.</p>
        )}

        <div className="flex flex-col" style={{ gap: 6, padding: "12px 14px", borderRadius: 14, background: "#f5f1ea" }}>
          <span className="k-cap k-label">What to film</span>
          <span style={{ fontSize: 14, lineHeight: "20px", fontWeight: 600 }}>You, talking about Laurel Bath House, inside the store. Three must-haves:</span>
          <ol style={{ margin: 0, padding: "0 0 0 18px", display: "flex", flexDirection: "column", gap: 4 }}>
            {ENDCAP_MUST_HAVES.map((t) => (
              <li key={t} style={{ fontSize: 14, lineHeight: "20px" }}>
                {t}
              </li>
            ))}
          </ol>
          <span style={{ fontSize: 14, lineHeight: "20px", fontWeight: 600, marginTop: 4, color: "#1a1714" }}>Hook ideas</span>
          <ul style={{ margin: 0, padding: "0 0 0 18px", display: "flex", flexDirection: "column", gap: 4 }}>
            {ENDCAP_HOOKS.map((h) => (
              <li key={h} style={{ fontSize: 14, lineHeight: "20px", color: "#3a342d" }}>
                &ldquo;{h}&rdquo;
              </li>
            ))}
          </ul>
          <span style={{ fontSize: 13, lineHeight: "18px", color: "#4f4840" }}>Or use any hook you think grabs people. The rest is up to you.</span>
        </div>

        <p role="note" className="flex items-center" style={{ margin: 0, gap: 8, padding: "10px 14px", borderRadius: 14, background: "#f3e2d8", fontSize: 14, lineHeight: "20px", fontWeight: 600, color: "#3a342d" }}>
          <span aria-hidden="true">☎</span> Call the store before you go. Some endcaps go up late.
        </p>

        <EndcapFinder />

        <p role="note" style={{ margin: 0, padding: "12px 14px", borderRadius: 14, background: "#f5f1ea", fontSize: 14, lineHeight: "20px", color: "#1a1714" }}>
          <b>No endcap near you, but open to an Ulta video?</b> Film next to our shelf at any Ulta that carries us. Same {inStoreBonusLabel(offer.bonusCents)} per approved video.
        </p>
        <Link href="/key/submit?instore=1#instore" className="k-plain k-u flex items-center justify-center" style={{ minHeight: 44, fontSize: 14, fontWeight: 600, color: "#1a1714" }}>
          No endcap near me. Pick any Ulta →
        </Link>

        <Link href="/key/submit?instore=1#instore" className="k-pill" style={{ marginTop: 6 }}>
          {full ? "See your in-store videos" : used > 0 ? "Send another video" : "Send your video"}
        </Link>
      </main>
    </KeyShell>
  );
}
