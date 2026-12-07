/**
 * THE KEY — dates and times in the business time zone (Pacific).
 *
 * Every date a person SEES and every date a person TYPES goes through this
 * file, so a member who joins at 6pm in Los Angeles shows as that day (not the
 * next one, which is what UTC says), and a Drop that "closes Dec 19" closes at
 * the end of Dec 19 in Los Angeles. Daylight saving comes from the real time
 * zone (Intl), never a fixed offset. The server's own clock zone is ignored.
 *
 * What is NOT here: the money and ranking cut-offs (quarter boundaries, the
 * bonus pay date, pending hold, code expiry, spike window, monthly mini
 * budget). Those are computed in UTC elsewhere and are unchanged. `ruleDay`
 * exists so their calendar dates still read correctly ("Pays Jan 3").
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
