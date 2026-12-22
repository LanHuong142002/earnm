import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { occurrencesBetween } from "../reminders/occurrences.js";
import { latestRemindWithComments } from "../reminders/remindWithComments.js";
import { CATCH_UP_WINDOW_MS, DAY_MS, MAX_ATTEMPTS, RETRY_AFTER_MS, RETRY_UNTIL_MS } from "./catchUp.js";
import { commentLine, reminderBody, type Language } from "./reminderText.js";
import { buildWebPayload } from "./webPayload.js";
import { deliverWebPushes, type WebPushItem, type WebPushSender } from "./webSender.js";

/** Advisory lock key of the browser tick, apart from the phone tick's so the two never wait on each other. */
export const WEB_TICK_LOCK_KEY = 1_010_002;
const WEB_TICK_ID = "web-tick";
/** A reminder is worth showing for an hour; a push service holds it that long if the browser is offline. */
const TTL_SECONDS = 3600;

function toDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

interface Claim {
  reminderId: string;
  userId: string;
  occurrenceAt: Date;
}

function claimKey(c: Claim): string {
  return `${c.reminderId}|${c.userId}|${c.occurrenceAt.getTime()}`;
}

/**
 * The browser counterpart of `runCatchUp`: sends the reminders that came due since the previous
 * browser tick (at most 15 minutes back) to the people's web subscriptions. A browser cannot
 * schedule a notification, so the phone's "already synced" rule does not apply; a person still
 * has to be a member of the task's project and the task must not be done. Each occurrence goes to
 * each person once, retried up to 3 times within an hour like the phone's. Only one runs at a time.
 */
export async function runWebCatchUp(deps: {
  prisma: PrismaClient;
  sender: WebPushSender;
  now: Date;
}): Promise<{ sent: number }> {
  const { prisma } = deps;
  return prisma.$transaction(
    async (tx) => {
      const [row] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${WEB_TICK_LOCK_KEY}::bigint) AS locked`;
      if (!row?.locked) return { sent: 0 };
      return tick(deps);
    },
    { timeout: 5 * 60_000, maxWait: 10_000 },
  );
}

async function tick(deps: { prisma: PrismaClient; sender: WebPushSender; now: Date }): Promise<{ sent: number }> {
  const { prisma, sender, now } = deps;
  const previous = await prisma.tickState.findUnique({ where: { id: WEB_TICK_ID } });
  const earliest = now.getTime() - CATCH_UP_WINDOW_MS;
  const from = new Date(Math.max(earliest, previous ? previous.lastTickAt.getTime() + 1 : earliest));

  const sent = await sendDue(prisma, sender, from, now);
  await prisma.tickState.upsert({
    where: { id: WEB_TICK_ID },
    create: { id: WEB_TICK_ID, lastTickAt: now },
    update: { lastTickAt: now },
  });
  return { sent };
}

interface Pending {
  item: WebPushItem;
  claim: Claim;
}

async function sendDue(prisma: PrismaClient, sender: WebPushSender, from: Date, now: Date): Promise<number> {
  const windowOpen = from.getTime() <= now.getTime();
  const retryRows = await prisma.reminderWebPushSent.findMany({
    where: {
      sentAt: null,
      attempts: { lt: MAX_ATTEMPTS },
      lastAttemptAt: { lte: new Date(now.getTime() - RETRY_AFTER_MS) },
      claimedAt: { gt: new Date(now.getTime() - RETRY_UNTIL_MS) },
    },
  });
  const retryReminderIds = [...new Set(retryRows.map((r) => r.reminderId))];

  const mayOccur: Prisma.TaskReminderWhereInput[] = [];
  if (windowOpen) {
    mayOccur.push({
      startDate: { lte: new Date(now.getTime() + DAY_MS) },
      OR: [{ endDate: null }, { endDate: { gte: new Date(from.getTime() - DAY_MS) } }],
    });
  }
  if (retryReminderIds.length > 0) mayOccur.push({ id: { in: retryReminderIds } });
  if (mayOccur.length === 0) return 0;

  const reminders = await prisma.taskReminder.findMany({
    where: {
      task: { status: { not: "done" } },
      recipients: { some: { user: { webPushSubscriptions: { some: {} } } } },
      OR: mayOccur,
    },
    include: {
      task: { include: { project: { select: { name: true } } } },
      recipients: {
        include: { user: { select: { id: true, language: true, webPushSubscriptions: true } } },
      },
    },
  });
  if (reminders.length === 0) return 0;

  const taskIds = [...new Set(reminders.map((r) => r.taskId))];
  const latest = await latestRemindWithComments(prisma, taskIds);
  const members = await prisma.projectMember.findMany({
    where: { projectId: { in: [...new Set(reminders.map((r) => r.task.projectId))] } },
    select: { projectId: true, userId: true },
  });
  const memberKeys = new Set(members.map((m) => `${m.projectId}|${m.userId}`));

  const retryKeys = new Set(retryRows.map(claimKey));
  const pending: Pending[] = [];

  for (const reminder of reminders) {
    const occurrences = windowOpen
      ? occurrencesBetween(
          {
            startDate: toDay(reminder.startDate),
            time: reminder.time,
            timezone: reminder.timezone,
            repeat: reminder.repeat,
            weekdays: reminder.weekdays,
            endDate: reminder.endDate ? toDay(reminder.endDate) : null,
          },
          from,
          now,
        )
      : [];
    const retries = retryRows.filter((r) => r.reminderId === reminder.id);
    if (occurrences.length === 0 && retries.length === 0) continue;

    const commentLines = (latest.get(reminder.taskId) ?? []).map(commentLine);
    const { task } = reminder;

    for (const { user } of reminder.recipients) {
      if (user.webPushSubscriptions.length === 0) continue;
      if (!memberKeys.has(`${task.projectId}|${user.id}`)) continue;
      const lang: Language = user.language === "en" ? "en" : "vi";
      const body = reminderBody(lang, task, commentLines);

      const toSend: Date[] = [];
      for (const occurrenceAt of occurrences) {
        if (retryKeys.has(claimKey({ reminderId: reminder.id, userId: user.id, occurrenceAt }))) continue;
        // The insert is the claim: only the caller whose row is new may send.
        const { count } = await prisma.reminderWebPushSent.createMany({
          data: [{ reminderId: reminder.id, userId: user.id, occurrenceAt, claimedAt: now, lastAttemptAt: now }],
          skipDuplicates: true,
        });
        if (count === 1) toSend.push(occurrenceAt);
      }
      for (const row of retries) {
        if (row.userId !== user.id) continue;
        const { count } = await prisma.reminderWebPushSent.updateMany({
          where: { reminderId: row.reminderId, userId: row.userId, occurrenceAt: row.occurrenceAt, sentAt: null, attempts: row.attempts },
          data: { attempts: { increment: 1 }, lastAttemptAt: now },
        });
        if (count === 1) toSend.push(row.occurrenceAt);
      }
      for (const occurrenceAt of toSend) {
        // The tag makes the browser replace, not repeat, a notification it already shows for this occurrence.
        const payload = buildWebPayload({
          title: task.title,
          body,
          data: { projectId: task.projectId, taskId: task.id, tag: `${reminder.id}-${occurrenceAt.getTime()}` },
        });
        for (const s of user.webPushSubscriptions) {
          pending.push({
            item: {
              subscription: { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              payload,
              ttlSeconds: TTL_SECONDS,
              urgency: "high",
            },
            claim: { reminderId: reminder.id, userId: user.id, occurrenceAt },
          });
        }
      }
    }
  }
  if (pending.length === 0) return 0;

  const { delivered, gone } = await deliverWebPushes(prisma, sender, pending.map((p) => p.item));

  // A claim is done when any of its messages arrived, or when everything that failed was a
  // subscription that is gone.
  const goneSet = new Set(gone);
  const claims = new Map<string, { claim: Claim; delivered: boolean; retryable: boolean }>();
  let count = 0;
  pending.forEach((p, i) => {
    const entry = claims.get(claimKey(p.claim)) ?? { claim: p.claim, delivered: false, retryable: false };
    if (delivered[i]) {
      count += 1;
      entry.delivered = true;
    } else if (!goneSet.has(p.item.subscription.endpoint)) entry.retryable = true;
    claims.set(claimKey(p.claim), entry);
  });
  for (const { claim, delivered: ok, retryable } of claims.values()) {
    if (ok || !retryable) {
      await prisma.reminderWebPushSent.updateMany({ where: { ...claim, sentAt: null }, data: { sentAt: now } });
    }
  }
  return count;
}
