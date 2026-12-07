import { test } from "node:test";
import assert from "node:assert/strict";
import { expiresInLabel, generateInviteToken, inviteExpiry, inviteValidity, isWellFormedToken, keysAfterGrant, tokenValidity } from "../src/lib/key/invites";
import { KEY_CONFIG } from "../src/lib/key/config";

test("invite tokens are random, url-safe and well-formed", () => {
  const a = generateInviteToken();
  const b = generateInviteToken();
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(isWellFormedToken(a), true);
  assert.equal(isWellFormedToken("short"), false);
  assert.equal(isWellFormedToken("../../etc/passwd-aaaaaaaa"), false);
  assert.equal(isWellFormedToken(null), false);
});

test("invite validity: single use, 7-day expiry, revocable", () => {
  const created = new Date("2026-12-01T00:00:00Z");
  const expiresAt = inviteExpiry(created);
  assert.equal(expiresAt.toISOString(), "2026-12-08T00:00:00.000Z");
  assert.equal(inviteValidity({ status: "open", expiresAt }, new Date("2026-12-07T23:59:59Z")), "ok");
  assert.equal(inviteValidity({ status: "open", expiresAt }, new Date("2026-12-08T00:00:00Z")), "expired");
  assert.equal(inviteValidity({ status: "used", expiresAt }, created), "used");
  assert.equal(inviteValidity({ status: "open", expiresAt, usedAt: created }, created), "used");
  assert.equal(inviteValidity({ status: "revoked", expiresAt }, created), "revoked");
  assert.equal(inviteValidity(null, created), "not_found");
  assert.equal(tokenValidity("nope", { status: "open", expiresAt }, created), "malformed");
  assert.equal(tokenValidity(generateInviteToken(), { status: "open", expiresAt }, created), "ok");
  assert.equal(expiresInLabel(expiresAt, new Date("2026-12-01T12:00:00Z")), "In 6 days");
  assert.equal(expiresInLabel(expiresAt, new Date("2026-12-07T12:00:00Z")), "Today");
  assert.equal(expiresInLabel(expiresAt, new Date("2026-12-09T00:00:00Z")), "Expired");
});

test("3 Keys per member; the admin can grant more; removed mechanics are gone", () => {
  assert.equal(KEY_CONFIG.invites.keysPerMember, 3);
  assert.equal(KEY_CONFIG.invites.expiryDays, 7);
  assert.equal(keysAfterGrant(0, 3), 3);
  assert.equal(keysAfterGrant(2, 5), 7);
  assert.equal(keysAfterGrant(1, -4), 0);
  const invites = KEY_CONFIG.invites as Record<string, unknown>;
  for (const gone of ["kickerRate", "kickerWindowDays", "kickerCapCents", "freshKeyMilestones"]) assert.equal(gone in invites, false);
});
