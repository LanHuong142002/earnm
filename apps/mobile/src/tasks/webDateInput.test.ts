import { describe, expect, it } from "vitest";

import { dateToDay, dateToTime, dayToDate } from "./formState";
import {
  dayToInputValue,
  minDayAttr,
  minTimeAttr,
  parseDayInput,
  parseTimeInput,
  timeToInputValue,
} from "./webDateInput";

describe("parseDayInput", () => {
  it("accepts a padded real day", () => {
    expect(parseDayInput("2026-01-05")).toBe("2026-01-05");
    expect(parseDayInput("2024-02-29")).toBe("2024-02-29");
  });
  it("rejects empty, malformed and impossible days", () => {
    for (const v of ["", "2026-1-5", "2026-13-01", "2026-02-30", "2025-02-29", "abc", "0000-01-01", "2026-01-05T10:00"]) {
      expect(parseDayInput(v)).toBeNull();
    }
  });
  it("round trips with the app's day helpers in local time", () => {
    const day = dateToDay(new Date(2026, 0, 5, 23, 59));
    expect(day).toBe("2026-01-05");
    expect(parseDayInput(dayToInputValue(day))).toBe(day);
    expect(dateToDay(dayToDate(parseDayInput("2026-12-31")!))).toBe("2026-12-31");
  });
});

describe("parseTimeInput", () => {
  it("accepts HH:mm and drops seconds", () => {
    expect(parseTimeInput("09:05")).toBe("09:05");
    expect(parseTimeInput("23:59")).toBe("23:59");
    expect(parseTimeInput("07:30:15")).toBe("07:30");
    expect(parseTimeInput("07:30:15.250")).toBe("07:30");
  });
  it("rejects empty, malformed and out of range values", () => {
    for (const v of ["", "9:05", "24:00", "12:60", "noon", "12"]) expect(parseTimeInput(v)).toBeNull();
  });
  it("round trips with dateToTime", () => {
    const time = dateToTime(new Date(2026, 5, 1, 4, 7));
    expect(time).toBe("04:07");
    expect(parseTimeInput(timeToInputValue(time))).toBe(time);
  });
});

describe("input values", () => {
  it("are empty for null or invalid", () => {
    expect(dayToInputValue(null)).toBe("");
    expect(dayToInputValue("nope")).toBe("");
    expect(timeToInputValue(null)).toBe("");
    expect(timeToInputValue("99:99")).toBe("");
  });
  it("pass valid values through", () => {
    expect(dayToInputValue("2026-03-09")).toBe("2026-03-09");
    expect(timeToInputValue("08:00")).toBe("08:00");
  });
});

describe("min attributes", () => {
  const now = new Date(2026, 2, 9, 7, 4);
  it("min day is today (local, padded) only when limited to the future", () => {
    expect(minDayAttr(now, true)).toBe("2026-03-09");
    expect(minDayAttr(now, false)).toBeUndefined();
  });
  it("min time is now only on today", () => {
    expect(minTimeAttr("2026-03-09", now)).toBe("07:04");
    expect(minTimeAttr("2026-03-10", now)).toBeUndefined();
    expect(minTimeAttr("2026-03-08", now)).toBeUndefined();
  });
});
