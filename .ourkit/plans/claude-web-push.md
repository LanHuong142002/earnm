# Plan: Web Push notifications

## Approach

Add Web Push as a second delivery channel beside Expo, without changing the phone path. The API stores browser subscriptions in a new `WebPushSubscription` table and sends with the standard `web-push` library behind a `WebPushSender` interface (real + fake, like `PushSender`). Reminder pushes for browsers run as a separate step of `/internal/tick` (`runWebCatchUp`) with its own advisory lock, its own tick-window row and its own claim table `ReminderWebPushSent`, reusing the occurrence and message-building code from `catchUp.ts`; this keeps the phone "only if not synced" rule untouched while browsers always get pushes. Activity pushes add the person's web subscriptions next to their device tokens in `flushActivity`. The web client gets a plain `public/sw.js` service worker, a real `notifications.web.ts`, and an Account section; the static site serves `/sw.js` with `no-cache`.

## Prior Art

- `apps/api/src/push/sender.ts` (`PushSender`, `createExpoSender`, `createFakeSender`) and `deliver.ts` (invalid-token cleanup): mirror for web.
- `apps/api/src/push/catchUp.ts`: window/lock/claim/retry pattern and the body text; extract shared pieces (message body builder) rather than copy.
- `apps/api/src/push/activity.ts`: per-user device list and settlement — extend.
- `apps/api/src/config.ts`: optional all-or-none secret pattern (`CLOUDINARY_*`) and URL validation (`INVITE_INSTALL_URL`).
- `apps/api/src/me/routes.ts` push-token endpoints: validation, move-between-users and cap-at-10 logic.
- `apps/mobile/src/tasks/reminders/notificationLogic.ts` (`tapTarget`/`tapDestination`): the same routes for `url`; port the mapping to the server so the service worker needs no app code.
- `web-push` (npm, MIT, the de-facto Node implementation of RFC 8030/8291/8292): reuse instead of writing VAPID/encryption.

## Changes

- `apps/api/src/config.ts` (+test): `webPush: { publicKey, privateKey, subject } | null`.
- `apps/api/prisma/schema.prisma` + migration: `WebPushSubscription { endpoint String @id, userId, p256dh, auth, createdAt }` (cascade, index userId); `ReminderWebPushSent` (same shape as `ReminderPushSent`); a second `TickState` row id (`"web-tick"`) — no schema change needed for that.
- `apps/api/src/push/webSender.ts` (+test): `WebPushSender` with `send([{ subscription, payload, ttl }]) → { delivered[], gone[] }`, real (web-push) and fake.
- `apps/api/src/push/webPayload.ts` (+test): payload building, 3 KB cap, `url` mapping.
- `apps/api/src/push/webCatchUp.ts` (+test): reminder pushes to web subscriptions.
- `apps/api/src/push/activity.ts` (+test): also send to web subscriptions.
- `apps/api/src/webpush/routes.ts` (+test): `GET /web-push/key`, `PUT|DELETE /me/web-push`.
- `apps/api/src/internal/routes.ts`, `app.ts`, `index.ts`: wire the sender and the new step.
- `apps/mobile/public/sw.js`; `apps/mobile/src/tasks/reminders/notifications.web.ts` (+ pure helper test `webPushState.ts`); `apps/mobile/src/lib/api.ts`; `apps/mobile/src/account/BrowserNotificationsSection.tsx` on Account (web only); `RemindersSection.tsx` note; `notificationLogic.ts` banner; i18n en/vi.
- `render.yaml`: `/sw.js` `Cache-Control: no-cache`; VAPID env keys (`sync: false`) on `earnm-api`.
- Docs: `docs/deploy.md` (VAPID), `docs/web-notifications.md` (user guide, Vietnamese), link from `calendar-reminders.md`.

## Risks

- Sensitive Areas: auth (subscriptions tied to the signed-in person; a stolen subscription only lets someone receive that person's pushes — endpoints are capability URLs, so they're never returned by the API), public API (new routes), schema (two new tables, additive).
- Double sends: phones and browsers are separate channels by design; a person with both gets both, like a phone and a tablet today.
- Free Render API sleeps: the existing cron tick each minute keeps it awake; if the cron stops, neither phones (catch-up) nor browsers get server pushes — the calendar feed still rings.
- iPhone: Web Push needs iOS 16.4+ and the Home Screen app; the UI and docs say so.
- Payload size: capped at 3 KB (push services allow ~4 KB).
- Secrets: VAPID private key only in Render env and local `.env`, never committed or logged.

## Test Strategy

- Requirements 1–6: vitest + supertest API tests with the fake web sender on the local test DB (`ourkit gate run test`), including the existing catch-up tests unchanged.
- Requirement 7–10: unit tests for client helpers; QA on the web build with locally generated VAPID keys in `apps/api/.env` (not committed): subscribe, tick, notification, click. If the browser pane can't receive push, the real notification check goes to the Test Handoff.
- Requirement 8 on a real iPhone and requirement 11: by hand / read-through.
