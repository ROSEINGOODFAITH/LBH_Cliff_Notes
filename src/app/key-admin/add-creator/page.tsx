import Link from "next/link";
import { requireTeamMember } from "@/lib/auth";
import { CopyButton } from "@/components/key/key-client";
import { KEY_CONFIG } from "@/lib/key/config";
import { emailOutcome, linkOutcome, SENT_BY_HAND } from "@/lib/key/approval";
import { keyEmailLive, keyEmailOffReason } from "@/lib/key/adapters";
import { CARRIED_CODE_HINT, SIMPLE_AFFILIATE_DONE_LABEL, SIMPLE_AFFILIATE_REMINDER, movedState, prebuiltTags } from "@/lib/key/prebuilt";
import { prebuildForInvite } from "@/lib/key/prebuilt-store";
import { rateLabel, ratesSummary } from "@/lib/key/rates";
import { appOrigin } from "@/lib/key/session";
import { simpleAffiliateDoneAction, withdrawPrebuiltAction } from "../prebuilt-actions";
import { Card, KeyAdminShell, day } from "../admin-shell";
import { AddCreatorForm } from "./form";

export const dynamic = "force-dynamic";

const tag = { display: "inline-flex", alignItems: "center", height: 22, padding: "0 8px", borderRadius: 9999, border: "1px solid #6b5526", color: "#e6c780", fontSize: 11, fontWeight: 600, whiteSpace: "nowrap" } as const;

/**
 * Add a creator: pre-build an account for someone who is already selling.
 * It makes the same pre-approved entry as Waitlist → Approve (same one-time
 * link, same email, same short sign-up) with their code, link word and rates
 * set ahead of time. With ?invite=… it shows that person's Key and what was set.
 */
export default async function AddCreatorPage({ searchParams }: { searchParams: Promise<{ invite?: string; msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const [origin, shown] = await Promise.all([appOrigin(), sp.invite ? prebuildForInvite(sp.invite) : null]);
  const emailOff = keyEmailLive() ? null : keyEmailOffReason();
  const link = shown ? `${origin}/key/i/${shown.invite.token}` : null;
  const mail = shown ? emailOutcome(shown.invite, shown.entry.email) : null;
  const code = shown ? linkOutcome(shown.invite) : null;
  const used = shown ? shown.invite.status === "used" || Boolean(shown.invite.usedAt) : false;
  const stopped = shown ? shown.invite.status === "revoked" : false;
  const byHand = shown?.invite.emailError === SENT_BY_HAND;
  const moved = movedState(shown?.pre);
  const here = shown ? `/key-admin/add-creator?invite=${shown.invite.id}` : "/key-admin/add-creator";
  const handles = shown ? [shown.entry.tiktokHandle && `TikTok @${shown.entry.tiktokHandle}`, shown.entry.igHandle && `Instagram @${shown.entry.igHandle}`].filter(Boolean).join(" · ") : "";
  return (
    <KeyAdminShell active="/key-admin/waitlist" eyebrow="Add a creator" msg={sp.msg} title={<>Add a <span className="k-it">creator.</span></>}>
      <p className="a-mute" style={{ fontSize: 14, maxWidth: 760, lineHeight: "21px" }}>
        For someone who is already selling. This builds their account ahead of time: they get the same Key as a waitlist approval, their code stays their code, and they skip the line. Everyone else still applies on the waitlist.{" "}
        <Link href="/key-admin/waitlist" className="a-gold">Back to the Waitlist</Link>
      </p>

      {shown && link && mail && (
        <Card title="Their Key" sub={used ? "Already used · they're in" : stopped ? "This link no longer works" : `Works once · expires in ${KEY_CONFIG.invites.expiryDays} days`}>
          <div className="flex flex-wrap items-center" style={{ gap: 8 }}>
            <span style={{ fontSize: 15, fontWeight: 600, overflowWrap: "anywhere" }}>{shown.entry.name ?? shown.entry.email}</span>
            {prebuiltTags(shown.pre).map((t) => (
              <span key={t} style={tag}>{t}</span>
            ))}
          </div>
          {!stopped && (
            <>
              <div role="status" className="flex flex-col" style={{ gap: 4 }}>
                <span className={mail.tone === "ok" ? "a-gold" : "a-warn"} style={{ fontSize: 17, fontWeight: 600, overflowWrap: "anywhere" }}>
                  {mail.tone === "ok" ? "✓ " : ""}
                  {mail.headline}
                </span>
                {mail.detail && <span className="a-mute" style={{ fontSize: 13 }}>{mail.detail}</span>}
                {code && <span className="a-mute" style={{ fontSize: 13 }}>{code}</span>}
                {byHand && <span className="a-mute" style={{ fontSize: 13 }}>Because it goes out by hand, they confirm their email with a code when they make their login.</span>}
              </div>
              {!used && (
                <>
                  <div className="k-mono" style={{ fontSize: 14, overflowWrap: "anywhere" }}>{link}</div>
                  <CopyButton text={link} label="Copy the link" className={mail.tone === "ok" ? "a-btn a-btn-lg" : "a-btn a-btn-gold a-btn-lg"} style={{ alignSelf: "flex-start" }} />
                  <span className="a-dim" style={{ fontSize: 12 }}>
                    {mail.tone === "ok" ? "The same link is in their email. Copy it only if you also want to text or DM it to them." : `Send it to ${shown.entry.email} yourself (email or DM). For a fresh link later, find them on the Waitlist and tap Resend.`}
                  </span>
                </>
              )}
            </>
          )}

          <dl className="grid a-line" style={{ margin: 0, paddingTop: 14, gap: "10px 24px", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", fontSize: 14 }}>
            <div className="flex flex-col" style={{ gap: 2 }}>
              <dt className="a-mute" style={{ fontSize: 12 }}>Email</dt>
              <dd style={{ margin: 0, overflowWrap: "anywhere" }}>{shown.entry.email}</dd>
            </div>
            <div className="flex flex-col" style={{ gap: 2 }}>
              <dt className="a-mute" style={{ fontSize: 12 }}>Handle</dt>
              <dd style={{ margin: 0, overflowWrap: "anywhere" }}>{handles || "They are asked for it at sign-up"}</dd>
            </div>
            <div className="flex flex-col" style={{ gap: 2 }}>
              <dt className="a-mute" style={{ fontSize: 12 }}>Their code</dt>
              <dd style={{ margin: 0 }}>
                {shown.pre.presetCode ? (
                  <>
                    <span className="k-mono a-gold">{shown.pre.presetCode}</span> · carried over, stays theirs
                    <span className="a-dim" style={{ display: "block", fontSize: 12 }}>The Key records it and credits its sales. It is never created, changed or switched off in Shopify from here.</span>
                  </>
                ) : (
                  "A new code, made when they sign up"
                )}
              </dd>
            </div>
            <div className="flex flex-col" style={{ gap: 2 }}>
              <dt className="a-mute" style={{ fontSize: 12 }}>Their link</dt>
              <dd className="k-mono" style={{ margin: 0, fontSize: 13, overflowWrap: "anywhere" }}>{shown.pre.presetWord ? `${KEY_CONFIG.storefrontHost}/${shown.pre.presetWord}` : "Picked when they sign up"}</dd>
            </div>
            <div className="flex flex-col" style={{ gap: 2 }}>
              <dt className="a-mute" style={{ fontSize: 12 }}>They earn</dt>
              <dd style={{ margin: 0 }}>{ratesSummary(shown.pre)}</dd>
            </div>
            <div className="flex flex-col" style={{ gap: 2 }}>
              <dt className="a-mute" style={{ fontSize: 12 }}>Their code gives customers</dt>
              <dd style={{ margin: 0, overflowWrap: "anywhere" }}>{shown.pre.discountNote ?? (shown.pre.presetCode ? "Not noted" : `${rateLabel(KEY_CONFIG.shopperDiscountRate)} off (a new code from The Key)`)}</dd>
            </div>
          </dl>
          {shown.pre.claimNote && <span className="a-warn" style={{ fontSize: 13 }}>{shown.pre.claimNote}</span>}

          {moved === "open" && (
            <div role="note" className="flex flex-wrap items-center justify-between" style={{ gap: 12, padding: "12px 14px", border: "1px solid #6b3a2e", borderRadius: 14 }}>
              <span className="a-warn" style={{ fontSize: 14, lineHeight: "20px", flex: "1 1 260px" }}>{SIMPLE_AFFILIATE_REMINDER}</span>
              <form action={simpleAffiliateDoneAction}>
                <input type="hidden" name="rowId" value={shown.pre.id} />
                <input type="hidden" name="back" value={here} />
                <button type="submit" className="a-btn a-btn-gold a-btn-lg">{SIMPLE_AFFILIATE_DONE_LABEL}</button>
              </form>
            </div>
          )}
          {moved === "done" && (
            <span className="a-mute" style={{ fontSize: 13 }}>
              ✓ {SIMPLE_AFFILIATE_DONE_LABEL} · confirmed by {shown.pre.movedConfirmedBy} on {day(shown.pre.movedConfirmedAt)}
            </span>
          )}

          <div className="flex flex-wrap items-center a-line" style={{ gap: 10, paddingTop: 14 }}>
            <Link href="/key-admin/add-creator" className="a-btn a-btn-lg">Add another creator</Link>
            <Link href="/key-admin/waitlist" className="a-btn a-btn-lg">See them on the Waitlist</Link>
            {!used && !stopped && !shown.pre.memberId && (
              <form action={withdrawPrebuiltAction} style={{ marginLeft: "auto" }}>
                <input type="hidden" name="rowId" value={shown.pre.id} />
                <button type="submit" className="a-btn a-btn-warn a-btn-lg" title="Their link stops working and their code and link word are freed. Nothing is deleted.">Made a mistake? Withdraw this Key</button>
              </form>
            )}
          </div>
        </Card>
      )}

      {!shown && (
        <>
          {emailOff && (
            <div role="note" className="a-card a-dim" style={{ padding: "12px 18px", fontSize: 13, borderRadius: 14 }}>
              Approval emails are off: {emailOff} Adding still makes the link — copy it and send it yourself.
            </div>
          )}
          <Card title="Who is it?" sub="Team only · nothing is sent until you tap Add">
            <AddCreatorForm codeHint={CARRIED_CODE_HINT} standard={{ link: rateLabel(KEY_CONFIG.commissionRate), ulta: rateLabel(KEY_CONFIG.ultaReceiptCommissionRate) }} cap={rateLabel(KEY_CONFIG.memberRates.maxRate)} storefront={KEY_CONFIG.storefrontHost} />
          </Card>
        </>
      )}
    </KeyAdminShell>
  );
}
