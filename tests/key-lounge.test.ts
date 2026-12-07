import { test } from "node:test";
import assert from "node:assert/strict";
import { KEY_CONFIG } from "../src/lib/key/config";
import { autoFlagReason, canSee, initials, isDue, isTopic, milestonesCrossed, pacificTime, rankShoutout, systemKey, unreadCount, validateBody } from "../src/lib/key/lounge";

test("post bodies are trimmed, capped, and may be empty only with a photo", () => {
  assert.deepEqual(validateBody("  hi\r\n\r\n\r\n\r\nthere  "), { ok: true, body: "hi\n\nthere" });
  assert.equal(validateBody("").ok, false);
  assert.equal(validateBody("", 600, true).ok, true);
  assert.equal(validateBody("x".repeat(601)).ok, false);
  assert.equal(isTopic("Hooks"), true);
  assert.equal(isTopic("Spam"), false);
  assert.equal(isTopic(null), false);
});

test("watch-list phrases hold a post for review", () => {
  assert.match(autoFlagReason("Anyone want to TRADE  receipt photos so we both make the top 10?") ?? "", /trade receipt/);
  assert.equal(autoFlagReason("Stealing that hook, Theo. Hitting the Burbank Ulta tomorrow."), null);
});

test("a held post is hidden from the army but not from its author or the admin", () => {
  const held = { status: "flagged", memberId: "brett" };
  assert.equal(canSee(held, "jules"), false);
  assert.equal(canSee(held, "brett"), true);
  assert.equal(canSee(held, null, true), true);
  assert.equal(canSee({ status: "visible", memberId: "x" }, "jules"), true);
  assert.equal(canSee({ status: "hidden", memberId: "jules" }, "jules"), false);
  assert.equal(canSee({ status: "scheduled", memberId: null }, "jules"), false);
});

test("scheduled posts go out when due", () => {
  const now = new Date("2027-01-03T17:00:00Z");
  assert.equal(isDue({ status: "scheduled", scheduledFor: new Date("2027-01-03T16:59:00Z") }, now), true);
  assert.equal(isDue({ status: "scheduled", scheduledFor: new Date("2027-01-03T17:01:00Z") }, now), false);
  assert.equal(isDue({ status: "visible", scheduledFor: new Date("2027-01-01T00:00:00Z") }, now), false);
});

test("system posts: army milestones and rank moves into the top group that splits the pot", () => {
  assert.deepEqual(milestonesCrossed(13_390, 13_402, 100), [13_400]);
  assert.deepEqual(milestonesCrossed(13_402, 13_410, 100), []);
  assert.deepEqual(milestonesCrossed(95, 305, 100), [100, 200, 300]);
  assert.deepEqual(milestonesCrossed(10, 5, 100), []);
  // The shoutout group is the group that splits the pot (config), five today.
  const top = KEY_CONFIG.lounge.rankShoutoutTop;
  assert.equal(top, KEY_CONFIG.quarterlyBonus.topN);
  assert.equal(top, 5);
  assert.equal(rankShoutout(3, 2), 2);
  assert.equal(rankShoutout(null, top), top); // first time on the board, straight into the last seat
  assert.equal(rankShoutout(top + 1, top), top); // moved up into the group
  assert.equal(rankShoutout(null, top + 1), null); // on the board, but outside the group
  assert.equal(rankShoutout(2, 2), null);
  assert.equal(rankShoutout(2, 4), null); // moved down
  assert.equal(rankShoutout(top + 9, top + 6), null); // moved up, still outside
  assert.equal(rankShoutout(null, 9), null); // 9th is not in a top 5
  // The group size is one number: with ten, 9th counts and 11th does not.
  assert.equal(rankShoutout(null, 9, 10), 9);
  assert.equal(rankShoutout(14, 11, 10), null);
  assert.equal(systemKey.milestone(13_400), "milestone:13400");
  assert.equal(systemKey.rank("m1", 2, "2026-Q4"), "rank:2026-Q4:m1:2");
});

test("display helpers", () => {
  assert.equal(initials("@maya.smells"), "MS");
  assert.equal(initials("@jules"), "J");
  assert.equal(initials(null), "·");
  const t = (s: string) => new Date(s);
  assert.equal(unreadCount([t("2026-12-06T10:00:00Z"), t("2026-12-06T12:00:00Z")], t("2026-12-06T11:00:00Z")), 1);
  assert.equal(unreadCount([t("2026-12-06T10:00:00Z")], null), 1);
});

test("scheduling uses Pacific wall-clock time, daylight saving included", () => {
  assert.equal(pacificTime("2027-01-03T09:00")?.toISOString(), "2027-01-03T17:00:00.000Z"); // PST
  assert.equal(pacificTime("2026-07-01T09:00")?.toISOString(), "2026-07-01T16:00:00.000Z"); // PDT
  assert.equal(pacificTime("2026-12-18T23:59:59")?.toISOString(), "2026-12-19T07:59:59.000Z");
  assert.equal(pacificTime("2026-12-18")?.toISOString(), "2026-12-18T08:00:00.000Z");
  assert.equal(pacificTime("tomorrow"), null);
  assert.equal(pacificTime(null), null);
});
