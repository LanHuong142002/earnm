# Spec: web offline store in IndexedDB, one active tab

## Goal

On the web, earnm keeps its offline data (every cached list, drafts, pending reads and the queue of changes still to send) in IndexedDB instead of localStorage, and only one browser tab runs the app at a time.

This matters for two reasons:

- **Space and speed.** localStorage holds about 5 MB per site and blocks the page on every read and write. Cached photo and comment lists and the outgoing queue grow, and a full localStorage makes saving fail. IndexedDB has far more room and doesn't block.
- **Correctness with two tabs.** Today each open tab loads the queue and caches into memory and rewrites them whole. Two tabs overwrite each other's queued changes, send the same change twice, and bring back changes the other tab already sent. With one active tab, nothing is lost or doubled.

The owner asked for every remaining web Feature without questions; this one was deferred from F2 as "IndexedDB + one tab running sync".

## Requirements

1. On the web build, everything the app saves through its key-value store goes to IndexedDB: database `earnm`, one object store. That covers the caches, the sync queue, drafts, pending activity reads, profile, appearance and comment sort. The phone build is unchanged.
2. A value reads back exactly as it does today. Values go through the same JSON round trip, and a stored value that can't be parsed reads as missing.
3. Data saved by earlier web versions is kept. When a key that still has a localStorage value is read, the app moves that value into IndexedDB and removes it from localStorage (a value still in localStorage is always the newest copy, since every IndexedDB write removes it). Writing or removing a key also removes any old localStorage copy, so an old value never comes back.
4. If IndexedDB can't be used (not available, or it fails or takes too long to open) in a browser that has never used it, the store falls back to localStorage as today, and the app keeps working. If this browser has used IndexedDB before, its data may still be there: for that page load, reads give nothing and saving fails (and is reported like any failed save), so nothing written elsewhere can later overwrite it. When IndexedDB refuses a write (for example when it is full), saving fails the way a full localStorage does today.
5. Within one tab, writes to a key are applied in the order they were made, and a read after a write sees that write.
6. The session token, user id, language choice, pending language sync and the browser-notification opt-out stay in localStorage, unchanged.
7. At most one tab of earnm in the same browser profile runs the app at a time. The first tab runs it. Any other tab shows a screen saying earnm is open in another tab, with a button "Dùng ở tab này" / "Use here".
8. Pressing that button makes this tab the active one. The previous tab stops running the app and shows the same screen.
9. When the active tab is closed or reloaded, a waiting tab takes over by itself, without pressing anything.
10. In a browser without the Web Locks API, every tab runs as it does today, with no screen.
11. The new screen has Vietnamese and English text, follows the app's language, and fits a phone screen and a desktop window.
12. `docs/web-offline.md` (Vietnamese) explains where web data is kept, the one-tab rule and how to switch tabs, and that Safari may clear site data after about 7 days without a visit unless earnm is on the Home Screen.

## Acceptance Criteria

1. Unit tests on the IndexedDB store (with a fake IndexedDB) show:
   - set, get and remove round-trip values with the same JSON behaviour as the memory store;
   - a value that can't be parsed reads as missing;
   - writes to one key apply in order, and a read after a write sees it. (R1, R2, R5)
2. Unit tests show the migration:
   - an old localStorage value is returned, then found in IndexedDB and gone from localStorage;
   - a write or a remove clears the old localStorage copy, and a removed key does not come back from localStorage. (R3)
3. Unit tests show that when IndexedDB is missing, or opening it fails or never answers, in a browser that never used it, the store reads and writes localStorage; that when it was used before, reads give nothing, writes reject and the IndexedDB data is intact on the next load; that a refused write rejects; and that the existing token-store keys are never touched by the new store. (R4, R6)
4. In the web build, after signing in and opening a project:
   - IndexedDB `earnm` holds keys such as `projects.cache.v1` and `tasks.cache.v1`;
   - localStorage holds only the session, language and notification keys, plus the `earnm.idb.used` flag;
   - with the API stopped, a reload still shows the cached projects and tasks. (R1, R6)
5. Upgrade: with cache values put in localStorage the way the previous build stored them, the new build shows that data while offline, and afterwards the values are in IndexedDB and gone from localStorage. (R3)
6. Two tabs on the web build:
   - the second shows the "open in another tab" screen;
   - pressing "Use here" makes it run the app while the first shows the screen;
   - closing the active tab lets the waiting tab start the app by itself. (R7, R8, R9)
7. A change made while offline in one tab, followed by switching to another tab and going online, reaches the server once and isn't lost. (R7, R8)
8. Unit tests on the tab guard, with a fake lock manager, cover:
   - first tab active;
   - second tab waiting;
   - taking over with "Use here" and the old tab being told to stop;
   - waiting tab taking over when the lock frees;
   - no Web Locks means always active. (R7–R10)
9. The screen's text exists in `vi.json` and `en.json` and shows in the chosen language at 390 px and desktop width. (R11)
10. `docs/web-offline.md` exists and covers the points in R12. (R12)
11. The phone code path doesn't change: the native `asyncStorageStore.ts` is untouched, and the full mobile test suite passes.

## Out of Scope

- Showing live changes from one tab in another, shared workers, or several tabs running at once.
- Encrypting stored data, or moving the session token out of localStorage.
- Asking the browser for persistent storage (`navigator.storage.persist`). Firefox would prompt for it.
- Changing what is cached or how sync resolves conflicts.
- Limits on storage space, or screens for them.

## Open Questions

None. The owner asked not to be asked. Decisions are in the Decision Log.
