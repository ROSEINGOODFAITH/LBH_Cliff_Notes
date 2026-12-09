/**
 * Words that are already taken on the storefront (laurelbathhouse.com/<word>).
 * Unit tested in tests/key-storefront-words.test.ts — those tests never touch the network.
 *
 * The storefront only sends /<word> to The Key when no real route and no
 * Shopify URL redirect owns it, so a member's word must not be one of those:
 *   1. STOREFRONT_RESERVED_WORDS — the storefront's own route words and Shopify's reserved paths (no network);
 *   2. a live look at laurelbathhouse.com/<word> — catches Simple Affiliate redirects added after the snapshot;
 *   3. URL_REDIRECT_SNAPSHOT — the store's one-word URL redirects, used only when the live look fails.
 */
import { keyMockMode } from "./adapters/mode";
import { KEY_CONFIG } from "./config";

/** What a creator sees when their word is taken on the storefront. */
export const STOREFRONT_TAKEN_MESSAGE = "That word is already taken on laurelbathhouse.com. Try another.";

/**
 * The storefront's own words: first segments of the Hydrogen routes
 * (lbh-hydrogen/app/routes), the legacy paths its catch-all redirects
 * (shop, blog, apps, tools, community …), and Shopify's reserved paths.
 */
export const STOREFRONT_RESERVED_WORDS: ReadonlySet<string> = new Set([
  // Hydrogen routes
  "account", "api", "articles", "blogs", "bundles", "cart", "collections", "discount", "lp", "pages", "policies",
  "products", "search", "sitemap", "robots", "llms", "t", "ulta",
  // legacy paths the catch-all redirects, and the app-proxy families
  "shop", "blog", "fragrance", "deoproducts", "collection", "apps", "a", "tools", "community",
  // Shopify reserved paths
  "admin", "checkout", "checkouts", "orders", "cdn", "services", "password", "challenge", "recommendations", "localization",
]);

/**
 * Snapshot of the store's single-segment Shopify URL redirects (mostly the
 * Simple Affiliate /<name> links), lowercased, letters only. Taken read-only
 * from the Admin API (urlRedirects) on 2026-12-08: 213 redirects, 199 of them
 * one segment, 191 letters only. Only used when the live check can't reach
 * the storefront. Simple Affiliate stays open, so this goes stale; the live
 * check is what catches new ones.
 */
export const URL_REDIRECT_SNAPSHOT_DATE = "2026-12-08";
export const URL_REDIRECT_SNAPSHOT: ReadonlySet<string> = new Set([
  "abel", "alie", "alison", "allison", "alyria", "alyssa", "alyssaa", "alyssan", "alyssaw", "ambermakesmeals",
  "ameeraharomas", "andrea", "andreat", "angela", "angelerney", "angelique", "anna", "annap", "annas", "arron",
  "ashley", "ashleya", "autumn", "ayden", "ayysupdude", "bao", "beazyreads", "beverly", "beverlyn",
  "bossladybullard", "brandon", "brianna", "brittany", "brokkolirob", "caitlyn", "calista", "cameron", "carina",
  "carson", "catherine", "catherinec", "chloe", "chrissyflex", "christen", "christine", "coolcatanya",
  "courtney", "courtneyh", "dainty", "dandenman", "danielle", "david", "davidt", "eaudebear", "eauderosie",
  "ellen", "emily", "emilyd", "emma", "erica", "etchedessencestudio", "evangelyn", "fatima", "findswithleanna",
  "firehousefragrance", "fraganalysis", "fragrancenonsense", "gentlemensgroomingcindy", "genzcounselorb",
  "george", "gianna", "grace", "greenchoicelifestyle", "haleykrugerphotosandart", "heidi", "iammelirose",
  "inmyownwild", "jacqueline", "jacquelyn", "james", "jamesarizona", "jameson", "jasmine", "jessica",
  "joeysandak", "kaidebeaute", "kailee", "katelovesperfume", "kateperry", "katherine", "katherinee",
  "katheriner", "katie", "katlin", "kayla", "kaylab", "kendra", "kevin", "komal", "kris", "krissy",
  "lanabobanamakeup", "laurize", "lawson", "leah", "letslayerscents", "lexiray", "lexus", "lia",
  "lifestylewithjustin", "lillian", "lilmamahq", "lisa", "livedarlinglayced", "livia", "liz", "logan",
  "lostlemonhair", "mahalie", "makayla", "mariah", "masquexo", "matimusthaves", "maura", "meghancs", "mfgandi",
  "micaxdiaries", "michael", "michaelm", "michelangelo", "miranda", "miscscents", "misty", "mrregisperfumes",
  "nancy", "natalie", "nicholette", "notedbykate", "noteswithnaomi", "oheykristen", "paloma", "patrick",
  "paula", "prideparr", "punkslaughter", "r", "raylan", "redlipsandpassports", "reed", "reeseedwardss",
  "rochelle", "ryan", "ryanw", "sadiesmomashlee", "samfasc", "sara", "saraholiviaaa", "scentimentalmood",
  "scentswipe", "scentswithjae", "selleb", "sexybizbabe", "shae", "shawna", "shellyhasnotes", "shivkadar",
  "smellykellyrose", "sourbrite", "southernness", "sparklesandscrubsrn", "stephen", "storiesofreverie",
  "stvrhauls", "sydney", "taysob", "thegirljordan", "themexigoth", "theopeningnote", "theresa",
  "thetiffanyedit", "thisdadtiktoks", "tina", "tipsfrmtiff", "tylerhenson", "unmasked", "vxvilla",
  "wakeofamber", "weirdnose", "withnoeli", "yahsoosah", "yasmatchaa",
]);

/** Static check only (no network): one of the storefront's own words. */
export function reservedOnStorefront(word: string): boolean {
  return STOREFRONT_RESERVED_WORDS.has(word.trim().toLowerCase());
}

export type StorefrontVerdict = "free" | "key" | "taken" | "unknown";

/**
 * What one response from laurelbathhouse.com/<word> says about the word:
 *   404                               → free
 *   302 to "/" or "/?…"               → The Key's own link (free for whoever owns it; the database decides who that is)
 *   200, or 301/302/307/308 elsewhere → taken (a real page or a Shopify URL redirect)
 *   anything else → unknown: the storefront sits behind Cloudflare, which can answer a
 *   server request with a 403/429 challenge (cf-mitigated header) or a 5xx. That says
 *   nothing about the word, so the static list and the redirect snapshot decide instead.
 */
export function classifyStorefrontResponse(status: number, location: string | null | undefined, cfMitigated?: string | null): StorefrontVerdict {
  if (cfMitigated && cfMitigated.trim()) return "unknown";
  if (status === 404) return "free";
  const loc = (location ?? "").trim();
  if (status === 302 && (loc === "/" || loc.startsWith("/?"))) return "key";
  if (status === 200 || [301, 302, 307, 308].includes(status)) return "taken";
  return "unknown";
}

export interface StorefrontCheckOptions {
  /** Injected in tests. Defaults to the global fetch (not used in mock mode: tests, KEY_MOCK=1). */
  fetch?: typeof fetch;
  /** Default 3000 ms. */
  timeoutMs?: number;
  /** Default https://www.laurelbathhouse.com (the apex 301s to www). */
  origin?: string;
  /** Default console.warn. */
  warn?: (message: string) => void;
}

export interface StorefrontCheck {
  taken: boolean;
  /** static = storefront's own word; live = the storefront answered; snapshot = it didn't (or only with a challenge/error), so the snapshot decided. */
  source: "static" | "live" | "snapshot";
  verdict?: StorefrontVerdict;
}

const DEFAULT_TIMEOUT_MS = 3000;
/** After a failed live check, skip the network for this long so a run of candidates doesn't wait 3s each. */
const LIVE_PAUSE_MS = 60_000;
let livePausedUntil = 0;

/** Tests only: forget a paused live check. */
export function resetStorefrontCheck(): void {
  livePausedUntil = 0;
}

export function storefrontOrigin(): string {
  const host = KEY_CONFIG.storefrontHost.replace(/^www\./, "");
  return `https://www.${host}`;
}

/** A redirect that only changes the host (apex → www) for the same path: follow it once. */
function sameSiteHop(location: string | null, origin: string, path: string): string | null {
  if (!location) return null;
  try {
    const here = new URL(origin);
    const to = new URL(location, origin);
    const base = here.hostname.replace(/^www\./, "");
    if (to.hostname !== here.hostname && to.hostname.replace(/^www\./, "") === base && to.pathname === path && !to.search) return to.toString();
  } catch {
    /* not a URL */
  }
  return null;
}

async function fetchManual(f: typeof fetch, url: string, timeoutMs: number): Promise<Response> {
  return f(url, {
    method: "GET",
    redirect: "manual",
    cache: "no-store",
    // A bot user agent, so a real Key link doesn't start a cart for the check.
    headers: { "User-Agent": "Mozilla/5.0 (compatible; LBHKeyWordCheckBot/1.0)", Accept: "text/html" },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

/**
 * Is this word taken on the storefront? The word should already be a valid
 * vanity word. Never throws: when the storefront can't be reached the static
 * list and the snapshot decide, and a warning is logged.
 */
export async function checkWordOnStorefront(input: string, opts: StorefrontCheckOptions = {}): Promise<StorefrontCheck> {
  const word = input.trim().toLowerCase();
  if (reservedOnStorefront(word)) return { taken: true, source: "static" };
  const fallback = (): StorefrontCheck => ({ taken: URL_REDIRECT_SNAPSHOT.has(word), source: "snapshot" });
  if (!/^[a-z]+$/.test(word)) return fallback();
  // Like every Key adapter: no network in mock mode (tests, KEY_MOCK=1) unless a fetch is handed in.
  if (!opts.fetch && keyMockMode()) return fallback();
  if (Date.now() < livePausedUntil) return fallback();

  const f = opts.fetch ?? globalThis.fetch;
  const origin = (opts.origin ?? storefrontOrigin()).replace(/\/+$/, "");
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const path = `/${word}`;
  const unreachable = (why: string): StorefrontCheck => {
    livePausedUntil = Date.now() + LIVE_PAUSE_MS;
    (opts.warn ?? console.warn)(`[key] storefront word check failed (${why}); using the static list and the ${URL_REDIRECT_SNAPSHOT_DATE} redirect snapshot.`);
    return fallback();
  };
  try {
    let res = await fetchManual(f, `${origin}${path}`, timeoutMs);
    const hop = [301, 302, 307, 308].includes(res.status) ? sameSiteHop(res.headers.get("location"), origin, path) : null;
    if (hop) res = await fetchManual(f, hop, timeoutMs);
    const verdict = classifyStorefrontResponse(res.status, res.headers.get("location"), res.headers.get("cf-mitigated"));
    if (verdict === "unknown") {
      // A Cloudflare challenge, rate limit or server error: blocked, not taken. Same as a failed fetch.
      const cf = res.headers.get("cf-mitigated");
      return unreachable(`HTTP ${res.status}${cf ? `, cf-mitigated: ${cf}` : ""}`);
    }
    return { taken: verdict === "taken", source: "live", verdict };
  } catch (err) {
    return unreachable(err instanceof Error ? err.name : "error");
  }
}

export async function isWordTakenOnStorefront(word: string, opts?: StorefrontCheckOptions): Promise<boolean> {
  return (await checkWordOnStorefront(word, opts)).taken;
}

/**
 * Check many words at once (a few at a time). Returns the words that are taken
 * on the storefront, in the order given. Used by the Back Room warning.
 */
export async function wordsTakenOnStorefront(words: string[], opts?: StorefrontCheckOptions, concurrency = 6): Promise<string[]> {
  const list = [...new Set(words.map((w) => w.trim().toLowerCase()).filter(Boolean))];
  const taken = new Set<string>();
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const w = list[next++];
      if (await isWordTakenOnStorefront(w, opts)) taken.add(w);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker));
  return list.filter((w) => taken.has(w));
}
