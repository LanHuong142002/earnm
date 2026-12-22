import { describe, expect, it } from "vitest";
import { buildCalendar, escapeText, foldLine, formatUtc } from "./ics.js";

const base = {
  uid: "r1-1@earnm",
  start: new Date("2026-03-01T08:30:00Z"),
  end: new Date("2026-03-01T08:45:00Z"),
  stamp: new Date("2026-02-01T00:00:00Z"),
  summary: "Mua bột",
  description: "Tiệm A",
};

describe("ics", () => {
  it("escapes backslash, semicolon, comma and newlines", () => {
    expect(escapeText("a\\b;c,d\ne\r\nf")).toBe("a\\\\b\\;c\\,d\\ne\\nf");
  });

  it("formats UTC instants", () => {
    expect(formatUtc(new Date("2026-03-01T08:30:05.123Z"))).toBe("20260301T083005Z");
  });

  it("folds at 75 octets, never splitting a multibyte character", () => {
    const line = "SUMMARY:" + "ệ".repeat(60);
    const folded = foldLine(line);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    for (const [i, p] of parts.entries()) {
      expect(Buffer.byteLength(p, "utf8")).toBeLessThanOrEqual(75);
      if (i > 0) expect(p.startsWith(" ")).toBe(true);
    }
    expect(parts.map((p, i) => (i === 0 ? p : p.slice(1))).join("")).toBe(line);
  });

  it("leaves a short line alone", () => {
    expect(foldLine("A:B")).toBe("A:B");
  });

  it("builds the calendar with CRLF, header, event and alarm", () => {
    const out = buildCalendar([{ ...base, url: "https://app.example/projects/p/tasks/t" }]);
    expect(out.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(out.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    for (const l of [
      "BEGIN:VCALENDAR", "VERSION:2.0", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:earnm",
      "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H", "UID:r1-1@earnm",
      "DTSTAMP:20260201T000000Z", "DTSTART:20260301T083000Z", "DTEND:20260301T084500Z",
      "SUMMARY:Mua bột", "DESCRIPTION:Tiệm A", "URL:https://app.example/projects/p/tasks/t",
      "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT0S", "END:VALARM", "END:VEVENT",
    ]) expect(out).toContain(l + "\r\n");
    expect(out).toMatch(/PRODID:/);
  });

  it("omits URL when none is given and handles zero events", () => {
    expect(buildCalendar([base])).not.toContain("URL:");
    const empty = buildCalendar([]);
    expect(empty).not.toContain("BEGIN:VEVENT");
    expect(empty).toContain("END:VCALENDAR");
  });
});
