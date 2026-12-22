import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

/** Runs public/sw.js against a fake worker scope and returns the handlers it registered. */
function load() {
  const handlers: Record<string, (event: unknown) => void> = {};
  const showNotification = vi.fn((_title: string, _options: unknown) => Promise.resolve());
  const focus = vi.fn();
  const navigate = vi.fn();
  const openWindow = vi.fn(() => Promise.resolve());
  const matchAll = vi.fn();
  const self = {
    location: { origin: "https://earnm.test" },
    addEventListener: (type: string, fn: (event: unknown) => void) => void (handlers[type] = fn),
    registration: { showNotification },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(() => Promise.resolve()), matchAll, openWindow },
  };
  new Function("self", readFileSync(join(__dirname, "../../../public/sw.js"), "utf8"))(self);
  return { handlers, showNotification, focus, navigate, openWindow, matchAll, self };
}

const push = (payload: unknown) => {
  let waited: Promise<unknown> = Promise.resolve();
  return {
    data: { json: () => payload },
    waitUntil: (p: Promise<unknown>) => void (waited = p),
    done: () => waited,
  };
};

describe("sw.js", () => {
  it("shows the pushed title and body, tagged so one occurrence shows once", async () => {
    const sw = load();
    const event = push({ title: "Buy milk", body: "Due now", url: "/projects/p/tasks/t", data: { tag: "occ-1" } });
    sw.handlers.push(event);
    await event.done();
    expect(sw.showNotification).toHaveBeenCalledWith("Buy milk", {
      body: "Due now",
      icon: "/icon-512.png",
      badge: "/apple-touch-icon.png",
      tag: "occ-1",
      data: { url: "/projects/p/tasks/t" },
    });
  });

  it("falls back to the url as tag and to the home page for a missing or off-site url", async () => {
    const sw = load();
    const a = push({ title: "A", body: "b", url: "/x" });
    sw.handlers.push(a);
    const b = push({ title: "B", body: "b", url: "https://evil.example/" });
    sw.handlers.push(b);
    expect(sw.showNotification.mock.calls[0]?.[1]).toMatchObject({ tag: "/x", data: { url: "/x" } });
    expect(sw.showNotification.mock.calls[1]?.[1]).toMatchObject({ tag: "/", data: { url: "/" } });
  });

  it.each(["//evil.example", "//evil.example/x", "/\\evil.example", "/\\/evil.example", "/\t/evil.example", "https://evil.example/"])(
    "uses the home page for the url %j, which leaves the origin",
    (url) => {
      const sw = load();
      sw.handlers.push(push({ title: "A", url }));
      expect(sw.showNotification.mock.calls[0]?.[1]).toMatchObject({ data: { url: "/" } });
    },
  );

  it("still shows something when the payload cannot be read", () => {
    const sw = load();
    sw.handlers.push({
      data: { json: () => { throw new Error("bad"); } },
      waitUntil: () => undefined,
    });
    expect(sw.showNotification).toHaveBeenCalledWith("earnm", expect.objectContaining({ tag: "/" }));
  });

  it("on click focuses an open same-origin window and navigates it", async () => {
    const sw = load();
    const client = { url: "https://earnm.test/home", focus: sw.focus, navigate: sw.navigate };
    sw.focus.mockResolvedValue(client);
    sw.matchAll.mockResolvedValue([{ url: "https://other.test/", focus: vi.fn() }, client]);
    let waited: Promise<unknown> = Promise.resolve();
    const close = vi.fn();
    sw.handlers.notificationclick({
      notification: { close, data: { url: "/projects/p" } },
      waitUntil: (p: Promise<unknown>) => void (waited = p),
    });
    await waited;
    expect(close).toHaveBeenCalled();
    expect(sw.focus).toHaveBeenCalled();
    expect(sw.navigate).toHaveBeenCalledWith("/projects/p");
    expect(sw.openWindow).not.toHaveBeenCalled();
  });

  it("on click opens a new window when none is open", async () => {
    const sw = load();
    sw.matchAll.mockResolvedValue([]);
    let waited: Promise<unknown> = Promise.resolve();
    sw.handlers.notificationclick({
      notification: { close: vi.fn(), data: { url: "/projects/p" } },
      waitUntil: (p: Promise<unknown>) => void (waited = p),
    });
    await waited;
    expect(sw.openWindow).toHaveBeenCalledWith("/projects/p");
  });

  it("takes over on install and activate", () => {
    const sw = load();
    sw.handlers.install({});
    expect(sw.self.skipWaiting).toHaveBeenCalled();
    sw.handlers.activate({ waitUntil: () => undefined });
    expect(sw.self.clients.claim).toHaveBeenCalled();
  });
});
