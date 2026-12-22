import { describe, expect, it, vi } from "vitest";
import { createSignedInUser, prisma, useTestApp } from "../test/helpers.js";
import {
  createFakeWebSender,
  createWebPushSender,
  deliverWebPushes,
  type WebPushItem,
} from "./webSender.js";

const vapid = { publicKey: "pub", privateKey: "priv-secret-value", subject: "mailto:o@example.com" };
const item = (endpoint: string, extra: Partial<WebPushItem> = {}): WebPushItem => ({
  subscription: { endpoint, keys: { p256dh: "p", auth: "a" } },
  payload: '{"title":"t"}',
  ttlSeconds: 3600,
  ...extra,
});

describe("createWebPushSender", () => {
  it("sends each item with the VAPID details, ttl and urgency", async () => {
    const send = vi.fn().mockResolvedValue({ statusCode: 201 });
    const sender = createWebPushSender(vapid, { sendNotification: send });
    const result = await sender.send([item("https://fcm.googleapis.com/send/1", { urgency: "high" }), item("https://fcm.googleapis.com/send/2")]);
    expect(result).toEqual({ delivered: [true, true], gone: [] });
    expect(send).toHaveBeenCalledTimes(2);
    const [sub, payload, options] = send.mock.calls[0]!;
    expect(sub).toEqual({ endpoint: "https://fcm.googleapis.com/send/1", keys: { p256dh: "p", auth: "a" } });
    expect(payload).toBe('{"title":"t"}');
    expect(options).toMatchObject({ TTL: 3600, urgency: "high", vapidDetails: vapid });
    expect(send.mock.calls[1]![2]).toMatchObject({ urgency: "normal" });
  });

  it("reports 404 and 410 as gone, other errors as undelivered, and logs no endpoint", async () => {
    const send = vi.fn(async (sub: { endpoint: string }) => {
      if (sub.endpoint.endsWith("/404")) throw Object.assign(new Error("x"), { statusCode: 404 });
      if (sub.endpoint.endsWith("/410")) throw Object.assign(new Error("x"), { statusCode: 410 });
      if (sub.endpoint.endsWith("/500")) throw Object.assign(new Error("boom https://fcm.googleapis.com/send/500"), { statusCode: 500 });
      return { statusCode: 201 };
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const sender = createWebPushSender(vapid, { sendNotification: send as never });
    const result = await sender.send(
      ["ok", "404", "410", "500", "throw"].map((n) => item(`https://fcm.googleapis.com/send/${n}`)),
    );
    expect(result.delivered).toEqual([true, false, false, false, true]);
    expect(result.gone).toEqual(["https://fcm.googleapis.com/send/404", "https://fcm.googleapis.com/send/410"]);
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain("fcm.googleapis.com");
    expect(logged).not.toContain("priv-secret-value");
    log.mockRestore();
  });

  it("does not send to a host that is not a push service and reports it gone", async () => {
    const send = vi.fn().mockResolvedValue({ statusCode: 201 });
    const sender = createWebPushSender(vapid, { sendNotification: send });
    const result = await sender.send([
      item("https://169.254.169.254/x"),
      item("https://fcm.googleapis.com/send/1"),
      item("https://localhost/x"),
      item("https://fcm.googleapis.com:8443/x"),
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(result.delivered).toEqual([false, true, false, false]);
    expect(result.gone).toEqual(["https://169.254.169.254/x", "https://localhost/x", "https://fcm.googleapis.com:8443/x"]);
  });

  it("limits how many sends run at once and keeps results by index", async () => {
    let running = 0;
    let peak = 0;
    const send = vi.fn(async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running -= 1;
      return { statusCode: 201 };
    });
    const sender = createWebPushSender(vapid, { sendNotification: send as never });
    const items = Array.from({ length: 30 }, (_, i) => item(`https://fcm.googleapis.com/send/${i}`));
    const result = await sender.send(items);
    expect(result.delivered).toHaveLength(30);
    expect(result.delivered.every(Boolean)).toBe(true);
    expect(peak).toBeLessThanOrEqual(10);
    expect(peak).toBeGreaterThan(1);
  });

  it("sends nothing for an empty list", async () => {
    const send = vi.fn();
    const result = await createWebPushSender(vapid, { sendNotification: send as never }).send([]);
    expect(result).toEqual({ delivered: [], gone: [] });
    expect(send).not.toHaveBeenCalled();
  });
});

describe("createFakeWebSender", () => {
  it("records sends, fails the failing endpoints and reports the gone ones", async () => {
    const sender = createFakeWebSender(["https://x/gone"]);
    sender.failing.add("https://x/bad");
    const result = await sender.send([item("https://x/ok"), item("https://x/bad"), item("https://x/gone")]);
    expect(result).toEqual({ delivered: [true, false, false], gone: ["https://x/gone"] });
    expect(sender.sent.map((s) => s.subscription.endpoint)).toEqual(["https://x/ok", "https://x/bad", "https://x/gone"]);
  });
});

describe("deliverWebPushes", () => {
  const { clock } = useTestApp();

  async function subscribe(...endpoints: string[]) {
    const user = await createSignedInUser(clock);
    for (const endpoint of endpoints) {
      await prisma.webPushSubscription.create({ data: { endpoint, userId: user.id, p256dh: "p", auth: "a" } });
    }
  }

  it("deletes the gone subscriptions and keeps the others, reporting delivery by index", async () => {
    await subscribe("https://x/ok", "https://x/bad", "https://x/gone");
    const sender = createFakeWebSender(["https://x/gone"]);
    sender.failing.add("https://x/bad");
    const result = await deliverWebPushes(prisma, sender, [item("https://x/ok"), item("https://x/bad"), item("https://x/gone")]);
    expect(result.delivered).toEqual([true, false, false]);
    expect(result.gone).toEqual(["https://x/gone"]);
    const left = (await prisma.webPushSubscription.findMany()).map((r) => r.endpoint).sort();
    expect(left).toEqual(["https://x/bad", "https://x/ok"]);
  });

  it("treats a throwing sender as nothing delivered and deletes nothing", async () => {
    await subscribe("https://x/ok");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await deliverWebPushes(prisma, { send: async () => { throw new Error("down"); } }, [item("https://x/ok")]);
    expect(result).toEqual({ delivered: [false], gone: [] });
    expect(await prisma.webPushSubscription.count()).toBe(1);
    log.mockRestore();
  });

  it("does nothing for an empty list", async () => {
    const sender = createFakeWebSender();
    expect(await deliverWebPushes(prisma, sender, [])).toEqual({ delivered: [], gone: [] });
    expect(sender.sent).toEqual([]);
  });
});
