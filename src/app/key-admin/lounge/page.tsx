import Link from "next/link";
import type { ReactNode } from "react";
import { requireTeamMember } from "@/lib/auth";
import { Avatar, Chk, RankKey } from "@/components/key/key-ui";
import { KEY_CONFIG } from "@/lib/key/config";
import { postTime } from "@/lib/key/lounge";
import { isRenderableImage } from "@/lib/key/adapters";
import { listDrops } from "@/lib/key/service";
import { adminLoungeFeed, listScheduled, loungeStats, type FeedPost } from "@/lib/key/lounge-service";
import { loungeModerateAction, loungePostAction } from "../actions";
import { H2, KeyAdminShell } from "../admin-shell";

export const dynamic = "force-dynamic";

const PinIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="#e6c780" strokeWidth="1.4" aria-hidden="true">
    <path d="M5 2h4l-.5 4 2 2h-7l2-2zM7 8v4" />
  </svg>
);
const Flag = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="#f0a58f" strokeWidth="1.4" aria-hidden="true">
    <path d="M3 12V2h7l-1.500 2.500L10 7H3" />
  </svg>
);

function Op({ id, op, children, tone, back }: { id: string; op: string; children: ReactNode; tone?: "gold" | "warn"; back: string }) {
  return (
    <form action={loungeModerateAction}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="back" value={back} />
      <button type="submit" name="op" value={op} className={`a-btn ${tone === "gold" ? "a-btn-gold" : tone === "warn" ? "a-btn-warn" : ""}`}>
        {children}
      </button>
    </form>
  );
}

function ReplyAsLbh({ id, back }: { id: string; back: string }) {
  return (
    <details>
      <summary className="a-btn a-btn-gold">Reply as LBH</summary>
      <form action={loungeModerateAction} className="flex" style={{ gap: 8, paddingTop: 8, minWidth: 260 }}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="back" value={back} />
        <label className="k-sr" htmlFor={`rl-${id}`}>Reply as Laurel Bath House</label>
        <input id={`rl-${id}`} className="a-input a-input-sm" name="body" required maxLength={KEY_CONFIG.lounge.maxReplyChars} placeholder="Reply as Laurel Bath House…" />
        <button type="submit" name="op" value="reply" className="a-btn a-btn-gold">Send</button>
      </form>
    </details>
  );
}

function Row({ p, now, back }: { p: FeedPost; now: Date; back: string }) {
  const { post } = p;
  const at = post.publishedAt ?? post.createdAt;
  const meta = (post.meta ?? {}) as { rank?: number };
  const flagged = post.status === "flagged";
  const hidden = post.status === "hidden";
  const actions = flagged ? (
    <>
      <Op id={post.id} op="approve" tone="gold" back={back}>Approve</Op>
      <Op id={post.id} op="remove" tone="warn" back={back}>Remove</Op>
    </>
  ) : (
    <>
      {!hidden && <Op id={post.id} op="pin" back={back}>Pin</Op>}
      <Op id={post.id} op={hidden ? "unhide" : "hide"} back={back}>{hidden ? "Unhide" : "Hide"}</Op>
      {!hidden && <ReplyAsLbh id={post.id} back={back} />}
    </>
  );
  const replies = p.replies.length > 0 && (
    <ul className="flex flex-col" style={{ margin: 0, padding: "2px 0 0 12px", listStyle: "none", gap: 4, borderLeft: "2px solid #2a2622" }}>
      {p.replies.map((r) => (
        <li key={r.id} style={{ fontSize: 13 }}>
          <b className={r.isLbh ? "a-gold" : undefined}>{r.author}</b> <span className="a-mute">{r.body}</span>
        </li>
      ))}
    </ul>
  );
  const body = (
    <div style={{ maxWidth: 560, background: flagged ? "#0b0a09" : "#141210", borderRadius: "4px 16px 16px 16px", overflow: "hidden", fontSize: 14, lineHeight: "20px" }}>
      {post.imageUrl &&
        (isRenderableImage(post.imageUrl) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={post.imageUrl} alt="Photo shared in The Lounge" loading="lazy" style={{ display: "block", width: "100%", maxHeight: 260, objectFit: "cover" }} />
        ) : (
          <div role="img" aria-label="Photo (not stored in mock mode)" style={{ height: 110, background: "repeating-linear-gradient(135deg,#1c1916 0 10px,#221f1b 10px 20px)" }} />
        ))}
      <div style={{ padding: "10px 14px", whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
        {post.topic && <span className="k-cap k-cap-b a-gold" style={{ display: "block", paddingBottom: 4 }}>{post.topic}</span>}
        {post.body}
      </div>
    </div>
  );

  if (post.kind === "system") {
    return (
      <li className="flex flex-wrap items-center a-line" style={{ gap: "14px 20px", padding: "16px 0" }}>
        <span className="flex justify-center" style={{ flexShrink: 0, width: 36, lineHeight: 0 }}>{post.systemType === "rank_change" && meta.rank && meta.rank <= 3 ? <RankKey rank={meta.rank} /> : <Chk />}</span>
        <div className="flex flex-col" style={{ flex: "1 1 320px", minWidth: 0, gap: 2 }}>
          <span className="k-cap a-mute">{post.systemType === "rank_change" ? "Shoutout · automatic" : "System post"} · {postTime(at, now)}{hidden ? " · hidden" : ""}</span>
          <span style={{ fontSize: 14, lineHeight: "20px" }}>{post.body}</span>
          {p.reactions > 0 && <span className="a-mute" style={{ fontSize: 12 }}>{p.reactions} cheers</span>}
          {replies}
        </div>
        <div className="flex flex-wrap" style={{ gap: 8 }}>{actions}</div>
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-start" style={flagged ? { gap: "14px 20px", marginTop: 6, padding: 18, borderRadius: 18, background: "#141210", boxShadow: "inset 0 0 0 1px #6b3a2e" } : { gap: "14px 20px", padding: "18px 0", borderTop: "1px solid #2a2622" }}>
      {post.kind === "lbh" ? (
        <span className="k-gold k-ser flex items-center justify-center" aria-hidden="true" style={{ flexShrink: 0, width: 36, height: 36, borderRadius: 9999, fontSize: 18 }}>L</span>
      ) : (
        <Avatar handle={p.author} size={36} />
      )}
      <div className="flex flex-col" style={{ flex: "1 1 320px", minWidth: 0, gap: 6 }}>
        {flagged && (
          <div className="flex items-center" style={{ gap: 8 }}>
            <Flag />
            <span className="k-cap k-cap-b a-warn">Flagged · review</span>
          </div>
        )}
        <div className="flex flex-wrap items-baseline" style={{ gap: 8 }}>
          <b style={{ fontSize: 14 }}>{post.kind === "lbh" ? "Laurel Bath House" : p.author}</b>
          <span className="a-mute" style={{ fontSize: 12 }}>
            {p.authorRank ? `No. ${p.authorRank} · ` : ""}
            {postTime(at, now)}
            {flagged ? " · held back from the army until you decide" : hidden ? " · hidden" : ""}
          </span>
        </div>
        {body}
        {p.drop && <span className="a-mute" style={{ fontSize: 12 }}>Links to the {p.drop.name} Drop</span>}
        {p.reactions > 0 && <span className="a-mute" style={{ fontSize: 12 }}>{p.reactions} key {p.reactions === 1 ? "reaction" : "reactions"}</span>}
        {flagged && (
          <span className="a-warn" style={{ fontSize: 12 }}>
            Why it was flagged: {p.openFlags.length ? p.openFlags.map((f) => `${f.reason ?? "reported"}${f.reporter ? ` (by ${f.reporter})` : ""}`).join("; ") : post.flagReason ?? "reported"}
          </span>
        )}
        {replies}
      </div>
      <div className="flex flex-wrap" style={{ gap: 8 }}>{actions}</div>
    </li>
  );
}

/** Admin Lounge: the feed with Pin/Unpin, Hide, Reply as LBH, flagged review; the composer; pinned; scheduled; today's stats. */
export default async function AdminLoungePage({ searchParams }: { searchParams: Promise<{ filter?: string; msg?: string }> }) {
  await requireTeamMember(); // gate before any data loads
  const sp = await searchParams;
  const filter = sp.filter ?? "all";
  const [feed, scheduled, stats, drops] = await Promise.all([adminLoungeFeed(filter), listScheduled(), loungeStats(), listDrops()]);
  const now = new Date();
  const back = filter === "all" ? "/key-admin/lounge" : `/key-admin/lounge?filter=${encodeURIComponent(filter)}`;
  const openDrops = drops.filter((d) => d.status === "open");
  const pinned = feed.pinned;
  const chip = (f: string, label: string, warn?: boolean) => (
    <Link key={f} href={f === "all" ? "/key-admin/lounge" : `/key-admin/lounge?filter=${encodeURIComponent(f)}`} className={`a-chip ${warn ? "a-chip-warn" : ""}`} aria-current={filter === f ? "true" : undefined}>
      {label}
    </Link>
  );
  return (
    <KeyAdminShell active="/key-admin/lounge" eyebrow="The Lounge" msg={sp.msg} badges={{ "/key-admin/lounge": feed.flaggedCount }} title={<>Run the <span className="k-it">Lounge.</span></>} aside={<span className="a-mute" style={{ fontSize: 13 }}>The army&apos;s room · built in-app</span>}>
      <div className="flex flex-wrap items-start" style={{ gap: 32 }}>
        <section aria-label="Feed" className="flex flex-col" style={{ flex: "999 1 560px", minWidth: 0, gap: 14 }}>
          <H2 sub={<Link href="/key/lounge">See it as a creator →</Link>}>Feed <span className="k-it">· latest first</span></H2>
          <div role="group" aria-label="Filter the feed" className="flex flex-wrap" style={{ gap: 6 }}>
            {chip("all", "All")}
            {KEY_CONFIG.lounge.topics.map((t) => chip(t, t))}
            {chip("hidden", "Hidden")}
            {chip("flagged", `Flagged · ${feed.flaggedCount}`, true)}
          </div>
          {pinned && filter === "all" && (
            <article aria-label="Pinned post" className="flex flex-wrap items-start" style={{ gap: "14px 20px", padding: 18, borderRadius: 18, background: "#141210", boxShadow: "inset 0 0 0 1px #5a4520" }}>
              <span className="k-gold k-ser flex items-center justify-center" aria-hidden="true" style={{ flexShrink: 0, width: 36, height: 36, borderRadius: 9999, fontSize: 18 }}>L</span>
              <div className="flex flex-col" style={{ flex: "1 1 320px", minWidth: 0, gap: 4 }}>
                <div className="flex items-center" style={{ gap: 8 }}>
                  <PinIcon />
                  <span className="k-cap k-goldt k-cap-b">Pinned · {pinned.post.kind === "member" ? pinned.author : "Laurel Bath House"}</span>
                </div>
                <span style={{ fontSize: 15, lineHeight: "22px", whiteSpace: "pre-line" }}>{pinned.post.body}</span>
                <span className="a-mute" style={{ fontSize: 12 }}>{pinned.drop ? `Links to the ${pinned.drop.name} Drop · ` : ""}{pinned.reactions} key reactions · {pinned.replies.length} replies</span>
              </div>
              <div className="flex flex-wrap" style={{ gap: 8 }}>
                <Op id={pinned.post.id} op="unpin" back={back}>Unpin</Op>
                <Op id={pinned.post.id} op="hide" back={back}>Hide</Op>
                <ReplyAsLbh id={pinned.post.id} back={back} />
              </div>
            </article>
          )}
          <ol className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none" }}>
            {feed.posts.map((p) => (
              <Row key={p.post.id} p={p} now={now} back={back} />
            ))}
            {!feed.posts.length && <li className="a-mute a-line" style={{ padding: "18px 0", fontSize: 14 }}>{filter === "flagged" ? "Nothing flagged." : "No posts yet."}</li>}
          </ol>
        </section>

        <aside className="flex flex-col" style={{ flex: "1 1 400px", minWidth: 0, gap: 24 }}>
          <form action={loungePostAction} aria-label="Post to the army" className="a-card flex flex-col" style={{ gap: 16 }}>
            <h2 className="k-ser k-goldt" style={{ fontSize: 30 }}>Post to the army</h2>
            <div className="flex items-center" style={{ gap: 12 }}>
              <span className="k-gold k-ser flex items-center justify-center" aria-hidden="true" style={{ flexShrink: 0, width: 36, height: 36, borderRadius: 9999, fontSize: 18 }}>L</span>
              <div className="flex flex-col" style={{ gap: 1 }}>
                <span className="a-mute" style={{ fontSize: 12 }}>Posting as</span>
                <span style={{ fontSize: 15, fontWeight: 600 }}>Laurel Bath House</span>
              </div>
            </div>
            <label className="a-label">Message<textarea className="a-input" name="body" rows={4} required maxLength={2000} placeholder="Write to the whole army…" /></label>
            <div className="flex flex-col">
              <div className="flex items-center justify-between a-line" style={{ gap: 16, padding: "12px 0" }}>
                <div className="flex flex-col" style={{ gap: 2 }}>
                  <span id="sw-pin" style={{ fontSize: 14, fontWeight: 600 }}>Pin to top</span>
                  <span className="a-mute" style={{ fontSize: 12 }}>Replaces the current pinned post</span>
                </div>
                <span className="a-switch"><input type="checkbox" name="pin" role="switch" aria-labelledby="sw-pin" /><span /></span>
              </div>
              <div className="flex items-center justify-between a-line" style={{ gap: 16, padding: "12px 0", borderBottom: "1px solid #2a2622" }}>
                <div className="flex flex-col" style={{ gap: 2 }}>
                  <span id="sw-alert" style={{ fontSize: 14, fontWeight: 600 }}>Send as alert</span>
                  <span className="a-mute" style={{ fontSize: 12 }}>Also lights the badge and the Home card for every member</span>
                </div>
                <span className="a-switch"><input type="checkbox" name="alert" role="switch" aria-labelledby="sw-alert" /><span /></span>
              </div>
            </div>
            <label className="a-label">
              Attach a Drop
              <select className="a-input" name="dropId" defaultValue="">
                <option value="">No Drop attached</option>
                {openDrops.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}{d.closesAt ? ` · closes ${d.closesAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}</option>
                ))}
              </select>
            </label>
            <label className="a-label">
              Schedule for later (optional, Pacific time)
              <input className="a-input" type="datetime-local" name="scheduledFor" />
            </label>
            <button type="submit" className="k-pill k-gold k-pill-gold" style={{ height: 60, fontSize: 16 }}>Post</button>
            <span className="a-dim text-center" style={{ fontSize: 12 }}>Leave the time empty to post now.</span>
          </form>

          <section aria-label="Pinned now" className="flex flex-col a-line" style={{ gap: 10, paddingTop: 16 }}>
            <span className="a-mute" style={{ fontSize: 13 }}>Pinned now</span>
            {pinned ? (
              <div className="flex items-center justify-between" style={{ gap: 16 }}>
                <div className="flex flex-col" style={{ gap: 3, minWidth: 0 }}>
                  <b style={{ fontSize: 15, lineHeight: "21px" }}>{pinned.post.body.slice(0, 70)}</b>
                  <span className="a-mute" style={{ fontSize: 12 }}>{pinned.post.kind === "member" ? pinned.author : "Laurel Bath House"}{pinned.drop ? " · links to the Drop" : ""}</span>
                </div>
                <Op id={pinned.post.id} op="unpin" back={back}>Unpin</Op>
              </div>
            ) : (
              <span className="a-dim" style={{ fontSize: 13 }}>Nothing pinned.</span>
            )}
          </section>

          <section aria-label="Scheduled" className="flex flex-col a-line" style={{ gap: 10, paddingTop: 16 }}>
            <span className="a-mute" style={{ fontSize: 13 }}>Scheduled</span>
            {scheduled.map((p) => {
              const title = ((p.meta ?? {}) as { title?: string }).title ?? p.body.slice(0, 60);
              return (
                <div key={p.id} className="flex flex-col" style={{ gap: 6 }}>
                  <div className="flex items-center justify-between" style={{ gap: 16 }}>
                    <div className="flex flex-col" style={{ gap: 3, minWidth: 0 }}>
                      <b style={{ fontSize: 15, lineHeight: "21px" }}>{title}</b>
                      <span className="a-mute" style={{ fontSize: 12 }}>Goes out {p.scheduledFor?.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" })} PT</span>
                    </div>
                    <Op id={p.id} op="cancel" tone="warn" back={back}>Cancel</Op>
                  </div>
                  <details>
                    <summary className="a-btn" style={{ width: "fit-content" }}>Edit time</summary>
                    <form action={loungeModerateAction} className="flex" style={{ gap: 8, paddingTop: 8 }}>
                      <input type="hidden" name="id" value={p.id} />
                      <input type="hidden" name="back" value={back} />
                      <label className="k-sr" htmlFor={`rs-${p.id}`}>New time (Pacific)</label>
                      <input id={`rs-${p.id}`} className="a-input a-input-sm" type="datetime-local" name="scheduledFor" required />
                      <button type="submit" name="op" value="reschedule" className="a-btn a-btn-gold">Save</button>
                    </form>
                  </details>
                </div>
              );
            })}
            {!scheduled.length && <span className="a-dim" style={{ fontSize: 13 }}>Nothing scheduled. Quarterly bonus results are scheduled automatically when you approve a quarter.</span>}
          </section>

          <section aria-label="Lounge today" className="flex flex-col a-line" style={{ gap: 10, paddingTop: 16 }}>
            <span className="a-mute" style={{ fontSize: 13 }}>Lounge today</span>
            <div className="grid" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
              {[[stats.activeToday, "Members active", false], [stats.postsToday, "New posts", false], [stats.flagged, "Flagged", true]].map(([v, l, warn]) => (
                <div key={String(l)}>
                  <div className="k-ser" style={{ fontSize: 44, lineHeight: "48px" }}>{Number(v).toLocaleString("en-US")}</div>
                  <div className={warn ? "a-warn" : "a-mute"} style={{ fontSize: 12 }}>{l}</div>
                </div>
              ))}
            </div>
          </section>
          <p className="a-dim a-line" style={{ paddingTop: 14, fontSize: 12, lineHeight: "18px" }}>The Lounge is a feed inside the app, not a live chat: members refresh to see new posts. Scheduled posts go out through Inngest every 5 minutes (and whenever someone opens the feed).</p>
        </aside>
      </div>
    </KeyAdminShell>
  );
}
