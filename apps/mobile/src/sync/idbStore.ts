import type { KeyValueStore } from "./storage";

/** The slice of localStorage the store needs. Never list or clear: other keys belong to other modules. */
export interface LocalKv {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface IdbStoreDeps {
  indexedDB: IDBFactory | undefined | null;
  localStorage: LocalKv | undefined | null;
  /** Give up on an open that never answers (seen in some Safari versions) and use localStorage. */
  openTimeoutMs?: number;
  /** After a failed open in a browser that used IndexedDB before, try again once this long has passed. */
  retryOpenMs?: number;
  now?: () => number;
}

export type IdbStore = KeyValueStore & {
  /** Stops every later call, so a tab that lost the active-tab lock writes nothing more before it reloads. */
  freeze(): void;
};

const DB_NAME = "earnm";
/** Set in localStorage after the first successful open: from then on IndexedDB may hold data we must not shadow. */
export const IDB_USED_KEY = "earnm.idb.used";
const DB_VERSION = 1;
const STORE = "kv";

function parse<T>(raw: string | null | undefined): T | null {
  if (raw === null || raw === undefined) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function openDb(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let req: IDBOpenDBRequest;
    try {
      req = factory.open(DB_NAME, DB_VERSION);
    } catch (e) {
      reject(e);
      return;
    }
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    let gaveUp = false;
    req.onsuccess = () => {
      if (gaveUp) req.result.close(); // answered after we stopped waiting: don't keep the connection
      else resolve(req.result);
    };
    req.onerror = () => reject(req.error ?? new Error("indexedDB open failed"));
    req.onblocked = () => {
      gaveUp = true;
      reject(new Error("indexedDB open blocked"));
    };
  });
}

/** One transaction; resolves with the request result once the transaction has completed. */
function runTx<R>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<R>,
): Promise<R> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode); // throws InvalidStateError if the connection closed
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error ?? req.error ?? new Error("indexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("indexedDB transaction aborted"));
  });
}

/** IndexedDB holds this browser's data but can't be reached now. */
class StoreUnavailableError extends Error {
  name = "StoreUnavailableError";
}

/** This tab lost the active-tab lock and is reloading. */
class StoreFrozenError extends Error {
  name = "StoreFrozenError";
}

function isClosedError(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { name?: string }).name === "InvalidStateError";
}

/**
 * Key-value store on IndexedDB (database `earnm`, object store `kv`, JSON strings as values).
 * Keys still held in localStorage (written by AsyncStorage before) move in lazily on first read.
 * If IndexedDB is missing or cannot open in a browser that never used it, every call uses localStorage as before.
 * If it was used before (IDB_USED_KEY), its data may still be there: then reads give nothing and writes reject for
 * this page load, so the app runs from the server, callers report unsaved changes, and nothing written elsewhere
 * (a localStorage copy reads as newest) can later overwrite that data.
 */
export function createIdbStore(deps: IdbStoreDeps): IdbStore {
  const { indexedDB: factory, localStorage: ls, openTimeoutMs = 5000, retryOpenMs = 30_000, now = Date.now } = deps;
  let frozen = false;

  let brokenAt: number | null = null;
  const fallbackOrBroken = (): null | "broken" => {
    let used = false;
    try {
      used = ls?.getItem(IDB_USED_KEY) === "1";
    } catch {
      used = false;
    }
    if (!used) return null;
    brokenAt = now();
    return "broken";
  };

  // The flag says IndexedDB may hold this browser's data. If localStorage refused it, try again after later writes.
  let flagged = false;
  const markUsed = () => {
    if (flagged || !ls) return;
    try {
      ls.setItem(IDB_USED_KEY, "1");
      flagged = true;
    } catch {
      // localStorage full: retried after the next successful write.
    }
  };

  let dbPromise: Promise<IDBDatabase | null | "broken"> | null = null;
  function getDb(fresh = false): Promise<IDBDatabase | null | "broken"> {
    if (!factory) return Promise.resolve(null);
    const retryBroken = brokenAt !== null && now() - brokenAt >= retryOpenMs;
    if (!dbPromise || fresh || retryBroken) {
      brokenAt = null;
      const opening = openDb(factory);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => resolve("timeout"), openTimeoutMs);
      });
      dbPromise = Promise.race([opening, timedOut]).then(
        (db) => {
          clearTimeout(timer);
          if (db === "timeout") {
            void opening.then((late) => late.close(), () => undefined);
            return fallbackOrBroken();
          }
          markUsed();
          db.onclose = () => {
            // The browser dropped the connection: open again on next use.
            dbPromise = null;
          };
          db.onversionchange = () => {
            db.close();
            dbPromise = null;
          };
          return db;
        },
        () => {
          clearTimeout(timer);
          return fallbackOrBroken();
        },
      );
    }
    return dbPromise;
  }

  const unavailable = () => new StoreUnavailableError("IndexedDB holds this browser's data but can't be opened now");
  const frozenError = () => new StoreFrozenError("store frozen: another tab is active");

  async function tx<R>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<R>) {
    const db = await getDb();
    if (frozen) throw frozenError(); // a job already running when this tab lost the lock writes nothing
    if (db === "broken") throw unavailable();
    if (!db) return { usable: false as const };
    try {
      const value = await runTx(db, mode, fn);
      if (mode === "readwrite") markUsed();
      return { usable: true as const, value };
    } catch (e) {
      if (!isClosedError(e)) throw e;
      const again = await getDb(true);
      if (frozen) throw frozenError();
      if (again === "broken") throw unavailable();
      if (!again) return { usable: false as const };
      return { usable: true as const, value: await runTx(again, mode, fn) };
    }
  }

  // Calls run one after another, so writes apply in call order and a read sees earlier writes.
  let chain: Promise<unknown> = Promise.resolve();
  function enqueue<R>(job: () => Promise<R>): Promise<R> {
    const guarded = () => (frozen ? Promise.reject(frozenError()) : job());
    const next = chain.then(guarded, guarded);
    chain = next.catch(() => undefined);
    return next;
  }

  return {
    freeze() {
      frozen = true;
    },
    getJSON<T>(key: string) {
      return enqueue(async () => {
        const db = await getDb();
        if (frozen) throw frozenError();
        // IndexedDB holds this browser's data but can't be reached: read nothing and touch nothing (writes reject).
        if (db === "broken") return null;
        // A localStorage copy is the newest: every IndexedDB write removes it, so one that is still there was
        // written by AsyncStorage before, or while this browser had no usable IndexedDB. Move it in.
        const legacy = ls?.getItem(key) ?? null;
        if (legacy !== null) {
          try {
            const moved = await tx("readwrite", (s) => s.put(legacy, key));
            if (moved.usable) ls?.removeItem(key);
          } catch (e) {
            if (e instanceof StoreFrozenError) throw e;
            // IndexedDB write failed: keep the localStorage copy.
          }
          return parse<T>(legacy);
        }
        let got: Awaited<ReturnType<typeof tx<unknown>>>;
        try {
          got = await tx<unknown>("readonly", (s) => s.get(key));
        } catch (e) {
          if (e instanceof StoreUnavailableError) return null;
          throw e;
        }
        if (!got.usable) return null;
        return typeof got.value === "string" ? parse<T>(got.value) : null;
      });
    },
    setJSON(key, value) {
      return enqueue(async () => {
        const raw = JSON.stringify(value);
        // Rejects when IndexedDB refuses the write (full, can't be reached, frozen tab): the caller keeps its own copy
        // and reports it (the sync queue rolls the change back). Never written elsewhere, which would shadow it.
        const res = await tx("readwrite", (s) => s.put(raw, key));
        if (!res.usable) {
          ls?.setItem(key, raw); // this browser has no usable IndexedDB: localStorage as before
          return;
        }
        ls?.removeItem(key);
      });
    },
    remove(key) {
      return enqueue(async () => {
        await tx("readwrite", (s) => s.delete(key)); // rejects like setJSON
        ls?.removeItem(key);
      });
    },
  };
}
