import { describe, expect, it, vi } from "vitest";

import { createActiveTab, type LockManagerLike } from "./activeTab";

const abortError = () => Object.assign(new Error("aborted"), { name: "AbortError" });

type Held = { callback: (lock: object | null) => unknown; reject: (e: unknown) => void; done: boolean };

/** Minimal Web Locks fake: one lock name, ifAvailable, queue in order, signal abort, steal. */
function fakeLocks() {
  let holder: Held | null = null;
  const queue: { callback: (lock: object | null) => unknown; resolve: (v: unknown) => void; reject: (e: unknown) => void }[] = [];

  const grant = (
    callback: (lock: object | null) => unknown,
    resolve: (v: unknown) => void,
    reject: (e: unknown) => void,
  ) => {
    const held: Held = { callback, reject, done: false };
    holder = held;
    const finish = (settle: () => void) => {
      if (held.done) return;
      held.done = true;
      if (holder === held) holder = null;
      settle();
      next();
    };
    Promise.resolve(callback({})).then(
      (v) => finish(() => resolve(v)),
      (e) => finish(() => reject(e)),
    );
    held.reject = (e) => finish(() => reject(e));
  };
  const next = () => {
    if (holder) return;
    const q = queue.shift();
    if (q) grant(q.callback, q.resolve, q.reject);
  };

  const locks: LockManagerLike = {
    request(_name: string, a: unknown, b?: unknown) {
      const options = (typeof a === "function" ? {} : a) as { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal };
      const callback = (typeof a === "function" ? a : b) as (lock: object | null) => unknown;
      return new Promise((resolve, reject) => {
        if (options.steal) {
          const old = holder;
          holder = null;
          old?.reject(abortError());
          grant(callback, resolve, reject);
          return;
        }
        if (!holder) return grant(callback, resolve, reject);
        if (options.ifAvailable) {
          Promise.resolve(callback(null)).then(resolve, reject);
          return;
        }
        const entry = { callback, resolve, reject };
        queue.push(entry);
        options.signal?.addEventListener("abort", () => {
          const i = queue.indexOf(entry);
          if (i >= 0) {
            queue.splice(i, 1);
            reject(abortError());
          }
        });
      });
    },
  };
  return { locks, release: () => holder?.reject(Object.assign(new Error("released"), { name: "Released" })) };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function start(locks: LockManagerLike | undefined, reload = vi.fn()) {
  const states: string[] = [];
  const tab = createActiveTab({ locks, reload });
  tab.start((s) => states.push(s));
  return { tab, states, reload };
}

describe("createActiveTab", () => {
  it("makes the first tab active", async () => {
    const { locks } = fakeLocks();
    const { states } = start(locks);
    await flush();
    expect(states.at(-1)).toBe("active");
  });

  it("makes a second tab wait while the first holds the lock", async () => {
    const { locks } = fakeLocks();
    start(locks);
    await flush();
    const second = start(locks);
    await flush();
    expect(second.states.at(-1)).toBe("waiting");
  });

  it("takeOver makes the waiting tab active and tells the old tab to reload", async () => {
    const { locks } = fakeLocks();
    const first = start(locks);
    await flush();
    const second = start(locks);
    await flush();
    second.tab.takeOver();
    await flush();
    expect(second.states.at(-1)).toBe("active");
    expect(first.reload).toHaveBeenCalledTimes(1);
    expect(second.reload).not.toHaveBeenCalled();
  });

  it("a waiting tab becomes active when the active tab's lock is released", async () => {
    const { locks, release } = fakeLocks();
    start(locks);
    await flush();
    const second = start(locks);
    await flush();
    release();
    await flush();
    expect(second.states.at(-1)).toBe("active");
  });

  it("with no Web Locks the tab is active at once", () => {
    const { states, reload } = start(undefined);
    expect(states).toEqual(["active"]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("stop aborts a queued request and does not reload", async () => {
    const { locks, release } = fakeLocks();
    start(locks);
    await flush();
    const second = start(locks);
    await flush();
    second.tab.stop();
    release();
    await flush();
    expect(second.states.at(-1)).toBe("waiting");
    expect(second.reload).not.toHaveBeenCalled();
  });

  it("does not reload when its own stop releases the lock", async () => {
    const { locks } = fakeLocks();
    const first = start(locks);
    await flush();
    first.tab.stop();
    await flush();
    expect(first.reload).not.toHaveBeenCalled();
  });
});
