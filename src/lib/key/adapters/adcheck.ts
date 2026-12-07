/**
 * #ad check. TikTok: the public oEmbed endpoint returns the caption — we look
 * for #ad / #sponsored / #LBHpartner. Instagram: oEmbed needs a Meta token
 * (KEY_INSTAGRAM_OEMBED_TOKEN); without one the check is manual (admin marks
 * it in the post queue). MOCK: always manual.
 *
 * URL building, response parsing and the tag search are pure and unit tested
 * with fixtures (tests/key-adapters.test.ts). The network is never tested.
 */
import { KEY_CONFIG } from "../config";
import { envSet, keyMockMode, timedFetch } from "./mode";

export type AdCheckStatus = "found" | "missing" | "manual";

export interface AdCheck {
  status: AdCheckStatus;
  caption: string | null;
  author: string | null;
  /** Disclosure tags found in the caption, lowercased. */
  tags: string[];
  source: "tiktok_oembed" | "instagram_oembed" | "manual";
  checkedAt: string;
}

/* ------------------------------------------------------------------- pure */

/** Disclosure hashtags as whole tags: "#ad" matches, "#adidas" and "#advice" do not. */
export function findDisclosure(caption: string | null | undefined, tags: ReadonlyArray<string> = KEY_CONFIG.disclosureTags): string[] {
  const text = (caption ?? "").toLowerCase();
  return tags.map((t) => t.toLowerCase()).filter((t) => new RegExp(`(^|[^\\w#])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`).test(text));
}

export function tiktokOembedUrl(postUrl: string): string {
  return `https://www.tiktok.com/oembed?url=${encodeURIComponent(postUrl)}`;
}

export function instagramOembedUrl(postUrl: string, token: string): string {
  return `https://graph.facebook.com/v21.0/instagram_oembed?url=${encodeURIComponent(postUrl)}&omitscript=true&access_token=${encodeURIComponent(token)}`;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
}

function result(caption: string | null, author: string | null, source: AdCheck["source"], now: Date): AdCheck {
  const tags = findDisclosure(caption);
  return { status: caption === null ? "manual" : tags.length ? "found" : "missing", caption: caption ? caption.slice(0, 600) : caption, author, tags, source: caption === null ? "manual" : source, checkedAt: now.toISOString() };
}

/** TikTok oEmbed: `title` is the caption, `author_unique_id` the handle. */
export function parseTiktokOembed(json: unknown, now: Date = new Date()): AdCheck {
  const j = (json ?? {}) as { title?: unknown; author_unique_id?: unknown; author_name?: unknown };
  const caption = typeof j.title === "string" ? j.title : null;
  const author = typeof j.author_unique_id === "string" ? j.author_unique_id : typeof j.author_name === "string" ? j.author_name : null;
  return result(caption, author, "tiktok_oembed", now);
}

/** Instagram oEmbed has no caption field; it sits as text inside the embed `html`. */
export function parseInstagramOembed(json: unknown, now: Date = new Date()): AdCheck {
  const j = (json ?? {}) as { html?: unknown; title?: unknown; author_name?: unknown };
  const html = typeof j.html === "string" ? j.html : "";
  const fromTitle = typeof j.title === "string" && j.title.trim() ? j.title : null;
  const fromHtml = html ? decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : "";
  const caption = fromTitle ?? (fromHtml || null);
  return result(caption, typeof j.author_name === "string" ? j.author_name : null, "instagram_oembed", now);
}

export function manualAdCheck(now: Date = new Date()): AdCheck {
  return { status: "manual", caption: null, author: null, tags: [], source: "manual", checkedAt: now.toISOString() };
}

/** One answer for a post from its per-platform checks: found on any → true; all missing → false; otherwise unknown. */
export function adFlagFrom(checks: Array<AdCheck | null | undefined>): boolean | null {
  const done = checks.filter((c): c is AdCheck => Boolean(c));
  if (done.some((c) => c.status === "found")) return true;
  if (done.length && done.every((c) => c.status === "missing")) return false;
  return null;
}

/* --------------------------------------------------------------- adapters */

export interface AdCheckAdapter {
  check(platform: "tiktok" | "instagram", postUrl: string): Promise<AdCheck>;
}

export const manualAdChecker: AdCheckAdapter = {
  async check() {
    return manualAdCheck();
  },
};

export const realAdChecker: AdCheckAdapter = {
  async check(platform, postUrl) {
    try {
      if (platform === "tiktok") {
        const res = await timedFetch(tiktokOembedUrl(postUrl), { headers: { accept: "application/json" } }, 8_000);
        return res.ok ? parseTiktokOembed(await res.json()) : manualAdCheck();
      }
      const token = process.env.KEY_INSTAGRAM_OEMBED_TOKEN?.trim();
      if (!token) return manualAdCheck();
      const res = await timedFetch(instagramOembedUrl(postUrl, token), { headers: { accept: "application/json" } }, 8_000);
      return res.ok ? parseInstagramOembed(await res.json()) : manualAdCheck();
    } catch {
      return manualAdCheck();
    }
  },
};

/** TikTok's oEmbed is public (no key), so the real checker runs unless mock mode or KEY_AD_CHECK=off. */
export function adChecker(): AdCheckAdapter {
  if (keyMockMode() || process.env.KEY_AD_CHECK === "off") return manualAdChecker;
  return realAdChecker;
}

export function instagramCheckConfigured(): boolean {
  return envSet("KEY_INSTAGRAM_OEMBED_TOKEN");
}
