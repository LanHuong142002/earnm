import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { errorHandler, notFoundHandler } from "../http/errors.js";
import { createClock, createSignedInUser, expectError, prisma, useTestApp } from "../test/helpers.js";
import { createWebPushRouter } from "./routes.js";

const PUBLIC_KEY = "B".repeat(87);
const sub = (n: string | number, extra: object = {}) => ({
  endpoint: `https://fcm.googleapis.com/send/${n}`,
  keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" },
  ...extra,
});

describe("web push routes", () => {
  const { clock } = useTestApp();
  const bearer = (token: string): [string, string] => ["Authorization", `Bearer ${token}`];
  const mount = (webPushPublicKey: string | null) => {
    const a = express();
    a.use(express.json());
    a.use(createWebPushRouter({ prisma, now: clock.now, webPushPublicKey }));
    a.use(notFoundHandler);
    a.use(errorHandler);
    return a;
  };
  const on = mount(PUBLIC_KEY);
  const off = mount(null);

  it("serves the public key without sign-in, and never anything else", async () => {
    const res = await request(on).get("/web-push/key");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ publicKey: PUBLIC_KEY });
  });

  it("answers 404 for the key and for PUT when web push is off", async () => {
    const me = await createSignedInUser(clock);
    expectError(await request(off).get("/web-push/key"), 404, "not_found");
    expectError(await request(off).put("/me/web-push").set(...bearer(me.token)).send(sub(1)), 404, "not_found");
    expect(await prisma.webPushSubscription.count()).toBe(0);
  });

  it("requires sign-in for PUT and DELETE", async () => {
    expectError(await request(on).put("/me/web-push").send(sub(1)), 401, "not_signed_in");
    expectError(await request(on).delete("/me/web-push").send({ endpoint: sub(1).endpoint }), 401, "not_signed_in");
  });

  it("stores a subscription for the caller and returns 204 with no body", async () => {
    const me = await createSignedInUser(clock);
    const res = await request(on).put("/me/web-push").set(...bearer(me.token)).send(sub(1, { expirationTime: null }));
    expect(res.status).toBe(204);
    expect(res.text).toBe("");
    const row = await prisma.webPushSubscription.findUnique({ where: { endpoint: sub(1).endpoint } });
    expect(row).toMatchObject({ userId: me.id, p256dh: sub(1).keys.p256dh, auth: sub(1).keys.auth });
  });

  it("updates the keys when the same person registers again", async () => {
    const me = await createSignedInUser(clock);
    await request(on).put("/me/web-push").set(...bearer(me.token)).send(sub(1));
    await request(on).put("/me/web-push").set(...bearer(me.token)).send(sub(1, { keys: { p256dh: "new_p", auth: "new_a" } }));
    const rows = await prisma.webPushSubscription.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ p256dh: "new_p", auth: "new_a" });
  });

  it("moves an endpoint stored for someone else to the caller", async () => {
    const a = await createSignedInUser(clock);
    const b = await createSignedInUser(clock);
    await request(on).put("/me/web-push").set(...bearer(a.token)).send(sub(1));
    await request(on).put("/me/web-push").set(...bearer(b.token)).send(sub(1));
    const rows = await prisma.webPushSubscription.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.userId).toBe(b.id);
  });

  it("keeps only the 10 newest per person, and re-registering makes one the newest", async () => {
    const me = await createSignedInUser(clock);
    const other = await createSignedInUser(clock);
    await request(on).put("/me/web-push").set(...bearer(other.token)).send(sub("other"));
    for (let i = 1; i <= 10; i++) {
      clock.advanceMs(1000);
      await request(on).put("/me/web-push").set(...bearer(me.token)).send(sub(i));
    }
    clock.advanceMs(1000);
    await request(on).put("/me/web-push").set(...bearer(me.token)).send(sub(1)); // 1 is now newest
    clock.advanceMs(1000);
    await request(on).put("/me/web-push").set(...bearer(me.token)).send(sub(11)); // drops 2, the oldest
    const mine = (await prisma.webPushSubscription.findMany({ where: { userId: me.id } })).map((r) => r.endpoint);
    expect(mine).toHaveLength(10);
    expect(mine).not.toContain(sub(2).endpoint);
    expect(mine).toContain(sub(1).endpoint);
    expect(mine).toContain(sub(11).endpoint);
    expect(await prisma.webPushSubscription.count({ where: { userId: other.id } })).toBe(1);
  });

  it.each([
    ["an http endpoint", sub(1, { endpoint: "http://push.example.com/x" })],
    ["a non-URL endpoint", sub(1, { endpoint: "nope" })],
    ["a private IP endpoint", sub(1, { endpoint: "https://10.0.0.5/x" })],
    ["a metadata IP endpoint", sub(1, { endpoint: "https://169.254.169.254/latest" })],
    ["localhost", sub(1, { endpoint: "https://localhost/x" })],
    ["an IPv6 literal", sub(1, { endpoint: "https://[::1]/x" })],
    ["a non-443 port", sub(1, { endpoint: "https://fcm.googleapis.com:8443/x" })],
    ["userinfo", sub(1, { endpoint: "https://user:pw@fcm.googleapis.com/x" })],
    ["an unknown host", sub(1, { endpoint: "https://push.example.com/x" })],
    ["a too-long endpoint", sub(1, { endpoint: `https://fcm.googleapis.com/${"a".repeat(1000)}` })],
    ["missing keys", { endpoint: sub(1).endpoint }],
    ["a missing auth", { endpoint: sub(1).endpoint, keys: { p256dh: "abc" } }],
    ["non-base64url keys", sub(1, { keys: { p256dh: "a b!", auth: "abc" } })],
    ["too-long keys", sub(1, { keys: { p256dh: "a".repeat(201), auth: "abc" } })],
    ["an extra field", sub(1, { extra: 1 })],
    ["a bad expirationTime", sub(1, { expirationTime: "soon" })],
    ["a non-object body", []],
  ])("rejects %s with 400 and stores nothing", async (_label, body) => {
    const me = await createSignedInUser(clock);
    const res = await request(on).put("/me/web-push").set(...bearer(me.token)).send(body);
    expectError(res, 400, "validation_failed");
    expect(await prisma.webPushSubscription.count()).toBe(0);
  });

  it("deletes only the caller's own subscription, answering 204 either way", async () => {
    const a = await createSignedInUser(clock);
    const b = await createSignedInUser(clock);
    await request(on).put("/me/web-push").set(...bearer(a.token)).send(sub(1));
    const foreign = await request(on).delete("/me/web-push").set(...bearer(b.token)).send({ endpoint: sub(1).endpoint });
    expect(foreign.status).toBe(204);
    expect(await prisma.webPushSubscription.count()).toBe(1);
    const own = await request(on).delete("/me/web-push").set(...bearer(a.token)).send({ endpoint: sub(1).endpoint });
    expect(own.status).toBe(204);
    expect(await prisma.webPushSubscription.count()).toBe(0);
    expectError(await request(on).delete("/me/web-push").set(...bearer(a.token)).send({}), 400, "validation_failed");
  });

  it("can delete while web push is off, so an owner can clean up", async () => {
    const me = await createSignedInUser(clock);
    await prisma.webPushSubscription.create({ data: { endpoint: sub(1).endpoint, userId: me.id, p256dh: "p", auth: "a" } });
    const res = await request(off).delete("/me/web-push").set(...bearer(me.token)).send({ endpoint: sub(1).endpoint });
    expect(res.status).toBe(204);
    expect(await prisma.webPushSubscription.count()).toBe(0);
  });

  it("is mounted in the real app", async () => {
    const { createApp } = await import("../app.js");
    const app = createApp({ prisma, now: clock.now, webPushPublicKey: PUBLIC_KEY });
    expect((await request(app).get("/web-push/key")).body).toEqual({ publicKey: PUBLIC_KEY });
    expect((await request(createApp({ prisma, now: clock.now })).get("/web-push/key")).status).toBe(404);
  });
});
