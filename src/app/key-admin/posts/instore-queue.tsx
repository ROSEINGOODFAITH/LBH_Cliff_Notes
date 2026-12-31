import { KEY_CONFIG } from "@/lib/key/config";
import { inStoreBonusLabel } from "@/lib/key/instore";
import { listInStoreVideos } from "@/lib/key/instore-service";
import { ultaDoor } from "@/lib/key/ulta-doors";
import { isEndcapStore } from "@/lib/key/endcap-doors";
import { KEY_VIDEO_PREFIX } from "@/lib/key/instore-upload";
import { approvedEmailStatus } from "@/lib/key/instore-approved-email-service";
import { Info, day, no4 } from "../admin-shell";
import { payoutState } from "@/lib/key/payout-choice";
import { SubmitOnce } from "@/components/key/key-client";
import { videoPaidByHandAction } from "../actions";
import { PayoutEditor } from "../payout-editor";
import { reviewInStoreVideoAction } from "./instore-actions";

const chip = { display: "inline-flex", alignItems: "center", height: 26, padding: "0 10px", borderRadius: 9999, border: "1px solid #e6c780", color: "#e6c780", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" } as const;

/** The marker every in-store video carries in the Back Room. */
export function InStoreChip({ cents }: { cents?: number }) {
  return <span style={chip}>In-store video · {inStoreBonusLabel(cents)}</span>;
}

/**
 * Posts → in-store videos. Each one waits here for David: Approve adds the
 * bonus to the creator's earnings (paid later with the payout batch he signs
 * off), Decline records why and adds nothing.
 */
export async function InStoreQueue() {
  const rows = await listInStoreVideos();
  const waiting = rows.filter((r) => r.v.status === "requested");
  const decided = rows.filter((r) => r.v.status !== "requested").slice(0, 20);
  const c = KEY_CONFIG.inStoreVideo;
  if (!rows.length) return null;
  // Did the "your video is approved" email go out? Never fatal: the row just shows nothing about it.
  const mail = await approvedEmailStatus(decided.filter((r) => r.v.status === "approved").map((r) => r.v.id)).catch(() => new Map());
  const more = decided.length;
  return (
    <section aria-label="In-store videos" className="flex flex-col" style={{ gap: 14 }}>
      <h2 className="b-h">
        <span>
          In-store videos
          {waiting.length ? <span className="a-gold"> · {waiting.length} waiting</span> : null}
        </span>
      </h2>
      {!waiting.length && <p className="a-mute" style={{ fontSize: 15, margin: 0 }}>No videos waiting. You&apos;re caught up.</p>}
      <ul className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 14 }}>
        {waiting.map(({ v, handle, memberNo, payout, postNumber, tiktokUrl, igUrl, videoNo, approvedCount }) => {
          const door = ultaDoor(v.storeNum);
          const postUrl = tiktokUrl ?? igUrl;
          return (
            <li key={v.id} className="b-item b-item-split">
              {v.videoPath ? (
                <video className="b-video" controls playsInline preload="metadata" src={`${KEY_VIDEO_PREFIX}${v.videoPath}`} aria-label={`In-store video from ${handle}`} />
              ) : postUrl ? (
                <a className="b-watch" href={postUrl} target="_blank" rel="noreferrer">
                  <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true">
                    <path d="M8 5.5v13l11-6.5z" />
                  </svg>
                  Watch on {tiktokUrl ? "TikTok" : "Instagram"}
                </a>
              ) : (
                <div className="b-watch a-warn" style={{ color: "#f0a58f" }}>No post link or video on file</div>
              )}
              <div className="b-item-side">
                <div className="flex flex-col" style={{ gap: 4 }}>
                  <div className="flex flex-wrap items-baseline justify-between" style={{ gap: "4px 12px" }}>
                    <span className="b-who">{handle}</span>
                    <span className="k-ser a-gold" style={{ fontSize: 30, lineHeight: 1 }}>{inStoreBonusLabel(v.bonusCents)}</span>
                  </div>
                  <span className="b-ctx">
                    Ulta #{v.storeNum} · {door ? `${door.city}, ${door.state}` : v.store}
                    {isEndcapStore(v.storeNum) ? " · endcap store" : ""}
                  </span>
                  <span className="a-mute" style={{ fontSize: 14 }}>
                    Video {videoNo ?? "?"} of {c.maxPerCreator} · sent {day(v.createdAt)}
                  </span>
                </div>
                <div className="b-actions">
                  <form action={reviewInStoreVideoAction}>
                    <input type="hidden" name="videoId" value={v.id} />
                    <button type="submit" name="decision" value="approve" className="b-btn b-btn-yes" aria-label={`Approve ${handle}: add ${inStoreBonusLabel(v.bonusCents)}`}>
                      Approve
                    </button>
                  </form>
                  <details>
                    <summary className="b-btn" aria-label={`Decline the video from ${handle}`}>Decline</summary>
                    <form action={reviewInStoreVideoAction} className="flex flex-col" style={{ gap: 10, paddingTop: 12 }}>
                      <input type="hidden" name="videoId" value={v.id} />
                      <label className="a-label" htmlFor={`why-${v.id}`}>
                        Why? The creator sees this
                        <input id={`why-${v.id}`} name="reason" className="a-input" style={{ fontSize: 16 }} placeholder="Too short, wrong store…" maxLength={c.maxDeclineReasonChars} required />
                      </label>
                      <button type="submit" name="decision" value="decline" className="b-btn">
                        Send decline
                      </button>
                    </form>
                  </details>
                </div>
                <PayoutEditor memberId={v.memberId} handle={handle} member={payout} back="/key-admin/posts" />
                <details className="b-more">
                  <summary>Details</summary>
                  <div className="b-more-body">
                    <span>
                      {no4(memberNo)}
                      {door ? ` · ${door.street} · ${door.zip}` : ""} · {postNumber ? `Post ${postNumber}` : "No post attached"} · {approvedCount} approved so far
                    </span>
                    <span>
                      {tiktokUrl && (
                        <a href={tiktokUrl} target="_blank" rel="noreferrer" style={{ marginRight: 14 }}>
                          TikTok →
                        </a>
                      )}
                      {igUrl && (
                        <a href={igUrl} target="_blank" rel="noreferrer" style={{ marginRight: 14 }}>
                          Instagram →
                        </a>
                      )}
                      {v.videoPath && (
                        <>
                          <a href={`${KEY_VIDEO_PREFIX}${v.videoPath}`} target="_blank" rel="noreferrer" style={{ marginRight: 14 }}>
                            Open video in a new tab →
                          </a>
                          <a href={`${KEY_VIDEO_PREFIX}${v.videoPath}?download=1`}>Download</a>
                        </>
                      )}
                    </span>
                    <span className="a-mute">
                      Check: filmed inside this store · {c.minSeconds} seconds or longer{v.adTermsAcceptedAt ? " · endcap or shelf in frame · smells a bottle · says it's at Ulta · tagged #ad · no staff or shoppers in frame" : ""}.
                    </span>
                    <span className="a-mute">
                      Approving adds {inStoreBonusLabel(v.bonusCents)} to their earnings
                      {v.payDaysAfterApproval != null ? `, ready to pay ${v.payDaysAfterApproval} day${v.payDaysAfterApproval === 1 ? "" : "s"} after you approve (endcap week: answer within ${c.week.approveWithinHours} hours)` : ""}. Nothing is paid until you sign off a payout batch.
                    </span>
                    {v.adTermsAcceptedAt ? (
                      <span className="a-mute">
                        Ad terms agreed {day(v.adTermsAcceptedAt)} · {v.adTermsVersion ?? "no version"} · ads for {KEY_CONFIG.adRights.months} months
                        {v.adLink ? <> · ad link: <span style={{ overflowWrap: "anywhere" }}>{v.adLink}</span></> : " · no link yet: use their word when it exists"}
                      </span>
                    ) : null}
                  </div>
                </details>
              </div>
            </li>
          );
        })}
      </ul>
      {more > 0 && (
        <details className="b-more" open={!waiting.length}>
          <summary>Already decided ({more})</summary>
          <ul className="flex flex-col" style={{ margin: 0, padding: "6px 0 0", listStyle: "none", gap: 10 }}>
            {decided.map(({ v, handle, memberNo, payout, postNumber, tiktokUrl, igUrl, money, payableOn }) => {
              const door = ultaDoor(v.storeNum);
              const emailed = mail.get(v.id);
              return (
                <li key={v.id} className="b-item b-item-done">
                  <div className="flex flex-wrap items-baseline justify-between" style={{ gap: "2px 12px" }}>
                    <b style={{ fontSize: 17 }}>{handle}</b>
                    {v.status === "approved" ? (
                      <span className="a-gold" style={{ fontSize: 15, fontWeight: 600 }}>Approved · {inStoreBonusLabel(v.bonusCents)}</span>
                    ) : (
                      <span className="a-mute" style={{ fontSize: 15, fontWeight: 600 }}>Declined</span>
                    )}
                  </div>
                  <span className="b-ctx" style={{ fontSize: 14 }}>
                    {v.status === "approved"
                      ? money === "paid"
                        ? "Paid."
                        : money === "ready"
                          ? "In the next payout you sign off."
                          : money === "pending"
                            ? `Joins the payout batch from ${day(payableOn)}.`
                            : "The bonus line is missing from their earnings."
                      : `Why: ${v.declineReason ?? "no reason recorded"}`}
                  </span>
                  {emailed && !emailed.sent ? (
                    <span className="a-warn" style={{ fontSize: 13 }}>
                      Approval email not sent: {emailed.reason ?? "unknown reason"} Tell them yourself.
                    </span>
                  ) : null}
                  {v.status === "approved" && money === "missing" && (
                    <form action={reviewInStoreVideoAction}>
                      <input type="hidden" name="videoId" value={v.id} />
                      <button type="submit" name="decision" value="approve" className="a-btn a-btn-gold">
                        Add the bonus line
                      </button>
                    </form>
                  )}
                  {v.status === "approved" && (money === "pending" || money === "ready") && !payoutState(payout).why && (
                    <form action={videoPaidByHandAction}>
                      <input type="hidden" name="rowId" value={v.id} />
                      <SubmitOnce className="a-btn">I already paid this</SubmitOnce>
                    </form>
                  )}
                  {v.status !== "declined" && <PayoutEditor memberId={v.memberId} handle={handle} member={payout} back="/key-admin/posts" />}
                  {v.status === "approved" && v.adTermsAcceptedAt && (tiktokUrl || igUrl) ? <span style={{ fontSize: 13, fontWeight: 600 }}>They posted it: send them a partnership ad request.</span> : null}
                  <details className="b-more">
                    <summary>Details</summary>
                    <div className="b-more-body">
                      <span>
                        {no4(memberNo)} · Ulta #{v.storeNum} · {door ? `${door.city}, ${door.state} · ${door.street} · ${door.zip}` : v.store}
                        {isEndcapStore(v.storeNum) ? " · endcap store" : ""}
                      </span>
                      <span className="a-mute">
                        {postNumber ? `Post ${postNumber}` : "No post attached"} · sent {day(v.createdAt)} · decided {day(v.reviewedAt)} by {v.reviewedBy ?? "team"}
                        {emailed?.sent ? ` · approval email sent ${day(emailed.at)}` : ""}
                      </span>
                      <span>
                        {tiktokUrl && (
                          <a href={tiktokUrl} target="_blank" rel="noreferrer" style={{ marginRight: 14 }}>
                            TikTok →
                          </a>
                        )}
                        {igUrl && (
                          <a href={igUrl} target="_blank" rel="noreferrer" style={{ marginRight: 14 }}>
                            Instagram →
                          </a>
                        )}
                        {v.videoPath && (
                          <>
                            <a href={`${KEY_VIDEO_PREFIX}${v.videoPath}`} target="_blank" rel="noreferrer" style={{ marginRight: 14 }}>
                              Play uploaded video →
                            </a>
                            <a href={`${KEY_VIDEO_PREFIX}${v.videoPath}?download=1`}>Download</a>
                          </>
                        )}
                      </span>
                      {v.adTermsAcceptedAt ? (
                        <span className="a-mute">
                          Ad terms agreed {day(v.adTermsAcceptedAt)} · {v.adTermsVersion ?? "no version"} · ads for {KEY_CONFIG.adRights.months} months
                          {v.adLink ? <> · ad link: <span style={{ overflowWrap: "anywhere" }}>{v.adLink}</span></> : " · no link yet: use their word when it exists"}
                        </span>
                      ) : null}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      <Info label="The rules for in-store videos">
        {inStoreBonusLabel()} each · up to {c.maxPerCreator} per creator · filmed inside {c.selectStores} · {c.minSeconds} seconds or longer · you approve each one. Approving adds the bonus to their earnings; it is paid with the next payout you sign off.
      </Info>
    </section>
  );
}
