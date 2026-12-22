import express from "express";
import ICAL from "ical.js";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { errorHandler, notFoundHandler } from "../http/errors.js";
import { createClock, createSignedInUser, prisma, useTestApp } from "../test/helpers.js";
import { createCalendarRouter } from "./routes.js";
import { addMember, seedProject, seedReminder, seedTask } from "./seed.test-util.js";

describe("calendar feed routes", () => {
  useTestApp();
  const clock = createClock(new Date("2026-03-01T00:00:00Z"));
  const app = express();
  app.use(express.json());
  app.use(createCalendarRouter({ prisma, now: clock.now, webOrigin: "https://app.example" }));
  app.use(notFoundHandler);
  app.use(errorHandler);

  const bearer = (t: string): [string, string] => ["Authorization", `Bearer ${t}`];

  async function turnOn(token: string): Promise<string> {
    const res = await request(app).post("/me/calendar-feed").set(...bearer(token));
    expect(res.status).toBe(200);
    return res.body.path as string;
  }

  it("requires sign-in", async () => {
    for (const m of ["get", "post", "delete"] as const) {
      const res = await request(app)[m]("/me/calendar-feed");
      expect(res.status).toBe(401);
    }
  });

  it("reports off, then on without ever returning the token", async () => {
    const u = await createSignedInUser(clock);
    const off = await request(app).get("/me/calendar-feed").set(...bearer(u.token));
    expect(off.body).toEqual({ on: false, createdAt: null });
    const path = await turnOn(u.token);
    expect(path).toMatch(/^\/calendar\/[A-Za-z0-9_-]{43,}\.ics$/);
    const on = await request(app).get("/me/calendar-feed").set(...bearer(u.token));
    expect(on.body.on).toBe(true);
    expect(Object.keys(on.body).sort()).toEqual(["createdAt", "on"]);
    expect(JSON.stringify(on.body)).not.toContain(path.slice(10, 30));
    const row = await prisma.calendarFeed.findUniqueOrThrow({ where: { userId: u.id } });
    expect(path).not.toContain(row.tokenHash);
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("serves text/calendar with no-store for a valid token", async () => {
    const u = await createSignedInUser(clock);
    const path = await turnOn(u.token);
    const res = await request(app).get(path);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/calendar; charset=utf-8");
    expect(res.headers["cache-control"]).toBe("private, no-store, max-age=0");
    expect(res.text).toContain("BEGIN:VCALENDAR");
  });

  it("serves only the owner's reminders and parses as iCalendar", async () => {
    const a = await createSignedInUser(clock);
    const b = await createSignedInUser(clock);
    const p = await seedProject();
    await addMember(p, a.id, "member");
    await addMember(p, b.id, "member");
    const t = await seedTask(p);
    await seedReminder(t, [a.id], { startDate: "2026-03-05" });
    const pathA = await turnOn(a.token);
    const pathB = await turnOn(b.token);
    const comp = new ICAL.Component(ICAL.parse((await request(app).get(pathA)).text));
    expect(comp.getAllSubcomponents("vevent")).toHaveLength(1);
    const compB = new ICAL.Component(ICAL.parse((await request(app).get(pathB)).text));
    expect(compB.getAllSubcomponents("vevent")).toHaveLength(0);
  });

  it("renewing kills the old link at once", async () => {
    const u = await createSignedInUser(clock);
    const first = await turnOn(u.token);
    const second = await turnOn(u.token);
    expect(second).not.toBe(first);
    expect((await request(app).get(first)).status).toBe(404);
    expect((await request(app).get(second)).status).toBe(200);
  });

  it("turning off removes the link and answers 204", async () => {
    const u = await createSignedInUser(clock);
    const path = await turnOn(u.token);
    const del = await request(app).delete("/me/calendar-feed").set(...bearer(u.token));
    expect(del.status).toBe(204);
    expect((await request(app).get(path)).status).toBe(404);
    expect((await request(app).get("/me/calendar-feed").set(...bearer(u.token))).body.on).toBe(false);
  });

  it("answers a bare 404 for unknown, malformed and short tokens", async () => {
    const res = await request(app).get(`/calendar/${"A".repeat(43)}.ics`);
    expect(res.status).toBe(404);
    expect(res.text).toBe("");
    for (const f of ["short.ics", `${"A".repeat(43)}`, `${"A".repeat(43)}.txt`, `${"A".repeat(42)}!.ics`]) {
      const r = await request(app).get(`/calendar/${f}`);
      expect(r.status).toBe(404);
      expect(r.text).toBe("");
    }
  });

  function freshApp() {
    const fresh = express();
    fresh.use(createCalendarRouter({ prisma, now: clock.now }));
    fresh.use(notFoundHandler);
    fresh.use(errorHandler);
    return fresh;
  }

  it("limits failed lookups to 60 a minute per IP, then recovers", async () => {
    const fresh = freshApp();
    const url = `/calendar/${"A".repeat(43)}.ics`;
    for (let i = 0; i < 60; i++) expect((await request(fresh).get(url)).status).toBe(404);
    expect((await request(fresh).get(url)).status).toBe(429);
    clock.advanceMs(61_000);
    expect((await request(fresh).get(url)).status).toBe(404);
  });

  it("blocks a valid token too once its IP has 60 failures", async () => {
    const fresh = freshApp();
    const u = await createSignedInUser(clock);
    const path = await turnOn(u.token);
    for (let i = 0; i < 60; i++) await request(fresh).get(`/calendar/${"B".repeat(43)}.ics`);
    expect((await request(fresh).get(path)).status).toBe(429);
  });

  it("does not limit one IP serving many valid feeds", async () => {
    const fresh = freshApp();
    const paths: string[] = [];
    for (let i = 0; i < 65; i++) {
      const u = await createSignedInUser(clock);
      paths.push(await turnOn(u.token));
    }
    for (const p of paths) expect((await request(fresh).get(p)).status).toBe(200);
  }, 30_000);

  it("limits one feed to 30 served a minute, then recovers", async () => {
    const fresh = freshApp();
    const a = await createSignedInUser(clock);
    const b = await createSignedInUser(clock);
    const pathA = await turnOn(a.token);
    const pathB = await turnOn(b.token);
    for (let i = 0; i < 30; i++) expect((await request(fresh).get(pathA)).status).toBe(200);
    expect((await request(fresh).get(pathA)).status).toBe(429);
    expect((await request(fresh).get(pathB)).status).toBe(200);
    clock.advanceMs(61_000);
    expect((await request(fresh).get(pathA)).status).toBe(200);
  });

  it("deleting the user removes the feed", async () => {
    const u = await createSignedInUser(clock);
    await turnOn(u.token);
    await prisma.user.delete({ where: { id: u.id } });
    expect(await prisma.calendarFeed.count()).toBe(0);
  });
});
