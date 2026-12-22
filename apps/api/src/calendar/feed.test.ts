import ICAL from "ical.js";
import { describe, expect, it } from "vitest";
import { occurrencesBetween } from "../reminders/occurrences.js";
import { createClock, createSignedInUser, prisma, useTestApp } from "../test/helpers.js";
import { buildFeed } from "./feed.js";
import { addMember, seedProject, seedReminder, seedTask } from "./seed.test-util.js";

const NOW = new Date("2026-03-01T00:00:00Z");

function when(e: ICAL.Component, name: string): Date {
  return (e.getFirstPropertyValue(name) as ICAL.Time).toJSDate();
}

function events(text: string) {
  const comp = new ICAL.Component(ICAL.parse(text));
  return comp.getAllSubcomponents("vevent");
}

describe("buildFeed", () => {
  useTestApp();
  const clock = createClock(NOW);

  async function setup() {
    const u = await createSignedInUser(clock);
    const p = await seedProject();
    await addMember(p, u.id, "member");
    const t = await seedTask(p);
    return { u, p, t };
  }

  it("matches occurrences.ts for once, daily, weekly and monthly in another timezone", async () => {
    const { u, t } = await setup();
    const tz = "America/New_York";
    const rules = [
      { startDate: "2026-03-10", repeat: "once" as const },
      { startDate: "2026-02-25", repeat: "daily" as const },
      { startDate: "2026-02-25", repeat: "weekly" as const, weekdays: [1, 4] },
      { startDate: "2026-01-31", repeat: "monthly" as const },
    ];
    const expected: number[] = [];
    for (const rule of rules) {
      await seedReminder(t, [u.id], { ...rule, time: "23:30", timezone: tz });
      expected.push(
        ...occurrencesBetween(
          { startDate: rule.startDate, time: "23:30", timezone: tz, repeat: rule.repeat, weekdays: rule.weekdays ?? [], endDate: null },
          new Date(NOW.getTime() - 7 * 86_400_000),
          new Date(NOW.getTime() + 90 * 86_400_000),
        ).map((d) => d.getTime()),
      );
    }
    const evs = events(await buildFeed(prisma, u.id, NOW));
    const got = evs.map((e) => when(e!, "dtstart").getTime());
    expect(got.length).toBe(expected.length);
    expect([...got].sort()).toEqual([...expected].sort());
    expect(got).toEqual([...got].sort((a, b) => a - b));
  });

  it("emits title, project name, 15 minute span, 0 minute alarm and link", async () => {
    const { u, p, t } = await setup();
    await seedReminder(t, [u.id], { startDate: "2026-03-05", time: "09:00" });
    const [e] = events(await buildFeed(prisma, u.id, NOW, "https://app.example/"));
    expect(e!.getFirstPropertyValue("summary")).toBe("Mua bột");
    const link = `https://app.example/projects/${p}/tasks/${t}`;
    expect(e!.getFirstPropertyValue("description")).toBe(`Tiệm A\n${link}`);
    expect(e!.getFirstPropertyValue("url")).toBe(link);
    expect(when(e!, "dtstart").toISOString()).toBe("2026-03-05T02:00:00.000Z");
    expect(when(e!, "dtend").toISOString()).toBe("2026-03-05T02:15:00.000Z");
    const alarm = e!.getFirstSubcomponent("valarm")!;
    expect(String(alarm.getFirstPropertyValue("trigger"))).toBe("PT0S");
    expect(String(e!.getFirstPropertyValue("uid"))).toMatch(/^[0-9a-f-]+-\d+@earnm$/);
  });

  it("has no URL without a web origin", async () => {
    const { u, t } = await setup();
    await seedReminder(t, [u.id], { startDate: "2026-03-05" });
    const text = await buildFeed(prisma, u.id, NOW);
    expect(text).not.toContain("URL:");
    const [e] = events(text);
    expect(e!.getFirstPropertyValue("description")).toBe("Tiệm A");
  });

  it("keeps only the window from 7 days back to 90 days ahead", async () => {
    const { u, t } = await setup();
    await seedReminder(t, [u.id], { startDate: "2026-02-01", repeat: "daily", time: "12:00", timezone: "UTC" });
    const starts = events(await buildFeed(prisma, u.id, NOW)).map((e) => when(e!, "dtstart").getTime());
    expect(Math.min(...starts)).toBeGreaterThanOrEqual(NOW.getTime() - 7 * 86_400_000);
    expect(Math.max(...starts)).toBeLessThanOrEqual(NOW.getTime() + 90 * 86_400_000);
    expect(starts.length).toBe(97);
  });

  it("caps at the 1000 soonest events", async () => {
    const { u, t } = await setup();
    for (let i = 0; i < 12; i++) {
      await seedReminder(t, [u.id], { startDate: "2026-02-01", repeat: "daily", time: `0${i % 10}:${i < 10 ? "00" : "30"}`, timezone: "UTC" });
    }
    const starts = events(await buildFeed(prisma, u.id, NOW)).map((e) => when(e!, "dtstart").getTime());
    expect(starts.length).toBe(1000);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });

  it("excludes done tasks, other recipients and projects the person left", async () => {
    const { u, p, t } = await setup();
    const other = await createSignedInUser(clock);
    await addMember(p, other.id, "member");
    const done = await seedTask(p, "Xong", "done");
    await seedReminder(done, [u.id], { startDate: "2026-03-05" });
    await seedReminder(t, [other.id], { startDate: "2026-03-05" });
    const left = await seedProject("Cũ");
    const leftTask = await seedTask(left);
    await seedReminder(leftTask, [u.id], { startDate: "2026-03-05" });
    expect(events(await buildFeed(prisma, u.id, NOW))).toHaveLength(0);
    expect(events(await buildFeed(prisma, other.id, NOW))).toHaveLength(1);
  });
});
