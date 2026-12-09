/**
 * Words taken on the storefront (laurelbathhouse.com/<word>). Every fetch here
 * is a stand-in: these tests never touch the network. Every name is invented.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { addPrebuilt, parsePrebuiltForm, type PrebuiltStore } from "../src/lib/key/prebuilt";
import {
  checkWordOnStorefront,
  classifyStorefrontResponse,
  isWordTakenOnStorefront,
  reservedOnStorefront,
  resetStorefrontCheck,
  STOREFRONT_RESERVED_WORDS,
  STOREFRONT_TAKEN_MESSAGE,
  URL_REDIRECT_SNAPSHOT,
  wordsTakenOnStorefront,
} from "../src/lib/key/storefront-words";
import { validateVanity, vanityCandidates } from "../src/lib/key/vanity";

beforeEach(() => resetStorefrontCheck());

/** A fake fetch: each path answers with a status and an optional Location. */
function fakeFetch(answers: Record<string, { status: number; location?: string; cf?: string } | "throw" | "timeout">, seen: string[] = []): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    seen.push(url.toString());
    assert.equal(init?.redirect, "manual");
    assert.equal(init?.cache, "no-store");
    const a = answers[url.pathname] ?? { status: 404 };
    if (a === "throw") throw new TypeError("fetch failed");
    if (a === "timeout") {
      const err = new Error("The operation was aborted due to timeout");
      err.name = "TimeoutError";
      throw err;
    }
    const headers = new Headers();
    if (a.location) headers.set("location", a.location);
    if (a.cf) headers.set("cf-mitigated", a.cf);
    return new Response(null, { status: a.status, headers });
  }) as typeof fetch;
}

const quiet = { warn: () => {} };

test("static list: storefront route words and Shopify reserved paths", () => {
  for (const w of ["shop", "blog", "apps", "tools", "community", "admin", "cart", "search", "ulta", "bundles", "products", "collections", "pages", "account", "discount", "lp", "policies", "api", "checkout", "checkouts", "orders", "cdn", "services", "password", "robots", "sitemap", "blogs", "articles"]) {
    assert.ok(STOREFRONT_RESERVED_WORDS.has(w), w);
    assert.ok(reservedOnStorefront(w.toUpperCase()), w);
  }
  for (const w of STOREFRONT_RESERVED_WORDS) assert.equal(w, w.toLowerCase());
  assert.equal(reservedOnStorefront("jules"), false);
});

test("validateVanity refuses storefront words with the creator message", () => {
  assert.deepEqual(validateVanity("Shop"), { ok: false, reason: STOREFRONT_TAKEN_MESSAGE });
  assert.deepEqual(validateVanity("community"), { ok: false, reason: STOREFRONT_TAKEN_MESSAGE });
  assert.deepEqual(validateVanity("lounge"), { ok: false, reason: "That word is reserved." });
  assert.deepEqual(validateVanity("jules"), { ok: true, word: "jules" });
});

test("vanityCandidates silently skips storefront words", () => {
  const words = vanityCandidates(["@shop.with.jules", "@blog"], "Search Person");
  assert.ok(!words.includes("shop"));
  assert.ok(!words.includes("blog"));
  assert.ok(!words.includes("search"));
  assert.equal(words[0], "shopwithjules");
});

test("snapshot: lowercased single words, letters only", () => {
  assert.ok(URL_REDIRECT_SNAPSHOT.size > 100);
  for (const w of URL_REDIRECT_SNAPSHOT) assert.match(w, /^[a-z]+$/);
});

test("classifier: 404 free, 302 to / is The Key, 200 and redirects elsewhere taken, the rest unknown", () => {
  assert.equal(classifyStorefrontResponse(404, null), "free");
  assert.equal(classifyStorefrontResponse(302, "/"), "key");
  assert.equal(classifyStorefrontResponse(302, "/?utm_source=x"), "key");
  assert.equal(classifyStorefrontResponse(301, "/"), "taken"); // a Shopify URL redirect is a 301
  assert.equal(classifyStorefrontResponse(301, "https://www.example.com/?sacode=abc"), "taken");
  assert.equal(classifyStorefrontResponse(302, "/collections/all"), "taken");
  assert.equal(classifyStorefrontResponse(302, "https://www.example.com/"), "taken");
  assert.equal(classifyStorefrontResponse(200, null), "taken");
  assert.equal(classifyStorefrontResponse(308, "/pages/x"), "taken");
  // Cloudflare in front of the storefront: a challenge, a rate limit or a server error says nothing about the word.
  assert.equal(classifyStorefrontResponse(403, null), "unknown");
  assert.equal(classifyStorefrontResponse(429, null), "unknown");
  assert.equal(classifyStorefrontResponse(503, null), "unknown");
  assert.equal(classifyStorefrontResponse(401, null), "unknown");
  assert.equal(classifyStorefrontResponse(200, null, "challenge"), "unknown");
  assert.equal(classifyStorefrontResponse(404, null, ""), "free");
});

test("live check: 404 free, 301 taken, 200 taken, 302 to / free", async () => {
  const f = fakeFetch({
    "/freeword": { status: 404 },
    "/redirected": { status: 301, location: "https://www.example.com/?sacode=abc" },
    "/realpage": { status: 200 },
    "/keyword": { status: 302, location: "/?utm_source=x" },
  });
  const opts = { fetch: f, origin: "https://www.example.com", ...quiet };
  assert.deepEqual(await checkWordOnStorefront("freeword", opts), { taken: false, source: "live", verdict: "free" });
  assert.deepEqual(await checkWordOnStorefront("redirected", opts), { taken: true, source: "live", verdict: "taken" });
  assert.deepEqual(await checkWordOnStorefront("realpage", opts), { taken: true, source: "live", verdict: "taken" });
  assert.deepEqual(await checkWordOnStorefront("keyword", opts), { taken: false, source: "live", verdict: "key" });
});

test("live check: a static word never reaches the network", async () => {
  const seen: string[] = [];
  assert.deepEqual(await checkWordOnStorefront("shop", { fetch: fakeFetch({}, seen), origin: "https://www.example.com", ...quiet }), { taken: true, source: "static" });
  assert.equal(seen.length, 0);
});

test("live check: an apex → www hop for the same path is followed once", async () => {
  const seen: string[] = [];
  const f = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    seen.push(url.toString());
    if (url.hostname === "example.com") return new Response(null, { status: 301, headers: { location: "https://www.example.com/hopword" } });
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  assert.equal(await isWordTakenOnStorefront("hopword", { fetch: f, origin: "https://example.com", ...quiet }), false);
  assert.deepEqual(seen, ["https://example.com/hopword", "https://www.example.com/hopword"]);
});

test("timeout: falls back to the snapshot, warns, and pauses the live check", async () => {
  const warnings: string[] = [];
  const seen: string[] = [];
  const snapWord = [...URL_REDIRECT_SNAPSHOT][0];
  const f = fakeFetch({ [`/${snapWord}`]: "timeout", "/unlisted": "timeout" }, seen);
  const opts = { fetch: f, origin: "https://www.example.com", warn: (m: string) => warnings.push(m) };
  assert.deepEqual(await checkWordOnStorefront(snapWord, opts), { taken: true, source: "snapshot" });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /storefront word check failed/);
  // Paused: the next word goes straight to the fallback, no second wait.
  assert.deepEqual(await checkWordOnStorefront("unlisted", opts), { taken: false, source: "snapshot" });
  assert.equal(seen.length, 1);
});

test("network error: does not block a word outside the static list and snapshot", async () => {
  const opts = { fetch: fakeFetch({ "/brandnewword": "throw" }), origin: "https://www.example.com", ...quiet };
  assert.equal(await isWordTakenOnStorefront("brandnewword", opts), false);
});

test("wordsTakenOnStorefront: the taken ones, in order, each checked once", async () => {
  const seen: string[] = [];
  const f = fakeFetch({ "/bravo": { status: 301, location: "/x" }, "/delta": { status: 200 } }, seen);
  const out = await wordsTakenOnStorefront(["alpha", "bravo", "shop", "delta", "bravo", "echo"], { fetch: f, origin: "https://www.example.com", ...quiet }, 2);
  assert.deepEqual(out, ["bravo", "shop", "delta"]);
  assert.equal(seen.length, 4); // alpha, bravo, delta, echo: "shop" is static, the second "bravo" is a repeat
});

test("Add a creator: a word taken on the storefront is refused; candidates skip it", async () => {
  const saved: Array<string | null> = [];
  const store: PrebuiltStore = {
    memberByEmail: async () => null,
    waitlistByEmail: async () => null,
    codeOwner: async () => null,
    wordOwner: async () => null,
    async save(entry) {
      saved.push(entry.word);
      return { waitlistId: "w1", inviteId: null };
    },
  };
  const deps = { store, storefrontTaken: async (w: string) => w === "mirapicks", approve: async () => ({ ok: true as const, inviteId: "i1", email: "unchanged" as const }) };
  const base = { name: "Mira Example", email: "mira@example.com", tiktok: "@mirapicks", instagram: "", code: "", discount: "", linkRate: "", ultaRate: "", shopifyDiscountId: "", fromSimpleAffiliate: false, emailNow: false };

  const asked = parsePrebuiltForm({ ...base, word: "mirapicks" });
  assert.ok(asked.ok);
  const refused = await addPrebuilt(asked.value, "team@example.com", deps);
  assert.deepEqual(refused, { ok: false, errors: [`Link word: ${STOREFRONT_TAKEN_MESSAGE}`] });
  assert.equal(saved.length, 0);

  const auto = parsePrebuiltForm({ ...base, word: "" });
  assert.ok(auto.ok);
  const res = await addPrebuilt(auto.value, "team@example.com", deps);
  assert.ok(res.ok);
  assert.equal(res.word, "mira");
  assert.deepEqual(saved, ["mira"]);

  const shop = parsePrebuiltForm({ ...base, word: "shop" });
  assert.deepEqual(shop, { ok: false, errors: [`Link word: ${STOREFRONT_TAKEN_MESSAGE}`] });
});

test("mock mode (tests, KEY_MOCK=1): no network without an injected fetch", async () => {
  const keep = { mock: process.env.KEY_MOCK, fetch: globalThis.fetch };
  process.env.KEY_MOCK = "1";
  let called = 0;
  globalThis.fetch = (async () => {
    called++;
    throw new Error("network");
  }) as typeof fetch;
  try {
    const snapWord = [...URL_REDIRECT_SNAPSHOT][0];
    assert.deepEqual(await checkWordOnStorefront(snapWord, quiet), { taken: true, source: "snapshot" });
    assert.deepEqual(await checkWordOnStorefront("brandnewword", quiet), { taken: false, source: "snapshot" });
    assert.equal(called, 0);
  } finally {
    globalThis.fetch = keep.fetch;
    if (keep.mock === undefined) delete process.env.KEY_MOCK;
    else process.env.KEY_MOCK = keep.mock;
  }
});

test("Cloudflare blocks the check (403/429/5xx/challenge): unknown, so the snapshot decides, a warning is logged, and the clash list doesn't flag everyone", async () => {
  for (const blocked of [{ status: 403 }, { status: 429 }, { status: 503 }, { status: 200, cf: "challenge" }]) {
    resetStorefrontCheck();
    const warnings: string[] = [];
    const snapWord = [...URL_REDIRECT_SNAPSHOT][0];
    const f = fakeFetch({ "/brandnewword": blocked, [`/${snapWord}`]: blocked, "/otherfresh": blocked });
    const opts = { fetch: f, origin: "https://www.example.com", warn: (m: string) => warnings.push(m) };
    assert.deepEqual(await checkWordOnStorefront("brandnewword", opts), { taken: false, source: "snapshot" }, JSON.stringify(blocked));
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /storefront word check failed \(HTTP/);
    resetStorefrontCheck();
    // The Back Room warning: only the snapshot's words are flagged, not every member.
    assert.deepEqual(await wordsTakenOnStorefront(["brandnewword", snapWord, "otherfresh"], opts), [snapWord]);
  }
  resetStorefrontCheck();
});
