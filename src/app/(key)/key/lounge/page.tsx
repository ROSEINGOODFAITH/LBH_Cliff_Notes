import Link from "next/link";
import { Avatar, BackLink, Cap, Chk, KeyShell, Notice, RankKey } from "@/components/key/key-ui";
import { KEY_CONFIG } from "@/lib/key/config";
import { postTime } from "@/lib/key/lounge";
import { isRenderableImage } from "@/lib/key/adapters";
import { requireKeyMember } from "@/lib/key/session";
import { getOpenDrop } from "@/lib/key/service";
import { loungeFeed, loungeStats, markLoungeSeen, type FeedPost } from "@/lib/key/lounge-service";
import { postLoungeAction, reactLoungeAction, replyLoungeAction, reportLoungeAction } from "../actions";

export const dynamic = "force-dynamic";

const KeyGlyph = () => (
  <svg width="16" height="8" viewBox="0 0 44 18" fill="currentColor" aria-hidden="true">
    <circle cx="9" cy="9" r="8" />
    <rect x="16" y="7" width="26" height="4" rx="1.5" />
    <path d="M33 11h3v4h-3zM38 11h3v5h-3z" />
  </svg>
);
const Pin = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="#e6c780" strokeWidth="1.4" aria-hidden="true">
    <path d="M5 2h4l-.5 4 2 2H3.500l2-2zM7 8v4" />
  </svg>
);

function Photo({ url, label }: { url: string; label: string | null }) {
  const tag = label ? (
    <span className="k-cap" style={{ background: "#0b0a09", color: "#e6c780", padding: "5px 8px", borderRadius: 6 }}>
      {label}
    </span>
  ) : null;
  if (isRenderableImage(url)) {
    return (
      <div style={{ position: "relative" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="Photo shared in The Lounge" loading="lazy" style={{ display: "block", width: "100%", maxHeight: 280, objectFit: "cover" }} />
        {tag && <div style={{ position: "absolute", left: 10, bottom: 10 }}>{tag}</div>}
      </div>
    );
  }
  return (
    <div role="img" aria-label="Photo (not stored in test mode)" className="flex items-end" style={{ height: 150, background: "repeating-linear-gradient(135deg,#cfc6b8 0 10px,#d6cec1 10px 20px)", padding: 10 }}>
      {tag}
    </div>
  );
}

function Reactions({ p, label = false }: { p: FeedPost; label?: boolean }) {
  return (
    <form action={reactLoungeAction}>
      <input type="hidden" name="postId" value={p.post.id} />
      <button type="submit" className="k-react" aria-pressed={p.reacted} aria-label={`${label ? "Cheer" : "React with a key"}, ${p.reactions}`}>
        <KeyGlyph />
        {label ? (p.reacted ? "Cheered" : "Cheer") : null}
        {p.reactions > 0 || !label ? ` ${p.reactions}` : ""}
      </button>
    </form>
  );
}

function Replies({ p, canReply }: { p: FeedPost; canReply: boolean }) {
  return (
    <>
      {p.replies.length > 0 && (
        <ul className="flex flex-col" style={{ margin: 0, padding: "2px 0 0 12px", listStyle: "none", gap: 6, borderLeft: "2px solid #cfc6b8" }}>
          {p.replies.map((r) => (
            <li key={r.id} style={{ fontSize: 13, lineHeight: "18px" }}>
              <b className={r.isLbh ? "k-goldt" : undefined} style={r.isLbh ? { fontWeight: 600 } : undefined}>
                {r.mine ? "You" : r.author}
              </b>{" "}
              <span style={{ whiteSpace: "pre-line" }}>{r.body}</span>
            </li>
          ))}
        </ul>
      )}
      {canReply && (
        <details>
          <summary style={{ fontSize: 12, fontWeight: 600, color: "#8a6420", minHeight: 30, display: "inline-flex", alignItems: "center" }}>Reply</summary>
          <form action={replyLoungeAction} className="flex" style={{ gap: 6, paddingTop: 4 }}>
            <input type="hidden" name="postId" value={p.post.id} />
            <label className="k-sr" htmlFor={`r-${p.post.id}`}>
              Reply
            </label>
            <input id={`r-${p.post.id}`} name="body" required maxLength={KEY_CONFIG.lounge.maxReplyChars} placeholder="Write a reply…" style={{ flex: 1, minWidth: 0, height: 40, padding: "0 14px", border: "1px solid #b9ae9e", borderRadius: 9999, background: "#f4efe7", color: "#1a1714", fontSize: 14 }} />
            <button type="submit" className="k-pill k-pill-sm" style={{ height: 40, padding: "0 14px", fontSize: 13 }}>
              Send
            </button>
          </form>
        </details>
      )}
    </>
  );
}

function Item({ p, now }: { p: FeedPost; now: Date }) {
  const { post } = p;
  const at = post.publishedAt ?? post.createdAt;
  const meta = (post.meta ?? {}) as { rank?: number; title?: string };

  if (post.kind === "system" && post.systemType === "rank_change") {
    return (
      <li id={`p-${post.id}`} className="flex items-center" style={{ gap: 12, padding: "12px 14px", borderRadius: 16, background: "#0b0a09", color: "#f2e8d5" }}>
        <span style={{ lineHeight: 0 }}>{meta.rank && meta.rank <= 3 ? <RankKey rank={meta.rank} /> : <Cap gold>No. {meta.rank}</Cap>}</span>
        <span style={{ flex: 1, fontSize: 13, lineHeight: "18px" }}>{post.body}</span>
        <form action={reactLoungeAction}>
          <input type="hidden" name="postId" value={post.id} />
          <button type="submit" aria-pressed={p.reacted} style={{ height: 36, padding: "0 12px", border: "1px solid #5a5148", borderRadius: 9999, background: p.reacted ? "#e6c780" : "none", color: p.reacted ? "#1a1206" : "#e6c780", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
            {p.reacted ? "Cheered" : "Cheer"}
            {p.reactions ? ` · ${p.reactions}` : ""}
          </button>
        </form>
      </li>
    );
  }
  if (post.kind === "system") {
    return (
      <li id={`p-${post.id}`} className="flex items-center" style={{ gap: 10, padding: "10px 12px", borderRadius: 14, border: "1px dashed #a89e8f" }}>
        <Chk />
        <span style={{ flex: 1, fontSize: 13, lineHeight: "18px" }}>{post.body}</span>
      </li>
    );
  }
  if (post.kind === "lbh") {
    return (
      <li id={`p-${post.id}`} className="flex" style={{ gap: 10 }}>
        <span className="k-gold k-ser flex items-center justify-center" aria-hidden="true" style={{ flexShrink: 0, width: 32, height: 32, borderRadius: 9999, fontSize: 16 }}>
          L
        </span>
        <div className="flex flex-1 flex-col" style={{ minWidth: 0, gap: 4 }}>
          <div className="flex items-baseline" style={{ gap: 8 }}>
            <b style={{ fontSize: 13 }}>Laurel Bath House</b>
            <span style={{ fontSize: 11, color: "#4f4840" }}>{postTime(at, now)}</span>
          </div>
          <div style={{ background: "#141210", color: "#f2e8d5", borderRadius: "4px 16px 16px 16px", padding: "10px 12px", fontSize: 14, lineHeight: "20px", whiteSpace: "pre-line" }}>
            {post.body}
            {p.drop && (
              <Link href={`/key/drop/${p.drop.id}`} className="k-plain" style={{ display: "block", paddingTop: 6, fontSize: 12, fontWeight: 600, color: "#e6c780" }}>
                Open the Drop →
              </Link>
            )}
          </div>
          <div className="flex" style={{ gap: 6 }}>
            <Reactions p={p} />
          </div>
          <Replies p={p} canReply />
        </div>
      </li>
    );
  }
  if (p.mine) {
    const held = post.status === "flagged";
    return (
      <li id={`p-${post.id}`} className="flex justify-end">
        <div className="flex flex-col items-end" style={{ maxWidth: "82%", gap: 4 }}>
          <div style={{ background: "#141210", color: "#f2e8d5", borderRadius: "16px 4px 16px 16px", overflow: "hidden", fontSize: 14, lineHeight: "20px" }}>
            {post.imageUrl && <Photo url={post.imageUrl} label={post.topic} />}
            {post.body && <div style={{ padding: "10px 12px", whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{post.body}</div>}
          </div>
          <span style={{ fontSize: 11, color: "#4f4840" }}>
            You · {postTime(at, now)}
            {held ? " · waiting for a quick review" : p.reactions ? ` · ${p.reactions} key ${p.reactions === 1 ? "reaction" : "reactions"}` : ""}
          </span>
          {!held && <Replies p={p} canReply />}
        </div>
      </li>
    );
  }
  return (
    <li id={`p-${post.id}`} className="flex" style={{ gap: 10 }}>
      <Avatar handle={p.author} />
      <div className="flex flex-1 flex-col" style={{ minWidth: 0, gap: 4 }}>
        <div className="flex items-baseline" style={{ gap: 8 }}>
          <b style={{ fontSize: 13 }}>{p.author}</b>
          <span style={{ fontSize: 11, color: "#4f4840" }}>
            {p.authorRank ? `No. ${p.authorRank} · ` : ""}
            {postTime(at, now)}
          </span>
        </div>
        {post.imageUrl ? (
          <div style={{ borderRadius: 16, overflow: "hidden", background: "#ece6dc" }}>
            <Photo url={post.imageUrl} label={post.topic} />
            {post.body && <div style={{ padding: "10px 12px", fontSize: 14, lineHeight: "20px", whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{post.body}</div>}
          </div>
        ) : (
          <div style={{ background: "#ece6dc", borderRadius: "4px 16px 16px 16px", padding: "10px 12px", fontSize: 14, lineHeight: "20px", whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
            {post.topic && (
              <span className="k-cap k-cap-b" style={{ display: "block", color: "#8a6420", paddingBottom: 4 }}>
                {post.topic}
              </span>
            )}
            {post.body}
          </div>
        )}
        {p.drop && (
          <Link href={`/key/drop/${p.drop.id}`} style={{ fontSize: 12, fontWeight: 600 }}>
            About the {p.drop.name} Drop →
          </Link>
        )}
        <div className="flex items-center" style={{ gap: 6 }}>
          <Reactions p={p} />
          <form action={reportLoungeAction} style={{ marginLeft: "auto" }}>
            <input type="hidden" name="postId" value={post.id} />
            <button type="submit" aria-label={`Report this post by ${p.author}`} style={{ height: 30, padding: "0 6px", border: 0, background: "none", color: "#4f4840", fontSize: 11, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 2 }}>
              Report
            </button>
          </form>
        </div>
        <Replies p={p} canReply />
      </div>
    </li>
  );
}

/** The Lounge: an in-app feed (not realtime chat). Opening it clears the badge. */
export default async function LoungePage({ searchParams }: { searchParams: Promise<{ topic?: string; err?: string; held?: string; reported?: string }> }) {
  const { member } = await requireKeyMember();
  const sp = await searchParams;
  const topic = (KEY_CONFIG.lounge.topics as readonly string[]).includes(sp.topic ?? "") ? (sp.topic as string) : null;
  const since = member.loungeSeenAt ?? member.joinedAt;
  const [feed, stats, drop] = await Promise.all([loungeFeed(member, topic), loungeStats(), getOpenDrop()]);
  await markLoungeSeen(member.id);
  const now = new Date();
  const fresh = feed.posts.filter((p) => (p.post.publishedAt ?? p.post.createdAt).getTime() > since.getTime() && !p.mine).length;
  const pinned = feed.pinned;
  const pinTitle = pinned ? ((pinned.post.meta ?? {}) as { title?: string }).title : null;

  return (
    <KeyShell active="/key/lounge">
      <section className="k-top flex flex-col" style={{ padding: "20px 24px 18px", gap: 12 }}>
        <div className="flex items-center justify-between">
          <BackLink href="/key" label="Back to Home" light />
          <Link href="/key/army" className="k-cap k-goldt k-plain flex items-center" style={{ height: 44, color: "transparent" }}>
            Leaderboard →
          </Link>
        </div>
        <div className="flex flex-col" style={{ gap: 4 }}>
          <h1 className="k-ser" style={{ fontSize: 46, lineHeight: "46px" }}>
            The <span className="k-it">Lounge.</span>
          </h1>
          <span style={{ fontSize: 13, color: "#cfc5b4" }}>
            The whole army, one room{stats.activeToday ? ` · ${stats.activeToday} here today` : ""}
          </span>
        </div>
        <nav aria-label="Topics" className="flex" style={{ gap: 6, overflowX: "auto" }}>
          <Link href="/key/lounge" className="k-topic" aria-current={topic === null ? "true" : undefined}>
            All
          </Link>
          {KEY_CONFIG.lounge.topics.map((t) => (
            <Link key={t} href={`/key/lounge?topic=${encodeURIComponent(t)}`} className="k-topic" aria-current={topic === t ? "true" : undefined}>
              {t}
            </Link>
          ))}
        </nav>
      </section>

      {pinned && (
        <Link href={pinned.drop ? `/key/drop/${pinned.drop.id}` : `#p-${pinned.post.id}`} className="k-plain flex items-start" style={{ gap: 12, margin: "14px 16px 0", padding: 14, borderRadius: 18, background: "#141210", color: "#f2e8d5", boxShadow: "inset 0 0 0 1px #5a4520" }}>
          <span className="k-gold k-ser flex items-center justify-center" aria-hidden="true" style={{ flexShrink: 0, width: 32, height: 32, borderRadius: 9999, fontSize: 16 }}>
            {pinned.post.kind === "member" ? (pinned.author ?? "@").replace("@", "")[0]?.toUpperCase() : "L"}
          </span>
          <span className="flex flex-1 flex-col" style={{ gap: 3, minWidth: 0 }}>
            <span className="flex justify-between">
              <Cap gold className="k-cap-b">
                Pinned · {pinned.post.kind === "member" ? pinned.author : "Laurel Bath House"}
              </Cap>
              <Pin />
            </span>
            <span style={{ fontSize: 14, lineHeight: "20px", whiteSpace: "pre-line" }}>
              {pinTitle && pinned.post.body.startsWith(pinTitle) ? (
                <>
                  <b>{pinTitle}</b>
                  {pinned.post.body.slice(pinTitle.length)}
                </>
              ) : (
                pinned.post.body
              )}
            </span>
            {pinned.drop && <span style={{ fontSize: 12, fontWeight: 600, color: "#e6c780" }}>Open the Drop →</span>}
          </span>
        </Link>
      )}

      <div className="flex flex-col" style={{ padding: "0 16px", gap: 8 }}>
        {sp.err && (
          <div style={{ paddingTop: 12 }}>
            <Notice tone="warn">{sp.err === "photo" ? "That photo is too big or not an image." : decodeURIComponent(sp.err)}</Notice>
          </div>
        )}
        {sp.held && (
          <div style={{ paddingTop: 12 }}>
            <Notice>Your post is waiting for a quick review before the army sees it.</Notice>
          </div>
        )}
        {sp.reported && (
          <div style={{ paddingTop: 12 }}>
            <Notice tone="ok">Thanks. We pulled that post aside and will take a look.</Notice>
          </div>
        )}
      </div>
      <div className="k-cap text-center" style={{ color: "#4f4840", padding: "14px 0 4px" }}>
        {topic ?? "Latest"}
        {fresh ? ` · ${fresh} new` : ""}
      </div>
      <ol className="flex flex-1 flex-col" style={{ margin: 0, padding: "6px 16px 14px", listStyle: "none", gap: 16 }}>
        {feed.posts.map((p) => (
          <Item key={p.post.id} p={p} now={now} />
        ))}
        {!feed.posts.length && (
          <li className="text-center" style={{ padding: "24px 0", fontSize: 14, color: "#4f4840" }}>
            Quiet in here. Say hi, or share the hook that&apos;s working for you.
          </li>
        )}
      </ol>

      <form id="end" action={postLoungeAction} className="flex flex-col" style={{ gap: 8, padding: "10px 12px 12px", background: "#ece6dc", borderTop: "1px solid #b9ae9e", position: "sticky", bottom: 70 }}>
        <div className="flex items-center" style={{ gap: 8 }}>
          <label aria-label="Add a photo" className="flex items-center justify-center" style={{ flexShrink: 0, width: 44, height: 44, border: "1px solid #b9ae9e", borderRadius: 9999, color: "#3a342d", cursor: "pointer", position: "relative", overflow: "hidden" }}>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <rect x="2.5" y="5" width="15" height="11" rx="2" />
              <circle cx="10" cy="10.5" r="3" />
              <path d="M7 5l1-2h4l1 2" />
            </svg>
            <input type="file" name="photo" accept="image/*" style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }} />
          </label>
          <label htmlFor="lounge-msg" className="k-sr">
            Message the army
          </label>
          <input id="lounge-msg" type="text" name="body" maxLength={KEY_CONFIG.lounge.maxPostChars} placeholder="Message the army…" style={{ flex: 1, minWidth: 0, height: 44, padding: "0 16px", border: "1px solid #b9ae9e", borderRadius: 9999, background: "#f4efe7", color: "#1a1714", fontSize: 14 }} />
          <button type="submit" aria-label="Send" className="k-gold flex items-center justify-center" style={{ flexShrink: 0, width: 44, height: 44, border: 0, borderRadius: 9999, cursor: "pointer" }}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M3 9h11M10 4.500 14.500 9 10 13.500" />
            </svg>
          </button>
        </div>
        <div className="flex items-center" style={{ gap: 8, fontSize: 12, color: "#4f4840" }}>
          <label htmlFor="lounge-topic">Tag</label>
          <select id="lounge-topic" name="topic" defaultValue={topic ?? ""} style={{ height: 32, borderRadius: 9999, border: "1px solid #b9ae9e", background: "#f4efe7", padding: "0 10px", fontSize: 12, color: "#1a1714" }}>
            <option value="">None</option>
            {KEY_CONFIG.lounge.topics.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          {drop && (
            <label className="flex items-center" style={{ gap: 6, marginLeft: "auto", minHeight: 32 }}>
              <input type="checkbox" name="dropId" value={drop.id} /> About the {drop.name} Drop
            </label>
          )}
        </div>
      </form>
    </KeyShell>
  );
}
