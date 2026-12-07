import { test } from "node:test";
import assert from "node:assert/strict";
import { KEY_CONFIG } from "../src/lib/key/config";
import { quarterOf } from "../src/lib/key/bonus";
import { addDays, daysBetween, endOfKeyDay, keyClock, keyDay, keyDayTime, keyIsoDay, keyLongDate, pacificTime, postTime, ruleDay, ruleMonth, startOfKeyDay } from "../src/lib/key/time";

const t = (iso: string) => new Date(iso);

test("the business time zone is Pacific", () => {
  assert.equal(KEY_CONFIG.timeZone, "America/Los_Angeles");
});

test("6pm Pacific shows as that day, not the next one (which is what UTC says)", () => {
  // Sunday Dec 6 2026, 6:00 pm in Los Angeles is already Monday Dec 7, 02:00 in UTC.
  const joined = t("2026-12-07T02:00:00Z");
  assert.equal(joined.toISOString().slice(0, 10), "2026-12-07"); // the old Back Room column
  assert.equal(keyIsoDay(joined), "2026-12-06");
  assert.equal(keyDay(joined), "Dec 6");
  assert.equal(keyLongDate(joined), "December 6, 2026");
  assert.equal(keyClock(joined), "6:00 PM");
  assert.equal(keyDayTime(joined), "Dec 6, 6:00 PM");
  // 11:59 pm Pacific on New Year's Eve is still Dec 31.
  assert.equal(keyIsoDay(t("2027-01-01T07:59:00Z")), "2026-12-31");
  assert.equal(keyIsoDay(t("2027-01-01T08:00:00Z")), "2027-01-01");
});

test("daylight saving comes from the real time zone, not a fixed -8 hours", () => {
  // July: Los Angeles is UTC-7. 07:30 UTC on Jul 1 is 12:30 am Jul 1 there; a fixed -8 would say 11:30 pm Jun 30.
  assert.equal(keyIsoDay(t("2026-07-01T07:30:00Z")), "2026-07-01");
  assert.equal(keyClock(t("2026-07-01T07:30:00Z")), "12:30 AM");
  assert.equal(keyIsoDay(t("2026-07-01T06:30:00Z")), "2026-06-30");
  // January: UTC-8.
  assert.equal(keyClock(t("2026-01-15T07:30:00Z")), "11:30 PM");
  assert.equal(keyIsoDay(t("2026-01-15T07:30:00Z")), "2026-01-14");
  // The night the clocks go forward (Mar 8 2026) and back (Nov 1 2026): each day still ends at its own 11:59:59 pm.
  assert.equal(endOfKeyDay("2026-03-07")?.toISOString(), "2026-03-08T07:59:59.000Z"); // still winter time
  assert.equal(endOfKeyDay("2026-03-08")?.toISOString(), "2026-03-09T06:59:59.000Z"); // summer time from 2am
  assert.equal(endOfKeyDay("2026-10-31")?.toISOString(), "2026-11-01T06:59:59.000Z");
  assert.equal(endOfKeyDay("2026-11-01")?.toISOString(), "2026-11-02T07:59:59.000Z"); // back to winter time
  // 9am typed on either side of the change is 9am on the wall clock.
  assert.equal(pacificTime("2026-03-07T09:00")?.toISOString(), "2026-03-07T17:00:00.000Z");
  assert.equal(pacificTime("2026-03-09T09:00")?.toISOString(), "2026-03-09T16:00:00.000Z");
  assert.equal(keyClock(pacificTime("2026-03-09T09:00")!), "9:00 AM");
  assert.equal(keyClock(pacificTime("2026-11-02T09:00")!), "9:00 AM");
  // 1:30 am happens twice on Nov 1 (the first one is used); 2:30 am does not exist on Mar 8 (it lands within the hour, never fails).
  assert.equal(pacificTime("2026-11-01T01:30")?.toISOString(), "2026-11-01T08:30:00.000Z");
  const gap = pacificTime("2026-03-08T02:30");
  assert.ok(gap && Math.abs(gap.getTime() - Date.parse("2026-03-08T10:00:00Z")) <= 3_600_000);
});

test("a Drop that closes Dec 19 closes at the end of Dec 19, Pacific", () => {
  const closes = endOfKeyDay("2026-12-19");
  assert.equal(closes?.toISOString(), "2026-12-20T07:59:59.000Z");
  assert.equal(keyDay(closes!), "Dec 19"); // shown as the day that was typed (UTC would say Dec 20)
  assert.ok(t("2026-12-20T07:30:00Z").getTime() < closes!.getTime()); // 11:30 pm Pacific on the 19th: still open
  assert.ok(t("2026-12-20T08:00:00Z").getTime() > closes!.getTime()); // midnight Pacific: closed
  assert.equal(endOfKeyDay(""), null);
  assert.equal(endOfKeyDay(null), null);
  assert.equal(endOfKeyDay("12/19/2026"), null);
  assert.equal(endOfKeyDay("2026-12-19T10:00"), null);
});

test("typed times are read as Pacific wall-clock time", () => {
  assert.equal(pacificTime("2027-01-03T09:00")?.toISOString(), "2027-01-03T17:00:00.000Z");
  assert.equal(pacificTime("2026-07-01T09:00")?.toISOString(), "2026-07-01T16:00:00.000Z");
  assert.equal(pacificTime("2026-12-18")?.toISOString(), "2026-12-18T08:00:00.000Z"); // a bare date is the start of that day
  assert.equal(pacificTime("tomorrow"), null);
  assert.equal(pacificTime(undefined), null);
});

test("Lounge post times: a clock time today, a date otherwise, both by the Pacific day", () => {
  const now = t("2026-12-07T04:00:00Z"); // 8pm Pacific, Dec 6
  assert.equal(postTime(t("2026-12-06T23:00:00Z"), now), "3:00 PM"); // same Pacific day, though "yesterday" in UTC
  assert.equal(postTime(t("2026-12-06T07:00:00Z"), now), "Dec 5"); // 11pm Pacific the day before, though the same UTC day
  assert.equal(postTime(t("2026-12-07T03:59:00Z"), now), "7:59 PM");
});

test("the bonus says 'Pays Jan 3' as a Pacific day; UTC-computed months still keep their own name", () => {
  // Quarters became Pacific (Dec 2026): the pay date is now a real Pacific moment, the first minute of Jan 3.
  const q = quarterOf(t("2026-12-06T20:00:00Z"));
  assert.equal(q.paysOn.toISOString(), "2027-01-03T08:00:00.000Z");
  assert.equal(keyDay(q.paysOn), "Jan 3");
  // ruleDay / ruleMonth are still for dates worked out in UTC (the month a monthly total covers).
  assert.equal(ruleDay(t("2027-01-03T00:00:00Z")), "Jan 3");
  assert.equal(keyDay(t("2027-01-03T00:00:00Z")), "Jan 2"); // why ruleDay exists: as a Pacific moment that instant is 4pm on Jan 2
  assert.equal(ruleMonth(t("2026-12-01T00:00:00Z")), "December");
  // Calendar-day helpers the quarter rules stand on.
  assert.equal(addDays("2026-12-31", 3), "2027-01-03");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(addDays("2028-03-01", -1), "2028-02-29"); // leap year
  assert.equal(daysBetween("2026-12-30", "2026-12-31"), 1);
  assert.equal(daysBetween("2026-03-07", "2026-03-09"), 2); // across the clock change: still two calendar days
  assert.equal(startOfKeyDay("2026-07-01").toISOString(), "2026-07-01T07:00:00.000Z");
  assert.equal(startOfKeyDay("2027-01-01").toISOString(), "2027-01-01T08:00:00.000Z");
  assert.throws(() => startOfKeyDay("not a day"));
});

test("the answers do not depend on the clock zone of the machine they run on", () => {
  const before = process.env.TZ;
  try {
    for (const zone of ["UTC", "Asia/Tokyo", "America/New_York", "America/Los_Angeles"]) {
      process.env.TZ = zone;
      assert.equal(keyIsoDay(t("2026-12-07T02:00:00Z")), "2026-12-06", zone);
      assert.equal(keyDayTime(t("2026-12-07T02:00:00Z")), "Dec 6, 6:00 PM", zone);
      assert.equal(endOfKeyDay("2026-12-19")?.toISOString(), "2026-12-20T07:59:59.000Z", zone);
    }
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});
