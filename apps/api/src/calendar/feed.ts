import type { PrismaClient } from "../../generated/prisma/client.js";
import { occurrencesBetween } from "../reminders/occurrences.js";
import { buildCalendar, type IcsEvent } from "./ics.js";

const DAY_MS = 86_400_000;
export const FEED_PAST_DAYS = 7;
export const FEED_FUTURE_DAYS = 90;
export const FEED_MAX_EVENTS = 1000;
export const EVENT_DURATION_MS = 15 * 60_000;

function dateOnly(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * The iCalendar text for one person: every reminder that names them, on a task that is
 * not done, in a project they still belong to, expanded on the server (same rules as the
 * push tick) from 7 days back to 90 days ahead. At most 1000 events, soonest first.
 */
export async function buildFeed(
  prisma: PrismaClient,
  userId: string,
  now: Date,
  webOrigin?: string,
): Promise<string> {
  const reminders = await prisma.taskReminder.findMany({
    where: {
      recipients: { some: { userId } },
      task: { status: { not: "done" }, project: { members: { some: { userId } } } },
    },
    select: {
      id: true,
      startDate: true,
      time: true,
      timezone: true,
      repeat: true,
      weekdays: true,
      endDate: true,
      task: { select: { id: true, title: true, projectId: true, project: { select: { name: true } } } },
    },
  });

  const from = new Date(now.getTime() - FEED_PAST_DAYS * DAY_MS);
  const to = new Date(now.getTime() + FEED_FUTURE_DAYS * DAY_MS);
  const origin = webOrigin?.replace(/\/+$/, "");

  const events: IcsEvent[] = [];
  for (const r of reminders) {
    const times = occurrencesBetween(
      {
        startDate: dateOnly(r.startDate),
        time: r.time,
        timezone: r.timezone,
        repeat: r.repeat,
        weekdays: r.weekdays,
        endDate: r.endDate ? dateOnly(r.endDate) : null,
      },
      from,
      to,
    );
    for (const at of times) {
      const event: IcsEvent = {
        uid: `${r.id}-${at.getTime()}@earnm`,
        start: at,
        end: new Date(at.getTime() + EVENT_DURATION_MS),
        stamp: now,
        summary: r.task.title,
        description: r.task.project.name,
      };
      if (origin) {
        event.url = `${origin}/projects/${r.task.projectId}/tasks/${r.task.id}`;
        event.description = `${r.task.project.name}\n${event.url}`;
      }
      events.push(event);
    }
  }
  events.sort((a, b) => a.start.getTime() - b.start.getTime() || (a.uid < b.uid ? -1 : 1));
  return buildCalendar(events.slice(0, FEED_MAX_EVENTS));
}
