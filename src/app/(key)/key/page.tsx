import "./home.css";
import Link from "next/link";
import { Cap, KeyShell } from "@/components/key/key-ui";
import { IconKey, KeyIconDefs } from "@/components/key/key-icons";
import { PathStrip } from "@/components/key/path-strip";
import { BigWinRow, BonusCard, BriefRow, InviteBanner, InviteRow, LoungeRow, TrialCodeCard } from "@/components/key/home-cards";
import { HomeTiles, QuickActions, StartHere, type HomeRow } from "@/components/key/home-client";
import { KEY_CONFIG } from "@/lib/key/config";
import { FIRST_BRIEF } from "@/lib/key/briefs";
import { daysLeftInQuarter, quarterOf } from "@/lib/key/bonus";
import { formatMoney } from "@/lib/key/money";
import { firstName, requireKeyMember } from "@/lib/key/session";
import { getShipRequests, leaderboard, listMemberPosts, mainLink, memberBottles, memberEarnings, memberNoLabel, standing } from "@/lib/key/service";
import { trialCodeEndsAt } from "@/lib/key/onboarding-service";
import { trialCodeCard } from "@/lib/key/onboarding";
import { memberPot } from "@/lib/key/payout-service";
import { loungeUnread } from "@/lib/key/lounge-service";
import { loungeLatest, memberBottleSplit } from "@/lib/key/home-service";
import { fullLink, receiptDisplayLink, receiptLink, receiptPostLine } from "@/lib/key/vanity";
import { qrSvg } from "@/lib/key/qr";
import { inviteBonusCopy, inviteBonusLabel, inviteBonusLine, inviteOfferLive } from "@/lib/key/invite-bonus";
import { PausedNote, TrialLine, VipBanner } from "@/components/key/filter-parts";
import { scentOffered } from "@/lib/key/path";
import { daysLeftForVip, dollars, showVipCelebration, trialShopUrl } from "@/lib/key/filter";
import { memberHeldSalesCount } from "@/lib/key/sales-service";
import { heldSalesLine } from "@/lib/key/leak";
import { adRightsWaitingOnMember } from "@/lib/key/ad-rights-service";
import { Countdown } from "@/components/key/countdown";
import { ENDCAP_DOORS } from "@/lib/key/endcap-doors";
import { inStoreBonusLabel, inStoreOffer, inStoreUsedLine } from "@/lib/key/instore";
import { memberInStore } from "@/lib/key/instore-service";

export const dynamic = "force-dynamic";

/**
 * Home. One idea per card: an icon, one number, a few words; the rest opens in place.
 * Creator-facing rule: own counts, dollars and rank; the one percentage is the pot's rate, inside the pot card.
 */
export default async function KeyHome() {
  const { member } = await requireKeyMember();
  const now = new Date();
  /** Offers to buy one of their videos as an ad that still need an answer or a file. */
  const adOffers = await adRightsWaitingOnMember(member.id);
  /** All their paid in-store videos (5, approved + waiting) are used: the endcap card would ask for a video we can't pay for. */
  const inStore = inStoreOffer(now).coversAds ? await memberInStore(member.id, now).catch(() => null) : null;
  const inStoreDone = inStore ? !inStore.canSend : false;
  const q = quarterOf(now);
  const isTrial = member.vip === false && Boolean(member.trialCode);
  const [split, lifetime, earnings, board, pot, lounge, latest, posts, main, trialEnds, held] = await Promise.all([
    memberBottleSplit(member.id, q.start, q.end),
    memberBottles(member.id),
    memberEarnings(member.id, now),
    leaderboard("quarter", 3, now),
    memberPot(member.id, now),
    loungeUnread(member),
    loungeLatest(),
    listMemberPosts(member.id),
    mainLink(member),
    isTrial ? trialCodeEndsAt(member).catch(() => null) : Promise.resolve(null),
    memberHeldSalesCount(member.id).catch(() => 0),
  ]);
  /** Their sales held for review: a count only, never an amount ("1 sale being reviewed"). Null when none. */
  const heldLine = heldSalesLine(held);
  /** Days left in a trial member's 30 days (a fresh 30 after an un-pause; 0 once over, or not a trial member). */
  const trialDaysLeft = !member.vip && member.trialStartedAt ? daysLeftForVip(member, now) : 0;
  /** "You made it": for celebrateDays after joining the VIP List, with "Pick your free scent" until a scent is picked. */
  const celebrating = showVipCelebration(member, now);
  const ship = celebrating ? await getShipRequests(member.id).catch(() => null) : null;
  const vipBanner = celebrating
    ? {
        title: member.vipSource === "first_sale" ? KEY_CONFIG.vip.madeIt : KEY_CONFIG.vip.addedByTeam,
        scentHref: ship && !(ship.scent && ship.scent.status !== "cancelled") && scentOffered(member) ? "/key/card?open=c-scent#c-scent" : null,
      }
    : null;
  /** A trial member's one-time code, while it is unused and not expired: "Your $39 code · CODE · Buy now". */
  const trialOffer = isTrial ? trialCodeCard(member, trialEnds, now) : null;
  const me = standing(board, member.id);
  const link = member.vanity ? fullLink(member.vanity) : null;
  /** The Ulta receipt link (laurelbathhouse.com/r/word), its QR and a line to post: the "Ulta receipt" action. */
  const receipt = member.vanity ? { link: receiptLink(member.vanity), shown: receiptDisplayLink(member.vanity), postLine: receiptPostLine(member.vanity), qr: await qrSvg(receiptLink(member.vanity), { light: "#ffffff" }) } : null;
  /** No sale yet, ever: lead with Start here. It goes away with the first Bottle Sold. */
  const starting = lifetime <= 0;
  const addedPost = posts.some((p) => p.status !== "draft");
  const count = (v: number) => v.toLocaleString("en-US");
  /** Sales being checked or ready to pay (less refunds still owed), plus approved quarterly and invite bonuses not paid yet. */
  const onTheWay = earnings.onTheWayCents;
  /** The invite bonus: the banner, the badge and the copy show only while the offer is on. */
  // A trial member has no Keys until their first sale (the VIP List), so the invite offer waits until then.
  const offerLive = inviteOfferLive(now) && member.vip && member.status !== "paused";
  const inviteBonus = offerLive ? { label: inviteBonusLabel(), line: inviteBonusLine() } : null;

  const bottleRows: HomeRow[] = [
    { icon: "link", label: "Link or code", value: count(split.linkBottles) },
    { icon: "receipt", label: "Ulta receipts", value: count(split.receiptBottles) },
    { icon: "bottle", label: "All time", value: count(lifetime) },
  ];
  const earnedRows: HomeRow[] = [
    { icon: "hourglass", label: `Being checked · ${KEY_CONFIG.pendingHoldDays} days`, value: formatMoney(earnings.pendingCents) },
    { icon: "clock", label: "Ready to pay", value: formatMoney(earnings.payableCents) },
    { icon: "banknote", label: "Paid", value: formatMoney(earnings.paidCents) },
    // A refund on a sale that was already paid: Earned drops below Paid, so say where the difference goes.
    ...(earnings.owedCents > 0 ? [{ icon: "clock" as const, label: "Refunds · out of your next payout", value: `−${formatMoney(earnings.owedCents)}` }] : []),
    ...(earnings.bonusCents > 0 ? [{ icon: "pot" as const, label: "Quarterly Bonus", value: formatMoney(earnings.bonusCents) }] : []),
    ...(earnings.inviteCashCents > 0 ? [{ icon: "gift" as const, label: "Invite bonus", value: formatMoney(earnings.inviteCashCents) }] : []),
    ...(earnings.inviteCreditCents > 0 ? [{ icon: "gift" as const, label: "Invite bonus · store credit", value: formatMoney(earnings.inviteCreditCents) }] : []),
  ];

  return (
    <KeyShell active="/key" loungeNew={lounge.count}>
      <KeyIconDefs />
      <section className="k-top flex flex-col" style={{ padding: "18px 24px 22px", gap: 16 }}>
        <header className="flex items-center justify-between" style={{ gap: 12, minHeight: 36 }}>
          <h1 className="k-ser" style={{ minWidth: 0, fontSize: 30, lineHeight: "34px", color: "#f2e8d5", overflowWrap: "anywhere" }}>
            {firstName(member)}
          </h1>
          <span className="flex items-center" style={{ flexShrink: 0, gap: 7 }}>
            <IconKey label="Member number" size={18} />
            <Cap gold>No. {memberNoLabel(member.memberNo)}</Cap>
          </span>
        </header>
        {/* The filter (Dec 8 2026): paused, still in the trial, or just made the VIP List. */}
        {/* The trial line only while their 30 days run ("0 days left" forever after reads wrong). */}
        {member.status === "paused" ? (
          <PausedNote reason={member.pauseReason} />
        ) : trialDaysLeft > 0 ? (
          <TrialLine daysLeft={trialDaysLeft} />
        ) : vipBanner ? (
          <VipBanner title={vipBanner.title} scentHref={vipBanner.scentHref} button={KEY_CONFIG.vip.pickScentButton} />
        ) : null}
        {/* The endcap week (until KEY_CONFIG.inStoreVideo.week.endsAt): the finder, up top while it runs. */}
        {inStoreOffer(now).coversAds && !inStoreDone && (
          <Link id="h-endcaps" href="/key/endcaps" className="k-plain flex items-center" style={{ gap: 12, minHeight: 64, padding: "10px 14px", borderRadius: 18, background: "#0b0a09", border: "1px solid rgba(230,199,128,.45)", color: "#f2e8d5" }}>
            <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
              <span style={{ fontSize: 15, fontWeight: 600 }}>Endcaps in {ENDCAP_DOORS.length} Ulta stores</span>
              <span style={{ fontSize: 13, color: "#c9bea9" }}>
                {inStoreBonusLabel()} a video{inStore && inStore.used > 0 ? ` · ${inStoreUsedLine(inStore.used)}` : ""} · <Countdown endsAt={KEY_CONFIG.inStoreVideo.week.endsAt} serverNow={now.getTime()} compact dark />
              </span>
            </span>
            <span className="k-goldt" style={{ flexShrink: 0, fontSize: 14, fontWeight: 600 }}>
              Find one →
            </span>
          </Link>
        )}
        {adOffers > 0 && (
          <Link href="/key/posts" className="k-pill k-gold k-pill-gold">
            We want to run your video as an ad
          </Link>
        )}
        {trialOffer && (
          <TrialCodeCard
            title={KEY_CONFIG.onboardingCopy.trialCodeTitle.replace("{amount}", dollars(KEY_CONFIG.trial.amountOffCents))}
            code={trialOffer.code}
            href={trialShopUrl(trialOffer.code)}
            button={KEY_CONFIG.onboardingCopy.trialCodeButton}
          />
        )}
        {starting && <StartHere link={link} code={main?.code ?? null} storageKey={`lbh-key-start-${member.memberNo}`} added={addedPost} />}
        <HomeTiles
          metric={KEY_CONFIG.terms.metric}
          periods={!starting}
          bottles={count(split.bottles)}
          earned={formatMoney(earnings.totalCents)}
          onTheWay={onTheWay > 0 ? formatMoney(onTheWay) : null}
          bottleRows={bottleRows}
          earnedRows={earnedRows}
        />
        {heldLine && (
          <p id="h-held" style={{ margin: "-6px 0 0", fontSize: 12, lineHeight: "16px", color: "#b3a998" }}>
            {heldLine}
          </p>
        )}
        {!starting && <QuickActions link={link} keys={member.keysAvailable} inviteBonus={inviteBonus} receipt={receipt} invitePaused={member.status === "paused"} />}
      </section>
      {/* A brand-new member sells first: no big invite banner up here (their one invite prompt sits under the brief). */}
      {offerLive && !starting && <InviteBanner copy={inviteBonusCopy()} />}
      <PathStrip member={member} />

      <main className="flex flex-1 flex-col" style={{ padding: "14px 24px 18px", gap: 14 }}>
        {/* The first brief, right under Your path: evergreen, for every member (trial and paused too). */}
        <BriefRow title={FIRST_BRIEF.title} />
        {/* The one invite prompt for a brand-new member, below the path and the brief (the round Invite action takes over after their first sale). */}
        {starting && member.vip && member.status !== "paused" && <InviteRow keys={member.keysAvailable} bonus={inviteBonus} />}
        <BonusCard potCents={pot.potCents} lastPotPaysOn={pot.lastQuarter?.paysOn ?? null} rank={me.rank} inTop={me.inTop} toTop={me.toTop} taken={board.ranked.length} daysLeft={daysLeftInQuarter(now)} paysOn={q.paysOn} top3={board.rows} memberId={member.id} />
        <LoungeRow count={lounge.count} alert={lounge.alert} faces={lounge.faces} latest={latest} />
        {/* Not live yet: last, quiet, and stamped. */}
        <BigWinRow />
      </main>
    </KeyShell>
  );
}
