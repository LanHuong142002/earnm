## Tasks

### 1. API: VAPID config, subscriptions, key endpoint and web sender

Spec requirements 1–3 and the sender part of 6 (`.ourkit/specs/claude-web-push.md`, plan `.ourkit/plans/claude-web-push.md`), in `apps/api`:
- Add the `web-push` dependency (and its types if needed).
- `src/config.ts` (+ tests): `webPush: { publicKey, privateKey, subject } | null` from `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; all-or-none; public key = base64url of a 65-byte uncompressed P-256 point, private key = base64url of 32 bytes, subject `mailto:` or `https:` URL; `ConfigError` names the variable, never the value. Add the three to `.env.example` (empty) and as `sync: false` keys of `earnm-api` in `render.yaml`.
- Prisma + migration: `WebPushSubscription { endpoint String @id, userId String (cascade, @@index), p256dh String, auth String, createdAt DateTime @default(now()) }` and `ReminderWebPushSent` with the same columns and key as `ReminderPushSent` (reminderId+userId+occurrenceAt, claimedAt, lastAttemptAt, attempts, sentAt; cascades). Apply with `npm run db:migrate` (this targets the shared development DB in apps/api/.env — expected).
- `src/push/webSender.ts` (+ tests): `WebPushSender { send(items: { subscription: { endpoint, keys: { p256dh, auth } }, payload: string, ttlSeconds: number, urgency?: "high" | "normal" }[]): Promise<{ delivered: boolean[]; gone: string[] }> }`; `createWebPushSender(vapid)` using `web-push` (`sendNotification` per item with limited concurrency; 404/410 → gone; other errors → not delivered, logged without the endpoint); `createFakeWebSender` for tests (records sends; configurable failures/gone). `deliverWebPushes(prisma, sender, items)` deletes gone endpoints.
- `src/webpush/routes.ts` (+ supertest tests): `GET /web-push/key` (public) → `{ publicKey }` or 404 when off; `PUT /me/web-push` (signed in, zod strict body `{ endpoint, keys: { p256dh, auth }, expirationTime? }`, endpoint https ≤ 1000, keys base64url ≤ 200) upsert — an endpoint owned by someone else moves to the caller — then keep the caller's 10 newest; 404 when off; `DELETE /me/web-push` `{ endpoint }` deletes only the caller's → 204. Mount in `src/app.ts`; build the sender in `src/index.ts` when configured and pass it through `deps` (optional, like `pushSender`).
Run only your own test files while iterating (shared test DB).

Depends on: none
Verify: new tests pass; `npx tsc --noEmit` in apps/api; `ourkit gate run test`.

### 2. API: reminder and activity pushes to browsers

Spec requirements 4–6 in `apps/api`:
- `src/push/webPayload.ts` (+ tests): build `{ title, body, data, url }` JSON ≤ 3 KB (truncate body with an ellipsis, never title below a sane length); `url` from data with the same mapping as `apps/mobile/src/tasks/reminders/notificationLogic.ts` (`tapTarget`/`tapDestination`): reminder `{projectId, taskId}` → `/projects/<p>/tasks/<t>`; activity target task/idea/members/project → matching routes.
- `src/push/webCatchUp.ts` (+ tests): `runWebCatchUp({ prisma, sender, now })` inside a transaction with its own advisory lock id, its own window state in `TickState` row id `"web-tick"`, the same window and occurrence logic as `catchUp.ts`, selecting reminders whose task isn't done and whose recipients (still project members) have web subscriptions; claims in `ReminderWebPushSent` (create once, retry up to 3 with the same back-off, settle when any delivered or all gone). Body text identical to the phone push: extract the body-building code from `catchUp.ts` into a shared helper instead of duplicating; keep `catchUp.ts` behaviour identical (its tests must still pass unchanged). TTL 3600, urgency high.
- `src/push/activity.ts` (+ tests): also send each group's message to the user's web subscriptions (TTL 86400), counting a web delivery like a device delivery; gone endpoints deleted.
- `src/internal/routes.ts` (+ test): run `runWebCatchUp` after `runCatchUp` when a web sender is configured, with its own try/catch like the other steps.

Depends on: 1
Verify: new and existing push/internal tests pass; `ourkit gate run test`.

### 3. Web client: service worker, subscription, Account section

Spec requirements 7–10 in `apps/mobile` (+ `render.yaml` header):
- `public/sw.js`: plain JS, no imports. `push` → parse JSON `{title, body, data, url}`, `showNotification(title, { body, icon: "/icon-512.png", badge: "/apple-touch-icon.png", tag: data.tag ?? url, data: { url } })`; `notificationclick` → close, find a same-origin window client, `focus()` and `navigate(url)`, else `clients.openWindow(url)`. `install` → `skipWaiting`; `activate` → `clients.claim()`.
- `src/tasks/reminders/webPushState.ts` (+ tests): pure helpers: support detection (serviceWorker + PushManager + Notification), iOS detection and standalone (`navigator.standalone` or `display-mode: standalone`), resulting state `unsupported | needs-home-screen | default | granted | denied`; base64url → Uint8Array for `applicationServerKey`.
- `src/tasks/reminders/notifications.web.ts`: real `permissionState`, `requestPermission`; `registerPushToken(authToken)` → if granted and server key available (`GET /web-push/key`), register `/sw.js`, `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })` (reuse an existing subscription), `PUT /me/web-push`; `clearNotificationsOnSignOut` → unsubscribe + `DELETE /me/web-push`; `applySchedule` stays a no-op. Keep the native API of the module identical. `NotificationGlue.web.tsx`: on sign-in with permission granted, call `registerPushToken` once per app start.
- `src/lib/api.ts`: `getWebPushKey()`, `putWebPushSubscription()`, `deleteWebPushSubscription()`.
- `src/account/BrowserNotificationsSection.tsx`, shown on Account only on web, above "Reminders in your calendar": states per spec requirement 9 (Turn on / Turn off / blocked help / iPhone Home Screen hint / server off). Uses `src/ui/alert` for errors.
- `RemindersSection.tsx` + `notificationLogic.ts` `reminderBanner`: on web, "This browser will remind you" when granted and subscribed, otherwise the existing note with the Account link (update the text to mention browser notifications too).
- i18n en + vi.
- `render.yaml` static site: header `Cache-Control: no-cache` for path `/sw.js`. CSP needs no change (same-origin worker); confirm.
Tests for pure helpers; tsc and lint clean.

Depends on: none (uses the API shapes from task 1 as specified)
Verify: `ourkit gate run lint`, `ourkit gate run build`, mobile vitest; browser check in QA.

### 4. Docs

Vietnamese: `docs/deploy.md` new section (generate keys with `npx web-push generate-vapid-keys`, set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:<owner email>` on `earnm-api`, redeploy; never commit; changing keys makes every browser subscribe again; partial values stop the API from starting). New `docs/web-notifications.md`: turn on in Account (Thông báo trên trình duyệt), desktop/Android Chrome, iPhone (iOS 16.4+, Safari → Chia sẻ → Thêm vào MH chính, open from the Home Screen, then turn on), blocked → allow in site settings, limits (needs the cron tick; one browser = one subscription). Link it from `docs/calendar-reminders.md`.

Depends on: none
Verify: read-through.
