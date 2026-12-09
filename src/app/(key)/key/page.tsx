import "./home.css";
import { Cap, KeyShell } from "@/components/key/key-ui";
import { IconKey, KeyIconDefs } from "@/components/key/key-icons";
import { PathStrip } from "@/components/key/path-strip";
import { BigWinRow, BonusCard, InviteRow, LoungeRow } from "@/components/key/home-cards";
import { HomeTiles, QuickActions, StartHere, type HomeRow } from "@/components/key/home-client";
import { KEY_CONFIG } from "@/lib/key/config";
import { daysLeftInQuarter, quarterOf } from "@/lib/key/bonus";
import { formatMoney } from "@/lib/key/money";
import { firstName, requireKeyMember } from "@/lib/key/session";
import { leaderboard, listMemberPosts, memberBottles, memberEarnings, memberNoLabel, standing } from "@/lib/key/service";
import { memberPot } from "@/lib/key/payout-service";
import { loungeUnread } from "@/lib/key/lounge-service";
import { loungeLatest, memberBottleSplit } from "@/lib/key/home-service";
import { fullLink, receiptDisplayLink, receiptLink, receiptPostLine } from "@/lib/key/vanity";
import { qrSvg } from "@/lib/key/qr";
import { inviteBonusLabel, inviteBonusLine, inviteOfferLive } from "@/lib/key/invite-bonus";

export const dynamic = "force-dynamic";

/**
 * Home. One idea per card: an icon, one number, a few words; the rest opens in place.
 * Creator-facing rule: own counts, dollars and rank; the one percentage is the pot's rate, inside the pot card.
 */
export default async function KeyHome() {
  const { member } = await requireKeyMember();
  const now = new Date();
  const q = quarterOf(now);
  const [split, lifetime, earnings, board, pot, lounge, latest, posts] = await Promise.all([
    memberBottleSplit(member.id, q.start, q.end),
    memberBottles(member.id),
    memberEarnings(member.id, now),
    leaderboard("quarter", 3, now),
    memberPot(member.id, now),
    loungeUnread(member),
    loungeLatest(),
    listMemberPosts(member.id),
  ]);
  const me = standing(board, member.id);
  const link = member.vanity ? fullLink(member.vanity) : null;
  /** The Ulta receipt link (laurelbathhouse.com/r/word), its QR and a line to post: the "Ulta receipt" action. */
  const receipt = member.vanity ? { link: receiptLink(member.vanity), shown: receiptDisplayLink(member.vanity), postLine: receiptPostLine(member.vanity), qr: await qrSvg(receiptLink(member.vanity), { light: "#ffffff" }) } : null;
  /** No sale yet, ever: lead with Start here. It goes away with the first Bottle Sold. */
  const starting = lifetime <= 0;
  const addedPost = posts.some((p) => p.status !== "draft");
  const count = (v: number) => v.toLocaleString("en-US");
  const onTheWay = earnings.pendingCents + earnings.payableCents;
  /** The limited-time invite bonus: shown only while the offer is on. */
  const inviteBonus = inviteOfferLive(now) ? { label: inviteBonusLabel(), line: inviteBonusLine() } : null;

  const bottleRows: HomeRow[] = [
    { icon: "link", label: "Link or code", value: count(split.linkBottles) },
    { icon: "receipt", label: "Ulta receipts", value: count(split.receiptBottles) },
    { icon: "bottle", label: "All time", value: count(lifetime) },
  ];
  const earnedRows: HomeRow[] = [
    { icon: "hourglass", label: `Being checked · ${KEY_CONFIG.pendingHoldDays} days`, value: formatMoney(earnings.pendingCents) },
    { icon: "clock", label: "Ready to pay", value: formatMoney(earnings.payableCents) },
    { icon: "banknote", label: "Paid", value: formatMoney(earnings.paidCents) },
    ...(earnings.bonusCents > 0 ? [{ icon: "pot" as const, label: "Quarterly Bonus", value: formatMoney(earnings.bonusCents) }] : []),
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
        {starting && <StartHere link={link} storageKey={`lbh-key-start-${member.memberNo}`} added={addedPost} />}
        <HomeTiles
          metric={KEY_CONFIG.terms.metric}
          periods={!starting}
          bottles={count(split.bottles)}
          earned={formatMoney(earnings.totalCents, { whole: true })}
          onTheWay={onTheWay > 0 ? formatMoney(onTheWay, { whole: true }) : null}
          bottleRows={bottleRows}
          earnedRows={earnedRows}
        />
        {!starting && <QuickActions link={link} keys={member.keysAvailable} inviteBonus={inviteBonus} receipt={receipt} />}
      </section>
      <PathStrip member={member} />

      <main className="flex flex-1 flex-col" style={{ padding: "18px 24px 18px", gap: 14 }}>
        <BonusCard potCents={pot.potCents} lastPotPaysOn={pot.lastQuarter?.paysOn ?? null} rank={me.rank} inTop={me.inTop} toTop={me.toTop} taken={board.ranked.length} daysLeft={daysLeftInQuarter(now)} paysOn={q.paysOn} top3={board.rows} memberId={member.id} />
        <LoungeRow count={lounge.count} alert={lounge.alert} faces={lounge.faces} latest={latest} />
        {starting && <InviteRow keys={member.keysAvailable} bonus={inviteBonus} />}
        {/* Not live yet: last, quiet, and stamped. */}
        <BigWinRow />
      </main>
    </KeyShell>
  );
}
