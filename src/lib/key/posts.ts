/**
 * MY POSTS — pure rules for the creator's list of posts (/key/posts). No DB.
 *
 * What a post's link is doing right now (live / ended by you / ended / expired),
 * how the list is ordered, which post is "Best", the review steps, and the
 * page's URL. The numbers themselves (Bottles Sold, earned) come from
 * posts-service.ts and use the same definitions as the Submit tracker.
 *
 * This page measures SALES. The app cannot see views, likes or reach, so
 * nothing here names them.
 *
 * Unit tested in tests/key-posts.test.ts.
 */
import { keyDay, keyIsoDay } from "./time";

/* ------------------------------------------------------------- link state */

/** `disabled_reason` on key_links when the creator ended the link herself (the admin's are "disabled" and "rotated"). */
export const ENDED_BY_MEMBER = "member";

export interface LinkLife {
  postNumber?: number | null;
  expiresAt: Date | null;
  disabledAt: Date | null;
  disabledReason: string | null;
}

/**
 * live          the link and code still work
 * ended_by_you  the creator ended it here
 * ended         Laurel Bath House switched it off
 * expired       the code reached its normal end date
 * none          the post never got a link
 */
export type PostLinkState = "live" | "ended_by_you" | "ended" | "expired" | "none";

/** Same rule as the Submit tracker's "code live" check and leak.ts codeStateAt: switched off wins over expired. */
export function postLinkState(link: LinkLife | null | undefined, now: Date): PostLinkState {
  if (!link) return "none";
  if (link.disabledAt) return link.disabledReason === ENDED_BY_MEMBER ? "ended_by_you" : "ended";
  if (link.expiresAt && link.expiresAt.getTime() <= now.getTime()) return "expired";
  return "live";
}

export const POST_STATE_LABEL: Record<PostLinkState, string> = {
  live: "Live",
  ended_by_you: "Ended by you",
  ended: "Ended",
  expired: "Expired",
  none: "No link",
};

/** Only a live per-post link can be ended here. The creator's main link (no post number) never can. */
export function canEndLink(link: LinkLife | null | undefined, now: Date): boolean {
  return Boolean(link && link.postNumber && postLinkState(link, now) === "live");
}

/**
 * "Turn back on": only a link the creator ended herself, and only while the
 * code has not reached its normal end date. A link Laurel Bath House switched
 * off stays off.
 */
export function canResumeLink(link: LinkLife | null | undefined, now: Date): boolean {
  if (!link || !link.postNumber || !link.disabledAt || link.disabledReason !== ENDED_BY_MEMBER) return false;
  return !link.expiresAt || link.expiresAt.getTime() > now.getTime();
}

/* ---------------------------------------------------------------- sorting */

export type PostsTab = "live" | "all";
export type PostsSort = "best" | "new";

export interface Sortable {
  postNumber: number;
  bottles: number;
  cashCents: number;
}

/** "Best": most Bottles Sold first; ties go to the one that earned more, then the newer post. "Newest": newest post first. */
export function comparePosts(sort: PostsSort): (a: Sortable, b: Sortable) => number {
  if (sort === "new") return (a, b) => b.postNumber - a.postNumber;
  return (a, b) => b.bottles - a.bottles || b.cashCents - a.cashCents || b.postNumber - a.postNumber;
}

/** The post that gets the "Best" marker: first in "Best" order, and only if it has sold at least one bottle. */
export function bestPost<T extends Sortable>(posts: T[]): T | null {
  const top = [...posts].sort(comparePosts("best"))[0];
  return top && top.bottles > 0 ? top : null;
}

/* ------------------------------------------------------------ adding up */

export interface SalesTotals {
  bottles: number;
  cashCents: number;
}

/**
 * The header tiles for a tab: everything shown in it, added up.
 *   Live = the Main link row + the live posts.
 *   All  = the Main link row + every post, plus (in Earned only) the bonuses
 *          listed under the list, so All equals what Home shows.
 * Bonuses are not sales: they never add bottles and never count in Live.
 */
export function postsHeader(tab: PostsTab, parts: { live: SalesTotals; all: SalesTotals; main: SalesTotals; bonusCents: number }): SalesTotals {
  const posts = tab === "live" ? parts.live : parts.all;
  return { bottles: posts.bottles + parts.main.bottles, cashCents: posts.cashCents + parts.main.cashCents + (tab === "all" ? parts.bonusCents : 0) };
}

/** The Main link row takes "Best" only when it truly outsold every post in the tab (a full tie goes to the post). */
export function mainIsBest(main: SalesTotals, topPost: SalesTotals | null): boolean {
  if (main.bottles <= 0) return false;
  if (!topPost) return true;
  return comparePosts("best")({ postNumber: 0, ...main }, { postNumber: 1, ...topPost }) < 0;
}

/* ----------------------------------------------------------- review steps */

export const REVIEW_STEPS = ["Received", "Checked", "Earning", "Paid"] as const;

/**
 * Where a post is in review, 0–4 (0 = nothing submitted yet). The same rule
 * the Submit tracker uses: paid → 4, any Bottle Sold → 3, approved or #ad
 * checked → 2, a link submitted → 1.
 */
export function reviewStage(p: { anyPaid: boolean; bottles: number; status: string; adFlag: boolean | null; anyLocked: boolean }): 0 | 1 | 2 | 3 | 4 {
  return p.anyPaid ? 4 : p.bottles > 0 ? 3 : p.status === "approved" || p.adFlag !== null ? 2 : p.anyLocked ? 1 : 0;
}

/** How one step reads on the strip, as on the Submit tracker: "Earning" is "Now" while it is the current step. */
export function reviewStepState(step: number, stage: number): "now" | "done" | "next" | "later" {
  const now = step === 3 && stage === 3;
  if (now) return "now";
  if (step < stage || step === stage) return "done";
  return stage + 1 === step ? "next" : "later";
}

/* ------------------------------------------------------------------ words */

/** "Dec 2" (Pacific), with the year once it is not this year: "Dec 2, 2025". */
export function postDay(at: Date, now: Date = new Date()): string {
  const year = keyIsoDay(at).slice(0, 4);
  return year === keyIsoDay(now).slice(0, 4) ? keyDay(at) : `${keyDay(at)}, ${year}`;
}

/** The first few words of a stored caption (from the #ad check), or null when there is none. */
export function captionSnippet(adCheck: unknown, max = 28): string | null {
  const checks = (adCheck ?? {}) as Record<string, { caption?: string | null } | undefined>;
  const raw = [checks.tiktok?.caption, checks.instagram?.caption].find((c) => typeof c === "string" && c.trim().length > 0);
  if (!raw) return null;
  const text = raw.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const at = cut.lastIndexOf(" ");
  return `${cut.slice(0, at > 10 ? at : max).replace(/[\s.,;:!?#-]+$/, "")}…`;
}

/** The public Ulta receipt page for one post: /r/jules/3 (the post number is what ties a receipt to the post). The older /r/jules?p=3 still works. */
export function receiptPath(word: string, postNumber: number): string {
  return `/r/${word}/${postNumber}`;
}

/** Only http(s) links are ever rendered as links. */
export function safePostUrl(url: string | null | undefined): string | null {
  return url && /^https?:\/\//i.test(url.trim()) ? url.trim() : null;
}

/* -------------------------------------------------------------------- URL */

export const POSTS_PAGE_SIZE = 20;
export const POSTS_MAX_SHOWN = 1000;

export interface PostsView {
  tab: PostsTab;
  sort: PostsSort;
  /** How many rows are loaded ("Load more" adds a page). */
  n: number;
}

/** How many rows to load: whole pages, at least one, never more than the cap. */
export function postsLimit(raw: unknown): number {
  const v = Math.floor(Number(raw));
  if (!Number.isFinite(v) || v <= POSTS_PAGE_SIZE) return POSTS_PAGE_SIZE;
  return Math.min(POSTS_MAX_SHOWN, Math.ceil(v / POSTS_PAGE_SIZE) * POSTS_PAGE_SIZE);
}

/** Read the page's query. Anything unknown falls back to the default; `fallbackTab` is used when no tab was asked for. */
export function postsView(q: { tab?: unknown; sort?: unknown; n?: unknown }, fallbackTab: PostsTab = "live"): PostsView {
  return { tab: q.tab === "all" ? "all" : q.tab === "live" ? "live" : fallbackTab, sort: q.sort === "new" ? "new" : "best", n: postsLimit(q.n) };
}

/** A /key/posts URL for a view. Only known values get through. */
export function postsHref(view: Partial<PostsView>, extra: Record<string, string> = {}, hash = ""): string {
  const q = new URLSearchParams();
  if (view.tab === "all" || view.tab === "live") q.set("tab", view.tab);
  if (view.sort === "new") q.set("sort", "new");
  const n = postsLimit(view.n);
  if (n > POSTS_PAGE_SIZE) q.set("n", String(n));
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  const qs = q.toString();
  return `/key/posts${qs ? `?${qs}` : ""}${hash}`;
}
