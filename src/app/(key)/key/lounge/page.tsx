import Link from "next/link";
import type { Viewport } from "next";
import type { ReactNode } from "react";
import { Avatar, BackLink, BigWinStamp, Cap, Chk, KeyShell, Notice, RankKey } from "@/components/key/key-ui";
import { KEY_CONFIG } from "@/lib/key/config";
import { feedLimit, loungeHref, unreadMarker, visitSince } from "@/lib/key/lounge";
import { postTime } from "@/lib/key/time";
import { isRenderableImage } from "@/lib/key/adapters";
import { requireKeyMember } from "@/lib/key/session";
import { PausedNote, VipCelebration } from "@/components/key/filter-parts";
import { showVipCelebration } from "@/lib/key/filter";
import { getOpenDrop } from "@/lib/key/service";
import { loungeFeed, loungeStats, markLoungeSeen, type FeedPost } from "@/lib/key/lounge-service";
import { reactLoungeAction, replyLoungeAction, reportLoungeAction, sendLoungeAction } from "../actions";
import { Composer } from "./composer";
import { ThreadScroll } from "./thread-scroll";

export const dynamic = "force-dynamic";

/** Where the browser supports it (Android), the page itself shrinks for the keyboard, so the composer rides on top of it. iPhone is handled in thread-scroll.tsx. */
export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content" };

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

/** What people answered under a post (one level deep). */
function ReplyList({ p }: { p: FeedPost }) {
  if (!p.replies.length) return null;
  return (
    <ul className="flex flex-col" style={{ margin: 0, padding: "2px 0 0 12px", listStyle: "none", gap: 6, borderLeft: "2px solid #cfc6b8", maxWidth: "100%", overflowWrap: "anywhere", textAlign: "left" }}>
      {p.replies.map((r) => (
        <li key={r.id} style={{ fontSize: 13, lineHeight: "18px" }}>
          <b style={r.isLbh ? { fontWeight: 600, color: "#8a6420" } : undefined}>{r.mine ? "You" : r.author}</b> <span style={{ whiteSpace: "pre-line" }}>{r.body}</span>
        </li>
      ))}
    </ul>
  );
}

/** "Reply": opens a one-line box under the post. */
function ReplyBox({ p, view, end }: { p: FeedPost; view: string; end?: boolean }) {
  return (
    <details className="k-reply" style={{ maxWidth: "100%", textAlign: end ? "right" : undefined }}>
      <summary style={{ fontSize: 12, fontWeight: 600, color: "#8a6420", minHeight: 30, padding: "0 4px", display: "inline-flex", alignItems: "center" }}>Reply</summary>
      <form action={replyLoungeAction} className="flex" style={{ gap: 6, padding: "2px 0 4px", maxWidth: "100%", textAlign: "left" }}>
        <input type="hidden" name="postId" value={p.post.id} />
        <input type="hidden" name="view" value={view} />
        <label className="k-sr" htmlFor={`r-${p.post.id}`}>
          Reply
        </label>
        <input id={`r-${p.post.id}`} name="body" required maxLength={KEY_CONFIG.lounge.maxReplyChars} placeholder="Write a reply…" autoComplete="off" style={{ flex: 1, minWidth: 0, height: 40, padding: "0 14px", border: "1px solid #b9ae9e", borderRadius: 9999, background: "#f4efe7", color: "#1a1714", fontSize: 16 }} />
        <button type="submit" className="k-pill k-pill-sm" style={{ height: 40, padding: "0 14px", fontSize: 13 }}>
          Send
        </button>
      </form>
    </details>
  );
}

/** The topic tag inside a bubble (Hooks, Ulta wins, Shoutouts). */
const Tag = ({ topic, onDark }: { topic: string; onDark?: boolean }) => (
  <span className="k-cap k-cap-b" style={{ display: "block", color: onDark ? "#e6c780" : "#8a6420", paddingBottom: 4 }}>
    {topic}
  </span>
);

/** A Lounge post from Laurel Bath House (or the system) that names The Big Win carries its stamp, old posts included. */
const namesBigWin = (body: string | null | undefined) => /big win/i.test(body ?? "");

/**
 * One message in the thread. Your own sit on the right in the dark bubble;
 * everyone else's on the left with avatar and handle; system posts span the
 * middle.
 */
function Item({ p, now, view }: { p: FeedPost; now: Date; view: string }) {
  const { post } = p;
  const at = post.publishedAt ?? post.createdAt;
  const meta = (post.meta ?? {}) as { rank?: number; title?: string };

  if (post.kind === "system" && post.systemType === "rank_change") {
    return (
      <li id={`p-${post.id}`} className="flex items-center" style={{ gap: 12, padding: "12px 14px", borderRadius: 16, background: "#0b0a09", color: "#f2e8d5" }}>
        <span style={{ lineHeight: 0 }}>{meta.rank && meta.rank <= 3 ? <RankKey rank={meta.rank} /> : <Cap gold>No. {meta.rank}</Cap>}</span>
        <span style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: "18px" }}>{post.body}</span>
        <form action={reactLoungeAction}>
          <input type="hidden" name="postId" value={post.id} />
          <button type="submit" aria-pressed={p.reacted} style={{ height: 36, padding: "0 12px", border: "1px solid #5a5148", borderRadius: 9999, background: p.reacted ? "#e6c780" : "none", color: p.reacted ? "#1a1206" : "#e6c780", fontSize: 12, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>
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
        <span className="flex flex-col items-start" style={{ flex: 1, minWidth: 0, gap: 6, fontSize: 13, lineHeight: "18px" }}>
          {post.body}
          {namesBigWin(post.body) && <BigWinStamp size="sm" />}
        </span>
      </li>
    );
  }
  if (post.kind === "lbh") {
    return (
      <li id={`p-${post.id}`} className="flex" style={{ gap: 10 }}>
        <span className="k-gold k-ser flex items-center justify-center" aria-hidden="true" style={{ flexShrink: 0, width: 32, height: 32, borderRadius: 9999, fontSize: 16 }}>
          L
        </span>
        <div className="flex flex-1 flex-col items-start" style={{ minWidth: 0, gap: 4 }}>
          <div className="flex items-baseline" style={{ gap: 8 }}>
            <b style={{ fontSize: 13 }}>Laurel Bath House</b>
            <span style={{ fontSize: 11, color: "#4f4840" }}>{postTime(at, now)}</span>
          </div>
          <div style={{ maxWidth: "100%", background: "#141210", color: "#f2e8d5", borderRadius: "4px 16px 16px 16px", padding: "10px 12px", fontSize: 14, lineHeight: "20px", whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
            {post.topic && <Tag topic={post.topic} onDark />}
            {post.body}
            {namesBigWin(post.body) && <BigWinStamp size="sm" onDark style={{ display: "table", marginTop: 8 }} />}
            {p.drop && (
              <Link href={`/key/drop/${p.drop.id}`} className="k-plain" style={{ display: "block", paddingTop: 6, fontSize: 12, fontWeight: 600, color: "#e6c780" }}>
                Open the Drop →
              </Link>
            )}
          </div>
          <div className="k-acts">
            <Reactions p={p} />
            <ReplyBox p={p} view={view} />
            <ReplyList p={p} />
          </div>
        </div>
      </li>
    );
  }
  if (p.mine) {
    const held = post.status === "flagged";
    return (
      <li id={`p-${post.id}`} className="flex justify-end">
        <div className="flex flex-col items-end" style={{ maxWidth: "82%", minWidth: 0, gap: 4 }}>
          <div style={{ maxWidth: "100%", background: "#141210", color: "#f2e8d5", borderRadius: "16px 4px 16px 16px", overflow: "hidden", fontSize: 14, lineHeight: "20px" }}>
            {post.imageUrl && <Photo url={post.imageUrl} label={post.topic} />}
            {(post.body || (post.topic && !post.imageUrl)) && (
              <div style={{ padding: "10px 12px", whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
                {post.topic && !post.imageUrl && <Tag topic={post.topic} onDark />}
                {post.body}
              </div>
            )}
          </div>
          {p.drop && (
            <Link href={`/key/drop/${p.drop.id}`} style={{ fontSize: 12, fontWeight: 600 }}>
              About the {p.drop.name} Drop →
            </Link>
          )}
          <span style={{ fontSize: 11, color: "#4f4840", textAlign: "right" }}>
            You · {postTime(at, now)}
            {held ? " · waiting for a quick review" : p.reactions ? ` · ${p.reactions} key ${p.reactions === 1 ? "reaction" : "reactions"}` : ""}
          </span>
          <ReplyList p={p} />
          {!held && <ReplyBox p={p} view={view} end />}
        </div>
      </li>
    );
  }
  return (
    <li id={`p-${post.id}`} className="flex" style={{ gap: 10 }}>
      <Avatar handle={p.author} />
      <div className="flex flex-1 flex-col items-start" style={{ minWidth: 0, gap: 4 }}>
        <div className="flex items-baseline" style={{ gap: 8, maxWidth: "100%" }}>
          <b style={{ fontSize: 13, minWidth: 0, overflowWrap: "anywhere" }}>{p.author}</b>
          <span style={{ flexShrink: 0, fontSize: 11, color: "#4f4840" }}>
            {p.authorRank ? `No. ${p.authorRank} · ` : ""}
            {postTime(at, now)}
          </span>
        </div>
        {post.imageUrl ? (
          <div style={{ alignSelf: "stretch", borderRadius: "4px 16px 16px 16px", overflow: "hidden", background: "#ece6dc" }}>
            <Photo url={post.imageUrl} label={post.topic} />
            {post.body && <div style={{ padding: "10px 12px", fontSize: 14, lineHeight: "20px", whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{post.body}</div>}
          </div>
        ) : (
          <div style={{ maxWidth: "100%", background: "#ece6dc", borderRadius: "4px 16px 16px 16px", padding: "10px 12px", fontSize: 14, lineHeight: "20px", whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
            {post.topic && <Tag topic={post.topic} />}
            {post.body}
          </div>
        )}
        {p.drop && (
          <Link href={`/key/drop/${p.drop.id}`} style={{ fontSize: 12, fontWeight: 600 }}>
            About the {p.drop.name} Drop →
          </Link>
        )}
        <div className="k-acts">
          <Reactions p={p} />
          <ReplyBox p={p} view={view} />
          <form action={reportLoungeAction} className="k-report">
            <input type="hidden" name="postId" value={post.id} />
            <input type="hidden" name="view" value={view} />
            <button type="submit" aria-label={`Report this post by ${p.author}`} style={{ height: 30, padding: "0 6px", border: 0, background: "none", color: "#4f4840", fontSize: 11, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 2 }}>
              Report
            </button>
          </form>
          <ReplyList p={p} />
        </div>
      </div>
    </li>
  );
}

/** The pinned post: a slim bar that stays at the top of the thread. Tap to open its Drop, or to read it in full. */
function PinnedBar({ pinned }: { pinned: FeedPost }) {
  const title = ((pinned.post.meta ?? {}) as { title?: string }).title;
  const who = pinned.post.kind === "member" ? pinned.author : "Laurel Bath House";
  const bar = { gap: 10, padding: "10px 12px", borderRadius: 16, background: "#141210", color: "#f2e8d5", boxShadow: "inset 0 0 0 1px #5a4520" } as const;
  // The strip the bar sits in: a hairline under it shows the messages scroll beneath.
  const strip = { flexShrink: 0, padding: "8px 12px", borderBottom: "1px solid #c6bcad" } as const;
  const inner: ReactNode = (
    <>
      <span className="k-gold k-ser flex items-center justify-center" aria-hidden="true" style={{ flexShrink: 0, width: 28, height: 28, borderRadius: 9999, fontSize: 14 }}>
        {pinned.post.kind === "member" ? (pinned.author ?? "@").replace("@", "")[0]?.toUpperCase() : "L"}
      </span>
      <span className="flex flex-1 flex-col" style={{ gap: 2, minWidth: 0 }}>
        <span className="flex items-center justify-between" style={{ gap: 8 }}>
          <Cap gold className="k-cap-b" style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            Pinned · {who}
          </Cap>
          <Pin />
        </span>
        <span className="k-clamp2" style={{ fontSize: 13, lineHeight: "18px", whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
          {title && pinned.post.body.startsWith(title) ? (
            <>
              <b>{title}</b>
              {pinned.post.body.slice(title.length)}
            </>
          ) : (
            pinned.post.body
          )}
          {pinned.drop && <b style={{ color: "#e6c780", fontWeight: 600 }}> Open the Drop →</b>}
        </span>
      </span>
    </>
  );
  if (pinned.drop) {
    return (
      <div className="k-kb-hide" style={strip}>
        <Link href={`/key/drop/${pinned.drop.id}`} className="k-plain flex items-start" style={bar}>
          {inner}
        </Link>
      </div>
    );
  }
  return (
    <details className="k-kb-hide" style={strip}>
      <summary className="flex items-start" style={bar}>
        {inner}
      </summary>
    </details>
  );
}

/**
 * The Lounge: the army's group thread (in-app, not realtime). Messages run
 * oldest to newest and the screen opens at the newest one; the composer stays
 * at the bottom above the tab bar. Opening it clears the badge.
 */
export default async function LoungePage({ searchParams }: { searchParams: Promise<{ topic?: string; n?: string; since?: string; err?: string; held?: string; reported?: string }> }) {
  const { member } = await requireKeyMember();
  // The filter (Dec 8 2026): a paused member's note, or the VIP List celebration line, above the composer.
  const memberLine = member.status === "paused" ? <PausedNote reason={member.pauseReason} /> : showVipCelebration(member) ? <VipCelebration /> : null;
  const sp = await searchParams;
  const now = new Date();
  const topic = (KEY_CONFIG.lounge.topics as readonly string[]).includes(sp.topic ?? "") ? (sp.topic as string) : null;
  const limit = feedLimit(sp.n);
  const since = visitSince(sp.since, member.loungeSeenAt ?? member.joinedAt, now);
  const [feed, stats, drop] = await Promise.all([loungeFeed(member, topic, limit), loungeStats(), getOpenDrop()]);
  await markLoungeSeen(member.id);
  const marker = unreadMarker(
    feed.posts.map((p) => ({ at: p.post.publishedAt ?? p.post.createdAt, mine: p.mine })),
    since,
  );
  // While there is a "new" line, links inside the thread keep it where it is.
  const keep = marker ? since.getTime() : null;
  const view = loungeHref({ topic, n: limit, since: keep });
  const newest = feed.posts[feed.posts.length - 1];
  const pinned = feed.pinned;

  return (
    <KeyShell active="/key/lounge" fixed>
      <section className="k-top flex flex-col" style={{ flexShrink: 0, padding: "6px 16px 12px", gap: 8 }}>
        <div className="flex items-center" style={{ gap: 2 }}>
          <BackLink href="/key" label="Back to Home" light />
          <h1 className="k-ser" style={{ flex: 1, minWidth: 0, fontSize: 30, lineHeight: "44px", whiteSpace: "nowrap" }}>
            The <span className="k-it">Lounge.</span>
          </h1>
          <Link href="/key/army" className="k-cap k-goldt k-plain flex items-center" style={{ flexShrink: 0, height: 44, color: "transparent" }}>
            Leaderboard →
          </Link>
        </div>
        <span className="k-kb-hide" style={{ marginTop: -8, fontSize: 12, lineHeight: "16px", color: "#cfc5b4" }}>
          The whole army, one room{stats.activeToday ? ` · ${stats.activeToday} here today` : ""}
        </span>
        <nav aria-label="Topics" className="k-kb-hide flex" style={{ gap: 6, overflowX: "auto" }}>
          <Link href={loungeHref({ since: keep })} className="k-topic" aria-current={topic === null ? "true" : undefined}>
            All
          </Link>
          {KEY_CONFIG.lounge.topics.map((t) => (
            <Link key={t} href={loungeHref({ topic: t, since: keep })} className="k-topic" aria-current={topic === t ? "true" : undefined}>
              {t}
            </Link>
          ))}
        </nav>
      </section>

      {pinned && <PinnedBar pinned={pinned} />}

      <ThreadScroll bottomKey={newest?.mine ? newest.post.id : ""} keepHref={keep ? view : null}>
        <div className="flex flex-col" style={{ padding: "12px 12px 14px", gap: 14, margin: feed.posts.length ? undefined : "auto 0" }}>
          {feed.hasMore && limit < KEY_CONFIG.lounge.feedMax && (
            <Link href={loungeHref({ topic, n: limit + KEY_CONFIG.lounge.feedSize, since: keep })} scroll={false} replace prefetch={false} className="k-earlier k-plain">
              Load earlier
            </Link>
          )}
          {feed.posts.length ? (
            <ol className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none", gap: 14 }}>
              {feed.posts.map((p, i) => (
                <FeedRow key={p.post.id} marker={marker && marker.index === i ? `${marker.count}${i === 0 && feed.hasMore ? "+" : ""} new` : null}>
                  <Item p={p} now={now} view={view} />
                </FeedRow>
              ))}
            </ol>
          ) : (
            <p className="text-center" style={{ margin: 0, padding: "40px 12px", fontSize: 14, lineHeight: "20px", color: "#4f4840" }}>
              {topic ? `Nothing under ${topic} yet. Be the first.` : "Quiet in here. Say hi, or share the hook that's working for you."}
            </p>
          )}
        </div>
      </ThreadScroll>

      {(sp.err || sp.held || sp.reported || memberLine) && (
        <div className="flex flex-col" style={{ flexShrink: 0, padding: "0 12px 8px", gap: 8 }}>
          {memberLine}
          {sp.err && <Notice tone="warn">{sp.err === "photo" ? "That photo is too big or not an image." : sp.err}</Notice>}
          {sp.held && <Notice>Your post is waiting for a quick review before the army sees it.</Notice>}
          {sp.reported && <Notice tone="ok">Thanks. We pulled that post aside and will take a look.</Notice>}
        </div>
      )}

      <Composer action={sendLoungeAction} view={loungeHref({ topic, n: limit })} topics={KEY_CONFIG.lounge.topics} viewTopic={topic} drop={drop ? { id: drop.id, name: drop.name } : null} maxChars={KEY_CONFIG.lounge.maxPostChars} />
    </KeyShell>
  );
}

/** A message, with the "N new" line drawn straight above it when it is the first unread one. */
function FeedRow({ marker, children }: { marker: string | null; children: ReactNode }) {
  if (!marker) return <>{children}</>;
  return (
    <>
      <li id="new" className="k-new k-cap k-cap-b">
        {marker}
      </li>
      {children}
    </>
  );
}
