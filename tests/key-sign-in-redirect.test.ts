import { describe, test as it } from "node:test";
import assert from "node:assert/strict";
import { KEY_SIGN_IN_PATH, isFullPageLoad, isKeyAuthPage, isKeySignInArea, keySignInRedirect, safeRedirectPath } from "@/lib/key/sign-in-redirect";

describe("isKeySignInArea", () => {
  it("covers The Key and /key-admin", () => {
    for (const p of ["/key", "/key/", "/key/brief", "/key/onboarding", "/key-admin", "/key-admin/x"]) assert.equal(isKeySignInArea(p), true, p);
  });
  it("leaves the CRM, the API and look-alikes alone", () => {
    for (const p of ["/", "/creators", "/pulse", "/api/key/resolve", "/api/pulse/x", "/keyboard", "/key-adminx", "/sign-in"]) assert.equal(isKeySignInArea(p), false, p);
  });
  it("knows the auth pages", () => {
    for (const p of ["/key/sign-in", "/key/sign-in/factor-one", "/key/sign-up", "/key/sign-up/verify"]) assert.equal(isKeyAuthPage(p), true, p);
    for (const p of ["/key", "/key/sign-inx", "/sign-in"]) assert.equal(isKeyAuthPage(p), false, p);
  });
});

describe("keySignInRedirect", () => {
  it("sends a signed-out visitor to our sign-in with the page they asked for, encoded", () => {
    assert.equal(keySignInRedirect("/key/brief", ""), "/key/sign-in?redirect_url=%2Fkey%2Fbrief");
    assert.equal(keySignInRedirect("/key/posts", "?tab=new&x=a b"), `/key/sign-in?redirect_url=${encodeURIComponent("/key/posts?tab=new&x=a%20b")}`);
    assert.equal(keySignInRedirect("/key-admin", ""), "/key/sign-in?redirect_url=%2Fkey-admin");
    const back = new URL(keySignInRedirect("/key/onboarding", "?a=1&b=2"), "https://key.example.com").searchParams.get("redirect_url");
    assert.equal(back, "/key/onboarding?a=1&b=2", "round-trips through the query string");
  });
  it("home needs no redirect_url", () => {
    assert.equal(keySignInRedirect("/key", ""), KEY_SIGN_IN_PATH);
  });
  it("never points back at the sign-in/up pages (no loops)", () => {
    assert.equal(keySignInRedirect("/key/sign-in", "?redirect_url=%2Fkey"), KEY_SIGN_IN_PATH);
    assert.equal(keySignInRedirect("/key/sign-up/verify", ""), KEY_SIGN_IN_PATH);
  });
  it("never builds an off-site target", () => {
    assert.equal(keySignInRedirect("//evil.com/key", ""), KEY_SIGN_IN_PATH);
    assert.equal(keySignInRedirect("/\\evil.com", ""), KEY_SIGN_IN_PATH);
  });
  it("the result is always a same-site path", () => {
    for (const [p, q] of [["/key/x", "?redirect_url=https://evil.com"], ["/key", "?a=//evil"], ["/key-admin/y", ""]]) {
      const to = keySignInRedirect(p, q);
      assert.equal(to.startsWith("/key/sign-in"), true);
      assert.equal(new URL(to, "https://key.example.com").origin, "https://key.example.com");
    }
  });
});

describe("safeRedirectPath (what sign-in/up will follow)", () => {
  it("keeps paths on this site", () => {
    assert.equal(safeRedirectPath("/key/onboarding"), "/key/onboarding");
    assert.equal(safeRedirectPath("/key/posts?tab=new#top"), "/key/posts?tab=new#top");
    assert.equal(safeRedirectPath("/key-admin"), "/key-admin");
    assert.equal(safeRedirectPath(["/key/brief", "/x"]), "/key/brief", "first of a repeated param");
  });
  it("rejects other sites and tricks", () => {
    for (const v of ["https://evil.com/key", "//evil.com", "/\\evil.com", "\\\\evil.com", "javascript:alert(1)", "data:text/html,x", "key/brief", "", "   ", "/key\n/x", "http:/evil.com", "/%0d%0aSet-Cookie:x"]) {
      const r = safeRedirectPath(v);
      assert.ok(r === null || (r.startsWith("/") && !r.startsWith("//")), `${JSON.stringify(v)} → ${r}`);
    }
    for (const v of ["https://evil.com/key", "//evil.com", "/\\evil.com", "javascript:alert(1)", "key/brief", "/key\n/x"]) assert.equal(safeRedirectPath(v), null, v);
    assert.equal(safeRedirectPath(undefined), null);
    assert.equal(safeRedirectPath(42), null);
    assert.equal(safeRedirectPath("/" + "a".repeat(3000)), null);
  });
  it("accepts a full URL only on this site's own host", () => {
    assert.equal(safeRedirectPath("https://key.example.com/key/brief?x=1", { host: "key.example.com" }), "/key/brief?x=1");
    assert.equal(safeRedirectPath("https://KEY.example.com/key", { host: "key.example.com" }), "/key");
    assert.equal(safeRedirectPath("https://evil.com/key", { host: "key.example.com" }), null);
    assert.equal(safeRedirectPath("https://key.example.com.evil.com/key", { host: "key.example.com" }), null);
    assert.equal(safeRedirectPath("https://key.example.com/key"), null, "no host known → no full URLs");
    assert.equal(safeRedirectPath("javascript://key.example.com/%0aalert(1)", { host: "key.example.com" }), null);
  });
  it("never returns to the sign-in/up pages", () => {
    assert.equal(safeRedirectPath("/key/sign-in"), null);
    assert.equal(safeRedirectPath("/key/sign-up?redirect_url=/key"), null);
    assert.equal(safeRedirectPath("/key/./sign-in"), null, "dot segments are resolved first");
    assert.equal(safeRedirectPath("https://key.example.com/key/sign-in", { host: "key.example.com" }), null);
  });
});

describe("middleware wiring", () => {
  it("redirects only signed-out GET/HEAD page loads in the Key area, and keeps the sign-in pages public", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync(new URL("../src/middleware.ts", import.meta.url), "utf8");
    assert.match(src, /"\/key\/sign-in\(\.\*\)"/);
    assert.match(src, /"\/key\/sign-up\(\.\*\)"/);
    assert.match(src, /isKeySignInArea\(pathname\) && \(req\.method === "GET" \|\| req\.method === "HEAD"\)/);
    // The public check runs first, so the sign-in page can never redirect to itself.
    assert.ok(src.indexOf("if (isPublicRoute(req))") < src.indexOf("keySignInRedirect(pathname, search)"));
  });
});

it("only full page loads get the sign-in redirect (in-app navigations fall to Clerk, so no bounce loop)", () => {
  const H = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });
  assert.equal(isFullPageLoad(H({ "sec-fetch-dest": "document", accept: "text/html" })), true);
  assert.equal(isFullPageLoad(H({ accept: "text/html,application/xhtml+xml" })), true);
  assert.equal(isFullPageLoad(H({ rsc: "1", accept: "text/x-component" })), false);
  assert.equal(isFullPageLoad(H({ "sec-fetch-dest": "empty", accept: "*/*" })), false);
  assert.equal(isFullPageLoad(H({ "next-router-prefetch": "1", "sec-fetch-dest": "document" })), false);
  assert.equal(isFullPageLoad(H({})), false);
});
