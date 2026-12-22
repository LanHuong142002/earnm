import { createIdbStore } from "./idbStore";
import type { KeyValueStore } from "./storage";

function safeLocalStorage() {
  try {
    return typeof window !== "undefined" ? window.localStorage : undefined;
  } catch {
    return undefined; // access can throw when site data is blocked
  }
}

/** Web build of the app's store: IndexedDB, falling back to localStorage. Opened lazily on first use. */
const store = createIdbStore({
  indexedDB: typeof indexedDB === "undefined" ? undefined : indexedDB,
  localStorage: safeLocalStorage(),
});

export const asyncStorageStore: KeyValueStore = store;

/** This tab lost the active-tab lock: write nothing more before it reloads. */
export function freezeWebStore(): void {
  store.freeze();
}
