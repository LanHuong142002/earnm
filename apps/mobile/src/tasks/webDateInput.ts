import { dateToDay, dateToTime } from "./formState";

/** The latest day the web date input accepts, matching the native picker's limit. */
export const MAX_DAY = "9999-12-31";

/**
 * Conversions between the app's day (`YYYY-MM-DD`) and time (`HH:mm`) strings and what a browser
 * `<input type="date">` / `<input type="time">` reads and reports. All values are local time.
 */

/** A real calendar day as `YYYY-MM-DD`, or null for an empty or invalid input value. */
export function parseDayInput(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1) return null;
  const date = new Date(y, mo - 1, d, 12, 0, 0, 0);
  date.setFullYear(y);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** `HH:mm` (seconds, if the browser adds them, are dropped), or null for an empty or invalid value. */
export function parseTimeInput(value: string): string | null {
  const m = /^(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(value);
  if (!m) return null;
  if (Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1]}:${m[2]}`;
}

/** What to put in a date input for `day`: the day when valid, else empty. */
export function dayToInputValue(day: string | null): string {
  return day !== null && parseDayInput(day) !== null ? day : "";
}

/** What to put in a time input for `time`: `HH:mm` when valid, else empty. */
export function timeToInputValue(time: string | null): string {
  return time !== null ? (parseTimeInput(time) ?? "") : "";
}

/** The input's `min` for a day: today, or undefined when the day may be in the past. */
export function minDayAttr(now: Date, limitToFuture: boolean): string | undefined {
  return limitToFuture ? dateToDay(now) : undefined;
}

/** The input's `min` for a time on `day`: the current time when the day is today, else undefined. */
export function minTimeAttr(day: string, now: Date): string | undefined {
  return day === dateToDay(now) ? dateToTime(now) : undefined;
}
