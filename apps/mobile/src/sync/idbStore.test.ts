import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";

import { createIdbStore, type LocalKv } from "./idbStore";

function fakeLocal(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  const local = {
    getItem: vi.fn((k: string) => (data.has(k) ? data.get(k)! : null)),
    setItem: vi.fn((k: string, v: string) => void data.set(k, v)),
    removeItem: vi.fn((k: string) => void data.delete(k)),
    clear: vi.fn(),
    key: vi.fn(),
  };
  return { data, local: local as LocalKv & typeof local };
}

/** Reads the raw value straight from the `earnm` database. */
function rawGet(factory: IDBFactory, key: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const open = factory.open("earnm", 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const req = open.result.transaction("kv").objectStore("kv").get(key);
      req.onsuccess = () => resolve(req.result);
    };
  });
}

const OTHER_KEYS = {
  session_token: "tok",
  session_user_id: "u1",
  language_choice: "vi",
  language_pending_sync: "1",
  "earnm.webpush.off": "1",
};

describe("createIdbStore", () => {
  it("round-trips values like the memory store", async () => {
    const { local } = fakeLocal();
    const store = createIdbStore({ indexedDB: new IDBFactory(), localStorage: local });
    expect(await store.getJSON("k")).toBeNull();
    await store.setJSON("k", { a: [1, "x", null], b: true });
    expect(await store.getJSON("k")).toEqual({ a: [1, "x", null], b: true });
    await store.setJSON("n", 0);
    expect(await store.getJSON("n")).toBe(0);
    await store.remove("k");
    expect(await store.getJSON("k")).toBeNull();
    expect(await store.getJSON("n")).toBe(0);
  });

  it("stores JSON strings and reads an unparseable value as null", async () => {
    const factory = new IDBFactory();
    const { local } = fakeLocal({ bad: "{not json" });
    const store = createIdbStore({ indexedDB: factory, localStorage: local });
    await store.setJSON("k", { a: 1 });
    expect(await rawGet(factory, "k")).toBe('{"a":1}');
    expect(await store.getJSON("bad")).toBeNull();
  });

  it("applies writes in call order and a read after a write sees it", async () => {
    const { local } = fakeLocal();
    const store = createIdbStore({ indexedDB: new IDBFactory(), localStorage: local });
    const p1 = store.setJSON("k", 1);
    const p2 = store.setJSON("k", 2);
    const p3 = store.setJSON("k", 3);
    const read = store.getJSON("k");
    await Promise.all([p1, p2, p3]);
    expect(await read).toBe(3);
    const p4 = store.remove("k");
    const read2 = store.getJSON("k");
    await p4;
    expect(await read2).toBeNull();
  });

  it("moves a localStorage value into IndexedDB on first read, then removes the copy", async () => {
    const factory = new IDBFactory();
    const { data, local } = fakeLocal({ q: JSON.stringify([{ id: 1 }]), ...OTHER_KEYS });
    const store = createIdbStore({ indexedDB: factory, localStorage: local });
    expect(await store.getJSON("q")).toEqual([{ id: 1 }]);
    expect(data.has("q")).toBe(false);
    expect(await rawGet(factory, "q")).toBe(JSON.stringify([{ id: 1 }]));
    expect(await store.getJSON("q")).toEqual([{ id: 1 }]);
  });

  it("removes the localStorage copy only after the IndexedDB write completed", async () => {
    const factory = new IDBFactory();
    const { local } = fakeLocal({ q: "1" });
    let seenInIdb: unknown = "unset";
    local.removeItem.mockImplementation(((k: string) => {
      if (k === "q") seenInIdb = "removed-called";
    }) as never);
    const store = createIdbStore({ indexedDB: factory, localStorage: local });
    await store.getJSON("q");
    seenInIdb = await rawGet(factory, "q");
    expect(local.removeItem).toHaveBeenCalledWith("q");
    expect(seenInIdb).toBe("1");
  });

  it("setJSON and remove clear the localStorage copy and a removed key does not come back", async () => {
    const { data, local } = fakeLocal({ a: "1", b: "2" });
    const store = createIdbStore({ indexedDB: new IDBFactory(), localStorage: local });
    await store.setJSON("a", 10);
    expect(data.has("a")).toBe(false);
    expect(await store.getJSON("a")).toBe(10);
    await store.remove("b");
    expect(data.has("b")).toBe(false);
    expect(await store.getJSON("b")).toBeNull();
  });

  it("prefers a newer localStorage value over an older IndexedDB one (written while IndexedDB was unavailable)", async () => {
    const factory = new IDBFactory();
    const first = createIdbStore({ indexedDB: factory, localStorage: fakeLocal().local });
    await first.setJSON("sync.queue.v1", { changes: ["old"] });
    const { data, local } = fakeLocal({ "sync.queue.v1": JSON.stringify({ changes: ["old", "offline"] }) });
    const later = createIdbStore({ indexedDB: factory, localStorage: local });
    expect(await later.getJSON("sync.queue.v1")).toEqual({ changes: ["old", "offline"] });
    expect(data.has("sync.queue.v1")).toBe(false);
    expect(await rawGet(factory, "sync.queue.v1")).toBe(JSON.stringify({ changes: ["old", "offline"] }));
  });

  it("keeps the localStorage value when the IndexedDB write fails", async () => {
    const factory = new IDBFactory();
    const { data, local } = fakeLocal({ q: "5" });
    const store = createIdbStore({ indexedDB: factory, localStorage: local });
    // Open first, then break put on fake-indexeddb's object store class.
    await store.getJSON("other");
    const db: IDBDatabase = await new Promise((res) => {
      const r = factory.open("earnm", 1);
      r.onsuccess = () => res(r.result);
    });
    const FakeStore = Object.getPrototypeOf(db.transaction("kv").objectStore("kv"));
    const origPut = FakeStore.put;
    FakeStore.put = function () {
      throw new DOMException("quota", "QuotaExceededError");
    };
    try {
      expect(await store.getJSON("q")).toBe(5);
      expect(data.get("q")).toBe("5");
    } finally {
      FakeStore.put = origPut;
    }
    // Once writes work again the value migrates.
    expect(await store.getJSON("q")).toBe(5);
    expect(data.has("q")).toBe(false);
  });

  it("rejects when an IndexedDB write fails, keeping the stored value and writing nothing to localStorage", async () => {
    const factory = new IDBFactory();
    const { data, local } = fakeLocal();
    const store = createIdbStore({ indexedDB: factory, localStorage: local });
    await store.setJSON("tasks.cache.v1", { v: 1 });
    const put = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    try {
      await expect(store.setJSON("tasks.cache.v1", { v: 2 })).rejects.toThrow();
      expect(data.has("tasks.cache.v1")).toBe(false);
    } finally {
      put.mockRestore();
    }
    expect(await store.getJSON("tasks.cache.v1")).toEqual({ v: 1 });
  });

  it("uses localStorage like today when indexedDB is undefined", async () => {
    const { data, local } = fakeLocal();
    const store = createIdbStore({ indexedDB: undefined, localStorage: local });
    expect(await store.getJSON("k")).toBeNull();
    await store.setJSON("k", { a: 1 });
    expect(data.get("k")).toBe('{"a":1}');
    expect(await store.getJSON("k")).toEqual({ a: 1 });
    await store.remove("k");
    expect(data.has("k")).toBe(false);
  });

  it("uses localStorage when open errors", async () => {
    const { data, local } = fakeLocal({ k: "7" });
    const failing = {
      open: () => {
        const req: any = {};
        setTimeout(() => {
          req.error = new Error("denied");
          req.onerror?.();
        }, 0);
        return req;
      },
    } as unknown as IDBFactory;
    const store = createIdbStore({ indexedDB: failing, localStorage: local });
    expect(await store.getJSON("k")).toBe(7);
    await store.setJSON("k", 8);
    expect(data.get("k")).toBe("8");
    expect(await store.getJSON("k")).toBe(8);
  });

  it("uses localStorage when open throws", async () => {
    const { data, local } = fakeLocal();
    const throwing = {
      open: () => {
        throw new Error("SecurityError");
      },
    } as unknown as IDBFactory;
    const store = createIdbStore({ indexedDB: throwing, localStorage: local });
    await store.setJSON("k", 1);
    expect(data.get("k")).toBe("1");
  });

  it("reopens once and retries when the connection was closed", async () => {
    const factory = new IDBFactory();
    const { local } = fakeLocal();
    const opens = vi.spyOn(factory, "open");
    const store = createIdbStore({ indexedDB: factory, localStorage: local });
    await store.setJSON("k", 1);
    expect(opens).toHaveBeenCalledTimes(1);
    // Make the next transaction() fail once with InvalidStateError, as a closed connection does.
    const db: IDBDatabase = await new Promise((res) => {
      const r = factory.open("earnm", 1);
      r.onsuccess = () => res(r.result);
    });
    const proto = Object.getPrototypeOf(db);
    const origTx = proto.transaction;
    let failures = 1;
    proto.transaction = function (...args: unknown[]) {
      if (failures-- > 0) throw new DOMException("closed", "InvalidStateError");
      return origTx.apply(this, args);
    };
    try {
      expect(await store.getJSON("k")).toBe(1);
    } finally {
      proto.transaction = origTx;
    }
    expect(opens).toHaveBeenCalledTimes(3); // initial, my handle, one reopen
  });

  it("rejects when the retry fails too", async () => {
    const factory = new IDBFactory();
    const { local } = fakeLocal();
    const store = createIdbStore({ indexedDB: factory, localStorage: local });
    await store.setJSON("k", 1);
    const db: IDBDatabase = await new Promise((res) => {
      const r = factory.open("earnm", 1);
      r.onsuccess = () => res(r.result);
    });
    const proto = Object.getPrototypeOf(db);
    const origTx = proto.transaction;
    proto.transaction = function () {
      throw new DOMException("closed", "InvalidStateError");
    };
    try {
      await expect(store.getJSON("k")).rejects.toMatchObject({ name: "InvalidStateError" });
    } finally {
      proto.transaction = origTx;
    }
  });

  it("after freeze() no call reads or writes, including calls already queued", async () => {
    const factory = new IDBFactory();
    const { data, local } = fakeLocal();
    const store = createIdbStore({ indexedDB: factory, localStorage: local });
    await store.setJSON("sync.queue.v1", { changes: ["a"] });
    const queued = store.setJSON("sync.queue.v1", { changes: [] });
    store.freeze();
    await expect(queued).rejects.toThrow(/frozen/);
    await expect(store.remove("sync.queue.v1")).rejects.toThrow(/frozen/);
    await expect(store.getJSON("sync.queue.v1")).rejects.toThrow(/frozen/);
    expect(await rawGet(factory, "sync.queue.v1")).toBe(JSON.stringify({ changes: ["a"] }));
    expect(data.has("sync.queue.v1")).toBe(false);
  });

  it("uses localStorage when open never answers", async () => {
    const silent = { open: () => ({}) as IDBOpenDBRequest } as unknown as IDBFactory;
    const { data, local } = fakeLocal({ "tasks.cache.v1": JSON.stringify([1]) });
    const store = createIdbStore({ indexedDB: silent, localStorage: local, openTimeoutMs: 20 });
    expect(await store.getJSON("tasks.cache.v1")).toEqual([1]);
    await store.setJSON("ideas.cache.v1", [2]);
    expect(data.get("ideas.cache.v1")).toBe(JSON.stringify([2]));
  });

  it("when IndexedDB was used before but now won't open, reads nothing and rejects writes without touching localStorage", async () => {
    const factory = new IDBFactory();
    const { data, local } = fakeLocal();
    const first = createIdbStore({ indexedDB: factory, localStorage: local });
    await first.setJSON("sync.queue.v1", { changes: ["a", "b"] });
    const silent = { open: () => ({}) as IDBOpenDBRequest } as unknown as IDBFactory;
    const slow = createIdbStore({ indexedDB: silent, localStorage: local, openTimeoutMs: 20 });
    expect(await slow.getJSON("sync.queue.v1")).toBeNull();
    await expect(slow.setJSON("sync.queue.v1", { changes: ["c"] })).rejects.toThrow();
    await expect(slow.remove("sync.queue.v1")).rejects.toThrow();
    expect(data.has("sync.queue.v1")).toBe(false);
    const later = createIdbStore({ indexedDB: factory, localStorage: local });
    expect(await later.getJSON("sync.queue.v1")).toEqual({ changes: ["a", "b"] });
  });

  it("when IndexedDB was used before and open errors, does the same", async () => {
    const factory = new IDBFactory();
    const { data, local } = fakeLocal();
    await createIdbStore({ indexedDB: factory, localStorage: local }).setJSON("tasks.cache.v1", [1]);
    const broken = { open: () => { throw new Error("nope"); } } as unknown as IDBFactory;
    const store = createIdbStore({ indexedDB: broken, localStorage: local });
    expect(await store.getJSON("tasks.cache.v1")).toBeNull();
    await expect(store.setJSON("tasks.cache.v1", [])).rejects.toThrow();
    expect(data.has("tasks.cache.v1")).toBe(false);
    expect(await createIdbStore({ indexedDB: factory, localStorage: local }).getJSON("tasks.cache.v1")).toEqual([1]);
  });

  it("when IndexedDB was used before but won't open, leaves an old localStorage copy alone for a later load", async () => {
    const factory = new IDBFactory();
    const { data, local } = fakeLocal();
    await createIdbStore({ indexedDB: factory, localStorage: local }).setJSON("projects.cache.v1", [1]);
    data.set("drafts.cache.v1", JSON.stringify(["old"]));
    const silent = { open: () => ({}) as IDBOpenDBRequest } as unknown as IDBFactory;
    const slow = createIdbStore({ indexedDB: silent, localStorage: local, openTimeoutMs: 20 });
    expect(await slow.getJSON("drafts.cache.v1")).toBeNull();
    await expect(slow.remove("drafts.cache.v1")).rejects.toThrow();
    expect(data.get("drafts.cache.v1")).toBe(JSON.stringify(["old"]));
    const later = createIdbStore({ indexedDB: factory, localStorage: local });
    expect(await later.getJSON("drafts.cache.v1")).toEqual(["old"]);
    expect(data.has("drafts.cache.v1")).toBe(false);
  });

  it("stays broken for the page load after a failed open, so empty reads are never followed by writes", async () => {
    const factory = new IDBFactory();
    const { local } = fakeLocal();
    await createIdbStore({ indexedDB: factory, localStorage: local }).setJSON("sync.queue.v1", { changes: ["a"] });
    let opens = 0;
    const flaky = {
      open: (name: string, version?: number) => {
        opens += 1;
        if (opens === 1) return {} as IDBOpenDBRequest;
        return factory.open(name, version);
      },
    } as unknown as IDBFactory;
    const store = createIdbStore({ indexedDB: flaky, localStorage: local, openTimeoutMs: 20 });
    expect(await store.getJSON("sync.queue.v1")).toBeNull();
    await new Promise((r) => setTimeout(r, 40));
    await expect(store.setJSON("sync.queue.v1", { changes: ["new"] })).rejects.toThrow();
    expect(opens).toBe(1);
    const later = createIdbStore({ indexedDB: factory, localStorage: local });
    expect(await later.getJSON("sync.queue.v1")).toEqual({ changes: ["a"] });
  });

  it("sets the used flag on a later write when localStorage refused it at open", async () => {
    const factory = new IDBFactory();
    const { data, local } = fakeLocal();
    let refuse = true;
    const setItem = local.setItem.getMockImplementation()!;
    local.setItem.mockImplementation((k: string, v: string) => {
      if (k === "earnm.idb.used" && refuse) throw new DOMException("full", "QuotaExceededError");
      setItem(k, v);
    });
    const store = createIdbStore({ indexedDB: factory, localStorage: local });
    await store.setJSON("tasks.cache.v1", [1]);
    expect(data.has("earnm.idb.used")).toBe(false);
    refuse = false;
    await store.setJSON("tasks.cache.v1", [2]);
    expect(data.get("earnm.idb.used")).toBe("1");
  });

  it("never touches other localStorage keys, clear() or key()", async () => {
    const { data, local } = fakeLocal({ ...OTHER_KEYS, mine: "1" });
    const store = createIdbStore({ indexedDB: new IDBFactory(), localStorage: local });
    await store.getJSON("mine");
    await store.setJSON("x", 1);
    await store.remove("x");
    await store.getJSON("missing");
    for (const [k, v] of Object.entries(OTHER_KEYS)) expect(data.get(k)).toBe(v);
    for (const call of [...local.getItem.mock.calls, ...local.setItem.mock.calls, ...local.removeItem.mock.calls]) {
      expect(Object.keys(OTHER_KEYS)).not.toContain(call[0]);
    }
    expect(local.clear).not.toHaveBeenCalled();
    expect(local.key).not.toHaveBeenCalled();
  });
});
