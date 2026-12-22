## Tasks

### 1. IndexedDB key-value store for the web

Create `apps/mobile/src/sync/idbStore.ts` with `createIdbStore({ indexedDB, localStorage })` returning the `KeyValueStore` from `src/sync/storage.ts`, and `apps/mobile/src/sync/asyncStorageStore.web.ts` exporting `asyncStorageStore` built from it with the browser globals (guarded, opened lazily). Database `earnm` v1, object store `kv`, values stored as JSON strings; parse failure reads as null; one transaction per call; lazy per-key migration from localStorage (write to IndexedDB, wait for complete, then remove the localStorage key); `setJSON`/`remove` also remove the localStorage key; fallback to localStorage when IndexedDB is missing or fails to open; reopen once and retry on a closed-connection failure; never list or clear other localStorage keys. Add devDependency `fake-indexeddb` to apps/mobile and tests in `src/sync/idbStore.test.ts` for spec R1–R6 (see plan Test Strategy). Leave `src/sync/asyncStorageStore.ts` untouched.

Depends on: none
Verify: `npx vitest run src/sync/idbStore.test.ts` in apps/mobile passes, then `ourkit gate run test`

### 2. One active tab

Create `apps/mobile/src/web/activeTab.ts` (`createActiveTab({ locks, reload })`, states checking/active/waiting, `ifAvailable` then queued request with AbortSignal, `takeOver()` with `steal: true`, reload when the held lock is stolen, always active without `locks`) with `activeTab.test.ts` using a fake lock manager; `apps/mobile/src/web/ActiveTabGate.tsx` (native passthrough) and `ActiveTabGate.web.tsx` (renders nothing while checking, the "open in another tab" screen while waiting, children while active); wrap the data providers in `src/app/_layout.tsx` (inside I18nextProvider, outside AuthProvider) after checking which root effects read the store; i18n keys `activeTab.title`, `activeTab.body`, `activeTab.useHere` in vi.json and en.json. Spec R7–R11.

Depends on: none
Verify: `npx vitest run src/web` in apps/mobile passes, then `ourkit gate run test`, `ourkit gate run lint`, `ourkit gate run build`

### 3. Docs

Write `docs/web-offline.md` in Vietnamese (where web data is kept: IndexedDB `earnm` on this browser; session/language in localStorage; one active tab and "Dùng ở tab này"; a waiting tab takes over when the other closes; Safari may clear site data after about 7 days without visits unless earnm is on the Home Screen; clearing site data loses unsent changes) and link it from the web part of `docs/deploy.md`. Spec R12.

Depends on: none
Verify: read the file against spec R12
