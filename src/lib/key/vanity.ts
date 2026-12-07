/**
 * Vanity words, creator codes and per-post links.
 * Unit tested in tests/key-vanity.test.ts.
 */
import { KEY_CONFIG } from "./config";

const RESERVED = new Set([
  "key", "r", "admin", "api", "cart", "checkout", "account", "pages", "products", "collections",
  "search", "discount", "policies", "blogs", "lp", "shop", "store", "help", "laurel", "lbh",
]);

export function normalizeVanity(input: string): string {
  return input.trim().toLowerCase().replace(/^@/, "").replace(/[^a-z0-9]/g, "");
}

export type VanityCheck = { ok: true; word: string } | { ok: false; reason: string };

export function validateVanity(input: string): VanityCheck {
  const word = normalizeVanity(input);
  if (word.length < 3) return { ok: false, reason: "At least 3 letters or numbers." };
  if (word.length > 20) return { ok: false, reason: "20 characters max." };
  if (!/^[a-z]/.test(word)) return { ok: false, reason: "Start with a letter." };
  if (RESERVED.has(word)) return { ok: false, reason: "That word is reserved." };
  return { ok: true, word };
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
