import { requireTeamMember } from "@/lib/auth";
import { CopyButton } from "@/components/key/key-client";
import { KEY_CONFIG } from "@/lib/key/config";
import { emailOutcome, linkOutcome } from "@/lib/key/approval";
import { keyEmailLive, keyEmailOffReason } from "@/lib/key/adapters";
import { appOrigin } from "@/lib/key/session";
import { getWaitlistInvite, listWaitlist } from "@/lib/key/service";
import { invitersForWaitlist } from "@/lib/key/invite-request-service";
import { AddCreatorLink, PrebuiltTags } from "../prebuilt-tags";
import { prebuildMaps } from "@/lib/key/prebuilt-store";
import { spamAction, waitlistAction } from "../actions";
import { isPendingSignup } from "../pending-signups";
import { isAwaitingDecision } from "@/lib/key/waitlist-queue";
import { audienceBadge, audienceDetailLines, normalizeHandle } from "@/lib/key/audience";
import { audienceChecksFor, type AudienceCheck } from "@/lib/key/audience-service";
import { keyDayTime } from "@/lib/key/time";
import { listSuspectedSpam, type SpamRow } from "@/lib/key/spam-service";
import { spamReasonLabel } from "@/lib/key/spam";
import { Card, Empty, KeyAdminShell, day } from "../admin-shell";
import { isRenderableImage, UPLOAD_FAILED } from "@/lib/key/adapters";
import { proofBadge } from "@/lib/key/filter";
import { ImageViewer } from "../image-viewer";

/** A proof screenshot: the picture when it is a real stored image, else a plain box that says what it is. */
function Shot({ url, label }: { url: string | null; label: string }) {
  if (!url) return null;
  return isRenderableImage(url) ? (
    <ImageViewer url={url} label={label}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="a-shot" src={url} alt={label} width={72} height={96} />
    </ImageViewer>
  ) : (
    <span className="a-shot-empty">{url === UPLOAD_FAILED ? `${label}: didn't upload, ask them for it` : `${label} (test file)`}</span>
  );
}

/** What they showed: the "proof: n/3" badge, then the link, the answer and the two screenshots. */
function Proofs({ w }: { w: { fragrancePostUrl?: string | null; proofCount: number | null; proofSaleUrl: string | null; proofSaleShot: string | null; proofLastSale: string | null; proofStatsShot: string | null; why?: string | null } }) {
  const badge = proofBadge(w.proofCount);
  if (!badge) return <span className="a-dim" style={{ fontSize: 12 }}>Applied before proofs</span>;
  return (
    <div className="flex flex-col" style={{ gap: 6, maxWidth: 360 }}>
      <span className={w.proofCount === 3 ? "a-vip" : w.proofCount ? "a-tag a-tag-gold" : "a-tag"} style={{ alignSelf: "flex-start" }}>{badge}</span>
      {w.why?.startsWith("Meta ad") && <span className="a-dim" style={{ fontSize: 12 }}>From: {w.why}</span>}
      {w.fragrancePostUrl && (
        <a href={w.fragrancePostUrl} target="_blank" rel="noreferrer" style={{ fontSize: 13, overflowWrap: "anywhere" }}>
          Fragrance post: {w.fragrancePostUrl.replace(/^https?:\/\/(www\.)?/, "").slice(0, 48)}
        </a>
      )}
      {w.proofSaleUrl && (
        <a href={w.proofSaleUrl} target="_blank" rel="noreferrer" style={{ fontSize: 13, overflowWrap: "anywhere" }}>
          Sale post: {w.proofSaleUrl.replace(/^https?:\/\/(www\.)?/, "").slice(0, 48)}
        </a>
      )}
      {w.proofLastSale && <span style={{ fontSize: 13, lineHeight: "18px" }}>&ldquo;{w.proofLastSale}&rdquo;</span>}
      {(w.proofSaleShot || w.proofStatsShot) && (
        <div className="flex" style={{ gap: 8 }}>
          <Shot url={w.proofSaleShot} label="Sales screenshot" />
          <Shot url={w.proofStatsShot} label="30-day stats" />
        </div>
      )}
    </div>
  );
}

/** Audience check (the daily comment-pod screening): a small badge with the reason; tap it for the details. */
function Audience({ check }: { check: AudienceCheck | undefined }) {
  if (!check) return <span className="a-dim" style={{ fontSize: 12 }}>Audience: not checked yet</span>;
  const badge = audienceBadge(check.rating);
  return (
    <details style={{ fontSize: 12, maxWidth: 360 }}>
      <summary className="flex flex-wrap items-center" style={{ gap: 8, cursor: "pointer" }}>
        <span className="a-tag">{badge.icon} {badge.label}</span>
        <span className="a-mute">{check.reason}</span>
      </summary>
      <div className="a-dim flex flex-col" style={{ gap: 2, paddingTop: 6, lineHeight: "18px", overflowWrap: "anywhere" }}>
        {audienceDetailLines(check.details).map((line, i) => <span key={i}>{line}</span>)}
        <span>Checked {keyDayTime(check.checkedAt)} PT{check.source ? ` · ${check.source}` : ""}</span>
      </div>
    </details>
  );
}

export const dynamic = "force-dynamic";

/** Waitlist → Approve: makes a one-time house link (spends no member Key) and emails it to them. */
export default async function WaitlistPage({ searchParams }: { searchParams: Promise<{ invite?: string; msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const [allRows, origin, shown, pre, spam] = await Promise.all([listWaitlist(), appOrigin(), sp.invite ? getWaitlistInvite(sp.invite) : null, prebuildMaps(), listSuspectedSpam().catch(() => ({ rows: [] as SpamRow[], archived: 0 }))]);
  // Dec 11 2026: the Waitlist shows only people waiting for your decision. Approved / trial / joined live in Members & Keys.
  const rows = allRows.filter(isAwaitingDecision);
  const joinedCount = allRows.filter((r) => r.joined).length;
  const pendingCount = allRows.filter(isPendingSignup).length;
  // Asked with a member's Key (Dec 9 2026): who sent it. Approve / Not now work as for anyone.
  const [inviters, audience] = await Promise.all([
    invitersForWaitlist(rows.map((r) => r.id)).catch(() => new Map<string, { inviterId: string; handle: string }>()),
    audienceChecksFor(rows.map((r) => r.tiktokHandle)).catch(() => new Map<string, AudienceCheck>()), // before migration 0023: no badges, page still works
  ]);
  const link = shown ? `${origin}/key/i/${shown.invite.token}` : null;
  const mail = shown ? emailOutcome(shown.invite, shown.email) : null;
  const code = shown ? linkOutcome(shown.invite) : null; // only set when they will be asked for a code (or to sign in)
  const used = shown ? shown.invite.status === "used" || Boolean(shown.invite.usedAt) : false;
  const emailOff = keyEmailLive() ? null : keyEmailOffReason();
  return (
    <KeyAdminShell active="/key-admin/waitlist" eyebrow="Review" msg={sp.msg} title={<>Join <span className="k-it">requests.</span></>}>
      {emailOff && (
        <div role="note" className="a-card a-dim" style={{ padding: "12px 18px", fontSize: 13, borderRadius: 14 }}>
          Approval emails are off: {emailOff} Approve still makes the link — copy it and send it yourself.
        </div>
      )}
      {link && mail && shown && (
        <Card title="Their Key" sub={used ? "Already used · they're in" : `Works once · expires in ${KEY_CONFIG.invites.expiryDays} days`}>
          <div role="status" className="flex flex-col" style={{ gap: 4 }}>
            <span className={mail.tone === "ok" ? "a-gold" : "a-warn"} style={{ fontSize: 17, fontWeight: 600, overflowWrap: "anywhere" }}>
              {mail.tone === "ok" ? "✓ " : ""}
              {mail.headline}
            </span>
            {mail.detail && <span className="a-mute" style={{ fontSize: 13 }}>{mail.detail}</span>}
            {code && <span className="a-mute" style={{ fontSize: 13 }}>{code}</span>}
          </div>
          <div className="k-mono" style={{ fontSize: 14, overflowWrap: "anywhere" }}>{link}</div>
          <CopyButton text={link} label="Copy the link" className={mail.tone === "ok" ? "a-btn a-btn-lg" : "a-btn a-btn-gold a-btn-lg"} style={{ alignSelf: "flex-start" }} />
          <span className="a-dim" style={{ fontSize: 12 }}>
            {mail.tone === "ok" ? "The same link is in their email. Copy it only if you also want to text or DM it to them." : `Send it to ${shown.email} yourself (email or DM). Or fix the problem and tap Resend for a fresh link.`}
          </span>
        </Card>
      )}
      {(joinedCount > 0 || pendingCount > 0) && (
        <div className="a-dim" style={{ fontSize: 13 }}>
          {[pendingCount ? `${pendingCount} approved, not signed up yet` : "", joinedCount ? `${joinedCount} joined` : ""].filter(Boolean).join(" · ")}: in <a href="/key-admin/members">Members &amp; Keys</a>.
        </div>
      )}
      {!rows.length ? (
        <Empty>Nobody waiting for a decision.</Empty>
      ) : (
        <ul className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 14 }} aria-label="Waiting for your decision">
          {rows.map((w) => {
            const inviter = inviters.get(w.id);
            const handle = normalizeHandle(w.tiktokHandle);
            return (
              <li key={w.id} className="b-item">
                <div className="flex flex-col" style={{ gap: 6 }}>
                  <div className="flex flex-wrap items-baseline" style={{ gap: "2px 14px" }}>
                    {w.tiktokHandle && <a className="b-who" href={`https://www.tiktok.com/@${w.tiktokHandle}`} target="_blank" rel="noreferrer">@{w.tiktokHandle}</a>}
                    {w.igHandle && <a className={w.tiktokHandle ? undefined : "b-who"} href={`https://www.instagram.com/${w.igHandle}/`} target="_blank" rel="noreferrer">{w.tiktokHandle ? `Instagram @${w.igHandle}` : `@${w.igHandle}`}</a>}
                    {!w.tiktokHandle && !w.igHandle && <span className="b-who">No handle</span>}
                  </div>
                  <span className="a-mute" style={{ fontSize: 14 }}>
                    {w.tiktokHandle ? "TikTok" : w.igHandle ? "Instagram" : ""}
                    {w.tiktokHandle || w.igHandle ? " · " : ""}asked {day(w.createdAt)}
                  </span>
                  {inviter && (
                    <span className="a-tag a-tag-gold" style={{ alignSelf: "flex-start" }}>
                      Invited by {inviter.handle}
                    </span>
                  )}
                  <PrebuiltTags pre={pre.byWaitlist.get(w.id)} href={w.inviteId ? `/key-admin/add-creator?invite=${w.inviteId}` : undefined} />
                </div>
                <div className="b-shot-lg">{inviter && w.proofCount == null ? <span className="a-dim" style={{ fontSize: 13 }}>Asked with a member&apos;s Key · no proofs asked</span> : <Proofs w={w} />}</div>
                {handle && <Audience check={audience.get(handle)} />}
                {w.status === "trial" ? (
                  <div className="flex flex-col" style={{ gap: 6, fontSize: 13 }}>
                    <span className="a-tag" style={{ alignSelf: "flex-start" }}>{w.notNowTrial ? "Trial · from Not now" : "Trial · skipped all proof"}</span>
                    <span className="a-mute k-mono">{w.trialCode ?? "no trial code"}</span>
                    {w.trialCodeNote && <span className="a-warn">{w.trialCodeNote}</span>}
                    <span className="a-dim">{w.joined ? "Joined · in Members & Keys" : "Not signed up yet"}</span>
                    <form action={spamAction}>
                      <input type="hidden" name="rowId" value={w.id} />
                      <button type="submit" name="op" value="mark" className="a-btn" style={{ marginTop: 4 }} title="Switches their trial code off in Shopify, retires their unused trial link, and moves them to Suspected spam">
                        Mark spam
                      </button>
                    </form>
                  </div>
                ) : (
                  <form action={waitlistAction} className="b-actions">
                    <input type="hidden" name="rowId" value={w.id} />
                    <input type="hidden" name="current" value={w.inviteId ?? ""} />
                    {!w.joined && (
                      <button type="submit" name="op" value="invite" className="b-btn b-btn-yes" aria-label={`${w.status === "invited" ? "Resend" : "Approve"}: ${w.tiktokHandle ?? w.igHandle ?? w.email}`}>
                        {w.status === "invited" ? "Resend" : "Approve"}
                      </button>
                    )}
                    {w.status === "new" && (
                      <button type="submit" name="op" value="decline" className="b-btn" title="Sends them the trial: the one-use $39 code and their link">
                        Not now → trial
                      </button>
                    )}
                  </form>
                )}
                {w.status === "invited" && (
                  <div className="a-dim" style={{ fontSize: 13 }}>
                    {w.joined ? "Joined" : w.emailStatus === "sent" ? "Key emailed" : "Key not emailed"}
                    {!w.joined && w.inviteExpiresAt && w.inviteExpiresAt.getTime() <= Date.now() ? " · link expired" : ""}
                  </div>
                )}
                <details className="b-more">
                  <summary>Details</summary>
                  <div className="b-more-body">
                    <span>{w.email}</span>
                    {w.status === "new" && <span className="a-mute">Approve emails them their Key. “Not now” sends the trial instead: a one-use code and their link.</span>}
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
      <SuspectedSpam rows={spam.rows} archived={spam.archived} />
      <AddCreatorLink />
    </KeyAdminShell>
  );
}

/**
 * Held by the bot checks (spam.ts), collapsed, count in the header. Each row says why. Nothing was sent to
 * them and no code was made. "Not spam → trial" runs the normal trial (code + email); "→ waitlist" puts them
 * in line; "Archive" hides them for good (never deleted).
 */
function SuspectedSpam({ rows, archived }: { rows: SpamRow[]; archived: number }) {
  return (
    <details className="a-card" style={{ padding: "12px 18px", borderRadius: 14 }}>
      <summary className="flex flex-wrap items-baseline" style={{ gap: 10 }}>
        <span className="k-ser k-goldt" style={{ fontSize: 22 }}>Suspected spam</span>
        <span className={rows.length ? "a-tag a-tag-gold" : "a-tag"}>{rows.length}</span>
        <span className="a-dim" style={{ fontSize: 12 }}>
          Held by the bot checks: no code, no email, no alert.{archived ? ` ${archived} archived.` : ""} Tap to open.
        </span>
      </summary>
      {!rows.length ? (
        <Empty>Nothing held.</Empty>
      ) : (
        <div style={{ overflowX: "auto", paddingTop: 10 }}>
          <table className="b-stack" style={{ minWidth: 1000 }}>
            <thead><tr><th>Handle</th><th>Email</th><th>Why held</th><th>Asked</th><th className="a-num">Action</th></tr></thead>
            <tbody>
              {rows.map((w) => (
                <tr key={w.id}>
                  <td style={{ fontSize: 13 }}>
                    {w.tiktokHandle && <a href={`https://www.tiktok.com/@${w.tiktokHandle}`} target="_blank" rel="noreferrer">TikTok @{w.tiktokHandle}</a>}
                    {w.igHandle && <a href={`https://www.instagram.com/${w.igHandle}/`} target="_blank" rel="noreferrer">Instagram @{w.igHandle}</a>}
                    {!w.tiktokHandle && !w.igHandle && "—"}
                    <div className="a-dim" style={{ fontSize: 12 }}>{proofBadge(w.proofCount) ?? ""}</div>
                  </td>
                  <td className="a-mute" style={{ fontSize: 13, overflowWrap: "anywhere" }}>{w.email}</td>
                  <td style={{ fontSize: 12, maxWidth: 280 }} data-label="Why held">
                    {w.reasons.length ? w.reasons.map((r) => <div key={r}>{spamReasonLabel(r)}</div>) : <span className="a-dim">—</span>}
                    {w.trialAt && <div className="a-warn">{w.trialCodeNote ?? "Was a trial; code switched off."}</div>}
                  </td>
                  <td className="a-mute" style={{ fontSize: 13 }}>{day(w.createdAt)}</td>
                  <td className="a-num">
                    <form action={spamAction} className="flex flex-wrap justify-end" style={{ gap: 6 }}>
                      <input type="hidden" name="rowId" value={w.id} />
                      {!w.trialAt && (
                        <button type="submit" name="op" value="trial" className="a-btn a-btn-gold" title="Makes their one-use trial code and sends the trial email">
                          Not spam → trial
                        </button>
                      )}
                      <button type="submit" name="op" value="waitlist" className="a-btn" title="Back in the normal line. Nothing is sent">
                        Not spam → waitlist
                      </button>
                      <button type="submit" name="op" value="archive" className="a-btn" title="Hidden for good (never deleted)">
                        Archive
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
