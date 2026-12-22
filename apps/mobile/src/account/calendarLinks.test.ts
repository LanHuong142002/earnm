import { describe, expect, it } from "vitest";

import { calendarFeedLinks, parseCalendarFeedState, parseCreatedCalendarFeed } from "./calendarLinks";

describe("calendarFeedLinks", () => {
  it("builds the https, webcal and Google links from the API URL and path", () => {
    const links = calendarFeedLinks("https://api.example.com", "/calendar/abc.ics");
    expect(links.https).toBe("https://api.example.com/calendar/abc.ics");
    expect(links.webcal).toBe("webcal://api.example.com/calendar/abc.ics");
    expect(links.google).toBe(
      `https://calendar.google.com/calendar/r?cid=${encodeURIComponent("webcal://api.example.com/calendar/abc.ics")}`,
    );
  });

  it("ignores a trailing slash on the API URL", () => {
    expect(calendarFeedLinks("https://api.example.com/", "/calendar/abc.ics").https).toBe(
      "https://api.example.com/calendar/abc.ics",
    );
  });

  it("keeps http for a local API but still offers webcal", () => {
    const links = calendarFeedLinks("http://localhost:3000", "/calendar/abc.ics");
    expect(links.https).toBe("http://localhost:3000/calendar/abc.ics");
    expect(links.webcal).toBe("webcal://localhost:3000/calendar/abc.ics");
  });
});

describe("response guards", () => {
  it("accepts the state shapes", () => {
    expect(parseCalendarFeedState({ on: false, createdAt: null })).toEqual({ on: false, createdAt: null });
    expect(parseCalendarFeedState({ on: true, createdAt: "2026-12-22T01:00:00.000Z" })).toEqual({
      on: true,
      createdAt: "2026-12-22T01:00:00.000Z",
    });
  });

  it("rejects bad state and created shapes", () => {
    expect(parseCalendarFeedState({ on: "yes" })).toBeNull();
    expect(parseCalendarFeedState(null)).toBeNull();
    expect(parseCreatedCalendarFeed({ path: 3, createdAt: "x" })).toBeNull();
    expect(parseCreatedCalendarFeed({ path: "/calendar/a.ics", createdAt: "x" })).toEqual({
      path: "/calendar/a.ics",
      createdAt: "x",
    });
  });
});
