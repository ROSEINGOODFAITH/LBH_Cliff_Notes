import { test } from "node:test";
import assert from "node:assert/strict";
import { KEY_CONFIG } from "../src/lib/key/config";
import { autoFlagReason, canSee, feedLimit, initials, isDue, isTopic, loungeHref, milestonesCrossed, pacificTime, rankShoutout, systemKey, unreadCount, unreadMarker, validateBody, visitSince } from "../src/lib/key/lounge";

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

/* ------------------------------------------------- the thread (text chain) */

test("the thread opens on one page and grows a page at a time, up to the cap", () => {
  assert.equal(feedLimit(undefined, 40, 400), 40);
  assert.equal(feedLimit("80", 40, 400), 80);
  assert.equal(feedLimit("81", 40, 400), 120); // always whole pages
  assert.equal(feedLimit("5", 40, 400), 40);
  assert.equal(feedLimit("99999", 40, 400), 400);
  assert.equal(feedLimit("-40", 40, 400), 40);
  assert.equal(feedLimit("80; drop table", 40, 400), 40);
  assert.equal(feedLimit(120, 40, 400), 120);
});

test("the 'N new' line sits straight above the first unread message", () => {
  const t = (s: string) => new Date(s);
  const seen = t("2026-12-06T12:00:00Z");
  const posts = [
    { at: t("2026-12-05T09:00:00Z"), mine: false }, // read
    { at: t("2026-12-06T11:59:00Z"), mine: false }, // read
    { at: t("2026-12-06T12:30:00Z"), mine: true }, // mine: never "new"
    { at: t("2026-12-06T13:00:00Z"), mine: false }, // first unread
    { at: t("2026-12-06T14:00:00Z"), mine: true },
    { at: t("2026-12-06T15:00:00Z"), mine: false },
  ];
  assert.deepEqual(unreadMarker(posts, seen), { index: 3, count: 2 });
  // Not above the oldest post when older ones are already read.
  assert.notEqual(unreadMarker(posts, seen)?.index, 0);
  // Nothing unread: no line at all.
  assert.equal(unreadMarker(posts, t("2026-12-06T16:00:00Z")), null);
  assert.equal(unreadMarker([], seen), null);
  assert.equal(unreadMarker([{ at: t("2026-12-06T13:00:00Z"), mine: true }], seen), null);
  // Everything on screen is unread: the line is above the first one shown.
  assert.deepEqual(unreadMarker(posts, t("2026-12-01T00:00:00Z")), { index: 0, count: 4 });
  // A post published at the exact moment they last looked counts as read.
  assert.equal(unreadMarker([{ at: seen, mine: false }], seen), null);
});

test("the 'new' line survives Load earlier and reactions, but only during the same visit", () => {
  const t = (s: string) => new Date(s);
  const before = t("2026-12-05T20:00:00Z"); // what they had seen before this visit
  const opened = t("2026-12-06T20:00:00Z"); // this visit marked the Lounge read
  const ms = String(before.getTime());
  // Five minutes into the visit: the link's line is used.
  assert.equal(visitSince(ms, opened, t("2026-12-06T20:05:00Z")).getTime(), before.getTime());
  // No link, or junk: fall back to what the member has seen.
  assert.equal(visitSince(undefined, opened, t("2026-12-06T20:05:00Z")).getTime(), opened.getTime());
  assert.equal(visitSince("yesterday", opened, t("2026-12-06T20:05:00Z")).getTime(), opened.getTime());
  // A stale tab (over an hour since they last looked): ignored.
  assert.equal(visitSince(ms, opened, t("2026-12-06T22:00:00Z")).getTime(), opened.getTime());
  // A line newer than what they have really seen is never honoured.
  assert.equal(visitSince(String(opened.getTime() + 1), opened, t("2026-12-06T20:05:00Z")).getTime(), opened.getTime());
});

test("Lounge links only carry a known topic, a sane page count and a numeric line", () => {
  assert.equal(loungeHref({}), "/key/lounge");
  assert.equal(loungeHref({ topic: "Hooks" }), "/key/lounge?topic=Hooks");
  assert.equal(loungeHref({ topic: "Ulta wins", n: 80, since: 1796523282146 }), "/key/lounge?topic=Ulta+wins&n=80&since=1796523282146");
  assert.equal(loungeHref({ topic: "Spam", n: "40", since: "<script>" }), "/key/lounge");
  assert.equal(loungeHref({ n: "99999" }), "/key/lounge?n=400");
  assert.equal(loungeHref({ n: "9999999999" }), "/key/lounge");
  assert.equal(loungeHref({ topic: "Hooks" }, { held: "1" }), "/key/lounge?topic=Hooks&held=1");
  assert.equal(loungeHref({}, { err: "Write something first." }), "/key/lounge?err=Write+something+first.");
  assert.equal(loungeHref({ n: 80 }, {}, "#p-1"), "/key/lounge?n=80#p-1");
});
