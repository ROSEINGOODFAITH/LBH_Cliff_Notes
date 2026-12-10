/**
 * David's five picks (Dec 2026), the pure parts:
 *   1. creator-facing money shows exact cents ("$31.59"), never rounded to whole dollars;
 *      marketing figures ("$50", "$200", "$39", "15%") stay as they are;
 *   2. the pot is worded as "5% of every sale", never "every bottle sold adds 5%";
 *   3. held sales: the creator sees a count only ("1 sale being reviewed"), never an amount;
 *   4. emails read the member's own link rate instead of a typed "15%";
 *   5. the Command Center month is the Pacific month (startOfKeyMonth / keyMonth).
 * The database halves are in key-five-picks-db.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { KEY_CONFIG } from "../src/lib/key/config";
import { formatMoney } from "../src/lib/key/money";
import { potRateLabel, potSaleLine } from "../src/lib/key/bonus";
import { heldSalesLine } from "../src/lib/key/leak";
import { buildTrialEmail, buildTrialReminderEmail, buildVipEmail, withRate } from "../src/lib/key/filter";
import { keyMonth, startOfKeyMonth } from "../src/lib/key/time";
import { inviteBonusLabel } from "../src/lib/key/invite-bonus";
import { inStoreBonusLabel } from "../src/lib/key/instore";

const ROOT = path.join(__dirname, "..");
const code = (f: string) =>
  fs
    .readFileSync(path.join(ROOT, f), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

/* ------------------------------------------------------------------ 1. cents */

test("1 · money a creator earned shows exact cents: $31.59, not $32", () => {
  assert.equal(formatMoney(3_159), "$31.59");
  assert.equal(formatMoney(123_456), "$1,234.56");
  assert.equal(formatMoney(0), "$0.00");
  // The whole-dollar format still exists for marketing figures, which stay whole.
  assert.equal(formatMoney(3_159, { whole: true }), "$32");
  assert.equal(inviteBonusLabel(), "$50", "the invite bonus is a marketing figure: whole dollars");
  assert.equal(inStoreBonusLabel(), "$200", "the in-store video bonus is a marketing figure: whole dollars");
});

test("1 · no creator screen rounds earnings, the pot or the pot estimate to whole dollars", () => {
  for (const f of [
    "src/app/(key)/key/page.tsx", // Home: Earned, on the way
    "src/components/key/home-cards.tsx", // Home: the pot card
    "src/components/key/pot.tsx", // Army: the pot and "Your share right now"
    "src/app/(key)/key/posts/page.tsx", // Posts: per post, main link, header
    "src/app/(key)/key/submit/tracker.tsx", // Submit: earned on this post
  ]) {
    assert.doesNotMatch(code(f), /whole:\s*true/, `${f} rounds money to whole dollars`);
  }
});

/* ------------------------------------------------------------- 2. pot wording */

test("2 · the pot is worded as a share of every sale, the same everywhere", () => {
  assert.equal(potSaleLine(), "Laurel Bath House adds 5% of every sale to the pot.");
  assert.equal(potSaleLine(0.025), "Laurel Bath House adds 2.5% of every sale to the pot.");
  assert.equal(potRateLabel(), "5%");
  const files = [
    "src/components/key/home-cards.tsx",
    "src/components/key/pot.tsx",
    "src/app/(key)/key/details/page.tsx",
    "src/app/(key)/key/i/[token]/page.tsx",
    "src/app/(key)/key/apply/page.tsx",
    "src/app/(key)/key/army/page.tsx",
    "src/lib/key/adapters/email.ts",
    "src/lib/key/filter.ts",
    "src/lib/key/config.ts",
  ];
  for (const f of files) {
    const src = code(f);
    assert.doesNotMatch(src, /every bottle sold adds|bottle sold adds/i, `${f} still says "every bottle sold adds"`);
    assert.doesNotMatch(src, /every army sale|every sale the army makes/i, `${f} words the pot two ways`);
  }
  // Home's pot card says the one sentence.
  assert.match(code("src/components/key/home-cards.tsx"), /potSaleLine\(\)/);
  assert.match(code("src/components/key/pot.tsx"), /potSaleLine\(\)/);
});

/* ---------------------------------------------------------- 3. held sales */

test("3 · held sales: a count only, in neutral words, and nothing when none", () => {
  assert.equal(heldSalesLine(0), null);
  assert.equal(heldSalesLine(-2), null);
  assert.equal(heldSalesLine(Number.NaN), null);
  assert.equal(heldSalesLine(1), "1 sale being reviewed");
  assert.equal(heldSalesLine(2), "2 sales being reviewed");
  assert.equal(heldSalesLine(1_200), "1,200 sales being reviewed");
  for (const n of [1, 2, 7]) {
    const line = heldSalesLine(n) ?? "";
    assert.doesNotMatch(line, /\$|held|reject|leak|coupon|spike|paused/i, "no amount, no reason, no alarming word");
  }
});

test("3 · Home and Posts show the held count (and only the count)", () => {
  for (const f of ["src/app/(key)/key/page.tsx", "src/app/(key)/key/posts/page.tsx"]) {
    const src = code(f);
    assert.match(src, /memberHeldSalesCount\(member\.id\)/, `${f} reads this member's held sales`);
    assert.match(src, /heldSalesLine\(held\)/, `${f} words it with heldSalesLine`);
  }
});

/* ------------------------------------------------------------ 4. email rates */

test("4 · {rate} fills with the member's rate, the standard rate when there is none", () => {
  assert.equal(withRate("earn {rate} now"), "earn 15% now");
  assert.equal(withRate("earn {rate} now", 0.35), "earn 35% now");
  assert.equal(withRate("earn {rate} now", 0.125), "earn 12.5% now");
  assert.equal(withRate("earn {rate} now", null), "earn 15% now");
  assert.equal(withRate("earn {rate} now", Number.NaN), "earn 15% now");
  assert.equal(withRate("no rate here", 0.35), "no rate here");
  // No email copy types the standard rate in.
  for (const line of [KEY_CONFIG.apply.trial.accountButton, KEY_CONFIG.vip.email.shareLine]) {
    assert.doesNotMatch(line, /\d+%/, `"${line}" types a rate in`);
    assert.match(line, /\{rate\}/);
  }
});

test("4 · the VIP 'You made it' email says the member's own rate; the standard rate otherwise", () => {
  const base = { why: "first_sale" as const, name: "Tia", link: "laurelbathhouse.com/tia", code: "TIA", scentUrl: null, homeUrl: "https://key.example/key" };
  const own = buildVipEmail({ ...base, linkRate: 0.35 });
  for (const v of [own.text, own.html]) {
    assert.match(v, /still earn 35% on every sale/);
    assert.doesNotMatch(v, /15%/, "not the standard rate");
    assert.doesNotMatch(v, /\{rate\}/);
  }
  const std = buildVipEmail(base);
  assert.match(std.text, /still earn 15% on every sale/);
  assert.match(std.html, /still earn 15% on every sale/);
});

test("4 · the trial email (sent before an account exists) uses the standard rate from config", () => {
  const mail = buildTrialEmail({ code: "TRIAL-ABCDEF", shopUrl: null, accountUrl: "https://a.example/key/i/t", trialUrl: "https://a.example/key/apply?done=trial&t=t", codeEndsAt: null });
  const want = `earn ${Math.round(KEY_CONFIG.commissionRate * 100)}%`;
  assert.ok(mail.text.includes(want), want);
  assert.ok(mail.html.includes(want), want);
  assert.doesNotMatch(mail.text + mail.html, /\{rate\}/);
});

test("4 · the day-20 reminder states no rate at all (nothing to get wrong)", () => {
  const mail = buildTrialReminderEmail({ daysLeft: 10, name: "Ned", link: "laurelbathhouse.com/ned", code: "NED", homeUrl: "https://key.example/key" });
  const visible = mail.html.replace(/<head>[\s\S]*<\/head>/, "").replace(/<[^>]+>/g, " ");
  assert.doesNotMatch(mail.text + visible, /\d+(?:\.\d+)?%|\{rate\}/);
});

test("4 · the VIP email is sent with the member's own link rate", () => {
  const src = code("src/lib/key/filter-service.ts");
  const call = src.slice(src.indexOf("buildVipEmail({"), src.indexOf("\n", src.indexOf("buildVipEmail({")));
  assert.match(call, /linkRate: memberRate\(m, "shopify"\)/);
});

/* --------------------------------------------------------- 5. Pacific month */

test("5 · the Command Center month starts at midnight on the 1st in Los Angeles", () => {
  // Dec 1 2026, 1am Pacific (09:00 UTC): December. Midnight Pacific on Dec 1 = 08:00 UTC (PST).
  assert.equal(startOfKeyMonth(new Date("2026-12-15T12:00:00Z")).toISOString(), "2026-12-01T08:00:00.000Z");
  // Nov 30, 9pm Pacific is still November in Los Angeles even though it is Dec 1 in UTC.
  assert.equal(startOfKeyMonth(new Date("2026-12-01T05:00:00Z")).toISOString(), "2026-11-01T07:00:00.000Z", "Nov 1 midnight PDT = 07:00 UTC");
  assert.equal(keyMonth(new Date("2026-12-01T05:00:00Z")), "November");
  // New Year's Eve, 7pm in Los Angeles: still December.
  assert.equal(keyMonth(new Date("2027-01-01T03:00:00Z")), "December");
  assert.equal(startOfKeyMonth(new Date("2027-01-01T03:00:00Z")).toISOString(), "2026-12-01T08:00:00.000Z");
  // Daylight saving: March 2027 starts in PST.
  assert.equal(startOfKeyMonth(new Date("2027-03-20T12:00:00Z")).toISOString(), "2027-03-01T08:00:00.000Z");
});

test("5 · the Command Center no longer counts its month from the 1st in UTC", () => {
  const svc = code("src/lib/key/payout-service.ts");
  const body = svc.slice(svc.indexOf("export async function commandCenter"), svc.indexOf("export async function topSellers"));
  assert.doesNotMatch(body, /monthStart\(|time zone 'UTC'/);
  assert.match(body, /startOfKeyMonth\(now\)/);
  assert.match(code("src/app/key-admin/page.tsx"), /keyMonth\(cc\.monthFrom\)/);
});
