# Plan: web offline store in IndexedDB, one active tab

## Approach

Every cache and the sync queue already go through one `KeyValueStore` (`apps/mobile/src/sync/storage.ts`), and only `src/sync/asyncStorageStore.ts` creates it. On the web, AsyncStorage is `window.localStorage` with each key stored as is.

The change has two parts:

1. **Store.** Add `src/sync/asyncStorageStore.web.ts`. Metro picks it on the web, so no importer changes. It exports the same `asyncStorageStore`, built by a tested factory in `src/sync/idbStore.ts` on IndexedDB (database `earnm`, object store `kv`, values kept as JSON strings).
   - **Migration:** a key that IndexedDB doesn't have is moved from localStorage when it's first read.
   - **Fallback:** if IndexedDB can't be opened, the store uses localStorage exactly as today.
2. **One active tab.** Add a Web Locks gate around the data providers in the root layout. The tab holding the lock `earnm-app` runs the app. Other tabs show a small "open in another tab" screen and wait for the lock. "Use here" takes the lock with `steal`. The tab that loses it reloads, then shows the screen. With no `navigator.locks`, the gate does nothing.

## Prior Art

- **Store interface:** reuse `KeyValueStore` and the `.web.ts` platform split. `auth/token-store.web.ts` is the same pattern.
- **IndexedDB:**
  - The app has no IndexedDB code and no helper library.
  - `idb-keyval` would cover get/set/del, but it would add a runtime dependency to save about 60 lines, and it doesn't do the localStorage migration or fallback. Write a small promise wrapper instead.
  - For tests, add `fake-indexeddb` as a mobile devDependency. Vitest runs in node, with no browser globals.
- **One tab:**
  - The Web Locks API (`navigator.locks.request`, with `ifAvailable` and `steal`) is built into Chrome, Edge, Firefox, and Safari 15.4 or later.
  - A BroadcastChannel heartbeat or a localStorage "leader" key would need timers and still race. Use the Web Locks API, with no library.

## Changes

- **`apps/mobile/src/sync/idbStore.ts`** (new, plus `idbStore.test.ts`): `createIdbStore({ indexedDB, localStorage })` returns a `KeyValueStore`.
  - It opens `earnm` v1 once and creates store `kv` on upgrade.
  - `getJSON` reads the string and parses it; a parse failure reads as null. On a miss, it looks in localStorage. If the key is there, it writes the value to IndexedDB, waits for that transaction to complete, then removes the localStorage copy and returns the parsed value.
  - `setJSON` writes `JSON.stringify(value)` and, once that completes, removes the localStorage key.
  - `remove` deletes from both.
  - It uses one readwrite or readonly transaction per call, so IndexedDB keeps the calls in order.
  - If open fails, or `indexedDB` is missing, every call goes to localStorage, with today's semantics.
  - If a transaction fails because the connection closed (Safari can drop it after the page is backgrounded), it reopens once and retries.
  - It never lists or clears other localStorage keys.
- **`apps/mobile/src/sync/asyncStorageStore.web.ts`** (new): `export const asyncStorageStore = createIdbStore({ indexedDB: globalThis.indexedDB, localStorage: window.localStorage })`. It guards the globals, and the store opens lazily on first use.
- **`apps/mobile/src/web/activeTab.ts`** (new, plus `activeTab.test.ts`): `createActiveTab({ locks, reload })` takes a `LockManager`-like object or undefined, and exposes `start(onChange)`, `takeOver()` and `stop()`.
  - States are `"checking" | "active" | "waiting"`.
  - On start it tries `ifAvailable`. If that's refused, it reports `"waiting"` and queues a normal request with an AbortSignal; when that is granted, it reports `"active"`.
  - `takeOver()` aborts the queued request and requests with `steal: true`.
  - While active, it holds the lock with a never-settling promise. If the held request rejects with an AbortError (the lock was stolen), it calls `reload()`.
  - With no `locks`, it reports `"active"` at once.
- **`apps/mobile/src/web/ActiveTabGate.tsx`** (passthrough for native) and **`ActiveTabGate.web.tsx`**:
  - While checking, it renders nothing (the splash is still up).
  - While waiting, it renders the "open in another tab" screen: centered, using the app's theme and `Button`, title, one sentence, and a "Use here" button. It respects the safe area and the content width.
  - While active, it renders its children.
- **`apps/mobile/src/app/_layout.tsx`:** wrap the providers from `AuthProvider` down in `<ActiveTabGate>`, inside `I18nextProvider`, so the screen is translated and no data provider mounts in a waiting tab. Any appearance or theme context the screen needs must stay outside the gate. Check what the layout's own effects read from the store (line ~96).
- **i18n:** add `activeTab.title`, `activeTab.body` and `activeTab.useHere` to `src/i18n/vi.json` and `en.json`.
- **`apps/mobile/package.json`:** add devDependency `fake-indexeddb`.
- **`docs/web-offline.md`** (new, Vietnamese), linked from `docs/deploy.md`'s web section.

Nothing in the API changes.

## Risks

- **Data (Sensitive Area): losing a user's offline changes during migration.** Write to IndexedDB and wait for `oncomplete` before removing localStorage. Never clear localStorage wholesale. Test that a failed IndexedDB write leaves the localStorage value in place.
- **Two tabs briefly overlapping after a steal.** The old tab may finish a request it already started. The queue persists `attempts` before each send and the server treats repeats like an app restart. That is the same as a phone app being killed in the middle of a sync, so the risk is a duplicate attempt, not a lost change. The old tab reloads at once.
- **Safari's IndexedDB connection dropping.** Reopen once on failure. A second failure rejects, as a full localStorage does today.
- **Private browsing, or IndexedDB blocked.** Fall back to localStorage.
- **Root layout effects that read the store before the gate.** Move them inside the gate if they touch data. Read `_layout.tsx` effects carefully.
- **Phone build.** Only `.web.ts` files and a native passthrough are added. The full mobile suite guards the rest.

## Test Strategy

- **R1–R6:** unit tests on `createIdbStore` with `fake-indexeddb` and a Map-backed localStorage:
  - round trip and JSON semantics;
  - parse failure;
  - order of writes;
  - migration, clearing old copies, and no resurrection;
  - a failed IndexedDB write keeps the localStorage value;
  - fallback when `indexedDB` is undefined or `open` errors;
  - token keys never touched.
- **R7–R10:** unit tests on `createActiveTab` with a fake lock manager that implements `ifAvailable`, queued requests, `signal` and `steal`.
- **R11:** check the i18n keys, then look at the screen in QA at 390 px and desktop width.
- **AC4–7, by QA in the web build** (exported, served with the `render.yaml` headers) in the built-in browser:
  - IndexedDB and localStorage contents;
  - offline reload with the API stopped;
  - upgrade from seeded localStorage values;
  - two tabs, "Use here", and closing the active tab;
  - an offline change followed by a switch.
- **Gates:** `ourkit gate run test`, `lint` and `build`. There is nothing to test by hand beyond the browsers the pane can't run: Safari on iPhone, and Firefox. Those go to the Test Handoff.
