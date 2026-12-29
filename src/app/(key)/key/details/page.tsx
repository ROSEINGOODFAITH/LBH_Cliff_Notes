import type { ReactNode } from "react";
import { BackLink, BigWinStamp, Cap, InfoDot, KeyShell } from "@/components/key/key-ui";
import { KEY_CONFIG } from "@/lib/key/config";
import { bigWinWhatIf, compactDollars, pctLabel } from "@/lib/key/bigwin";
import { potRateLabel } from "@/lib/key/bonus";
import { pathCopy, scentOffered } from "@/lib/key/path";
import { getKeyUser, getMemberForUser } from "@/lib/key/session";
import { getShipRequests, mainLink } from "@/lib/key/service";
import { memberRates, rateLabel } from "@/lib/key/rates";
import { shopperOfferLabel } from "@/lib/key/prebuilt";
import { loungeUnread } from "@/lib/key/lounge-service";
import { inStoreBonusLabel } from "@/lib/key/instore";
import { inviteBonusCopy, inviteOfferLive } from "@/lib/key/invite-bonus";
import { FindYourStore } from "@/components/key/gift-key-points";

export const dynamic = "force-dynamic";

function Row({ title, children, first, id }: { title: string; children: ReactNode; first?: boolean; id?: string }) {
  return (
    <div id={id} className="flex flex-col" style={{ gap: 4, padding: "14px 0", borderTop: first ? undefined : "1px solid #cfc6b8" }}>
      <dt className="k-cap k-cap-b" style={{ color: "#8a6420" }}>
        {title}
      </dt>
      <dd className="flex flex-col" style={{ margin: 0, gap: 6, fontSize: 14, lineHeight: "20px" }}>
        {children}
      </dd>
    </div>
  );
}

/**
 * "The details" — the ONE creator screen that shows percentages and the
 * formula, all read from src/lib/key/config.ts (placeholders), including the
 * rate Laurel Bath House adds to the pot.
 */
export default async function DetailsPage() {
  const user = await getKeyUser();
  const member = user ? await getMemberForUser(user) : null;
  const isMember = Boolean(member && member.status === "active");
  const lounge = isMember ? await loungeUnread(member!) : { count: 0 };
  // A member sees their own rates here (the standard ones unless the team set theirs). Everyone else sees the standard rates.
  const mine = memberRates(isMember ? member : null);
  const offer = shopperOfferLabel(isMember ? await mainLink(member!) : null);
  const c = KEY_CONFIG;
  const ex = c.bigWin.example;
  const w = bigWinWhatIf(ex.saleCents, ex.armyPct, ex.memberShare);
  /** The stops, word for word as on Home and in onboarding. The free scent is for new people: no scent line for a member it is not offered to (unless she already has one). */
  const path = pathCopy();
  const showScent = !member || scentOffered(member) || Boolean((await getShipRequests(member.id)).scent);
  const inviteLive = inviteOfferLive();
  const invite = inviteBonusCopy();
  return (
    <KeyShell nav={isMember} loungeNew={lounge.count}>
      <main className="flex flex-1 flex-col" style={{ padding: "20px 24px 26px", gap: 14 }}>
        <div className="flex items-center justify-between">
          <BackLink href={isMember ? "/key" : "/key/apply"} label="Back" />
          <Cap className="k-mute">The fine print, in plain words</Cap>
        </div>
        <h1 className="k-ser" style={{ fontSize: 42, lineHeight: "44px" }}>
          The <span className="k-it">details.</span>
        </h1>
        <h2 className="k-ser k-it" style={{ fontSize: 22, lineHeight: "26px", marginBottom: -4 }}>
          1 · The Creator Army
        </h2>
        <dl style={{ margin: 0, background: "#ece6dc", borderRadius: 20, padding: "4px 16px" }}>
          <Row title="Your affiliate link" first>
            <span>
              You earn <b>{rateLabel(mine.link)}</b> of every sale through your link or code.
            </span>
            <span>
              Your audience gets <b>{offer}</b> with your link.
            </span>
          </Row>
          <Row title="Your path">
            {showScent && (
              <span>
                <b>{path.scent.title}</b> {path.scent.sub}
              </span>
            )}
            <span>
              <b>{path.box.title}</b> {path.box.sub}
            </span>
            <span>
              <b>{path.video.title}</b> {path.videoRule}
            </span>
          </Row>
          <Row title={`The pot · ${c.terms.quarterlyBonus}`}>
            <span>
              <b>Laurel Bath House adds {potRateLabel()}</b> of every sale to the pot.
            </span>
            <span>
              That is <b>on top of</b> the {rateLabel(mine.link)} you earn. Nothing comes out of your commission.
            </span>
            <span>
              The <b>top {c.quarterlyBonus.topN} sellers</b> split it each quarter, by {c.terms.metric}.
            </span>
            <span>Sell at least {c.quarterlyBonus.minBottlesToShare === 1 ? "one bottle" : `${c.quarterlyBonus.minBottlesToShare} bottles`} to be in.</span>
            <span>A quarter ends at midnight Pacific. Paid {c.quarterlyBonus.payDaysAfterQuarterEnd} days after it ends.</span>
          </Row>
          <Row title="Payout">
            <span>
              PayPal, Venmo, or store credit. Take store credit and it is worth <b>{pctLabel(c.payouts.storeCreditBonus)} more</b>.
            </span>
          </Row>
          <Row title="Ulta receipts">
            <span>
              A fan buys in an Ulta store and uploads the receipt on your page. It counts as a bottle for you, and you earn <b>{rateLabel(mine.ulta)}</b> of that receipt.
            </span>
          </Row>
          <Row title="In-store video">
            <span>
              Post a video filmed inside {c.inStoreVideo.selectStores} and we pay <b>{inStoreBonusLabel()} per video</b>, paid once it&apos;s filmed and approved. Up to {c.inStoreVideo.maxPerCreator} per creator, {c.inStoreVideo.minSeconds} seconds or longer.
            </span>
            <span>Paid within {c.inStoreVideo.payDaysAfterRequest} days of posting, once approved. Social use only. Nothing is required.</span>
            <FindYourStore />
          </Row>
          {inviteLive && (
            <Row title="Invite bonus" id="invite-bonus">
              <span>
                <b>{invite.headline}</b> {invite.sub}
              </span>
              <span>
                A new customer is someone who has never bought from Laurel Bath House before. It counts on a laurelbathhouse.com order through their link or code. Ulta receipts do not count: a receipt does not tell us who bought.
              </span>
              <span>
                It is their first sale to a new customer that counts. If their first sale goes to someone who has bought before, a later sale to a new customer still earns it.
              </span>
              <span>
                One per creator you invite. Paid in cash with your payout (or as store credit, if that is how you get paid) after we approve it. Sales are checked for {c.pendingHoldDays} days first, and a refunded sale does not count.
              </span>
            </Row>
          )}
          <Row title="Your code">
            <span>The code gives the discount. The link gives the credit. Share your link, not just the code.</span>
            <span>Each post gets its own code. It works for {c.codes.perPostExpiryDays} days.</span>
          </Row>
        </dl>
        <h2 className="k-ser k-it flex flex-wrap items-center" style={{ fontSize: 22, lineHeight: "26px", margin: "8px 0 -4px", gap: "6px 12px" }}>
          2 · The Big Win
          <BigWinStamp size="md" style={{ fontStyle: "normal" }} />
        </h2>
        <section aria-label="The Big Win" className="flex flex-col" style={{ background: "#0b0a09", color: "#f2e8d5", borderRadius: 20, padding: "16px 18px", gap: 12, border: "1.5px solid #c39a4c", boxShadow: "0 0 22px rgba(255,212,130,.3)", opacity: c.bigWin.stamp ? 0.72 : 1 }}>
          <div className="flex flex-col" style={{ gap: 6, fontSize: 14, lineHeight: "20px" }}>
            <span>Paid in cash only if Laurel Bath House is sold, in whole or in part.</span>
            <span>
              Unlocks once the army has sold <b style={{ color: "#e6c780" }}>{c.bigWin.unlockBottles.toLocaleString("en-US")}</b> bottles.
            </span>
            <span>The army&apos;s share grows as the army sells.</span>
            <span>Split by each member&apos;s share of army {c.terms.metric}.</span>
          </div>
          <div className="flex flex-col" style={{ borderTop: "1px solid #2e2924", paddingTop: 12, gap: 4 }}>
            <Cap gold className="k-cap-b">
              Example
            </Cap>
            <div style={{ fontSize: 14, lineHeight: "20px" }}>
              {compactDollars(ex.saleCents)} sale with the army&apos;s share at {pctLabel(ex.armyPct)} = {compactDollars(w.armyCents)}; a creator who sold {pctLabel(ex.memberShare)} of the army&apos;s bottles gets <b style={{ color: "#e6c780" }}>{compactDollars(w.memberCents)}</b>.
            </div>
          </div>
        </section>
        <p className="flex" style={{ gap: 6, fontSize: 12, lineHeight: "17px", color: "#4f4840" }}>
          <span style={{ flexShrink: 0, paddingTop: 2, lineHeight: 0 }}>
            <InfoDot />
          </span>
          <span>All figures are placeholders. Examples only. Not a promise. Not stock. Terms in the member agreement.</span>
        </p>
      </main>
    </KeyShell>
  );
}
