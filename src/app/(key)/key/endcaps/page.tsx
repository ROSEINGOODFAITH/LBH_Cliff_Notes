import { BackLink, Cap, KeyShell } from "@/components/key/key-ui";
import { Countdown } from "@/components/key/countdown";
import { DealHero, FilmGuide, HookIdeas } from "@/components/key/endcap-visuals";
import { InStoreFinePrint } from "@/components/key/gift-key-points";
import { KEY_CONFIG } from "@/lib/key/config";
import { ENDCAP_DOORS } from "@/lib/key/endcap-doors";
import { IN_STORE_AGREE_LABEL, inStoreAdTerms, inStoreBonusLabel, inStoreDealChips, inStoreOffer, inStoreUsedLine } from "@/lib/key/instore";
import { memberInStore, memberLinkRateLabel } from "@/lib/key/instore-service";
import { loungeUnread } from "@/lib/key/lounge-service";
import { payoutState } from "@/lib/key/payout-choice";
import { currentPost, getOrCreateDraftPost } from "@/lib/key/service";
import { requireKeyMember } from "@/lib/key/session";
import { EndcapWizard, type WizardDeal } from "./wizard";
import "../payout/payout.css";

export const dynamic = "force-dynamic";

/**
 * Endcaps (Dec 28 2026): the whole in-store video path on ONE screen. Up top, the deal as a
 * picture (the price, the time left, three steps); "What to film" and "Hook ideas" behind a tap;
 * then the three-step wizard (pick your store → add your video → agree and send) and its
 * "Got it" screen. Home, the fast pass and Submit all land here; /key/submit?store=N and
 * /key/submit?instore=1 redirect here (?store=N opens with that store picked, ?any=1 on Any Ulta).
 * After the week (KEY_CONFIG.inStoreVideo.week.endsAt) the same screen sends at the normal terms.
 */
export default async function EndcapsPage({ searchParams }: { searchParams: Promise<{ store?: string; any?: string }> }) {
  const { member } = await requireKeyMember();
  const sp = await searchParams;
  const now = new Date();
  const offer = inStoreOffer(now);
  const week = offer.coversAds;
  const [lounge, inStore, post] = await Promise.all([
    loungeUnread(member),
    memberInStore(member.id, now).catch(() => null),
    // The post a link-only video hangs on (the same one Submit shows). Never fatal: a file needs no post.
    currentPost(member.id)
      .then((p) => p ?? getOrCreateDraftPost(member))
      .catch(() => null),
  ]);
  const used = inStore?.used ?? 0;
  const max = inStore?.max ?? KEY_CONFIG.inStoreVideo.maxPerCreator;
  const approved = inStore?.approved ?? 0;
  const waiting = inStore?.waiting ?? 0;
  const linkRate = memberLinkRateLabel(member);
  const bonus = inStoreBonusLabel(offer.bonusCents);
  // Their post link, already pasted on Submit, is filled in for them (unless an in-store video already rides on that post).
  const postLink = post ? (post.tiktokLocked ? post.tiktokUrl : post.igLocked ? post.igUrl : null) : null;
  const initialLink = postLink && inStore?.live?.postId !== post?.id ? postLink : null;
  // Not chosen how to be paid yet (a fast-pass creator is never asked at sign-up): one compact row, never in the way of sending.
  const askPayout = payoutState(member).needsChoice;
  const deal: WizardDeal | null = week ? { chips: inStoreDealChips(linkRate), terms: inStoreAdTerms(linkRate, offer), agreeLabel: IN_STORE_AGREE_LABEL } : null;
  return (
    <KeyShell active="/key" loungeNew={lounge.count}>
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 14 }}>
        <div className="flex items-center justify-between">
          <BackLink href="/key" label="Back to Home" />
          <Cap className="k-mute">{week ? `Endcap week · ${ENDCAP_DOORS.length} stores` : "In-store video"}</Cap>
        </div>
        <h1 className="k-ser" style={{ fontSize: 42, lineHeight: "44px" }}>
          Film at <span className="k-it">Ulta.</span>
        </h1>

        <DealHero bonus={bonus} max={max} countdown={week ? <Countdown endsAt={KEY_CONFIG.inStoreVideo.week.endsAt} serverNow={now.getTime()} compact dark /> : undefined} linkLine={week ? `+${linkRate} on every sale from your ad` : undefined} />

        <div className="flex flex-col" style={{ gap: 8 }}>
          <FilmGuide />
          <HookIdeas />
        </div>

        {used > 0 && (
          <p role="status" className="flex items-center" style={{ margin: 0, gap: 8, padding: "10px 14px", borderRadius: 14, background: "#f3e2d8", fontSize: 14, lineHeight: "20px", fontWeight: 600, color: "#1a1714" }}>
            {[approved ? `${approved} approved` : "", waiting ? `${waiting} with us` : ""].filter(Boolean).join(" · ")}. {inStoreUsedLine(used)}.
          </p>
        )}
        {askPayout && used > 0 && (
          <a href="/key/payout" className="p-nudge p-nudge-top k-tap">
            <span>How should we pay you?</span>
            <span className="p-go">Choose →</span>
          </a>
        )}
        {inStore?.lastDeclined?.declineReason && (
          <p role="status" style={{ margin: 0, padding: "10px 14px", borderRadius: 14, background: "#f3e2d8", fontSize: 14, lineHeight: "20px", color: "#1a1714" }}>
            <b>Last one wasn&apos;t approved, so not paid.</b> {inStore.lastDeclined.declineReason} You can send another.
          </p>
        )}

        <EndcapWizard
          memberId={member.id}
          postId={post?.id ?? null}
          initialLink={initialLink}
          initialStoreNum={typeof sp.store === "string" ? sp.store.slice(0, 10) : null}
          startAny={sp.any === "1"}
          week={week}
          deal={deal}
          used={used}
          max={max}
          bonus={bonus}
          askPayout={askPayout}
        />

        <InStoreFinePrint label="The rules" />
      </main>
    </KeyShell>
  );
}
