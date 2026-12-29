import { KEY_CONFIG } from "@/lib/key/config";
import { inStoreBonusLabel } from "@/lib/key/instore";
import { listInStoreVideos } from "@/lib/key/instore-service";
import { ultaDoor } from "@/lib/key/ulta-doors";
import { isEndcapStore } from "@/lib/key/endcap-doors";
import { KEY_VIDEO_PREFIX } from "@/lib/key/instore-upload";
import { approvedEmailStatus } from "@/lib/key/instore-approved-email-service";
import { H2, day, no4 } from "../admin-shell";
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
  return (
    <section aria-label="In-store videos" className="flex flex-col" style={{ gap: 14 }}>
      <H2 sub={`${inStoreBonusLabel()} each · up to ${c.maxPerCreator} per creator · filmed inside ${c.selectStores} · ${c.minSeconds} seconds or longer · you approve each one`}>
        In-store <span className="k-it">videos</span>
        {waiting.length ? <span className="a-warn" style={{ fontFamily: "Geist, sans-serif", fontSize: 14, marginLeft: 10 }}>{waiting.length} waiting</span> : null}
      </H2>
      <ul className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 12 }}>
        {[...waiting, ...decided].map(({ v, handle, memberNo, payout, postNumber, tiktokUrl, igUrl, money, payableOn, videoNo, approvedCount }) => {
          const door = ultaDoor(v.storeNum);
          const emailed = mail.get(v.id);
          return (
            <li key={v.id} className="a-card flex flex-wrap" style={{ gap: "14px 24px", padding: "18px 20px", overflowWrap: "anywhere" }}>
              <div className="flex flex-col" style={{ gap: 6, flex: "1 1 280px", minWidth: 0 }}>
                <div className="flex flex-wrap items-center" style={{ gap: 10 }}>
                  <InStoreChip cents={v.bonusCents} />
                  {isEndcapStore(v.storeNum) && <span style={{ ...chip, borderColor: "#9fc59a", color: "#9fc59a" }}>Endcap store</span>}
                  <b style={{ fontSize: 15 }}>
                    {no4(memberNo)} · {handle}
                  </b>
                </div>
                <span style={{ fontSize: 14 }}>
                  Store #{v.storeNum} · {door ? `${door.city}, ${door.state}` : v.store}
                </span>
                {door && (
                  <span className="a-mute" style={{ fontSize: 13 }}>
                    {door.street} · {door.zip}
                  </span>
                )}
                <span className="a-mute" style={{ fontSize: 13 }}>
                  {postNumber ? `Post ${postNumber}` : "Post removed"} · sent {day(v.createdAt)}
                </span>
                <span style={{ fontSize: 13 }}>
                  {tiktokUrl && (
                    <a href={tiktokUrl} target="_blank" rel="noreferrer" style={{ marginRight: 14 }}>
                      TikTok →
                    </a>
                  )}
                  {igUrl && (
                    <a href={igUrl} target="_blank" rel="noreferrer">
                      Instagram →
                    </a>
                  )}
                  {!tiktokUrl && !igUrl && !v.videoPath && <span className="a-warn">No post link or video on file</span>}
                </span>
                {v.videoPath && (
                  <span style={{ fontSize: 13 }}>
                    <a href={`${KEY_VIDEO_PREFIX}${v.videoPath}`} target="_blank" rel="noreferrer" style={{ marginRight: 14, fontWeight: 600 }}>
                      Play uploaded video →
                    </a>
                    <a href={`${KEY_VIDEO_PREFIX}${v.videoPath}?download=1`}>Download</a>
                  </span>
                )}
                {v.status !== "declined" && <PayoutEditor memberId={v.memberId} handle={handle} member={payout} back="/key-admin/posts" />}
                {v.status === "approved" && v.adTermsAcceptedAt && (tiktokUrl || igUrl) ? (
                  <span style={{ fontSize: 12, fontWeight: 600 }}>They posted it: send them a partnership ad request.</span>
                ) : null}
                {v.adTermsAcceptedAt ? (
                  <span className="a-mute" style={{ fontSize: 12 }}>
                    Ad terms agreed {day(v.adTermsAcceptedAt)} · {v.adTermsVersion ?? "no version"} · ads for {KEY_CONFIG.adRights.months} months
                    {v.adLink ? <> · ad link: <span style={{ overflowWrap: "anywhere" }}>{v.adLink}</span></> : " · no link yet: use their word when it exists"}
                  </span>
                ) : null}
              </div>
              {v.status === "requested" ? (
                <div className="flex flex-col" style={{ gap: 10, flex: "1 1 300px", minWidth: 0 }}>
                  <span className="a-dim" style={{ fontSize: 12 }}>
                    Check: filmed inside this store · {c.minSeconds} seconds or longer · video {videoNo ?? "?"} of {c.maxPerCreator} ({approvedCount} approved so far){v.adTermsAcceptedAt ? " · endcap or shelf in frame · smells a bottle · says it's at Ulta · tagged #ad · no staff or shoppers in frame" : ""}. Approving adds {inStoreBonusLabel(v.bonusCents)} to their earnings
                    {v.payDaysAfterApproval != null ? `, ready to pay ${v.payDaysAfterApproval} day${v.payDaysAfterApproval === 1 ? "" : "s"} after you approve (endcap week: answer within ${c.week.approveWithinHours} hours)` : ""}. Nothing is paid until you sign off a payout batch.
                  </span>
                  <form action={reviewInStoreVideoAction}>
                    <input type="hidden" name="videoId" value={v.id} />
                    <button type="submit" name="decision" value="approve" className="a-btn a-btn-gold a-btn-lg">
                      Approve · add {inStoreBonusLabel(v.bonusCents)}
                    </button>
                  </form>
                  <form action={reviewInStoreVideoAction} className="flex flex-wrap items-center" style={{ gap: 8 }}>
                    <input type="hidden" name="videoId" value={v.id} />
                    <label className="k-sr" htmlFor={`why-${v.id}`}>
                      Why it is declined (the creator sees this)
                    </label>
                    <input id={`why-${v.id}`} name="reason" className="a-input a-input-sm" style={{ flex: "1 1 200px", width: "auto", height: 44, fontSize: 16 }} placeholder="Why? The creator sees this" maxLength={c.maxDeclineReasonChars} required />
                    <button type="submit" name="decision" value="decline" className="a-btn a-btn-warn a-btn-lg">
                      Decline
                    </button>
                  </form>
                </div>
              ) : v.status === "approved" ? (
                <div className="flex flex-col" style={{ gap: 6, flex: "1 1 300px", minWidth: 0 }}>
                  <span className="a-gold" style={{ fontSize: 15, fontWeight: 600 }}>
                    Approved · {inStoreBonusLabel(v.bonusCents)} added to earnings
                  </span>
                  <span style={{ fontSize: 13 }}>
                    {money === "paid" ? "Paid in a payout batch." : money === "ready" ? "Pending payout: it is in the next batch you sign off." : money === "pending" ? `Pending: it joins the payout batch from ${day(payableOn)}.` : "The bonus line is missing from their earnings."}
                  </span>
                  <span className="a-dim" style={{ fontSize: 12 }}>
                    {day(v.reviewedAt)} · by {v.reviewedBy ?? "team"}
                  </span>
                  {emailed ? (
                    <span className={emailed.sent ? "a-dim" : "a-warn"} style={{ fontSize: 12 }}>
                      {emailed.sent ? `Approval email sent ${day(emailed.at)}` : `Approval email not sent: ${emailed.reason ?? "unknown reason"} Tell them yourself.`}
                    </span>
                  ) : null}
                  {money === "missing" && (
                    <form action={reviewInStoreVideoAction}>
                      <input type="hidden" name="videoId" value={v.id} />
                      <button type="submit" name="decision" value="approve" className="a-btn a-btn-gold">
                        Add the bonus line
                      </button>
                    </form>
                  )}
                </div>
              ) : (
                <div className="flex flex-col" style={{ gap: 6, flex: "1 1 300px", minWidth: 0 }}>
                  <span className="a-warn" style={{ fontSize: 15, fontWeight: 600 }}>
                    Declined · nothing added
                  </span>
                  <span style={{ fontSize: 13 }}>Why: {v.declineReason ?? "no reason recorded"}</span>
                  <span className="a-dim" style={{ fontSize: 12 }}>
                    {day(v.reviewedAt)} · by {v.reviewedBy ?? "team"}
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
