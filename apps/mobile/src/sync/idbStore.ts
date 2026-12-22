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
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("indexedDB open failed"));
    req.onblocked = () => reject(new Error("indexedDB open blocked"));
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
 * If it was used before (IDB_USED_KEY), its data may still be there: then reads give nothing and writes are dropped
 * for this page load, so the app runs from the server and nothing saved now (a localStorage copy reads as newest)
 * can later overwrite that data.
 */
export function createIdbStore(deps: IdbStoreDeps): IdbStore {
  const { indexedDB: factory, localStorage: ls, openTimeoutMs = 5000 } = deps;
  let frozen = false;

  const fallbackOrBroken = (): null | "broken" => {
    try {
      return ls?.getItem(IDB_USED_KEY) === "1" ? "broken" : null;
    } catch {
      return null;
    }
  };

  let dbPromise: Promise<IDBDatabase | null | "broken"> | null = null;
  function getDb(fresh = false): Promise<IDBDatabase | null | "broken"> {
    if (!factory) return Promise.resolve(null);
    if (!dbPromise || fresh) {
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
          try {
            ls?.setItem(IDB_USED_KEY, "1");
          } catch {
            // localStorage refused: the flag only guards a later failed open.
          }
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
      return { usable: true as const, value: await runTx(db, mode, fn) };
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
        // A localStorage copy is always the newest: every IndexedDB write removes it, so one that is still
        // there was written by AsyncStorage before, or while IndexedDB was unavailable. Move it in.
        const legacy = ls?.getItem(key) ?? null;
        if (legacy !== null) {
          try {
            const moved = await tx("readwrite", (s) => s.put(legacy, key));
            if (moved.usable) ls?.removeItem(key);
          } catch (e) {
            if (e instanceof StoreFrozenError) throw e;
            // IndexedDB write failed or can't be reached: keep the localStorage copy.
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
        let res: Awaited<ReturnType<typeof tx>>;
        try {
          res = await tx("readwrite", (s) => s.put(raw, key));
        } catch (e) {
          // IndexedDB refused the write (e.g. full): keep it in localStorage, which reads as the newest copy.
          // Not when IndexedDB can't be reached (that copy would shadow data we couldn't read: drop the write) or
          // the tab is frozen.
          if (e instanceof StoreUnavailableError) return;
          if (!ls || e instanceof StoreFrozenError) throw e;
          try {
            ls.setItem(key, raw);
          } catch {
            throw e;
          }
          return;
        }
        if (!res.usable) {
          ls?.setItem(key, raw);
          return;
        }
        ls?.removeItem(key);
      });
    },
    remove(key) {
      return enqueue(async () => {
        let res: Awaited<ReturnType<typeof tx>>;
        try {
          res = await tx("readwrite", (s) => s.delete(key));
        } catch (e) {
          if (e instanceof StoreUnavailableError) return; // can't reach IndexedDB: dropped for this page load
          throw e;
        }
        if (!res.usable) {
          ls?.removeItem(key);
          return;
        }
        ls?.removeItem(key);
      });
    },
  };
}
