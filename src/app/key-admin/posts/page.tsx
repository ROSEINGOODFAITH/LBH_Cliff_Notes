import { requireTeamMember } from "@/lib/auth";
import type { AdCheck } from "@/lib/key/adapters";
import { listPostQueue } from "@/lib/key/service";
import { reviewPostAction } from "../actions";
import { Empty, Info, KeyAdminShell, day, no4 } from "../admin-shell";
import { inStorePostMarks } from "@/lib/key/instore-service";
import { InStoreChip, InStoreQueue } from "./instore-queue";
import { adRightsTaken } from "@/lib/key/ad-rights-service";
import { AdRightsQueue, OfferAdRights } from "./ad-rights-queue";
import { InviteBonusQueue } from "./invite-bonus-queue";

export const dynamic = "force-dynamic";

/** Submitted posts with what the #ad check found. Mark #ad by hand where the check couldn't read the caption. */
export default async function PostsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const rows = await listPostQueue();
  const ids = rows.map((r) => r.p.id);
  const [inStore, taken] = await Promise.all([inStorePostMarks(ids), adRightsTaken(ids)]);
  return (
    <KeyAdminShell active="/key-admin/posts" eyebrow="Review" msg={sp.msg} title={<>Videos <span className="k-it">&amp; posts.</span></>}>
      <InStoreQueue />
      <InviteBonusQueue />
      <AdRightsQueue />
      <section aria-label="Every post" className="flex flex-col" style={{ gap: 12 }}>
        <h2 className="b-h">Every post · #ad check</h2>
        <Info label="What the #ad check is">
          TikTok captions are read automatically and checked for #ad, #sponsored or #LBHpartner. Instagram is checked by hand unless a Meta token is set. Sales are credited either way — this is your disclosure check.
        </Info>
      {!rows.length ? (
        <Empty>No posts submitted yet.</Empty>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="b-stack" style={{ minWidth: 900 }}>
            <thead><tr><th>Member</th><th>Post</th><th>Links</th><th>#ad</th><th>Status</th><th className="a-num">Review</th></tr></thead>
            <tbody>
              {rows.map(({ p, vanity, tt, ig, no, drop }) => {
                const checks = (p.adCheck ?? {}) as Record<string, AdCheck>;
                const caption = checks.tiktok?.caption ?? checks.instagram?.caption ?? null;
                return (
                  <tr key={p.id}>
                    <td style={{ fontWeight: 600 }}>{no4(no)} · @{tt ?? ig ?? vanity}</td>
                    <td className="a-mute" data-label="Post">
                      {drop ?? "No Drop"} · post {p.postNumber}
                      <div className="a-dim" style={{ fontSize: 12 }}>{day(p.submittedAt)}</div>
                    </td>
                    <td style={{ fontSize: 13 }} data-label="Links">
                      {p.tiktokUrl && <div><a href={p.tiktokUrl} target="_blank" rel="noreferrer">TikTok →</a></div>}
                      {p.igUrl && <div><a href={p.igUrl} target="_blank" rel="noreferrer">Instagram →</a></div>}
                    </td>
                    <td style={{ fontSize: 13, maxWidth: 280 }} data-label="#ad">
                      <span className={p.adFlag === true ? "a-gold" : p.adFlag === false ? "a-warn" : "a-mute"}>{p.adFlag === true ? "Found" : p.adFlag === false ? "Missing" : "Check by hand"}</span>
                      {caption && <div className="a-dim" style={{ fontSize: 12, overflowWrap: "anywhere" }}>“{caption.slice(0, 120)}”</div>}
                    </td>
                    <td className={p.status === "approved" ? "a-gold" : "a-mute"} style={{ fontSize: 13 }} data-label="Status">
                      {p.status}
                      {inStore.has(p.id) && <div style={{ marginTop: 6 }}><InStoreChip /></div>}
                    </td>
                    <td className="a-num">
                      <form action={reviewPostAction} className="flex flex-wrap justify-end" style={{ gap: 8 }}>
                        <input type="hidden" name="rowId" value={p.id} />
                        <label className="k-sr" htmlFor={`ad-${p.id}`}>#ad disclosure</label>
                        <select id={`ad-${p.id}`} name="ad" className="a-input a-input-sm" style={{ width: 130 }} defaultValue={p.adFlag === true ? "yes" : p.adFlag === false ? "no" : ""}>
                          <option value="">#ad: leave</option>
                          <option value="yes">#ad: yes</option>
                          <option value="no">#ad: no</option>
                        </select>
                        <button type="submit" name="decision" value="approve" className="a-btn a-btn-gold">Looks good</button>
                        <button type="submit" name="decision" value="reject" className="a-btn a-btn-warn">Reject</button>
                      </form>
                      {(p.tiktokLocked || p.igLocked) && !taken.has(p.id) && <OfferAdRights postId={p.id} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      </section>
    </KeyAdminShell>
  );
}
