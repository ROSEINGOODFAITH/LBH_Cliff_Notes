import "./posts.css";
import Link from "next/link";
import type { ReactNode } from "react";
import { BackLink, KeyShell, LinkText } from "@/components/key/key-ui";
import { CopyButton } from "@/components/key/key-client";
import { IconBottle, IconCamera, IconCheck, IconChevron, IconClips, IconClock, IconCoin, IconGift, IconInstagram, IconLink, IconOpen, IconPencil, IconPot, IconPower, IconReceipt, IconTag, IconTikTok, KeyIconDefs } from "@/components/key/key-icons";
import { KEY_CONFIG } from "@/lib/key/config";
import { formatMoney } from "@/lib/key/money";
import { requireKeyMember } from "@/lib/key/session";
import { keyDay } from "@/lib/key/time";
import { loungeUnread } from "@/lib/key/lounge-service";
import { displayLink, fullLink, receiptLink, wordOfSlug } from "@/lib/key/vanity";
import { canEndLink, canResumeLink, captionSnippet, mainIsBest, POST_STATE_LABEL, POSTS_PAGE_SIZE, postDay, postLinkState, postsHref, postsView, REVIEW_STEPS, reviewStage, reviewStepState, safePostUrl, type PostsView } from "@/lib/key/posts";
import { listMemberPostRows, memberPostByNumber, memberPostsOverview, type MemberPostRow, type PostSplit, type PostStats } from "@/lib/key/posts-service";
import { mainLink, type KeyLink } from "@/lib/key/service";
import { memberHeldSalesCount } from "@/lib/key/sales-service";
import { heldSalesLine } from "@/lib/key/leak";
import { resumePostLinkAction } from "./actions";
import { EndLink } from "./end-link";
import { AdRightsCard } from "./ad-rights-card";
import { adRightsPrice } from "@/lib/key/ad-rights";
import { memberAdRights } from "@/lib/key/ad-rights-service";

export const dynamic = "force-dynamic";

const count = (v: number) => v.toLocaleString("en-US");

const ERR: Record<string, string> = {
  not_found: "We couldn't find that post.",
  no_link: "That post has no link.",
  main: "Your main link can't be ended here.",
  not_live: "That link has already stopped.",
  not_yours: "Laurel Bath House turned that link off. Message us in The Lounge.",
  expired: "That code has reached its end date, so it can't be turned back on.",
  shopify: "We couldn't turn it back on. Try again in a minute.",
};

/** A big serif number that steps down in size so long amounts still fit a third-width cell. */
function sumSize(text: string): number {
  const len = text.length;
  return len <= 3 ? 38 : len === 4 ? 34 : len === 5 ? 28 : len === 6 ? 24 : 20;
}

function Seg({ label, items }: { label: string; items: Array<{ href: string; on: boolean; text: string; count?: number }> }) {
  return (
    <nav aria-label={label} className="p-seg">
      {items.map((i) => (
        <Link key={i.text} href={i.href} scroll={false} replace aria-current={i.on ? "true" : undefined}>
          {i.text}
          {i.count !== undefined && <span className="p-count">{count(i.count)}</span>}
        </Link>
      ))}
    </nav>
  );
}

/** The four review steps, drawn the way the Submit tracker draws them. */
function ReviewSteps({ stage }: { stage: number }) {
  return (
    <ol aria-label="Review status" className="p-steps">
      {REVIEW_STEPS.map((name, i) => {
        const st = reviewStepState(i + 1, stage);
        const now = st === "now";
        const done = st === "done";
        return (
          <li key={name}>
            <div className={now ? "k-gold" : ""} style={{ height: 3, borderRadius: 3, background: now ? undefined : done ? "#1a1714" : "#b9ae9e" }} />
            <span style={{ fontSize: 13, fontWeight: 600, color: now ? "#8a6420" : done ? "#1a1714" : "#4f4840" }}>{name}</span>
            <span style={{ fontSize: 11, color: "#4f4840" }}>{now ? "Now" : done ? "Done" : st === "next" ? "Next" : "—"}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Where the sales came from: the Submit tracker's two rows (orders, Ulta receipts), with what each earned. */
function SaleLines({ stats }: { stats: PostStats }) {
  return (
    <>
      <div className="p-sale">
        <IconLink label="Your link" quiet size={20} tone="deep" />
        <span className="p-sale-what">
          <b>Ordered</b>
          <span>Link or code</span>
        </span>
        <span className="p-sale-n">
          <span className="k-ser">
            {count(stats.ordered)}
            <span className="k-sr"> {stats.ordered === 1 ? "order" : "orders"},</span>
          </span>
          <em>{formatMoney(stats.orderedCents)}</em>
        </span>
      </div>
      <div className="p-sale">
        <IconReceipt label="Ulta receipt" quiet size={20} tone="deep" />
        <span className="p-sale-what">
          <b>
            Ulta receipts <span className="p-tag">Ulta bonus</span>
          </b>
          <span>Fans uploaded their receipt</span>
        </span>
        <span className="p-sale-n">
          <span className="k-ser">
            {count(stats.receipts)}
            <span className="k-sr"> {stats.receipts === 1 ? "receipt" : "receipts"},</span>
          </span>
          <em>{formatMoney(stats.receiptCents)}</em>
        </span>
      </div>
    </>
  );
}

function CopyLine({ icon, label, shown, text }: { icon: ReactNode; label: string; shown: ReactNode; text: string }) {
  return (
    <div className="p-line">
      {icon}
      <span className="p-copy">
        <span className="k-cap">{label}</span>
        <span className="k-mono">{shown}</span>
      </span>
      <CopyButton text={text} label="Copy" className="k-pill k-pill-sm p-copy-btn">
        <span className="k-sr">{label}: </span>
      </CopyButton>
    </div>
  );
}

/** One post: a compact row (platforms, date, status, Bottles Sold, earned) that opens in place. */
function PostRow({ row, word, view, now, open }: { row: MemberPostRow; word: string; view: PostsView; now: Date; open: boolean }) {
  const { post, link, stats, split, inStore } = row;
  const state = postLinkState(link, now);
  const live = state === "live";
  const tiktok = post.tiktokLocked ? safePostUrl(post.tiktokUrl) : null;
  const insta = post.igLocked ? safePostUrl(post.igUrl) : null;
  const caption = captionSnippet(post.adCheck);
  // One short tag after the status: the caption's first words when we have them (it tells posts apart best), else the Drop.
  const what = caption ? `“${caption}”` : row.dropName;
  const longCaption = captionSnippet(post.adCheck, 90);
  const stage = reviewStage({ anyPaid: stats.anyPaid, bottles: stats.bottles, status: post.status, adFlag: post.adFlag, anyLocked: post.tiktokLocked || post.igLocked });
  const receiptUrl = receiptLink(word, post.postNumber);
  const hidden = { tab: view.tab, sort: view.sort, n: view.n };
  const stops = !link
    ? null
    : state === "live"
      ? link.expiresAt
        ? { label: "Code works until", value: keyDay(link.expiresAt) }
        : null
      : state === "expired"
        ? { label: "Code stopped", value: link.expiresAt ? keyDay(link.expiresAt) : "" }
        : { label: state === "ended_by_you" ? "Ended by you" : "Turned off by Laurel Bath House", value: link.disabledAt ? keyDay(link.disabledAt) : "" };

  return (
    <details id={`post-${post.postNumber}`} name="post-row" className={`p-row ${row.best ? "is-best" : ""}`} open={open}>
      <summary>
        <span className={`p-plats ${tiktok && insta ? "is-two" : ""}`}>
          {row.best && (
            <span className="p-best">
              Best<span className="k-sr">: most {KEY_CONFIG.terms.metric}. </span>
            </span>
          )}
          {tiktok && (
            <span className="p-plat">
              <IconTikTok label="TikTok" size={insta ? 15 : 19} />
            </span>
          )}
          {insta && (
            <span className="p-plat">
              <IconInstagram label="Instagram" size={tiktok ? 15 : 19} />
            </span>
          )}
          {!tiktok && !insta && (
            <span className="p-plat">
              <IconLink label="No post link yet" size={19} />
            </span>
          )}
        </span>
        <span className="p-text">
          <span className="p-label">
            {postDay(post.submittedAt ?? post.createdAt, now)} · Post {post.postNumber}
          </span>
          <span className="p-sub">
            <span className={`p-state ${live ? "" : "is-off"}`}>
              <span aria-hidden="true" className={`p-dot ${live ? "" : "is-off"}`} />
              {POST_STATE_LABEL[state]}
            </span>
            {what && <span className="p-what">· {what}</span>}
          </span>
        </span>
        <span className="p-nums">
          <span className="p-n">
            <IconBottle label={KEY_CONFIG.terms.metric} quiet size={16} tone="deep" />
            {count(stats.bottles)}
            <span className="k-sr"> {KEY_CONFIG.terms.metric},</span>
          </span>
          <span className="p-cash">
            {formatMoney(stats.cashCents)}
            <span className="k-sr"> earned</span>
          </span>
        </span>
        <IconChevron label="More" quiet size={18} tone="current" className="p-chev" style={{ color: "#8a6420" }} />
      </summary>

      <div className="p-body">
        {(row.dropName || longCaption) && (
          <div className="p-about">
            {row.dropName && <span className="k-cap k-cap-b">{row.dropName} Drop</span>}
            {longCaption && <q>{longCaption}</q>}
          </div>
        )}
        <SaleLines stats={stats} />
        {inStore && (
          <div className="p-sale">
            <IconCamera label="In-store video" quiet size={20} tone="deep" />
            <span className="p-sale-what">
              <b>In-store video</b>
              <span>
                {inStore.status === "approved" ? "Approved" : inStore.status === "requested" ? "Sent for approval" : "Declined"}
                {inStore.status === "declined" && inStore.declineReason ? ` · ${inStore.declineReason}` : ""}
              </span>
            </span>
            {split.videoCents > 0 && (
              <span className="p-sale-n">
                <em>{formatMoney(split.videoCents)}</em>
              </span>
            )}
          </div>
        )}

        {split.rightsCents > 0 && (
          <div className="p-sale">
            <IconCoin label="Ad rights" quiet size={20} tone="deep" />
            <span className="p-sale-what">
              <b>Ad rights</b>
              <span>Laurel Bath House can run this as an ad</span>
            </span>
            <span className="p-sale-n">
              <em>{formatMoney(split.rightsCents)}</em>
            </span>
          </div>
        )}

        <CopyLine icon={<IconLink label="Link" quiet size={20} tone="deep" />} label="Link" shown={<LinkText link={displayLink(word, post.postNumber)} />} text={fullLink(word, post.postNumber)} />
        {link && <CopyLine icon={<IconTag label="Code" quiet size={20} tone="deep" />} label="Code" shown={link.code} text={link.code} />}
        <CopyLine icon={<IconReceipt label="Ulta receipt link" quiet size={20} tone="deep" />} label="Ulta receipt link" shown={receiptUrl.replace(/^https?:\/\//, "")} text={receiptUrl} />

        {stops && (
          <div className="p-line">
            <IconClock label={stops.label} quiet size={20} tone="deep" />
            <span>{stops.label}</span>
            <span className="p-val">{stops.value}</span>
          </div>
        )}
        {state === "expired" && <p style={{ padding: "0 0 10px 30px", fontSize: 13, color: "#4f4840" }}>Your link still counts.</p>}

        {(tiktok || insta) && (
          <div className="p-line" style={{ flexWrap: "wrap", gap: 8, padding: "8px 0" }}>
            {tiktok && (
              <a href={tiktok} target="_blank" rel="noopener noreferrer" className="p-open">
                <IconTikTok label="TikTok" quiet size={18} tone="deep" />
                TikTok
                <IconOpen label="Opens TikTok" size={15} tone="current" style={{ color: "#8a6420" }} />
              </a>
            )}
            {insta && (
              <a href={insta} target="_blank" rel="noopener noreferrer" className="p-open">
                <IconInstagram label="Instagram" quiet size={18} tone="deep" />
                Instagram
                <IconOpen label="Opens Instagram" size={15} tone="current" style={{ color: "#8a6420" }} />
              </a>
            )}
          </div>
        )}

        <ReviewSteps stage={stage} />
        {post.adFlag === false && (
          <p style={{ paddingBottom: 12 }}>
            <span className="k-fix">Add #ad to your caption</span>
          </p>
        )}

        <div className="p-acts">
          <Link href={`/key/submit?post=${post.postNumber}`} className="p-btn">
            <IconPencil label="Edit" quiet size={18} tone="current" />
            Edit
          </Link>
          {canEndLink(link, now) && link && <EndLink postId={post.id} link={displayLink(word, post.postNumber)} code={link.code} until={link.expiresAt ? keyDay(link.expiresAt) : null} view={hidden} />}
          {canResumeLink(link, now) && (
            <form action={resumePostLinkAction}>
              <input type="hidden" name="postId" value={post.id} />
              <input type="hidden" name="tab" value={view.tab} />
              <input type="hidden" name="sort" value={view.sort} />
              <input type="hidden" name="n" value={view.n} />
              <button type="submit" className="p-btn p-btn-on">
                <IconPower label="Turn back on" quiet size={18} tone="current" />
                Turn back on
              </button>
            </form>
          )}
        </div>
      </div>
    </details>
  );
}

/**
 * The creator's main link and code (the one in her bio, not tied to a post),
 * pinned first. It holds every sale that is not on a post: orders through the
 * main link or code, and Ulta receipts sent on her general receipt page. Not
 * a post, so no review steps, no Edit and no End link.
 */
function MainRow({ word, link, stats, split, best, now, open }: { word: string; link: KeyLink | null; stats: PostStats; split: PostSplit; best: boolean; now: Date; open: boolean }) {
  // No live row for the main link means Laurel Bath House switched the code off (or is replacing it).
  const state = link ? postLinkState(link, now) : "ended";
  const live = state === "live";
  // Shown only while there is a live main code: a carried-over code is not the word in capitals, so there is nothing safe to guess once it is off.
  const code = link?.code ?? null;
  const receiptUrl = receiptLink(word);
  return (
    <details id="post-main" name="post-row" className={`p-row is-main ${best ? "is-best" : ""}`} open={open}>
      <summary>
        <span className="p-plats">
          {best && (
            <span className="p-best">
              Best<span className="k-sr">: most {KEY_CONFIG.terms.metric}. </span>
            </span>
          )}
          <span className="p-plat">
            <IconLink label="Main link" quiet size={19} />
          </span>
        </span>
        <span className="p-text">
          <span className="p-label">
            Main link{live && <span className="p-always">Always on</span>}
          </span>
          <span className="p-sub">
            <span className={`p-state ${live ? "" : "is-off"}`}>
              <span aria-hidden="true" className={`p-dot ${live ? "" : "is-off"}`} />
              {POST_STATE_LABEL[state]}
            </span>
            {code && <span className="p-what">· {code}</span>}
          </span>
        </span>
        <span className="p-nums">
          <span className="p-n">
            <IconBottle label={KEY_CONFIG.terms.metric} quiet size={16} tone="deep" />
            {count(stats.bottles)}
            <span className="k-sr"> {KEY_CONFIG.terms.metric},</span>
          </span>
          <span className="p-cash">
            {formatMoney(stats.cashCents)}
            <span className="k-sr"> earned</span>
          </span>
        </span>
        <IconChevron label="More" quiet size={18} tone="current" className="p-chev" style={{ color: "#8a6420" }} />
      </summary>

      <div className="p-body">
        <SaleLines stats={stats} />
        {split.videoCents > 0 && (
          <div className="p-sale">
            <IconCamera label="In-store video" quiet size={20} tone="deep" />
            <span className="p-sale-what">
              <b>In-store video</b>
              <span>Approved</span>
            </span>
            <span className="p-sale-n">
              <em>{formatMoney(split.videoCents)}</em>
            </span>
          </div>
        )}
        <CopyLine icon={<IconLink label="Link" quiet size={20} tone="deep" />} label="Link" shown={<LinkText link={displayLink(word)} />} text={fullLink(word)} />
        {link ? (
          <CopyLine icon={<IconTag label="Code" quiet size={20} tone="deep" />} label="Code" shown={link.code} text={link.code} />
        ) : (
          <p style={{ padding: "10px 0 12px", borderTop: "1px solid var(--k-line-2)", fontSize: 13, color: "#4f4840" }}>Your code is being replaced. Your link still works.</p>
        )}
        <CopyLine icon={<IconReceipt label="Ulta receipt link" quiet size={20} tone="deep" />} label="Ulta receipt link" shown={receiptUrl.replace(/^https?:\/\//, "")} text={receiptUrl} />
      </div>
    </details>
  );
}

/**
 * My posts: the creator's main link, then every post she has made, best
 * seller first, each with its own Bottles Sold and earnings. Live = the link
 * and code still work. The numbers are sales (orders and Ulta receipts).
 *
 * The header adds up everything shown. With All selected, Bottles is Home's
 * "All time" Bottles Sold and Earned is Home's "Earned": the Main link row
 * carries the sales no post has, and the two bonuses Home lists on their own
 * lines (Quarterly Bonus, invite credit) sit in a Bonuses block under the list.
 */
export default async function PostsPage({ searchParams }: { searchParams: Promise<{ tab?: string; sort?: string; n?: string; open?: string; ended?: string; on?: string; err?: string }> }) {
  const { member } = await requireKeyMember();
  const sp = await searchParams;
  const now = new Date();
  const [over, lounge, main, held, rights] = await Promise.all([memberPostsOverview(member.id, now), loungeUnread(member), mainLink(member), memberHeldSalesCount(member.id).catch(() => 0), memberAdRights(member.id)]);
  /** Their sales held for review: a count only, never an amount. Not in the numbers above until approved. */
  const heldLine = heldSalesLine(held);
  // No tab asked for: open on Live, or on All when no post is live.
  const view = postsView(sp, over.live.count > 0 ? "live" : "all");
  const [{ rows, more, top }, endedPost] = await Promise.all([listMemberPostRows(member.id, { tab: view.tab, sort: view.sort, limit: view.n, now }), sp.ended ? memberPostByNumber(member.id, sp.ended) : Promise.resolve(null)]);
  const word = member.vanity ?? "";
  const header = view.tab === "live" ? over.header.live : over.header.all;
  const earned = formatMoney(header.cashCents);
  const onPost = sp.on && /^\d{1,5}$/.test(sp.on) ? sp.on : null;
  const hasPosts = over.all.count > 0;
  const mainBest = Boolean(word) && mainIsBest(over.main.stats, top);
  const scope = view.tab === "live" ? "main link and live posts" : "everything";
  const bonusLines = view.tab === "all" ? [
    { key: "pot", icon: <IconPot label="Quarterly Bonus" quiet size={20} tone="deep" />, label: "Quarterly Bonus", cents: over.bonuses.quarterlyCents },
    { key: "invite", icon: <IconGift label="Invite bonus" quiet size={20} tone="deep" />, label: "Invite bonus", cents: over.bonuses.inviteCashCents },
    { key: "invite-credit", icon: <IconGift label="Invite bonus" quiet size={20} tone="deep" />, label: "Invite bonus · store credit", cents: over.bonuses.inviteCreditCents },
  ].filter((b) => b.cents > 0) : [];

  return (
    <KeyShell loungeNew={lounge.count}>
      <KeyIconDefs />
      <section className="k-top flex flex-col" style={{ padding: "20px 24px 22px", gap: 14 }}>
        <div className="flex items-center justify-between">
          <BackLink href="/key" label="Back to Home" light />
          <IconClips label="My posts" quiet size={22} />
        </div>
        <h1 className="k-ser" style={{ fontSize: 42, lineHeight: "44px", color: "#f2e8d5" }}>
          My <span className="k-it">posts.</span>
        </h1>
        {(hasPosts || word) && (
          <ul aria-label="Summary" className="p-sum">
            <li>
              <span className="p-sum-i">
                <span aria-hidden="true" className={`p-dot ${over.live.count ? "" : "is-off"}`} style={{ width: 10, height: 10, marginLeft: 3 }} />
              </span>
              <span className="p-sum-n" style={{ fontSize: sumSize(count(over.live.count)) }}>
                {count(over.live.count)}
              </span>
              <span className="p-sum-l">
                Live<span className="k-sr"> posts</span>
              </span>
            </li>
            <li>
              <span className="p-sum-i">
                <IconBottle label={KEY_CONFIG.terms.metric} quiet size={22} />
              </span>
              <span className="p-sum-n" style={{ fontSize: sumSize(count(header.bottles)) }}>
                {count(header.bottles)}
              </span>
              <span className="p-sum-l">
                Bottles<span className="k-sr"> Sold, {scope}</span>
              </span>
            </li>
            <li>
              <span className="p-sum-i">
                <IconCoin label="Earned" quiet size={22} />
              </span>
              <span className="p-sum-n k-goldt" style={{ fontSize: sumSize(earned) }}>
                {earned}
              </span>
              <span className="p-sum-l">
                Earned<span className="k-sr">, {scope}</span>
              </span>
            </li>
          </ul>
        )}
        {heldLine && (
          <p id="p-held" style={{ margin: "-4px 0 0", fontSize: 12, lineHeight: "16px", color: "#b3a998" }}>
            {heldLine}
          </p>
        )}
        {hasPosts && (
          <div className="p-ctl">
            <Seg
              label="Which posts"
              items={[
                { href: postsHref({ tab: "live", sort: view.sort }), on: view.tab === "live", text: "Live", count: over.live.count },
                { href: postsHref({ tab: "all", sort: view.sort }), on: view.tab === "all", text: "All", count: over.all.count },
              ]}
            />
            <Seg
              label="Sort"
              items={[
                { href: postsHref({ tab: view.tab, sort: "best", n: view.n }), on: view.sort === "best", text: "Best" },
                { href: postsHref({ tab: view.tab, sort: "new", n: view.n }), on: view.sort === "new", text: "Newest" },
              ]}
            />
          </div>
        )}
      </section>

      <main className="flex flex-1 flex-col" style={{ padding: "18px 24px 24px", gap: 14 }}>
        {endedPost && (
          <div role="status" className="p-note">
            <IconPower label="Ended" quiet size={20} tone="deep" />
            <span>Post {endedPost.postNumber} link ended.</span>
            <form action={resumePostLinkAction}>
              <input type="hidden" name="postId" value={endedPost.id} />
              <input type="hidden" name="tab" value={view.tab} />
              <input type="hidden" name="sort" value={view.sort} />
              <input type="hidden" name="n" value={view.n} />
              <button type="submit" className="k-link">
                Turn back on
              </button>
            </form>
          </div>
        )}
        {onPost && (
          <div role="status" className="p-note">
            <IconCheck label="Done" quiet size={20} tone="deep" />
            <span>Post {onPost} is live again.</span>
          </div>
        )}
        {sp.err && (
          <div role="alert" className="p-note is-warn">
            {ERR[sp.err] ?? "Something went wrong. Try again."}
          </div>
        )}

        {rights.map(({ r, postNumber }) => (
          <AdRightsCard key={r.id} offer={{ id: r.id, status: r.status, price: adRightsPrice(r.priceCents), months: r.months, postNumber, terms: r.terms.split("\n"), hasFile: Boolean(r.fileUrl), fileNote: r.fileNote, until: r.endsAt ? keyDay(r.endsAt) : null }} />
        ))}

        {(word || rows.length > 0) && (
          <section aria-label={view.tab === "live" ? "Main link and live posts" : "Main link and all posts"} className="p-list">
            {word && <MainRow word={word} link={main} stats={over.main.stats} split={over.main.split} best={mainBest} now={now} open={sp.open === "main"} />}
            {rows.map((r) => (
              <PostRow key={r.post.id} row={mainBest ? { ...r, best: false } : r} word={wordOfSlug(r.link?.slug, word)} view={view} now={now} open={sp.open === String(r.post.postNumber)} />
            ))}
          </section>
        )}
        {more && (
          <Link href={postsHref({ ...view, n: view.n + POSTS_PAGE_SIZE })} scroll={false} replace className="p-more">
            Load more
          </Link>
        )}

        {!hasPosts ? (
          <section className="p-empty">
            <span className="p-orb">
              <IconClips label="My posts" quiet size={26} />
            </span>
            <p style={{ fontSize: 16 }}>No posts yet.</p>
            <Link href="/key/submit" className="k-pill k-gold k-pill-gold">
              Add your first post
            </Link>
          </section>
        ) : rows.length === 0 ? (
          <section className="p-empty">
            <p style={{ fontSize: 16 }}>No live posts right now.</p>
            <Link href="/key/submit" className="k-pill k-gold k-pill-gold">
              Add a post
            </Link>
          </section>
        ) : null}

        {bonusLines.length > 0 && (
          <section aria-label="Bonuses" className="flex flex-col" style={{ gap: 8 }}>
            <span className="k-cap k-cap-b k-mute" style={{ padding: "4px 14px 0" }}>
              Bonuses
            </span>
            <div className="p-list p-bonus">
              {bonusLines.map((b) => (
                <div key={b.key} className="p-line">
                  {b.icon}
                  <span>{b.label}</span>
                  <span className="p-val">{formatMoney(b.cents)}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </KeyShell>
  );
}
