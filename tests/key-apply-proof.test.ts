import assert from "node:assert/strict";
import { test } from "node:test";
import { adSource, checkProofs, cleanPostUrl, hasHardProof } from "../src/lib/key/filter";

type P = { saleUrl: string | null; saleShot: string | null; lastSale: string | null; statsShot: string | null; skipSale: boolean; skipLastSale: boolean; skipStats: boolean };
const base: P = { saleUrl: null, saleShot: null, lastSale: null, statsShot: null, skipSale: true, skipLastSale: true, skipStats: true };
const proof = (v: Partial<P>) => {
  const c = checkProofs({ ...base, ...v });
  assert.ok(c.ok);
  return c.ok && hasHardProof(c.given);
};

test("real proof is a past sale or the 30-day stats; a typed answer alone is not", () => {
  assert.equal(proof({}), false);
  assert.equal(proof({ lastSale: "a lip oil, about 120" }), false);
  assert.equal(proof({ saleUrl: "https://www.tiktok.com/@a/video/1" }), true);
  assert.equal(proof({ saleShot: "x" }), true);
  assert.equal(proof({ statsShot: "x" }), true);
});

test("only our own paid tags are recorded, and only an ad id made of digits", () => {
  assert.equal(adSource({ source: "facebook", medium: "paid_social", ad: "120254952168380019" }), "Meta ad 120254952168380019");
  assert.equal(adSource({ source: "facebook", medium: "paid_social", ad: "<b>x</b>" }), "Meta ad");
  assert.equal(adSource({ source: "test_dev", medium: "qa", ad: "1" }), null);
  assert.equal(adSource({}), null);
});

test("only an accepted application's ticket counts; a held one looks the same but doesn't", async () => {
  const { formSecret, leadTicket, leadTicketOk } = await import("../src/lib/key/spam");
  const secret = formSecret("sk_test_example");
  const ok = leadTicket(secret, true)!;
  const held = leadTicket(secret, false)!;
  assert.equal(ok.length, held.length);
  assert.match(held, /^[A-Za-z0-9_-]{12}\.[A-Za-z0-9_-]{22}$/);
  assert.equal(leadTicketOk(secret, ok), true);
  assert.equal(leadTicketOk(secret, held), false);
  assert.equal(leadTicketOk(secret, undefined), false);
  assert.equal(leadTicketOk(formSecret("other"), ok), false);
  assert.equal(leadTicket(null, true), null);
});

test("the fragrance link must be one post on TikTok, Instagram or YouTube, not a profile", () => {
  for (const ok of ["https://www.tiktok.com/@a/video/123", "https://vm.tiktok.com/ZM123/", "https://www.tiktok.com/t/ZT123/", "instagram.com/p/Abc/", "https://www.instagram.com/reel/Abc/?igsh=x", "https://www.instagram.com/a.b/reel/Abc/", "https://youtu.be/abc", "https://www.youtube.com/watch?v=abc", "https://youtube.com/shorts/abc"]) assert.ok(cleanPostUrl(ok), ok);
  for (const bad of [null, "", "hello", "https://www.tiktok.com/@a", "https://www.tiktok.com/", "https://www.instagram.com/a/", "https://www.youtube.com/@a", "https://nottiktok.com/@a/video/1", "https://example.com/post/1"]) assert.equal(cleanPostUrl(bad), null, String(bad));
});
