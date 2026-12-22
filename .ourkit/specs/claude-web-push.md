# Spec: Web Push notifications

## Goal

A person using earnm in a browser (desktop, Android, or iPhone with earnm added to the Home Screen) can turn on notifications for that browser and then receives the same pushes the phone app gets: task reminders at their time and activity notifications, even when no earnm tab is open. Tapping one opens the right page. This completes the owner's goal that people "có thể nhận được reminder" on the web (2026-12-22), alongside the calendar feed (#63), and works for reminders created minutes before they're due.

## Requirements

1. **Server keys.** The API reads `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` or `https:` URL). All three set → Web Push is on; none set → off and nothing else changes; some but not all, or an invalid value → the API refuses to start with a `ConfigError` naming the variable (never its value).
2. **Key endpoint.** `GET /web-push/key` (no auth) returns `{ publicKey }` when Web Push is on and `404` when off.
3. **Subscriptions.** Signed in, `PUT /me/web-push` with a browser `PushSubscription` JSON (`endpoint`: https URL ≤ 1000 chars; `keys.p256dh`, `keys.auth`: base64url strings of bounded length) stores it for the person (an endpoint already stored for someone else moves to this person); at most 10 per person, oldest dropped. `DELETE /me/web-push` with `{ endpoint }` removes the person's own subscription. Invalid bodies → 400. When Web Push is off, PUT returns 404.
4. **Reminder pushes.** On each `/internal/tick`, every reminder occurrence that falls due is pushed to every web subscription of each recipient (task not done, recipient still a project member), whether or not their phone has synced, because browsers can't schedule notifications themselves. The phone (Expo) rule and behaviour stay exactly as they are. Each occurrence is sent at most once per person on the web channel (its own claim, up to 3 attempts with the same back-off as phones). Content matches the phone push (title = task title, body = due/project line plus "remind with" comments, in the person's language).
5. **Activity pushes.** Activity notifications also go to the person's web subscriptions, with the same mutes, grouping and content as phone pushes.
6. **Payload and delivery.** A web push payload is JSON `{ title, body, data, url }`, at most 3 KB after truncating the body; `url` is the in-app path the phone app would open (task, idea, members, project). Pushes use a TTL (reminders 1 hour, activity 1 day). A subscription the push service reports as gone (HTTP 404 or 410) is deleted; other failures are retried as in requirement 4.
7. **Service worker.** The web build serves `/sw.js` (same origin, no inline script, allowed by the CSP, served with `Cache-Control: no-cache`). It shows a notification for each push (title, body, app icon, a tag so the same reminder occurrence isn't shown twice) and, on click, focuses an open earnm window and navigates it to `url`, or opens a new one.
8. **Client.** On the web, the notification module reports the real state: `unsupported` (no service worker / Push API, or iPhone Safari not opened from the Home Screen), `default`, `granted` or `denied`. Turning on (from a user tap) asks permission, registers the service worker, subscribes with the server key and sends the subscription with `PUT /me/web-push`; while signed in and granted, the subscription is refreshed on app start. Signing out unsubscribes and calls `DELETE`. The phone app is unchanged.
9. **Account section.** Account on the web has "Notifications on this browser" with: status; "Turn on" (asks permission); "Turn off" (unsubscribes this browser); when blocked, how to allow it in browser settings; when unsupported on iPhone, "Share → Add to Home Screen, then open earnm from the Home Screen"; when the server has Web Push off, a short "not available yet" line. English and Vietnamese.
10. **Reminders note.** On a task, the web reminders note says "This browser will remind you" when notifications are on, and otherwise links to the Account section (calendar or browser notifications).
11. **Docs.** `docs/deploy.md` explains generating VAPID keys (`npx web-push generate-vapid-keys`) and setting the three variables on `earnm-api`; the user guide in `docs/` explains turning on browser notifications, including iPhone (iOS 16.4+, Home Screen) — in Vietnamese.

## Acceptance Criteria

1. Config tests: all three VAPID variables → on; none → off; partial or invalid → `ConfigError` naming the variable.
2. API tests: `/web-push/key` 200 with the key when on, 404 when off; PUT stores, moves and caps at 10; DELETE removes only the caller's; invalid bodies 400; 401 without auth.
3. API tests with a fake web sender: a due reminder occurrence is sent to a recipient's web subscriptions even when their phone synced; exactly once across repeated ticks; retried after a failure up to 3 attempts; 404/410 deletes the subscription; done tasks and former members get nothing; phone pushes in the same tick are unchanged (existing catch-up tests still pass).
4. API tests: activity events reach web subscriptions with the same mutes; payload ≤ 3 KB with the right `url`.
5. On the web build with VAPID keys set locally: Account → Turn on → permission granted → a subscription row exists for the person; Turn off removes it; reload shows the right status.
6. With a subscription in place, a reminder due in the next minute and a tick call produce a visible browser notification; clicking it opens the task. (In the browser pane if it supports push; otherwise by a person.)
7. `/sw.js` is served by the local static server with the render.yaml headers, registers without a CSP error, and has `Cache-Control: no-cache`.
8. At iPhone size in Safari-like emulation, the Account section shows the Home Screen hint when not standalone; a real iPhone check is by hand.
9. Unit tests cover the client state logic (supported/unsupported/iOS standalone) and payload/url building.
10. A reader can follow the docs to set the VAPID keys and to turn on notifications.

## Out of Scope

- Marking activity events read when a web notification is clicked (the phone app does this; the web opens the page only).
- Notification actions/buttons, quiet hours, per-device settings.
- Changing the phone app's push behaviour.
- Email or SMS reminders.

## Open Questions

None. Decided without asking (owner, 2026-12-22): web subscriptions always get reminder pushes (separate claim from phones); Web Push stays off until the owner sets the VAPID variables on Render.
