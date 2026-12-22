import { randomUUID } from "node:crypto";
import type { ReminderRepeat } from "../../generated/prisma/client.js";
import { addMember, prisma } from "../test/helpers.js";

const at = new Date("2026-01-01T00:00:00Z");

export async function seedProject(name = "Tiệm A"): Promise<string> {
  const p = await prisma.project.create({
    data: { id: randomUUID(), name, currency: "VND", nameEditedAt: at, descriptionEditedAt: at, currencyEditedAt: at },
  });
  return p.id;
}

export async function seedTask(projectId: string, title = "Mua bột", status: "todo" | "done" = "todo"): Promise<string> {
  const t = await prisma.task.create({
    data: {
      id: randomUUID(), projectId, title, status,
      titleEditedAt: at, descriptionEditedAt: at, statusEditedAt: at, dueEditedAt: at,
      assigneesEditedAt: at, labelsEditedAt: at,
    },
  });
  return t.id;
}

export async function seedReminder(
  taskId: string,
  recipients: string[],
  rule: { startDate: string; time?: string; timezone?: string; repeat?: ReminderRepeat; weekdays?: number[]; endDate?: string | null },
): Promise<string> {
  const r = await prisma.taskReminder.create({
    data: {
      id: randomUUID(), taskId,
      startDate: new Date(rule.startDate), time: rule.time ?? "09:00",
      timezone: rule.timezone ?? "Asia/Ho_Chi_Minh", repeat: rule.repeat ?? "once",
      weekdays: rule.weekdays ?? [], endDate: rule.endDate ? new Date(rule.endDate) : null,
      recipients: { create: recipients.map((userId) => ({ userId })) },
    },
  });
  return r.id;
}

export { addMember };
