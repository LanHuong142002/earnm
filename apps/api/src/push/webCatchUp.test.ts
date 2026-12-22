import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { addMember, createSignedInUser, prisma, useTestApp } from "../test/helpers.js";
import { WEB_TICK_LOCK_KEY, runWebCatchUp } from "./webCatchUp.js";
import { createFakeWebSender, type WebPushSender } from "./webSender.js";

// Daily at 09:00 in Ho Chi Minh City = 02:00 UTC.
const NOW = new Date("2026-01-01T02:05:00Z");
const LONG_AGO = new Date("2025-12-01T00:00:00Z");
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);

describe("runWebCatchUp", () => {
  const { clock } = useTestApp();

  async function subscribe(userId: string, name: string) {
    await prisma.webPushSubscription.create({
      data: { endpoint: `https://push.example/${name}`, userId, p256dh: `p256-${name}`, auth: `auth-${name}` },
    });
    return `https://push.example/${name}`;
  }

  async function world(opts: { due?: boolean; status?: "todo" | "done" } = {}) {
    const alice = await createSignedInUser(clock);
    const bob = await createSignedInUser(clock);
    const other = await createSignedInUser(clock);
    const at = LONG_AGO;
    const project = await prisma.project.create({
      data: { id: randomUUID(), name: "Nhà mới", currency: "VND", nameEditedAt: at, descriptionEditedAt: at, currencyEditedAt: at },
    });
    for (const u of [alice, bob, other]) await addMember(project.id, u.id, "member");
    const task = await prisma.task.create({
      data: {
        id: randomUUID(),
        projectId: project.id,
        title: "Đặt cọc",
        status: opts.status ?? "todo",
        ...(opts.due === false ? {} : { dueDate: new Date("2026-01-05T00:00:00Z"), dueTime: "15:00" }),
        titleEditedAt: at,
        descriptionEditedAt: at,
        statusEditedAt: at,
        dueEditedAt: at,
        assigneesEditedAt: at,
        labelsEditedAt: at,
        createdById: alice.id,
      },
    });
    const reminder = await prisma.taskReminder.create({
      data: {
        id: randomUUID(),
        taskId: task.id,
        startDate: new Date("2025-12-30T00:00:00Z"),
        time: "09:00",
        timezone: "Asia/Ho_Chi_Minh",
        repeat: "daily",
        weekdays: [],
        scheduleEditedAt: LONG_AGO,
        recipientsEditedAt: LONG_AGO,
        changedAt: LONG_AGO,
        createdById: alice.id,
        recipients: { create: [{ userId: alice.id }, { userId: bob.id }] },
      },
    });
    const a = await subscribe(alice.id, "alice");
    const b = await subscribe(bob.id, "bob");
    const o = await subscribe(other.id, "other");
    return { alice, bob, other, project, task, reminder, a, b, o };
  }

  const endpoints = (s: { sent: { subscription: { endpoint: string } }[] }) => s.sent.map((i) => i.subscription.endpoint).sort();

  it("sends one push to each recipient's browsers for an occurrence due since the last tick", async () => {
    const w = await world();
    const sender = createFakeWebSender();
    const result = await runWebCatchUp({ prisma, sender, now: NOW });
    expect(result.sent).toBe(2);
    expect(endpoints(sender)).toEqual([w.a, w.b]);
    const item = sender.sent.find((i) => i.subscription.endpoint === w.a)!;
    expect(item.subscription.keys).toEqual({ p256dh: "p256-alice", auth: "auth-alice" });
    expect(item.ttlSeconds).toBe(3600);
    expect(item.urgency).toBe("high");
    const payload = JSON.parse(item.payload);
    expect(payload.title).toBe("Đặt cọc");
    expect(payload.url).toBe(`/projects/${w.project.id}/tasks/${w.task.id}`);
    expect(payload.data.tag).toBe(`${w.reminder.id}-${new Date("2026-01-01T02:00:00Z").getTime()}`);
    expect(payload.data.projectId).toBe(w.project.id);
  });

  it("uses the same body text as the phone push, in the recipient's language", async () => {
    const w = await world();
    await prisma.user.update({ where: { id: w.bob.id }, data: { language: "en" } });
    await prisma.taskComment.create({
      data: {
        id: randomUUID(),
        taskId: w.task.id,
        authorId: w.bob.id,
        text: "x".repeat(300),
        remindWith: true,
        createdAt: new Date("2025-12-20T00:00:00Z"),
        remindWithEditedAt: new Date("2025-12-20T00:00:00Z"),
      },
    });
    const sender = createFakeWebSender();
    await runWebCatchUp({ prisma, sender, now: NOW });
    const body = (e: string) => JSON.parse(sender.sent.find((i) => i.subscription.endpoint === e)!.payload).body as string;
    expect(body(w.a).split("\n")[0]).toBe("T2, 5/1 · 15:00 · Nhà mới");
    expect(body(w.b).split("\n")[0]).toBe("Mon, 5 Jan · 15:00 · Nhà mới");
    const line = body(w.a).split("\n")[1]!;
    expect(line.length).toBeLessThanOrEqual(100);
    expect(line.endsWith("…")).toBe(true);
  });

  it("sends to every browser of a person", async () => {
    const w = await world();
    const second = await subscribe(w.alice.id, "alice2");
    const sender = createFakeWebSender();
    await runWebCatchUp({ prisma, sender, now: NOW });
    expect(endpoints(sender)).toEqual([w.a, second, w.b].sort());
  });

  it("ignores the phone's synced rule", async () => {
    const w = await world();
    await prisma.devicePushToken.create({ data: { token: "ExponentPushToken[alice]", userId: w.alice.id } });
    await prisma.deviceProjectSync.create({
      data: { token: "ExponentPushToken[alice]", projectId: w.project.id, lastSyncedAt: new Date("2025-12-31T00:00:00Z") },
    });
    const sender = createFakeWebSender();
    await runWebCatchUp({ prisma, sender, now: NOW });
    expect(endpoints(sender)).toEqual([w.a, w.b]);
  });

  it("does not send to people who are not recipients", async () => {
    const w = await world();
    const sender = createFakeWebSender();
    await runWebCatchUp({ prisma, sender, now: NOW });
    expect(endpoints(sender)).not.toContain(w.o);
  });

  it("sends nothing for a done task", async () => {
    await world({ status: "done" });
    const sender = createFakeWebSender();
    await runWebCatchUp({ prisma, sender, now: NOW });
    expect(sender.sent).toEqual([]);
  });

  it("skips a recipient who is no longer a member of the project", async () => {
    const w = await world();
    await prisma.projectMember.delete({ where: { projectId_userId: { projectId: w.project.id, userId: w.bob.id } } });
    const sender = createFakeWebSender();
    await runWebCatchUp({ prisma, sender, now: NOW });
    expect(endpoints(sender)).toEqual([w.a]);
  });

  it("does nothing when nobody has a browser subscription", async () => {
    await world();
    await prisma.webPushSubscription.deleteMany({});
    const sender = createFakeWebSender();
    expect((await runWebCatchUp({ prisma, sender, now: NOW })).sent).toBe(0);
    expect(sender.sent).toEqual([]);
  });

  it("sends an occurrence at most once across ticks, even if the tick time is lost", async () => {
    await world();
    const sender = createFakeWebSender();
    await runWebCatchUp({ prisma, sender, now: NOW });
    expect(sender.sent.length).toBe(2);
    await runWebCatchUp({ prisma, sender, now: later(1) });
    await prisma.tickState.deleteMany({});
    await runWebCatchUp({ prisma, sender, now: later(2) });
    expect(sender.sent.length).toBe(2);
  });

  it("keeps its own tick window, apart from the phone's", async () => {
    await world();
    await prisma.tickState.create({ data: { id: "tick", lastTickAt: new Date("2026-01-01T02:04:00Z") } });
    const sender = createFakeWebSender();
    await runWebCatchUp({ prisma, sender, now: NOW });
    expect(sender.sent.length).toBe(2);
    expect((await prisma.tickState.findUnique({ where: { id: "web-tick" } }))!.lastTickAt).toEqual(NOW);
    expect((await prisma.tickState.findUnique({ where: { id: "tick" } }))!.lastTickAt).toEqual(new Date("2026-01-01T02:04:00Z"));
  });

  it("looks back only to the previous tick, and never more than 15 minutes", async () => {
    await world();
    await prisma.tickState.create({ data: { id: "web-tick", lastTickAt: new Date("2026-01-01T02:01:00Z") } });
    const sender = createFakeWebSender();
    await runWebCatchUp({ prisma, sender, now: NOW });
    expect(sender.sent).toEqual([]);
    await prisma.tickState.update({ where: { id: "web-tick" }, data: { lastTickAt: new Date(NOW.getTime() - 86_400_000) } });
    await runWebCatchUp({ prisma, sender, now: new Date("2026-01-01T02:20:00Z") });
    expect(sender.sent).toEqual([]);
  });

  it("deletes subscriptions the push service says are gone", async () => {
    const w = await world();
    const sender = createFakeWebSender([w.b]);
    await runWebCatchUp({ prisma, sender, now: NOW });
    const left = (await prisma.webPushSubscription.findMany()).map((s) => s.endpoint).sort();
    expect(left).toEqual([w.a, w.o].sort());
    // A claim whose only failure was a gone subscription is settled: no retry.
    const claim = await prisma.reminderWebPushSent.findFirst({ where: { userId: w.bob.id } });
    expect(claim!.sentAt).not.toBeNull();
  });

  describe("retries", () => {
    it("retries a failed send on a later tick, then delivers once", async () => {
      const w = await world();
      const down: WebPushSender = { send: async () => { throw new Error("down"); } };
      expect((await runWebCatchUp({ prisma, sender: down, now: NOW })).sent).toBe(0);
      const sender = createFakeWebSender();
      expect((await runWebCatchUp({ prisma, sender, now: later(3) })).sent).toBe(2);
      expect(endpoints(sender)).toEqual([w.a, w.b]);
      await runWebCatchUp({ prisma, sender, now: later(6) });
      expect(sender.sent.length).toBe(2);
    });

    it("waits 2 minutes before retrying", async () => {
      await world();
      const down: WebPushSender = { send: async () => { throw new Error("down"); } };
      await runWebCatchUp({ prisma, sender: down, now: NOW });
      const sender = createFakeWebSender();
      await runWebCatchUp({ prisma, sender, now: later(1) });
      expect(sender.sent).toEqual([]);
    });

    it("retries only what failed", async () => {
      const w = await world();
      const sender = createFakeWebSender();
      sender.failing.add(w.b);
      await runWebCatchUp({ prisma, sender, now: NOW });
      sender.failing.clear();
      await runWebCatchUp({ prisma, sender, now: later(3) });
      expect(endpoints(sender)).toEqual([w.a, w.b, w.b].sort());
    });

    it("gives up after 3 attempts", async () => {
      await world();
      const down: WebPushSender = { send: async () => { throw new Error("down"); } };
      for (const m of [0, 3, 6, 9]) await runWebCatchUp({ prisma, sender: down, now: later(m) });
      const rows = await prisma.reminderWebPushSent.findMany();
      expect(rows.map((r) => r.attempts)).toEqual([3, 3]);
      const sender = createFakeWebSender();
      await runWebCatchUp({ prisma, sender, now: later(12) });
      expect(sender.sent).toEqual([]);
    });

    it("gives up after an hour", async () => {
      await world();
      const down: WebPushSender = { send: async () => { throw new Error("down"); } };
      await runWebCatchUp({ prisma, sender: down, now: NOW });
      const sender = createFakeWebSender();
      await runWebCatchUp({ prisma, sender, now: later(61) });
      expect(sender.sent).toEqual([]);
    });

    it("does not retry once the task is done", async () => {
      const w = await world();
      const down: WebPushSender = { send: async () => { throw new Error("down"); } };
      await runWebCatchUp({ prisma, sender: down, now: NOW });
      await prisma.task.update({ where: { id: w.task.id }, data: { status: "done" } });
      const sender = createFakeWebSender();
      await runWebCatchUp({ prisma, sender, now: later(3) });
      expect(sender.sent).toEqual([]);
    });
  });

  it("returns at once, writing nothing, when another web tick holds the lock", async () => {
    await world();
    const sender = createFakeWebSender();
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${WEB_TICK_LOCK_KEY}::bigint)`;
      expect((await runWebCatchUp({ prisma, sender, now: NOW })).sent).toBe(0);
      expect(sender.sent).toEqual([]);
      expect(await prisma.tickState.findUnique({ where: { id: "web-tick" } })).toBeNull();
    });
    expect((await runWebCatchUp({ prisma, sender, now: NOW })).sent).toBe(2);
  });
});
