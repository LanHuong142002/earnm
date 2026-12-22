# Change Report: web offline store in IndexedDB, one active tab

## Summary

On the web, every cache and the queue of unsent changes now live in IndexedDB instead of localStorage, and only one browser tab runs earnm at a time; other tabs show "earnm đang mở ở tab khác" with "Dùng ở tab này".
Why: localStorage caps at about 5 MB and blocks the page, and two tabs overwrote each other's queued changes, sent them twice or brought back sent ones.
Verified by the test, lint and build gates (mobile 132 files / 1715 tests, full API suite), six review rounds and QA on the web build (upgrade from old data, offline reload, two tabs, an offline change surviving a tab switch, Vietnamese screen).
Watch for: old localStorage data moves into IndexedDB as each key is first read; if IndexedDB can't open in a browser that used it before, that page load runs from the server and offline saves fail instead of overwriting the stored data.
Left: Safari on iPhone/Mac and Firefox by hand; the waiting screen's content sits at the top of the page (cosmetic).

## Details

**Decisions (no questions asked, per the owner).**
[
  {
    "id": 1,
    "decision": "Web store: IndexedDB behind the existing KeyValueStore via asyncStorageStore.web.ts, lazy per-key migration from localStorage, localStorage fallback; written in-house with fake-indexeddb for tests instead of idb-keyval.",
    "why": "One seam covers every cache and the queue with no importer changes, and migration/fallback aren't in idb-keyval anyway."
  },
  {
    "id": 2,
    "decision": "One active tab via the Web Locks API: other tabs show 'open in another tab' with 'Use here' (steal), the old tab reloads, a waiting tab takes over when the active one closes; no guard without navigator.locks.",
    "why": "Makes two tabs unable to clobber the queue and caches without rewriting sync for cross-tab sharing."
  },
  {
    "id": 3,
    "decision": "Accept the takeover race: a write the old tab starts between 'Use here' stealing the lock and its freeze can still land and be overwritten by the new tab; no cooperative BroadcastChannel handover.",
    "why": "The window is a single task and needs an edit at the exact moment of switching; repeats are safe (creates are idempotent by id, updates last-writer-wins), and a handover protocol would add timeouts and its own races."
  }
]

**Data (Sensitive Area).** One `KeyValueStore` seam (`asyncStorageStore.web.ts` → `idbStore.ts`) covers every caller; the phone file is untouched. Rules the reviews converged on: a value still in localStorage is always the newest copy and moves in when read; writes that IndexedDB refuses reject (the sync queue rolls back and reports) and are never written elsewhere; a browser that never used IndexedDB falls back to localStorage; once used (flag `earnm.idb.used`), a failed or 5 s-timed-out open makes that page load read nothing and reject writes, with no retry mid-load. A tab that loses the lock freezes its store before reloading. Repeats from a takeover are safe: task creates are idempotent by client id, updates last-writer-wins, deletes treat 404 as applied.

**Review.** Six rounds (general + sensitive). Blocking, all fixed: an IndexedDB open that timed out shadowed stored data; writes silently dropped while IndexedDB was unreachable; localStorage copies re-sending queued changes; an old tab writing after "Use here"; a mid-load retry overwriting the queue after empty reads; QA criterion 25 (waiting screen ignored the chosen language). Non-blocking not acted on: the takeover race between the steal and the freeze (decision 3), sign-out while IndexedDB can't open leaves data (owner checks guard it), `queue.flush` rejecting after a refused save (pre-existing phone code), the flag never being cleared if IndexedDB breaks for good.

| # | Acceptance Criterion | How it was checked | Result |
|---|---|---|---|
| 1 | Unit tests on the IndexedDB store (with a fake IndexedDB) show: | npx vitest run src/sync/idbStore.test.ts src/web/activeTab.test.ts (29 tests) pass; idbStore.test.ts uses fake-indexeddb with a fresh IDBFactory per test. | ✅ pass |
| 2 | set, get and remove round-trip values with the same JSON behaviour as the memory store; | npx vitest run src/sync/idbStore.test.ts src/web/activeTab.test.ts (29 tests) pass: round trip matches the memory store's JSON behaviour; stored raw value is a JSON string. | ✅ pass |
| 3 | a value that can't be parsed reads as missing; | npx vitest run src/sync/idbStore.test.ts src/web/activeTab.test.ts (29 tests) pass: an unparseable stored value reads as null. | ✅ pass |
| 4 | writes to one key apply in order, and a read after a write sees it. (R1, R2, R5) | npx vitest run src/sync/idbStore.test.ts src/web/activeTab.test.ts (29 tests) pass: writes to one key apply in call order and a read right after a write sees it. | ✅ pass |
| 5 | Unit tests show the migration: | npx vitest run src/sync/idbStore.test.ts src/web/activeTab.test.ts (29 tests) pass: migration tests. | ✅ pass |
| 6 | an old localStorage value is returned, then found in IndexedDB and gone from localStorage; | npx vitest run src/sync/idbStore.test.ts src/web/activeTab.test.ts (29 tests) pass: an old localStorage value is returned, then found in IndexedDB and gone from localStorage; removed only after the IndexedDB write completed. | ✅ pass |
| 7 | a write or a remove clears the old localStorage copy, and a removed key does not come back from localStorage. (R3) | npx vitest run src/sync/idbStore.test.ts src/web/activeTab.test.ts (29 tests) pass: setJSON/remove clear the localStorage copy; a removed key doesn't come back. | ✅ pass |
| 8 | Unit tests show that when IndexedDB is missing, or opening it fails or never answers, in a browser that never used it, the store reads and writes localStorage; that when it was used before, reads give nothing, writes reject and the IndexedDB data is intact on the next load; that a refused write rejects; and that the existing token-store keys are never touched by the new store. (R4, R6) | npx vitest run src/sync/idbStore.test.ts src/web/activeTab.test.ts (29 tests) pass: missing/open error/open throw/open never answers in a never-used browser → localStorage; used before → reads null, writes reject, localStorage untouched, IndexedDB data intact next load, no retry mid-load; refused write rejects; token-store keys never touched, no clear()/key(). | ✅ pass |
| 9 | In the web build, after signing in and opening a project: | Web build at localhost:8090 signed in as qa-f2, after reload and opening the tasks screen. | ✅ pass |
| 10 | IndexedDB `earnm` holds keys such as `projects.cache.v1` and `tasks.cache.v1`; | IndexedDB earnm/kv held projects.cache.v1, tasks.cache.v1, sync.queue.v1, profile.v1, members.cache.v1, reminders.cache.v1, comments/photos caches. | ✅ pass |
| 11 | localStorage holds only the session, language and notification keys, plus the `earnm.idb.used` flag; | localStorage held only language_choice, session_token, session_user_id and earnm.idb.used. | ✅ pass |
| 12 | with the API stopped, a reload still shows the cached projects and tasks. (R1, R6) | Same build on http://127.0.0.1:8090 (API unreachable: CORS blocks that origin, app shows 'Offline'), seeded with the old localStorage values: reload showed the cached project 'Quán cà phê' and task 'Mua hạt cà phê' from IndexedDB with no cache keys left in localStorage. | ✅ pass |
| 13 | Upgrade: with cache values put in localStorage the way the previous build stored them, the new build shows that data while offline, and afterwards the values are in IndexedDB and gone from localStorage. (R3) | Upgrade: tab-7 held an earlier build's localStorage caches and no IndexedDB; after loading the new build the data showed, and projects/profile/queue/tasks moved to IndexedDB on the home screen, members on the tasks screen, photos on task detail (R3 moves on first read); localStorage ended with only the session, language and flag keys. Also seeded on 127.0.0.1 with the API blocked: same. | ✅ pass |
| 14 | Two tabs on the web build: | Two tabs on localhost:8090. | ✅ pass |
| 15 | the second shows the "open in another tab" screen; | The second tab showed 'earnm is open in another tab' with 'Use here' while the first held lock earnm-app. | ✅ pass |
| 16 | pressing "Use here" makes it run the app while the first shows the screen; | Clicking 'Use here' made tab-8 run the app; tab-7 reloaded into the waiting screen. | ✅ pass |
| 17 | closing the active tab lets the waiting tab start the app by itself. (R7, R8, R9) | Navigating the active tab away (releases the lock like a close or reload) made the waiting tab start the app by itself with no click. | ✅ pass |
| 18 | A change made while offline in one tab, followed by switching to another tab and going online, reaches the server once and isn't lost. (R7, R8) | In tab-7 fetch patched to fail, created 'Offline QA task' (shown; sync.queue.v1 held one task create); 'Use here' in online tab-8: the task showed, the queue emptied, and an API GET returned exactly one task with that title. | ✅ pass |
| 19 | Unit tests on the tab guard, with a fake lock manager, cover: | activeTab.test.ts, 7 tests with a fake lock manager (ifAvailable, ordered queue, signal abort, steal), pass. | ✅ pass |
| 20 | first tab active; | activeTab.test.ts: first tab active. | ✅ pass |
| 21 | second tab waiting; | activeTab.test.ts: second tab waiting. | ✅ pass |
| 22 | taking over with "Use here" and the old tab being told to stop; | activeTab.test.ts: takeOver() makes the new tab active and the old tab reloads (the web gate also freezes its store first). | ✅ pass |
| 23 | waiting tab taking over when the lock frees; | activeTab.test.ts: a waiting tab becomes active when the lock is released. | ✅ pass |
| 24 | no Web Locks means always active. (R7–R10) | activeTab.test.ts: no locks means active at once. | ✅ pass |
| 25 | The screen's text exists in `vi.json` and `en.json` and shows in the chosen language at 390 px and desktop width. (R11) | First QA run failed: with language_choice=vi and an en-US browser the waiting screen showed English (fixed: the gate applies the saved language). Rechecked after the fix: language_choice=vi, second tab showed 'earnm đang mở ở tab khác … Dùng ở tab này'; keys in vi.json and en.json; fits at 390 px and desktop width (content sits at the top, cosmetic). | ✅ pass |
| 26 | `docs/web-offline.md` exists and covers the points in R12. (R12) | Read docs/web-offline.md (Vietnamese): IndexedDB earnm vs localStorage keys incl. earnm.idb.used, the one-tab rule and 'Dùng ở tab này', auto takeover, Safari ~7-day clearing unless on the Home Screen, full/unopenable IndexedDB behaviour. | ✅ pass |
| 27 | The phone code path doesn't change: the native `asyncStorageStore.ts` is untouched, and the full mobile test suite passes. | git diff main -- apps/mobile/src/sync/asyncStorageStore.ts is empty; apps/mobile vitest 132 files / 1715 tests pass. | ✅ pass |


**Not verified.** Safari (iPhone, Mac) and Firefox; a real IndexedDB open failure or timeout (unit-tested only). QA created one task "Offline QA task" in project "Quán cà phê" on the development database.
