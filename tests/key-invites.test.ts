import { test } from "node:test";
import assert from "node:assert/strict";
import { freshKeysDue, generateInviteToken, inviteExpiry, inviteValidity, isWellFormedToken, kickerCents } from "../src/lib/key/invites";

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
});

const joined = new Date("2026-10-01T00:00:00Z");
const day = (n: number) => new Date(joined.getTime() + n * 86_400_000);

test("kicker = 10% of invitee commission inside 90 days", () => {
  assert.equal(kickerCents({ inviteeCommissionCents: 1_500, inviteeJoinedAt: joined, saleAt: day(10), alreadyEarnedCents: 0 }), 150);
  assert.equal(kickerCents({ inviteeCommissionCents: 1_500, inviteeJoinedAt: joined, saleAt: day(89.99), alreadyEarnedCents: 0 }), 150);
});

test("kicker expires at 90 days and ignores pre-join sales", () => {
  assert.equal(kickerCents({ inviteeCommissionCents: 1_500, inviteeJoinedAt: joined, saleAt: day(90), alreadyEarnedCents: 0 }), 0);
  assert.equal(kickerCents({ inviteeCommissionCents: 1_500, inviteeJoinedAt: joined, saleAt: day(-1), alreadyEarnedCents: 0 }), 0);
});

test("kicker is capped at $250 per invite", () => {
  assert.equal(kickerCents({ inviteeCommissionCents: 100_000, inviteeJoinedAt: joined, saleAt: day(1), alreadyEarnedCents: 24_000 }), 1_000);
  assert.equal(kickerCents({ inviteeCommissionCents: 100_000, inviteeJoinedAt: joined, saleAt: day(1), alreadyEarnedCents: 25_000 }), 0);
  assert.equal(kickerCents({ inviteeCommissionCents: 0, inviteeJoinedAt: joined, saleAt: day(1), alreadyEarnedCents: 0 }), 0);
});

test("3 fresh Keys at 40 Bottles Sold, granted once", () => {
  assert.deepEqual(freshKeysDue(39, []), { keys: 0, milestones: [] });
  assert.deepEqual(freshKeysDue(40, []), { keys: 3, milestones: [40] });
  assert.deepEqual(freshKeysDue(400, [40]), { keys: 0, milestones: [] });
});
