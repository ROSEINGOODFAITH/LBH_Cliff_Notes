/**
 * Pure helpers for THE LOUNGE (in-app feed, not realtime chat): what a member
 * may post, auto-flagging, system-post keys, and small display helpers.
 * Unit tested in tests/key-lounge.test.ts.
 */
import { KEY_CONFIG } from "./config";

export type LoungePostKind = "member" | "lbh" | "system";
export type LoungePostStatus = "visible" | "flagged" | "hidden" | "removed" | "scheduled";
export type LoungeSystemType = "milestone" | "rank_change" | "drop" | "bonus";

export function isTopic(v: string | null | undefined): v is string {
  return Boolean(v) && (KEY_CONFIG.lounge.topics as readonly string[]).includes(v as string);
}

export type PostCheck = { ok: true; body: string } | { ok: false; reason: string };

export function validateBody(raw: string | null | undefined, max: number = KEY_CONFIG.lounge.maxPostChars, hasImage = false): PostCheck {
  const body = (raw ?? "").replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!body && !hasImage) return { ok: false, reason: "Write something first." };
  if (body.length > max) return { ok: false, reason: `Keep it under ${max} characters.` };
  return { ok: true, body };
}

/**
 * Posts that match a phrase on the watch list are held back from the army
 * until the admin decides. Returns the reason, or null when the post is fine.
 */
export function autoFlagReason(body: string, phrases: ReadonlyArray<string> = KEY_CONFIG.lounge.autoFlagPhrases): string | null {
  const text = body.toLowerCase().replace(/\s+/g, " ");
  const hit = phrases.find((p) => text.includes(p));
  return hit ? `Mentions "${hit}"` : null;
}

/** Who can see a post: everyone sees visible posts; a held post is only shown to its author. */
export function canSee(post: { status: LoungePostStatus | string; memberId: string | null }, viewerId: string | null, isAdmin = false): boolean {
  if (isAdmin) return true;
  if (post.status === "visible") return true;
  return post.status === "flagged" && post.memberId !== null && post.memberId === viewerId;
}

/** A scheduled post goes out once its time has come. */
export function isDue(post: { status: string; scheduledFor: Date | null }, now: Date = new Date()): boolean {
  return post.status === "scheduled" && post.scheduledFor !== null && post.scheduledFor.getTime() <= now.getTime();
}

/* ----------------------------------------------------------- system posts */

/**
 * Army milestones crossed by a sale: every multiple of `every` between the
 * old and new army lifetime totals (usually none or one).
 */
export function milestonesCrossed(before: number, after: number, every: number = KEY_CONFIG.lounge.armyMilestoneEvery): number[] {
  if (every <= 0 || after <= before) return [];
  const out: number[] = [];
  for (let m = (Math.floor(before / every) + 1) * every; m <= after; m += every) out.push(m);
  return out;
}

/**
 * Should a rank change get a shoutout? Only moves UP that land inside the
 * top group (first time on the board counts as moving up).
 */
export function rankShoutout(beforeRank: number | null, afterRank: number | null, top: number = KEY_CONFIG.lounge.rankShoutoutTop): number | null {
  if (afterRank === null || afterRank > top) return null;
  if (beforeRank !== null && beforeRank <= afterRank) return null;
  return afterRank;
}

/** One system post per event, however many times the job retries. */
export const systemKey = {
  milestone: (bottles: number) => `milestone:${bottles}`,
  rank: (memberId: string, rank: number, period: string) => `rank:${period}:${memberId}:${rank}`,
  drop: (dropId: string) => `drop:${dropId}`,
  bonus: (period: string) => `bonus:${period}`,
};

/* ---------------------------------------------------------------- display */

/** "@maya.smells" → "MS", "@jules" → "J". */
export function initials(handle: string | null | undefined): string {
  const parts = (handle ?? "").replace(/^@/, "").split(/[^a-zA-Z0-9]+/).filter(Boolean);
  if (!parts.length) return "·";
  return (parts.length === 1 ? parts[0].slice(0, 1) : parts[0][0] + parts[1][0]).toUpperCase();
}

/** "9:12 AM" today, "Dec 2" otherwise. */
export function postTime(at: Date, now: Date = new Date(), timeZone = "America/Los_Angeles"): string {
  const day = (d: Date) => d.toLocaleDateString("en-US", { timeZone });
  if (day(at) === day(now)) return at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone });
}

/* ----------------------------------------------------------- the thread */

/**
 * How many posts the thread shows. It opens on one page (`step`); every
 * "Load earlier" adds a page, up to `max`. Anything odd falls back to one page.
 */
export function feedLimit(raw: string | number | null | undefined, step: number = KEY_CONFIG.lounge.feedSize, max: number = KEY_CONFIG.lounge.feedMax): number {
  const n = typeof raw === "number" ? raw : /^\d{1,5}$/.test((raw ?? "").trim()) ? Number(raw) : NaN;
  if (!Number.isFinite(n) || n <= step) return step;
  return Math.min(max, Math.ceil(n / step) * step);
}

/**
 * Where the "N new" line goes: straight above the first post (oldest first)
 * that someone else published after the member last looked. Null when there
 * is nothing unread, so no line is drawn. Your own posts are never "new".
 */
export function unreadMarker(posts: ReadonlyArray<{ at: Date; mine: boolean }>, since: Date): { index: number; count: number } | null {
  let index = -1;
  let count = 0;
  posts.forEach((p, i) => {
    if (p.mine || p.at.getTime() <= since.getTime()) return;
    if (index < 0) index = i;
    count++;
  });
  return index < 0 ? null : { index, count };
}

/**
 * Opening The Lounge marks it read, so the next render would lose the "N new"
 * line. Links inside the thread (Load earlier, the topic chips) carry the line
 * they were drawn with; it is honoured only while the visit is fresh and only
 * if it is not newer than what the member has really seen.
 */
export function visitSince(param: string | null | undefined, seenAt: Date, now: Date = new Date(), windowMs = 60 * 60_000): Date {
  const ms = /^\d{12,14}$/.test((param ?? "").trim()) ? Number(param) : NaN;
  if (Number.isFinite(ms) && ms <= seenAt.getTime() && now.getTime() - seenAt.getTime() <= windowMs) return new Date(ms);
  return seenAt;
}

/** A Lounge URL for a view of the thread. Only known topics, a sane page count and a numeric "since" get through. */
export function loungeHref(view: { topic?: string | null; n?: number | string | null; since?: number | string | null }, extra: Record<string, string> = {}, hash = ""): string {
  const q = new URLSearchParams();
  if (isTopic(view.topic)) q.set("topic", view.topic);
  const n = feedLimit(view.n ?? null);
  if (n > KEY_CONFIG.lounge.feedSize) q.set("n", String(n));
  if (view.since !== null && view.since !== undefined && /^\d{12,14}$/.test(String(view.since))) q.set("since", String(view.since));
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  const qs = q.toString();
  return `/key/lounge${qs ? `?${qs}` : ""}${hash}`;
}

/** Unread badge: posts published after the member last opened The Lounge. */
export function unreadCount(publishedAts: Date[], seenAt: Date | null): number {
  if (!seenAt) return publishedAts.length;
  return publishedAts.filter((d) => d.getTime() > seenAt.getTime()).length;
}

/**
 * A wall-clock time in Los Angeles ("2027-01-03T09:00", from a
 * datetime-local input) as a real instant, daylight saving included.
 * Returns null for anything unparseable.
 */
export function pacificTime(local: string | null | undefined, timeZone = "America/Los_Angeles"): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec((local ?? "").trim());
  if (!m) return null;
  const [y, mo, d, h, mi, sec] = [1, 2, 3, 4, 5, 6].map((i) => Number(m[i] ?? 0));
  const want = Date.UTC(y, mo - 1, d, h, mi, sec);
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const wallAsUtc = (t: number) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  };
  // Two passes settle on the right offset on either side of a DST change.
  let guess = want;
  for (let i = 0; i < 2; i++) guess += want - wallAsUtc(guess);
  const out = new Date(guess);
  return Number.isNaN(out.getTime()) ? null : out;
}
