/**
 * THE KEY — dates and times in the business time zone (Pacific).
 *
 * Every date a person SEES and every date a person TYPES goes through this
 * file, so a member who joins at 6pm in Los Angeles shows as that day (not the
 * next one, which is what UTC says), and a Drop that "closes Dec 19" closes at
 * the end of Dec 19 in Los Angeles. Daylight saving comes from the real time
 * zone (Intl), never a fixed offset. The server's own clock zone is ignored.
 *
 * Quarters are Pacific too (David's decision, Dec 2026): a quarter ends at
 * midnight in Los Angeles and its bonus pays from the start of the pay day
 * there. bonus.ts builds those boundaries from the helpers at the bottom of
 * this file (startOfKeyDay / addDays / daysBetween).
 *
 * The Back Room's Command Center month (Bottles Sold "this month" and its
 * per-day chart) is Pacific too (David, Dec 2026): it starts at midnight on
 * the 1st in Los Angeles (startOfKeyMonth) and each bar is a Pacific day.
 *
 * What is NOT here: the other money cut-offs (pending hold, code expiry,
 * spike window, monthly mini budget). Those are still computed in UTC or as
 * plain durations elsewhere. `ruleDay` / `ruleMonth` exist so a
 * UTC-computed calendar date still reads correctly.
 *
 * Unit tested in tests/key-time.test.ts.
 */
import { KEY_CONFIG } from "./config";

const ZONE: string = KEY_CONFIG.timeZone;

const show = (d: Date, options: Intl.DateTimeFormatOptions, timeZone: string = ZONE): string => new Intl.DateTimeFormat("en-US", { ...options, timeZone }).format(d);

/* ----------------------------------------------------------------- showing */

/** "Dec 19" */
export function keyDay(d: Date, timeZone: string = ZONE): string {
  return show(d, { month: "short", day: "numeric" }, timeZone);
}

/** "December 6, 2026" */
export function keyLongDate(d: Date, timeZone: string = ZONE): string {
  return show(d, { month: "long", day: "numeric", year: "numeric" }, timeZone);
}

/** "9:12 AM" */
export function keyClock(d: Date, timeZone: string = ZONE): string {
  return show(d, { hour: "numeric", minute: "2-digit" }, timeZone);
}

/** "Dec 11, 9:00 AM" */
export function keyDayTime(d: Date, timeZone: string = ZONE): string {
  return show(d, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }, timeZone);
}

/** "December": the Pacific month a moment falls in (the Command Center's "this month"). */
export function keyMonth(d: Date, timeZone: string = ZONE): string {
  return show(d, { month: "long" }, timeZone);
}

/** "2026-12-06" (the Back Room tables). */
export function keyIsoDay(d: Date, timeZone: string = ZONE): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** Lounge post time: "9:12 AM" if it was posted today (Pacific), "Dec 2" otherwise. */
export function postTime(at: Date, now: Date = new Date(), timeZone: string = ZONE): string {
  return keyIsoDay(at, timeZone) === keyIsoDay(now, timeZone) ? keyClock(at, timeZone) : keyDay(at, timeZone);
}

/**
 * A RULE date: a calendar day that a money rule worked out in UTC and stored
 * as midnight UTC (the bonus pay date, the month a total covers). It names a
 * day, not a moment, so it is shown as that day: "Jan 3", never shifted to
 * "Jan 2" by the time zone. Use keyDay for anything that really happened at a
 * moment (joined, ordered, posted, closes).
 */
export function ruleDay(d: Date): string {
  return keyDay(d, "UTC");
}

/** The month a UTC-computed monthly total covers: "December". See ruleDay. */
export function ruleMonth(d: Date): string {
  return show(d, { month: "long" }, "UTC");
}

/* ------------------------------------------------------------------ typing */

/**
 * A wall-clock time in Los Angeles ("2027-01-03T09:00", what a datetime-local
 * or date input sends) as a real instant, daylight saving included. A bare
 * date means the start of that day. Returns null for anything unparseable.
 */
export function pacificTime(local: string | null | undefined, timeZone: string = ZONE): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec((local ?? "").trim());
  if (!m) return null;
  const [y, mo, d, h, mi, sec] = [1, 2, 3, 4, 5, 6].map((i) => Number(m[i] ?? 0));
  const want = Date.UTC(y, mo - 1, d, h, mi, sec);
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const wallAsUtc = (t: number) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  };
  // Two passes settle on the right offset on either side of a DST change.
  let guess = want;
  for (let i = 0; i < 2; i++) guess += want - wallAsUtc(guess);
  const out = new Date(guess);
  return Number.isNaN(out.getTime()) ? null : out;
}

/**
 * The last second of a Pacific day, from a date input ("2026-12-19"): what
 * "Closes Dec 19" means. Null for anything that is not a plain date.
 */
export function endOfKeyDay(date: string | null | undefined, timeZone: string = ZONE): Date | null {
  const day = (date ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? pacificTime(`${day}T23:59:59`, timeZone) : null;
}

/* ------------------------------------------------------------ calendar days */

/** "2026-12-31" + 3 → "2027-01-03". Plain calendar arithmetic on a date with no time, so daylight saving cannot bend it. */
export function addDays(isoDay: string, days: number): string {
  const [y, m, d] = isoDay.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Whole calendar days from one plain date to another ("2026-12-30" → "2026-12-31" is 1). */
export function daysBetween(fromIsoDay: string, toIsoDay: string): number {
  const at = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((at(toIsoDay) - at(fromIsoDay)) / 86_400_000);
}

/** The first instant of the Pacific month `d` falls in: midnight on the 1st in Los Angeles. */
export function startOfKeyMonth(d: Date = new Date(), timeZone: string = ZONE): Date {
  return startOfKeyDay(`${keyIsoDay(d, timeZone).slice(0, 8)}01`, timeZone);
}

/** The first instant of a Pacific day: midnight on the wall clock in Los Angeles, daylight saving included. */
export function startOfKeyDay(isoDay: string, timeZone: string = ZONE): Date {
  const at = pacificTime(isoDay, timeZone);
  if (!at) throw new Error(`Not a calendar day: ${isoDay}`);
  return at;
}
