import { KEY_CONFIG } from "@/lib/key/config";
import { adRightsPrice } from "@/lib/key/ad-rights";
import { listAdRights } from "@/lib/key/ad-rights-service";
import { H2, day, no4 } from "../admin-shell";
import { adRightsAction } from "./ad-rights-actions";

/** On a post's row: name a price and offer it to the creator. */
export function OfferAdRights({ postId }: { postId: string }) {
  const c = KEY_CONFIG.adRights;
  return (
    <form action={adRightsAction} className="flex flex-wrap items-center justify-end" style={{ gap: 8, marginTop: 8 }}>
      <input type="hidden" name="postId" value={postId} />
      <label className="k-sr" htmlFor={`price-${postId}`}>Price for ad rights, in dollars</label>
      <input id={`price-${postId}`} name="price" className="a-input a-input-sm" style={{ width: 80 }} inputMode="decimal" defaultValue={c.defaultCents / 100} required />
      <button type="submit" name="step" value="offer" className="a-btn">Buy ad rights</button>
    </form>
  );
}

/** Posts → ad rights: what is waiting on David, on the creator, and what he owns. */
export async function AdRightsQueue() {
  const rows = await listAdRights();
  if (!rows.length) return null;
  const waiting = rows.filter((x) => x.r.status === "accepted" && x.r.fileUrl).length;
  return (
    <section aria-label="Ad rights" className="flex flex-col" style={{ gap: 14 }}>
      <H2 sub="They accept and send the file · you check it · the price joins their next payout">
        Ad <span className="k-it">rights</span>
        {waiting ? <span className="a-warn" style={{ fontFamily: "Geist, sans-serif", fontSize: 14, marginLeft: 10 }}>{waiting} to check</span> : null}
      </H2>
      <ul className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 12 }}>
        {rows.map(({ r, handle, memberNo, postNumber, tiktokUrl, igUrl, payoutId, ledgerId }) => (
          <li key={r.id} className="a-card flex flex-wrap" style={{ gap: "14px 24px", padding: "18px 20px", overflowWrap: "anywhere" }}>
            <div className="flex flex-col" style={{ gap: 6, flex: "1 1 280px", minWidth: 0 }}>
              <b style={{ fontSize: 15 }}>{no4(memberNo)} · {handle}</b>
              <span style={{ fontSize: 14 }}>{adRightsPrice(r.priceCents)} · {r.months} months · Post {postNumber}</span>
              <span style={{ fontSize: 13 }}>
                {tiktokUrl && <a href={tiktokUrl} target="_blank" rel="noreferrer" style={{ marginRight: 14 }}>TikTok →</a>}
                {igUrl && <a href={igUrl} target="_blank" rel="noreferrer">Instagram →</a>}
              </span>
              <span className="a-dim" style={{ fontSize: 12 }}>Offered {day(r.createdAt)} · by {r.offeredBy}</span>
            </div>
            <div className="flex flex-col" style={{ gap: 10, flex: "1 1 300px", minWidth: 0 }}>
              {r.status === "offered" && (
                <>
                  <span style={{ fontSize: 14 }}>Waiting for their answer</span>
                  <form action={adRightsAction}>
                    <input type="hidden" name="offerId" value={r.id} />
                    <button type="submit" name="step" value="withdraw" className="a-btn a-btn-warn">Take back offer</button>
                  </form>
                </>
              )}
              {r.status === "accepted" && !r.fileUrl && <span style={{ fontSize: 14 }}>Accepted. Waiting for a new file: {r.fileNote}</span>}
              {r.status === "accepted" && r.fileUrl && (
                <>
                  <span style={{ fontSize: 14 }}>Accepted {day(r.acceptedAt)} · <a href={r.fileUrl} target="_blank" rel="noreferrer noopener">Open the video file →</a></span>
                  <span className="a-dim" style={{ fontSize: 12 }}>Download it and check it plays. Confirming adds {adRightsPrice(r.priceCents)} to their earnings and starts the {r.months} months.</span>
                  <form action={adRightsAction}>
                    <input type="hidden" name="offerId" value={r.id} />
                    <button type="submit" name="step" value="confirm" className="a-btn a-btn-gold a-btn-lg">File is good · add {adRightsPrice(r.priceCents)}</button>
                  </form>
                  <form action={adRightsAction} className="flex flex-wrap items-center" style={{ gap: 8 }}>
                    <input type="hidden" name="offerId" value={r.id} />
                    <label className="k-sr" htmlFor={`file-${r.id}`}>What is wrong with the file (the creator sees this)</label>
                    <input id={`file-${r.id}`} name="note" className="a-input a-input-sm" style={{ flex: "1 1 200px", width: "auto", height: 44, fontSize: 16 }} placeholder="What's wrong? They see this" maxLength={300} required />
                    <button type="submit" name="step" value="newfile" className="a-btn a-btn-warn a-btn-lg">Ask for a new file</button>
                  </form>
                </>
              )}
              {r.status === "bought" && (
                <>
                  <span className="a-gold" style={{ fontSize: 15, fontWeight: 600 }}>Yours until {day(r.endsAt)}</span>
                  <span style={{ fontSize: 13 }}>{payoutId ? "Paid in a payout batch." : ledgerId ? "In the next payout batch you sign off." : "The money line is missing."}{r.fileUrl && <> · <a href={r.fileUrl} target="_blank" rel="noreferrer noopener">Video file →</a></>}</span>
                  {!ledgerId && (
                    <form action={adRightsAction}>
                      <input type="hidden" name="offerId" value={r.id} />
                      <button type="submit" name="step" value="confirm" className="a-btn a-btn-gold">Add the money line</button>
                    </form>
                  )}
                </>
              )}
              {r.status === "declined" && <span className="a-mute" style={{ fontSize: 14 }}>They said no · {day(r.closedAt)}</span>}
              {r.status === "withdrawn" && <span className="a-mute" style={{ fontSize: 14 }}>Taken back · {day(r.closedAt)}</span>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
