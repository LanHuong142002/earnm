import { describe, expect, it } from "vitest";
import { MAX_PAYLOAD_BYTES, buildWebPayload, webUrl } from "./webPayload.js";

const bytes = (s: string) => Buffer.byteLength(s, "utf8");

describe("webUrl", () => {
  it("opens the task for a reminder", () => {
    expect(webUrl({ projectId: "p1", taskId: "t1" })).toBe("/projects/p1/tasks/t1");
  });
  it("maps every activity target", () => {
    const d = (target: unknown) => ({ kind: "activity", projectId: "p1", target });
    expect(webUrl(d({ type: "task", taskId: "t9" }))).toBe("/projects/p1/tasks/t9");
    expect(webUrl(d({ type: "idea", ideaId: "i9" }))).toBe("/projects/p1/ideas/i9");
    expect(webUrl(d({ type: "members" }))).toBe("/projects/p1/members");
    expect(webUrl(d({ type: "project" }))).toBe("/projects/p1");
  });
  it("falls back to the project list when the data is not understood", () => {
    expect(webUrl({})).toBe("/projects");
    expect(webUrl(null)).toBe("/projects");
    expect(webUrl({ projectId: "p1" })).toBe("/projects");
    expect(webUrl({ kind: "activity", projectId: "p1", target: { type: "task" } })).toBe("/projects");
  });
  it("encodes ids so they cannot change the path", () => {
    expect(webUrl({ projectId: "a/b", taskId: "../x" })).toBe("/projects/a%2Fb/tasks/..%2Fx");
  });
});

describe("buildWebPayload", () => {
  it("carries title, body, data and the url", () => {
    const json = buildWebPayload({ title: "Đặt cọc", body: "T6, 14/11 · Nhà mới", data: { projectId: "p1", taskId: "t1", tag: "r-1" } });
    expect(JSON.parse(json)).toEqual({
      title: "Đặt cọc",
      body: "T6, 14/11 · Nhà mới",
      data: { projectId: "p1", taskId: "t1", tag: "r-1" },
      url: "/projects/p1/tasks/t1",
    });
  });

  it("stays within 3 KB by cutting the body with an ellipsis", () => {
    const body = "Nhắc kèm ".repeat(2000);
    const out = JSON.parse(buildWebPayload({ title: "T", body, data: { projectId: "p1", taskId: "t1" } }));
    expect(bytes(JSON.stringify(out))).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES);
    expect(out.body.endsWith("…")).toBe(true);
    expect(out.body.length).toBeGreaterThan(200);
    expect(out.title).toBe("T");
  });

  it("keeps a sane title, cutting it only when it is very long", () => {
    const out = JSON.parse(buildWebPayload({ title: "x".repeat(5000), body: "b", data: { projectId: "p1", taskId: "t1" } }));
    expect(out.title.length).toBeLessThanOrEqual(120);
    expect(out.title.endsWith("…")).toBe(true);
    expect(bytes(JSON.stringify(out))).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES);
  });

  it("drops the event id list when the data alone is too big", () => {
    const eventIds = Array.from({ length: 200 }, (_, i) => `event-${i}-${"x".repeat(30)}`);
    const json = buildWebPayload({
      title: "Mới",
      body: "b",
      data: { kind: "activity", projectId: "p1", target: { type: "project" }, eventIds },
    });
    const out = JSON.parse(json);
    expect(bytes(json)).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES);
    expect(out.url).toBe("/projects/p1");
    expect(out.data.eventIds).toBeUndefined();
    expect(out.data.projectId).toBe("p1");
  });

  it("never splits a surrogate pair when cutting", () => {
    const out = JSON.parse(buildWebPayload({ title: "T", body: "😀".repeat(3000), data: { projectId: "p1", taskId: "t1" } }));
    expect(out.body).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
    expect(bytes(JSON.stringify(out))).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES);
  });
});
