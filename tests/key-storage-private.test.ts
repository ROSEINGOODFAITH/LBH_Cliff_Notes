/**
 * Private image storage (Dec 12 2026): a public upload to the private Vercel Blob store was refused
 * and crashed the apply form. Images are now stored privately, served only through /key/img to the
 * right people, and a failed upload never throws. Pure functions and fakes; nothing leaves the machine.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { KEY_IMAGE_PREFIX, UPLOAD_FAILED, applyStorageKey, imageAccess, isRenderableImage, loungeStorageKey, receiptStorageKey, safePut, type StorageAdapter } from "../src/lib/key/adapters/storage";

test("safePut: a storage failure returns null instead of throwing; a good one returns the URL", async () => {
  const broken: StorageAdapter = { async put() { throw new Error("Vercel Blob: Cannot use public access on a private store."); } };
  assert.equal(await safePut("key-apply/bree/x.jpg", new Blob(["x"]), "image/jpeg", broken), null);
  const fine: StorageAdapter = { async put(key) { return { url: `${KEY_IMAGE_PREFIX}${key}`, key, mock: false }; } };
  assert.equal(await safePut("key-apply/bree/x.jpg", new Blob(["x"]), "image/jpeg", fine), "/key/img/key-apply/bree/x.jpg");
});

test("imageAccess: proofs and receipts are team only, Lounge photos any member, anything else nobody", () => {
  assert.equal(imageAccess(applyStorageKey("bree_reviews_", "png")), "team");
  assert.equal(imageAccess(receiptStorageKey("jules", "jpg")), "team");
  assert.equal(imageAccess(loungeStorageKey("jules", "webp")), "member");
  assert.equal(imageAccess("key-apply/bree/abc-RANDOMsuffix123.jpg"), "team");
  for (const bad of ["", "other/x/y.jpg", "key-apply/../secret.jpg", "key-apply/x/../../y.jpg", "key-apply/x", "key-lounge/x/y/z.jpg", "/key-apply/x/y.jpg", "key-apply/x/y z.jpg"]) assert.equal(imageAccess(bad), null, bad);
});

test("isRenderableImage: our private path and old https URLs show; mock, failed uploads and odd paths do not", () => {
  assert.equal(isRenderableImage(`${KEY_IMAGE_PREFIX}key-receipts/jules/abc-xyz.jpg`), true);
  assert.equal(isRenderableImage("https://blob.example/x.jpg"), true);
  assert.equal(isRenderableImage(UPLOAD_FAILED), false);
  assert.equal(isRenderableImage("mock://key-apply/x/y.jpg"), false);
  assert.equal(isRenderableImage(`${KEY_IMAGE_PREFIX}../../etc/passwd`), false);
  assert.equal(isRenderableImage("javascript:alert(1)"), false);
  assert.equal(isRenderableImage(null), false);
});
