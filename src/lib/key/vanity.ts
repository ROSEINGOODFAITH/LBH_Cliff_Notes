/**
 * Vanity words, creator codes and per-post links.
 * Unit tested in tests/key-vanity.test.ts.
 */
import { KEY_CONFIG } from "./config";
import { reservedOnStorefront, STOREFRONT_TAKEN_MESSAGE } from "./storefront-words";

/** The Key's own words. The storefront's words live in storefront-words.ts. */
const RESERVED = new Set(["key", "r", "store", "help", "laurel", "lbh", "member", "army", "lounge"]);

export function normalizeVanity(input: string): string {
  return input.trim().toLowerCase().replace(/^@/, "").replace(/[^a-z]/g, "");
}

export type VanityCheck = { ok: true; word: string } | { ok: false; reason: string };

/**
 * A word is letters only (3–20). No digits, so a per-post code (JULES3) can
 * never be mistaken for another member's main code.
 */
export function validateVanity(input: string): VanityCheck {
  const raw = input.trim().toLowerCase().replace(/^@/, "");
  if (/[^a-z]/.test(raw)) return { ok: false, reason: "Letters only." };
  const word = raw;
  if (word.length < 3) return { ok: false, reason: "At least 3 letters." };
  if (word.length > 20) return { ok: false, reason: "20 letters max." };
  if (reservedOnStorefront(word)) return { ok: false, reason: STOREFRONT_TAKEN_MESSAGE };
  if (RESERVED.has(word)) return { ok: false, reason: "That word is reserved." };
  return { ok: true, word };
}

/**
 * Words to try, best first, when a member finishes onboarding: the first
 * chunk of each handle (@jules.wears.it → jules), the whole handle, their
 * first name, then the first choice with a letter tacked on.
 */
export function vanityCandidates(handles: Array<string | null | undefined>, name?: string | null): string[] {
  const out: string[] = [];
  const add = (w: string) => {
    const v = validateVanity(w.slice(0, 20));
    if (v.ok && !out.includes(v.word)) out.push(v.word);
  };
  for (const h of handles) {
    if (!h) continue;
    const parts = h.toLowerCase().replace(/^@/, "").split(/[^a-z]+/).filter(Boolean);
    if (parts[0]) add(parts[0]);
    add(parts.join(""));
  }
  const first = (name ?? "").toLowerCase().split(/[^a-z]+/).filter(Boolean)[0];
  if (first) add(first);
  const base = out[0] ?? "member";
  for (const suffix of ["x", "xo", "lbh", "key", "a", "b", "c", "d", "e", "f", "g", "h"]) add(`${base.slice(0, 20 - suffix.length)}${suffix}`);
  return out;
}

/** Creator code = vanity word uppercased; per-post code adds the post number (JULES3). */
export function codeFor(word: string, postNumber?: number | null): string {
  return `${word.toUpperCase()}${postNumber ? postNumber : ""}`;
}

export function slugFor(word: string, postNumber?: number | null): string {
  return postNumber ? `${word}/${postNumber}` : word;
}

/** The word a link was made with ("jules/3" → "jules"). A post keeps its own link when the creator's word changes later. */
export function wordOfSlug(slug: string | null | undefined, fallback: string): string {
  return slug?.split("/")[0] || fallback;
}

export function displayLink(word: string, postNumber?: number | null): string {
  return `${KEY_CONFIG.storefrontHost}/${slugFor(word, postNumber)}`;
}

export function fullLink(word: string, postNumber?: number | null): string {
  return `https://${displayLink(word, postNumber)}`;
}

/* ------------------------------------------------------ Ulta receipt link */

/**
 * The shopper's Ulta receipt page, on our own domain: laurelbathhouse.com/r/jules
 * (and /r/jules/3 for one post). The storefront 302s /r/... (query string
 * kept) to this app, which serves the same paths: /r/[word] and /r/[word]/[n]
 * (and still takes the older /r/jules?p=3). One switch falls back to this
 * app's own host: KEY_CONFIG.receipts.useStorefrontLink.
 */
export function receiptSlug(word: string, postNumber?: number | null): string {
  return `r/${slugFor(word, postNumber)}`;
}

/** laurelbathhouse.com, or this app's own host when KEY_CONFIG.receipts.useStorefrontLink is off. */
export function receiptHost(cfg: { useStorefrontLink: boolean; appHost: string } = KEY_CONFIG.receipts, storefrontHost: string = KEY_CONFIG.storefrontHost): string {
  return cfg.useStorefrontLink ? storefrontHost : cfg.appHost;
}

export function receiptDisplayLink(word: string, postNumber?: number | null, host: string = receiptHost()): string {
  return `${host}/${receiptSlug(word, postNumber)}`;
}

export function receiptLink(word: string, postNumber?: number | null, host: string = receiptHost()): string {
  return `https://${receiptDisplayLink(word, postNumber, host)}`;
}

/** A ready-to-post line for a caption or a comment. */
export function receiptPostLine(word: string, postNumber?: number | null, host: string = receiptHost()): string {
  return `Bought it at Ulta? Snap your receipt → free mini 👉 ${receiptDisplayLink(word, postNumber, host)}`;
}

/** Validate a submitted post URL per platform. */
export function validatePostUrl(platform: "tiktok" | "instagram", url: string): boolean {
  let u: URL;
  try {
    u = new URL(url.trim().startsWith("http") ? url.trim() : `https://${url.trim()}`);
  } catch {
    return false;
  }
  const host = u.hostname.replace(/^www\./, "").replace(/^m\./, "");
  if (platform === "tiktok") return (host === "tiktok.com" || host === "vm.tiktok.com" || host === "vt.tiktok.com") && u.pathname.length > 1;
  return (host === "instagram.com" || host === "facebook.com" || host === "fb.watch") && /\/(p|reel|reels|tv|watch|share)\//.test(u.pathname + "/");
}

export function normalizePostUrl(url: string): string {
  const t = url.trim();
  return t.startsWith("http") ? t : `https://${t}`;
}
