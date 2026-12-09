import { test as it, describe } from "node:test";
import assert from "node:assert/strict";
import { APP_ORIGIN, canonicalRedirect, fixedAppUrl } from "@/lib/key/canonical-host";

describe("canonicalRedirect", () => {
  const prod = { vercelEnv: "production", host: "lbh-cliff-notes.vercel.app" };

  it("sends live vercel.app pages to the new address, keeping path and query", () => {
    assert.equal(canonicalRedirect({ ...prod, pathname: "/key/i/abc", search: "?x=1" }), `${APP_ORIGIN}/key/i/abc?x=1`);
    assert.equal(canonicalRedirect({ ...prod, pathname: "/" }), `${APP_ORIGIN}/`);
  });

  it("leaves /api alone (webhooks, Inngest, resolve)", () => {
    assert.equal(canonicalRedirect({ ...prod, pathname: "/api/webhooks/shopify/key" }), null);
    assert.equal(canonicalRedirect({ ...prod, pathname: "/api/inngest" }), null);
    assert.equal(canonicalRedirect({ ...prod, pathname: "/api" }), null);
  });

  it("does nothing on the new address, previews or local", () => {
    assert.equal(canonicalRedirect({ vercelEnv: "production", host: "key.laurelbathhouse.com", pathname: "/key" }), null);
    assert.equal(canonicalRedirect({ vercelEnv: "preview", host: "x-git-y.vercel.app", pathname: "/key" }), null);
    assert.equal(canonicalRedirect({ vercelEnv: undefined, host: "localhost:3000", pathname: "/key" }), null);
  });

  it("does not treat /apiary as /api", () => {
    assert.equal(canonicalRedirect({ ...prod, pathname: "/apiary" }), `${APP_ORIGIN}/apiary`);
  });
});

describe("fixedAppUrl", () => {
  it("prefers KEY_APP_URL, else the new address in production only", () => {
    assert.equal(fixedAppUrl({ KEY_APP_URL: "https://x.example", VERCEL_ENV: "production" }), "https://x.example");
    assert.equal(fixedAppUrl({ VERCEL_ENV: "production" }), APP_ORIGIN);
    assert.equal(fixedAppUrl({ VERCEL_ENV: "preview" }), undefined);
    assert.equal(fixedAppUrl({}), undefined);
  });
});
