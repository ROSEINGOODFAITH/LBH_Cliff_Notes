/**
 * Pure: read what someone typed (or pasted) into a "handle" box.
 *
 * People paste profile links as often as they type a handle. A TikTok or
 * Instagram profile link tells us the platform by itself, so the link wins
 * over the TikTok / Instagram toggle and is cut down to the bare handle.
 * No imports, so the waitlist form can use it in the browser too.
 * Unit tested in tests/key-approval.test.ts.
 */
export type HandlePlatform = "tiktok" | "instagram";

export interface ParsedHandle {
  /** Bare handle: lowercase, no "@", letters / digits / dot / underscore. Null when nothing usable was given. */
  handle: string | null;
  platform: HandlePlatform;
  /** True when the platform came from a pasted link rather than the toggle. */
  detected: boolean;
}

const clean = (v: string) =>
  v
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9._]/g, "")
    .slice(0, 40) || null;

/** Instagram paths that are not a profile. */
const IG_NOT_A_PROFILE = new Set(["p", "reel", "reels", "tv", "stories", "explore", "accounts", "direct", "share"]);

export function parseHandleInput(raw: string | null | undefined, chosen: HandlePlatform | string | null | undefined): ParsedHandle {
  const platform: HandlePlatform = chosen === "instagram" ? "instagram" : "tiktok";
  const text = (raw ?? "").trim();
  if (!text) return { handle: null, platform, detected: false };

  const link = /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(tiktok\.com|instagram\.com|instagr\.am)(?:\/([^\s?#]*))?/i.exec(text);
  if (link) {
    const site: HandlePlatform = /tiktok/i.test(link[1]) ? "tiktok" : "instagram";
    const parts = (link[2] ?? "").split("/").filter(Boolean);
    if (site === "tiktok") {
      // tiktok.com/@jules or tiktok.com/@jules/video/123. Short share links (vm.tiktok.com/Zx…) carry no handle.
      const at = parts.find((p) => p.startsWith("@"));
      return { handle: at ? clean(at) : null, platform: "tiktok", detected: true };
    }
    // instagram.com/jules/ — but not instagram.com/p/…, /reel/… and friends.
    const first = (parts[0] ?? "").toLowerCase();
    return { handle: first && !IG_NOT_A_PROFILE.has(first) ? clean(first) : null, platform: "instagram", detected: true };
  }

  // Not a link: a handle, with or without the "@". Any other web address is not a handle.
  const bare = text.replace(/[?#].*$/, "").replace(/\/+$/, "");
  if (/^https?:\/\//i.test(bare) || bare.includes("/")) return { handle: null, platform, detected: false };
  return { handle: clean(bare), platform, detected: false };
}
