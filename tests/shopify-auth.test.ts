import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  __setShopifyAuthDepsForTests,
  clearShopifyTokenCache,
  getShopifyAdminToken,
  normalizeShopDomain,
  shopifyAuthLabel,
  shopifyAuthMethod,
  shopifyConfigured,
  ShopifyAuthError,
  withShopifyToken,
} from "../src/lib/shopify-auth";

/** Never touches the network: every test swaps in a fake fetch and clock. */
const CC = { SHOPIFY_STORE_DOMAIN: "laurelbathhouse.myshopify.com", SHOPIFY_CLIENT_ID: "cid", SHOPIFY_CLIENT_SECRET: "csecret" };

interface Call {
  url: string;
  init: RequestInit;
}

let now = 1_000_000;
let calls: Call[] = [];

function fakeTokens(respond: (n: number) => Response | Promise<Response>) {
  __setShopifyAuthDepsForTests({
    now: () => now,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return respond(calls.length);
    },
  });
}

const tokenRes = (token: string, expiresIn = 86399) =>
  new Response(JSON.stringify({ access_token: token, scope: "write_discounts", expires_in: expiresIn }), { status: 200, headers: { "content-type": "application/json" } });

beforeEach(() => {
  clearShopifyTokenCache();
  calls = [];
  now = 1_000_000;
});

afterEach(() => {
  __setShopifyAuthDepsForTests();
  clearShopifyTokenCache();
});

/* ------------------------------------------------------------ domain */

test("normalizeShopDomain: forgives https://, slashes, a bare handle and capitals", () => {
  assert.equal(normalizeShopDomain("laurelbathhouse.myshopify.com"), "laurelbathhouse.myshopify.com");
  assert.equal(normalizeShopDomain("laurelbathhouse"), "laurelbathhouse.myshopify.com");
  assert.equal(normalizeShopDomain("  LaurelBathHouse  "), "laurelbathhouse.myshopify.com");
  assert.equal(normalizeShopDomain("https://laurelbathhouse.myshopify.com/"), "laurelbathhouse.myshopify.com");
  assert.equal(normalizeShopDomain("https://laurelbathhouse.myshopify.com/admin/settings"), "laurelbathhouse.myshopify.com");
  assert.equal(normalizeShopDomain("http://laurelbathhouse"), "laurelbathhouse.myshopify.com");
  assert.equal(normalizeShopDomain(""), null);
  assert.equal(normalizeShopDomain("   "), null);
  assert.equal(normalizeShopDomain(undefined), null);
  assert.equal(normalizeShopDomain("https://"), null);
});

/* ------------------------------------------------------- configured() */

test("shopifyConfigured / shopifyAuthMethod: every combination", () => {
  const d = { SHOPIFY_STORE_DOMAIN: "laurelbathhouse" };
  assert.equal(shopifyConfigured({}), false);
  assert.equal(shopifyConfigured(d), false);
  assert.equal(shopifyConfigured({ ...d, SHOPIFY_ADMIN_TOKEN: "shpat_x" }), true);
  assert.equal(shopifyConfigured({ ...d, SHOPIFY_CLIENT_ID: "a", SHOPIFY_CLIENT_SECRET: "b" }), true);
  assert.equal(shopifyConfigured({ ...d, SHOPIFY_CLIENT_ID: "a" }), false);
  assert.equal(shopifyConfigured({ ...d, SHOPIFY_CLIENT_SECRET: "b" }), false);
  assert.equal(shopifyConfigured({ ...d, SHOPIFY_CLIENT_ID: "a", SHOPIFY_CLIENT_SECRET: "  " }), false);
  assert.equal(shopifyConfigured({ SHOPIFY_ADMIN_TOKEN: "shpat_x" }), false);
  assert.equal(shopifyConfigured({ SHOPIFY_CLIENT_ID: "a", SHOPIFY_CLIENT_SECRET: "b" }), false);
  assert.equal(shopifyConfigured({ SHOPIFY_STORE_DOMAIN: " ", SHOPIFY_ADMIN_TOKEN: "shpat_x" }), false);

  assert.equal(shopifyAuthMethod({}), null);
  assert.equal(shopifyAuthMethod({ SHOPIFY_ADMIN_TOKEN: "shpat_x" }), "admin_token");
  assert.equal(shopifyAuthMethod({ SHOPIFY_CLIENT_ID: "a", SHOPIFY_CLIENT_SECRET: "b" }), "client_credentials");
  assert.equal(shopifyAuthMethod({ SHOPIFY_ADMIN_TOKEN: "shpat_x", SHOPIFY_CLIENT_ID: "a", SHOPIFY_CLIENT_SECRET: "b" }), "admin_token");

  assert.equal(shopifyAuthLabel("client_credentials"), "Signed in with the Dev Dashboard app");
  assert.equal(shopifyAuthLabel("admin_token"), "Signed in with an admin token");
  assert.equal(shopifyAuthLabel(null), null);
});

/* --------------------------------------------------------- the token */

test("static admin token wins: no token request at all", async () => {
  fakeTokens(() => tokenRes("should-not-be-used"));
  const t = await getShopifyAdminToken({ env: { ...CC, SHOPIFY_ADMIN_TOKEN: " shpat_static " } });
  assert.equal(t, "shpat_static");
  assert.equal(calls.length, 0);
});

test("client credentials: posts the form to the store's token URL, then keeps the token", async () => {
  fakeTokens(() => tokenRes("tok-1"));
  const env = { ...CC, SHOPIFY_STORE_DOMAIN: "https://LaurelBathHouse/" };
  assert.equal(await getShopifyAdminToken({ env }), "tok-1");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://laurelbathhouse.myshopify.com/admin/oauth/access_token");
  assert.equal(calls[0].init.method, "POST");
  assert.equal((calls[0].init.headers as Record<string, string>)["content-type"], "application/x-www-form-urlencoded");
  const body = new URLSearchParams(String(calls[0].init.body));
  assert.equal(body.get("grant_type"), "client_credentials");
  assert.equal(body.get("client_id"), "cid");
  assert.equal(body.get("client_secret"), "csecret");
  assert.equal(body.get("scope"), null);
  assert.ok(calls[0].init.signal, "has a timeout signal");

  // Kept: a later call within the lifetime makes no new request.
  now += 60 * 60_000;
  assert.equal(await getShopifyAdminToken({ env }), "tok-1");
  assert.equal(calls.length, 1);
});

test("client credentials: refreshes ~5 minutes before the token ends", async () => {
  fakeTokens((n) => tokenRes(`tok-${n}`, 3600));
  assert.equal(await getShopifyAdminToken({ env: CC }), "tok-1");
  now += 3600_000 - 5 * 60_000 - 1; // just inside the safe window
  assert.equal(await getShopifyAdminToken({ env: CC }), "tok-1");
  assert.equal(calls.length, 1);
  now += 2; // now within 5 minutes of the end
  assert.equal(await getShopifyAdminToken({ env: CC }), "tok-2");
  assert.equal(calls.length, 2);
});

test("client credentials: calls at the same time share one request", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  fakeTokens(async (n) => {
    await gate;
    return tokenRes(`tok-${n}`);
  });
  const all = Promise.all([getShopifyAdminToken({ env: CC }), getShopifyAdminToken({ env: CC }), getShopifyAdminToken({ env: CC })]);
  release();
  assert.deepEqual(await all, ["tok-1", "tok-1", "tok-1"]);
  assert.equal(calls.length, 1);
});

test("client credentials: a changed client id or store never reuses the old token", async () => {
  fakeTokens((n) => tokenRes(`tok-${n}`));
  assert.equal(await getShopifyAdminToken({ env: CC }), "tok-1");
  assert.equal(await getShopifyAdminToken({ env: { ...CC, SHOPIFY_CLIENT_ID: "other" } }), "tok-2");
  assert.equal(await getShopifyAdminToken({ env: { ...CC, SHOPIFY_STORE_DOMAIN: "otherstore" } }), "tok-3");
});

test("client credentials: forceRefresh skips the kept token", async () => {
  fakeTokens((n) => tokenRes(`tok-${n}`));
  assert.equal(await getShopifyAdminToken({ env: CC }), "tok-1");
  assert.equal(await getShopifyAdminToken({ env: CC, forceRefresh: true }), "tok-2");
  assert.equal(await getShopifyAdminToken({ env: CC }), "tok-2");
});

test("token errors: plain lines, never the secret or the body", async () => {
  const expectMsg = async (res: Response, re: RegExp) => {
    clearShopifyTokenCache();
    fakeTokens(() => res);
    await assert.rejects(getShopifyAdminToken({ env: CC }), (e: unknown) => {
      assert.ok(e instanceof ShopifyAuthError);
      assert.match(e.message, re);
      assert.ok(!e.message.includes("csecret"));
      assert.ok(!e.message.includes("leaky-body"));
      return true;
    });
  };
  const denied = /Shopify turned down the client ID\/secret, or the app isn't installed on the store\./;
  await expectMsg(new Response("leaky-body csecret", { status: 401 }), denied);
  await expectMsg(new Response('{"error":"invalid_client","leaky-body":1}', { status: 400 }), denied);
  await expectMsg(new Response('{"error":"shop_not_permitted"}', { status: 400 }), /shop_not_permitted.*same Dev Dashboard organization/);
  await expectMsg(new Response("leaky-body", { status: 404 }), /404.*SHOPIFY_STORE_DOMAIN/);
  await expectMsg(new Response("leaky-body", { status: 503 }), /503/);
  await expectMsg(new Response("{}", { status: 200 }), /no token/);
  await expectMsg(new Response("not json leaky-body", { status: 200 }), /no token/);

  clearShopifyTokenCache();
  __setShopifyAuthDepsForTests({
    now: () => now,
    fetch: async () => {
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    },
  });
  await assert.rejects(getShopifyAdminToken({ env: CC }), /within 8 seconds/);
});

test("a failed token request is not kept: the next call tries again", async () => {
  fakeTokens((n) => (n === 1 ? new Response("", { status: 500 }) : tokenRes("tok-ok")));
  await assert.rejects(getShopifyAdminToken({ env: CC }));
  assert.equal(await getShopifyAdminToken({ env: CC }), "tok-ok");
  assert.equal(calls.length, 2);
});

test("missing credentials: a clear error, no request", async () => {
  fakeTokens(() => tokenRes("x"));
  await assert.rejects(getShopifyAdminToken({ env: { SHOPIFY_STORE_DOMAIN: "laurelbathhouse" } }), /SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET, or SHOPIFY_ADMIN_TOKEN/);
  assert.equal(calls.length, 0);
});

/* ------------------------------------------------------ 401 → retry once */

test("withShopifyToken: a 401 on the app's token drops it, gets a fresh one, and retries once", async () => {
  fakeTokens((n) => tokenRes(`tok-${n}`));
  const seen: string[] = [];
  const res = await withShopifyToken(
    async (token) => {
      seen.push(token);
      return new Response("", { status: seen.length === 1 ? 401 : 200 });
    },
    { env: CC },
  );
  assert.equal(res.status, 200);
  assert.deepEqual(seen, ["tok-1", "tok-2"]);
  // The fresh token is the one kept.
  assert.equal(await getShopifyAdminToken({ env: CC }), "tok-2");
});

test("withShopifyToken: retries only once, then hands back the 401", async () => {
  fakeTokens((n) => tokenRes(`tok-${n}`));
  let n = 0;
  const res = await withShopifyToken(async () => {
    n++;
    return new Response("", { status: 401 });
  }, { env: CC });
  assert.equal(res.status, 401);
  assert.equal(n, 2);
});

test("withShopifyToken: a 401 with a static admin token is not retried", async () => {
  fakeTokens(() => tokenRes("nope"));
  let n = 0;
  const res = await withShopifyToken(async (token) => {
    n++;
    assert.equal(token, "shpat_static");
    return new Response("", { status: 401 });
  }, { env: { ...CC, SHOPIFY_ADMIN_TOKEN: "shpat_static" } });
  assert.equal(res.status, 401);
  assert.equal(n, 1);
  assert.equal(calls.length, 0);
});
