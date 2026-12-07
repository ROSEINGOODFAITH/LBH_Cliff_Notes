import { test } from "node:test";
import assert from "node:assert/strict";
import { parseQuarter, quarterOf } from "../src/lib/key/bonus";
import { KEY_CONFIG } from "../src/lib/key/config";
import {
  QUARTER_ALERT_CRON,
  adminLink,
  alertGate,
  alertRecipients,
  buildQuarterAlert,
  isDayBeforeQuarterEnd,
  quarterAlertKey,
  runQuarterAlert,
  type AlertDeps,
  type AlertSwitches,
  type QuarterAlertInput,
} from "../src/lib/key/quarter-alert";
import { pacificTime } from "../src/lib/key/time";

const at = (wall: string) => pacificTime(wall)!;

/* ------------------------------------------------------------------ when */

test("the alert is due on the day before the quarter's last day, all day Pacific, for all four quarters", () => {
  const days: Array<[string, string, string]> = [
    // the alert day, the day before it, the quarter's last day
    ["2026-03-30", "2026-03-29", "2026-03-31"],
    ["2026-06-29", "2026-06-28", "2026-06-30"],
    ["2026-09-29", "2026-09-28", "2026-09-30"],
    ["2026-12-30", "2026-12-29", "2026-12-31"],
  ];
  for (const [alertDay, before, lastDay] of days) {
    assert.equal(isDayBeforeQuarterEnd(at(`${alertDay}T08:00`)), true, alertDay); // when the schedule runs
    assert.equal(isDayBeforeQuarterEnd(at(`${alertDay}T00:00`)), true, alertDay); // first minute of the day
    assert.equal(isDayBeforeQuarterEnd(at(`${alertDay}T23:59`)), true, alertDay); // last minute of the day
    assert.equal(isDayBeforeQuarterEnd(at(`${before}T23:59`)), false, before);
    assert.equal(isDayBeforeQuarterEnd(at(`${before}T08:00`)), false, before);
    assert.equal(isDayBeforeQuarterEnd(at(`${lastDay}T00:00`)), false, lastDay); // the last day itself: too late, not sent again
    assert.equal(isDayBeforeQuarterEnd(at(`${lastDay}T08:00`)), false, lastDay);
  }
  // Exactly one day a quarter: 4 in a year.
  let hits = 0;
  for (let d = at("2026-01-01T08:00").getTime(); d < at("2027-01-01T00:00").getTime(); d += 86_400_000) if (isDayBeforeQuarterEnd(new Date(d + 3_600_000))) hits++;
  assert.equal(hits, 4);
});

test("the day is judged in Pacific time, not UTC, in summer time and winter time", () => {
  // Dec 30, 5 pm Pacific is already Dec 31 in UTC: still the alert day.
  assert.equal(new Date("2026-12-31T01:00:00Z").getUTCDate(), 31);
  assert.equal(isDayBeforeQuarterEnd(new Date("2026-12-31T01:00:00Z")), true);
  // Dec 29, 5 pm Pacific is Dec 30 in UTC: not yet.
  assert.equal(isDayBeforeQuarterEnd(new Date("2026-12-30T01:00:00Z")), false);
  // Winter (UTC-8): the alert day runs 08:00 UTC Dec 30 → 08:00 UTC Dec 31.
  assert.equal(isDayBeforeQuarterEnd(new Date("2026-12-30T07:59:59Z")), false);
  assert.equal(isDayBeforeQuarterEnd(new Date("2026-12-30T08:00:00Z")), true);
  assert.equal(isDayBeforeQuarterEnd(new Date("2026-12-31T07:59:59Z")), true);
  assert.equal(isDayBeforeQuarterEnd(new Date("2026-12-31T08:00:00Z")), false);
  // Summer (UTC-7): Jun 29 runs 07:00 UTC Jun 29 → 07:00 UTC Jun 30.
  assert.equal(isDayBeforeQuarterEnd(new Date("2026-06-29T06:59:59Z")), false);
  assert.equal(isDayBeforeQuarterEnd(new Date("2026-06-29T07:00:00Z")), true);
  assert.equal(isDayBeforeQuarterEnd(new Date("2026-06-30T06:59:59Z")), true);
  assert.equal(isDayBeforeQuarterEnd(new Date("2026-06-30T07:00:00Z")), false);
  // Q1 ends after the March clock change, Q4's alert comes after the November one: 8 am on the wall clock is 8 am either way.
  assert.equal(at("2026-03-30T08:00").toISOString(), "2026-03-30T15:00:00.000Z");
  assert.equal(at("2026-12-30T08:00").toISOString(), "2026-12-30T16:00:00.000Z");
  // The days the clocks change are not alert days.
  assert.equal(isDayBeforeQuarterEnd(at("2026-03-08T08:00")), false);
  assert.equal(isDayBeforeQuarterEnd(at("2026-11-01T08:00")), false);
  // The schedule itself is 8:00 in the morning in the business time zone, every day.
  assert.equal(QUARTER_ALERT_CRON, "TZ=America/Los_Angeles 0 8 * * *");
  assert.equal(KEY_CONFIG.timeZone, "America/Los_Angeles");
  assert.equal(quarterAlertKey("2026-Q4"), "key-quarter-alert-2026-Q4");
});

/* ------------------------------------------------------------------- who */

const team = ["david@example.com", "David@Example.org"];

test("who gets it: KEY_ALERT_EMAIL, else the first team email; never anyone else", () => {
  assert.deepEqual(alertRecipients("owner@example.com", team), { to: ["owner@example.com"], from: "setting" });
  assert.deepEqual(alertRecipients(" owner@example.com , books@example.com ", team), { to: ["owner@example.com", "books@example.com"], from: "setting" });
  assert.deepEqual(alertRecipients(undefined, team), { to: ["david@example.com"], from: "team" }); // the first only: one copy
  assert.deepEqual(alertRecipients("", team), { to: ["david@example.com"], from: "team" });
  assert.deepEqual(alertRecipients("", []), { to: [], from: "none" });
  assert.equal(alertRecipients("not-an-email", team).invalid, "not-an-email");
  assert.equal(alertRecipients("a@b.com\nBcc: x@y.com", team).to.length, 0); // no header tricks through the setting
});

const on: AlertSwitches = { mock: false, keyMock: false, emailOff: false, gmailConfigured: true, alertEmail: "owner@example.com", teamEmails: team };

test("the gate: nothing can be sent in mock mode, with email off, without Gmail or without an address", () => {
  assert.deepEqual(alertGate(on), { ok: true, to: ["owner@example.com"] });
  assert.deepEqual(alertGate({ ...on, alertEmail: undefined }), { ok: true, to: ["david@example.com"] });
  const blocked: Array<[Partial<AlertSwitches>, RegExp]> = [
    [{ mock: true }, /MOCK=1/],
    [{ keyMock: true }, /KEY_MOCK=1/],
    [{ emailOff: true }, /KEY_EMAIL=off/],
    [{ gmailConfigured: false }, /Gmail is not configured/],
    [{ alertEmail: "nope" }, /not a valid email/],
    [{ alertEmail: "", teamEmails: [] }, /no address/],
  ];
  for (const [change, why] of blocked) {
    const g = alertGate({ ...on, ...change });
    assert.equal(g.ok, false);
    assert.match(g.ok ? "" : g.reason, why);
    assert.equal(/@/.test(g.ok ? "" : g.reason), false); // a reason is shown on screen and logged: never an address
  }
});

/* ------------------------------------------------------------------ what */

const TOP = KEY_CONFIG.quarterlyBonus.topN; // five
const handles = ["@lena.lux", "@dani.dabs", "@maya.smells", "@theo.notes", "@rae.scents"];
const bottles = [211, 188, 171, 140, 126];
const shares = [71860, 64027, 58237, 47679, 42912]; // $2,847.15 split by those bottles (836 in all)

function input(over: Partial<QuarterAlertInput> = {}): QuarterAlertInput {
  return {
    quarter: parseQuarter("2026-Q4")!,
    rate: 0.05,
    armyNetCents: 5_694_300,
    salesCents: 284_715,
    topupCents: 0,
    potCents: 284_715,
    top: handles.map((handle, i) => ({ rank: i + 1, handle, bottles: bottles[i], cents: shares[i] })),
    eligibleCount: 21,
    heldSales: 7,
    receiptsToReview: 4,
    adminUrl: "https://key.example.com/key-admin",
    ...over,
  };
}

const times = (text: string, part: string) => text.split(part).length - 1;

test("the email: the pot total, one row per seller who shares, the counts, what happens next, and the Back Room link exactly once", () => {
  assert.equal(TOP, 5);
  assert.equal(handles.length, TOP);
  assert.equal(shares.reduce((s, c) => s + c, 0), 284_715);
  const { subject, body } = buildQuarterAlert(input());
  assert.equal(subject, "2026 Q4 ends tomorrow at midnight Pacific. The pot is $2,847.15");
  assert.match(body, /^2026 Q4 ends tomorrow, Thursday Dec 31, at midnight Pacific\.$/m);
  assert.match(body, /^THE POT RIGHT NOW: \$2,847\.15$/m);
  assert.match(body, /^- Army sales this quarter: \$56,943\.00$/m);
  assert.match(body, /^- 5% of those sales: \$2,847\.15$/m);
  assert.match(body, /^- Your top-up: \$0\.00$/m);
  // one row per seller in the top group, in rank order, each with bottles and the estimated share
  assert.match(body, /^TOP 5 RIGHT NOW \(Bottles Sold, estimated share\)$/m);
  const rows = body.split("\n").filter((l) => /^\d+\. @/.test(l));
  assert.equal(rows.length, TOP);
  assert.equal(rows[0], "1. @lena.lux · 211 bottles · $718.60");
  assert.equal(rows[TOP - 1], "5. @rae.scents · 126 bottles · $429.12");
  assert.match(body, /^21 members have sold a bottle this quarter\. Only the top 5 share the pot\.$/m);
  // what is waiting on him
  assert.match(body, /^- 7 held sales$/m);
  assert.match(body, /^- 4 receipts to review$/m);
  assert.match(body, /Clear them before the close/);
  // what happens next
  assert.match(body, /Sales after that count toward 2027 Q1\./);
  assert.match(body, /tap "Approve payout"/);
  assert.match(body, /It pays Jan 3, 3 days after the quarter ends\./);
  // the link, once
  assert.equal(times(body, "https://key.example.com/key-admin"), 1);
  assert.equal(times(body, "/key-admin"), 1);
  assert.equal(times(body, "http"), 1);
  // plain text, short
  assert.equal(/<[a-z]/i.test(body), false);
  assert.ok(body.split("\n").length < 45);
  assert.equal(body.includes("THIS IS A TEST"), false);
});

test("the email adapts: top-up, fewer than 10 sellers, nobody selling, nothing waiting, no known address, test mark", () => {
  const topped = buildQuarterAlert(input({ topupCents: 50_000, potCents: 334_715 }));
  assert.match(topped.body, /^THE POT RIGHT NOW: \$3,347\.15$/m);
  assert.match(topped.body, /^- Your top-up: \$500\.00$/m);
  assert.match(topped.subject, /The pot is \$3,347\.15$/);

  const four = buildQuarterAlert(input({ top: input().top.slice(0, 4), eligibleCount: 4 }));
  assert.ok(4 < TOP);
  assert.match(four.body, /^TOP 4 RIGHT NOW/m);
  assert.equal(four.body.split("\n").filter((l) => /^\d+\. @/.test(l)).length, 4);
  assert.match(four.body, /^Only 4 members have sold a bottle this quarter, so only those 4 share the pot\.$/m);
  // exactly as many sellers as seats: everyone who sold shares, and it says so plainly
  const exact = buildQuarterAlert(input({ eligibleCount: TOP }));
  assert.match(exact.body, /^5 members have sold a bottle this quarter\. All 5 share the pot\.$/m);
  // the rate line follows the rate it is given
  assert.match(buildQuarterAlert(input({ rate: 0.075 })).body, /^- 7\.5% of those sales: /m);
  const one = buildQuarterAlert(input({ top: [{ rank: 1, handle: "@solo", bottles: 1, cents: 171 }], eligibleCount: 1, potCents: 171 }));
  assert.match(one.body, /^1\. @solo · 1 bottle · \$1\.71$/m);
  assert.match(one.body, /^Only 1 member has sold a bottle this quarter, so only that one shares the pot\.$/m);

  const nobody = buildQuarterAlert(input({ top: [], eligibleCount: 0, armyNetCents: 0, salesCents: 0, potCents: 0, heldSales: 0, receiptsToReview: 0 }));
  assert.match(nobody.body, /NOBODY HAS SOLD A BOTTLE THIS QUARTER YET/);
  assert.match(nobody.body, /nothing is paid and the pot does not carry over/);
  assert.match(nobody.body, /^Nothing\. No held sales and no receipts to review\.$/m);
  assert.equal(nobody.body.includes("Clear them"), false);

  const single = buildQuarterAlert(input({ heldSales: 1, receiptsToReview: 0 }));
  assert.match(single.body, /^- 1 held sale$/m);
  assert.match(single.body, /^- 0 receipts to review$/m);

  const noAddress = buildQuarterAlert(input({ adminUrl: null }));
  assert.match(noAddress.body, /^Back Room: open the app and go to \/key-admin$/m);
  assert.equal(times(noAddress.body, "http"), 0);

  const trial = buildQuarterAlert(input({ test: true }));
  assert.match(trial.subject, /^TEST: 2026 Q4 ends tomorrow/);
  assert.match(trial.body, /^THIS IS A TEST\./);
  // a summer quarter names its own days
  const q2 = buildQuarterAlert(input({ quarter: parseQuarter("2026-Q2")! }));
  assert.match(q2.body, /^2026 Q2 ends tomorrow, Tuesday Jun 30, at midnight Pacific\.$/m);
  assert.match(q2.body, /count toward 2026 Q3\./);
  assert.match(q2.body, /It pays Jul 3,/);
});

test("the Back Room link is the app's public address + /key-admin", () => {
  assert.equal(adminLink("https://key.example.com"), "https://key.example.com/key-admin");
  assert.equal(adminLink("https://key.example.com/"), "https://key.example.com/key-admin");
  assert.equal(adminLink(""), null);
  assert.equal(adminLink(null), null);
  assert.equal(adminLink("key.example.com"), null); // not a full address: better no link than a broken one
});

/* ------------------------------------------------------------- send once */

function harness(over: Partial<AlertDeps> & { switches?: Partial<AlertSwitches> } = {}) {
  const sent: Array<{ to: string[]; subject: string; body: string }> = [];
  const recorded = new Set<string>();
  const logs: string[] = [];
  let loads = 0;
  const { switches, ...rest } = over;
  const deps: AlertDeps = {
    now: at("2026-12-30T08:00"),
    test: false,
    gate: () => alertGate({ ...on, ...switches }),
    alreadySent: async (period) => recorded.has(period),
    load: async (quarter) => {
      loads++;
      const { test: _t, ...data } = input({ quarter });
      return data;
    },
    send: async (m) => {
      sent.push(m);
    },
    record: async (period) => {
      recorded.add(period);
    },
    log: (line) => logs.push(line),
    ...rest,
  };
  return { deps, sent, recorded, logs, loads: () => loads };
}

test("send once: the scheduled run sends on the alert day, and a second run (retry, replay, next hour) sends nothing", async () => {
  const h = harness();
  const first = await runQuarterAlert(h.deps);
  assert.deepEqual(first, { status: "sent", period: "2026-Q4", recipients: 1, subject: "2026 Q4 ends tomorrow at midnight Pacific. The pot is $2,847.15" });
  assert.equal(h.sent.length, 1);
  assert.deepEqual(h.sent[0].to, ["owner@example.com"]);
  assert.deepEqual([...h.recorded], ["2026-Q4"]);
  // run it again, and again later the same day
  assert.deepEqual(await runQuarterAlert(h.deps), { status: "already_sent", period: "2026-Q4" });
  assert.deepEqual(await runQuarterAlert({ ...h.deps, now: at("2026-12-30T21:00") }), { status: "already_sent", period: "2026-Q4" });
  assert.equal(h.sent.length, 1);
  assert.equal(h.loads(), 1); // the second run stops before it even reads the numbers
  // next quarter gets its own alert
  assert.equal((await runQuarterAlert({ ...h.deps, now: at("2027-03-30T08:00") })).status, "sent");
  assert.equal(h.sent.length, 2);
  assert.match(h.sent[1].subject, /^2027 Q1 ends tomorrow/);
  assert.deepEqual([...h.recorded], ["2026-Q4", "2027-Q1"]);
});

test("on every other day the scheduled run does nothing at all", async () => {
  for (const day of ["2026-12-06T08:00", "2026-12-29T08:00", "2026-12-31T08:00", "2027-01-01T08:00"]) {
    const h = harness({ now: at(day) });
    assert.deepEqual(await runQuarterAlert(h.deps), { status: "not_due", period: quarterOf(at(day)).label });
    assert.equal(h.sent.length, 0);
    assert.equal(h.loads(), 0);
    assert.equal(h.logs.length, 0);
  }
});

test("nothing is sent when Gmail is not configured or MOCK is on; one plain log line, with no address in it", async () => {
  for (const switches of [{ gmailConfigured: false }, { mock: true }, { keyMock: true }, { emailOff: true }] as Array<Partial<AlertSwitches>>) {
    for (const test of [false, true]) {
      const h = harness({ switches, test });
      const res = await runQuarterAlert(h.deps);
      assert.equal(res.status, "skipped");
      assert.equal(h.sent.length, 0);
      assert.equal(h.recorded.size, 0); // a skipped day is not marked as sent
      assert.equal(h.loads(), 0);
      assert.equal(h.logs.length, 1);
      assert.match(h.logs[0], /^\[key\] quarter-end alert for 2026-Q4 not sent: /);
      assert.equal(/@/.test(h.logs[0]), false);
    }
  }
  // a successful send logs how many addresses, never which
  const ok = harness();
  await runQuarterAlert(ok.deps);
  assert.deepEqual(ok.logs, ["[key] quarter-end alert for 2026-Q4 sent to 1 address"]);
});

test("the test button sends now, marked TEST, without using up the quarter's real alert", async () => {
  const h = harness({ now: at("2026-12-06T14:00"), test: true }); // an ordinary day
  const res = await runQuarterAlert(h.deps);
  assert.equal(res.status, "sent");
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0].subject, /^TEST: /);
  assert.deepEqual(h.sent[0].to, ["owner@example.com"]); // the same address as the real one
  assert.equal(h.recorded.size, 0);
  // two tests in a row both send
  await runQuarterAlert(h.deps);
  assert.equal(h.sent.length, 2);
  // and the real one still goes out on Dec 30
  const real = await runQuarterAlert({ ...h.deps, test: false, now: at("2026-12-30T08:00") });
  assert.equal(real.status, "sent");
  assert.equal(h.sent.length, 3);
  assert.equal(/^TEST/.test(h.sent[2].subject), false);
});

test("a send that fails is not recorded as sent, and the error reaches the caller", async () => {
  const h = harness({
    send: async () => {
      throw new Error("Gmail 500");
    },
  });
  await assert.rejects(() => runQuarterAlert(h.deps), /Gmail 500/);
  assert.equal(h.recorded.size, 0);
});
