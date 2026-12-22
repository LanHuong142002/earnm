# Spec: Reminders in the phone calendar (webcal feed)

## Goal

A person who uses earnm on the web (or doesn't want to rely on the app's notifications) gets their task reminders as alarms from their own phone or computer calendar. They turn on a private calendar link once, add it to Apple Calendar, Google Calendar or any calendar that subscribes to iCalendar URLs, and from then on every reminder they are a recipient of shows up as an event that rings at the reminder's time. The calendar rings on the device itself, so it works even while the earnm API is asleep. The owner asked for this so that "người dùng có thể nhận được reminder" from the web build (2026-12-22).

## Requirements

1. **Feed link.** A signed-in person can turn on a private calendar feed. The API creates a random secret token (at least 256 bits), stores only its sha256 hash with the person's user id, and returns the feed path `/calendar/<token>.ics` once. One person has at most one active feed token.
2. **New link / turn off.** The person can replace the link (the old token stops working at once and a new one is returned once) or turn the feed off (the token is deleted). The API reports whether a feed is on and when it was created, never the token.
3. **Feed endpoint.** `GET /calendar/<token>.ics` needs no Authorization header. A valid token returns `200` with `Content-Type: text/calendar; charset=utf-8` and a valid iCalendar (RFC 5545) document. An unknown, malformed or deleted token returns `404` with no detail. Failed lookups (malformed or unknown token) are limited per IP: after 60 in a minute, further requests from that IP return 429 before any lookup. Served feeds are limited per feed: at most 30 a minute, over it returns 429. A shared IP serving many valid feeds is not limited.
4. **What the feed contains.** One VEVENT per occurrence of each reminder whose recipients include that person, for tasks that are not done, in projects the person is still a member of. Occurrences come from the same occurrence rule the server uses for push (`apps/api/src/reminders/occurrences.ts`), from 7 days ago up to 90 days ahead, capped at 1000 events (the soonest kept).
5. **Event content.** Each event has a stable UID per reminder occurrence, DTSTAMP, DTSTART at the occurrence instant in UTC, a 15-minute DTEND, SUMMARY = the task title, DESCRIPTION = the project name (and a link to the task on the web app when the API knows the web origin from `WEB_ORIGINS`), and one VALARM (`ACTION:DISPLAY`, `TRIGGER:PT0S`). Text is escaped per RFC 5545 and lines are folded at 75 octets. The calendar is named "earnm" and asks for hourly refresh (`REFRESH-INTERVAL` and `X-PUBLISHED-TTL` PT1H).
6. **No leaks.** The feed shows only that person's reminders. Responses carry `Cache-Control: private, no-store`-style headers suitable for a secret URL, and the token never appears in API logs written by the app.
7. **Account screen.** Account has a "Reminders in your calendar" section: turn on; then the link (full URL built from the app's API URL), "Add to Apple Calendar" (opens `webcal://…`), "Add to Google Calendar" (opens Google Calendar's add-by-URL page with the feed), Copy, "Get a new link" (with a confirm dialog saying old subscriptions stop) and "Turn off" (confirm). After leaving the screen, it shows "On since <date>" plus New link / Turn off, because the token is not stored. Works on web and phone; English and Vietnamese text.
8. **Pointer from reminders.** On the web, the reminders note on a task says reminders can arrive in the phone calendar and links to the Account section.
9. **Docs.** `docs/` explains, in Vietnamese, how a user adds the link on iPhone, Android (Google Calendar) and desktop, and the limits: calendars refresh on their own schedule (Apple often hourly to daily, Google up to about a day), so a reminder created or changed shortly before it is due may not ring from the calendar; Google Calendar may not ring for subscribed calendars unless notifications are enabled for that calendar.

## Acceptance Criteria

1. API tests: turning the feed on returns a path with a token of at least 43 base64url characters and stores only a hash; a second "turn on" or "new link" invalidates the old token; turning off makes the old token 404; the status endpoint never returns the token.
2. API tests: the feed for a valid token returns 200 `text/calendar` with VCALENDAR/VEVENT/VALARM; an invalid token returns 404; a person sees only reminders they receive, not done tasks, and not projects they left.
3. Unit tests: occurrences in the feed match `occurrences.ts` for once, daily, weekly and monthly rules across a timezone; text escaping and line folding follow RFC 5545; the event cap and window hold.
4. The produced feed passes an iCalendar parser check (e.g. parsed by a library such as `ical.js` or `node-ical` in a test) without errors.
5. On the web build, Account → turn on → the link, Add to Apple Calendar, Add to Google Calendar, Copy, New link and Turn off work; reloading shows "On since …".
6. On the web, a task's reminders note links to the Account section.
7. Fetching the feed URL from the local API with a reminder set for a time returns an event at that UTC instant with a 0-minute alarm.
8. Subscribing on a real iPhone / Google Calendar and receiving the alarm is checked by a person (Test Handoff).
9. A reader can follow the new docs section to add the calendar.

## Out of Scope

- Web Push notifications (next Feature).
- Two-way sync (editing an event in the calendar does not change earnm).
- Per-project feeds or sharing a feed with others.
- Changing how the phone app schedules its own notifications.

## Open Questions

None. Decided without asking, per the owner's "don't ask" (2026-12-22): token stored hashed, so the full link is shown only when created; 90-day window; 15-minute events.
