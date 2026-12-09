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

export function displayLink(word: string, postNumber?: number | null): string {
  return `${KEY_CONFIG.storefrontHost}/${slugFor(word, postNumber)}`;
}

export function fullLink(word: string, postNumber?: number | null): string {
  return `https://${displayLink(word, postNumber)}`;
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
