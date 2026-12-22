# Plan: Reminders in the phone calendar (webcal feed)

## Approach

Add a per-user secret calendar feed to the API, built the same way sessions are: a random 32-byte base64url token, only its sha256 hash stored (`CalendarFeed` table, one row per user). A small `/me/calendar-feed` router turns it on / renews / turns it off and reports status. A public `GET /calendar/:token.ics` route resolves the hash, loads the person's reminders (recipient, task not done, still a project member), expands occurrences with the existing `occurrences.ts` over a window of 7 days back to 90 days ahead, and renders iCalendar text with a small pure serializer (escaping, CRLF, 75-octet folding). The client gets an Account section that calls those endpoints and offers webcal://, Google Calendar and Copy actions. Expanding occurrences on the server, instead of translating rules into RRULE, keeps calendar times identical to push times (monthly "last day when shorter" and DST included) at the cost of needing a refresh within 90 days, which every calendar does.

## Prior Art

- Token pattern: `apps/api/src/auth/sessions.ts` (`newToken`, `hashToken`) — reuse.
- Occurrences: `apps/api/src/reminders/occurrences.ts` — reuse its exported functions for the window expansion.
- Recipient filter: `apps/api/src/push/catchUp.ts` (task not done; recipients) — mirror, adding the membership check.
- IP keying: `apps/api/src/auth/rate-limit.ts` `normalizeIp` — reuse for a tiny fixed-window per-IP limiter.
- Copy with fallback: `apps/mobile/src/members/inviteCopy.ts` — reuse for the feed link.
- Confirm dialogs: `apps/mobile/src/ui/alert` — reuse.
- iCalendar: no library is in the project. Writing a ~100-line serializer is simpler than adding a generator dependency; a parser (`ical.js`, dev dependency only) checks the output in tests.

## Changes

- `apps/api/prisma/schema.prisma` + migration: `CalendarFeed { userId String @id, tokenHash String @unique, createdAt DateTime @default(now()) }` with a cascade relation to User.
- `apps/api/src/calendar/ics.ts` (+ test): pure serializer for a calendar of events (escape, fold, CRLF, VALARM, REFRESH-INTERVAL, X-PUBLISHED-TTL, X-WR-CALNAME).
- `apps/api/src/calendar/feed.ts` (+ test): load reminders for a user and build events (window, cap 1000 soonest, UID `<reminderId>-<epochMs>@earnm`, link to the task when a web origin is configured).
- `apps/api/src/calendar/routes.ts` (+ test): `/me/calendar-feed` GET (status) / POST (turn on or renew, returns `{ path, createdAt }`) / DELETE; public `GET /calendar/:file` where file is `<token>.ics`, 404 otherwise, per-IP 60/min limit, `Cache-Control: private, no-store`, `Content-Type: text/calendar; charset=utf-8`.
- `apps/api/src/app.ts`: mount both routers; pass the first `webOrigins` entry for task links.
- `apps/mobile/src/lib/api.ts`: client functions for the three `/me/calendar-feed` calls.
- `apps/mobile/src/account/CalendarFeedSection.tsx` (+ pure helpers test for the URLs: `webcal://` from the https URL, Google `https://calendar.google.com/calendar/r?cid=<encoded webcal url>`): shown on `app/(app)/account.tsx`.
- `apps/mobile/src/tasks/reminders/RemindersSection.tsx`: web note gains a link to Account.
- i18n en/vi keys under `account.calendar.*` and the reminders note.
- `docs/calendar-reminders.md` (Vietnamese): how to subscribe on iPhone, Android/Google, desktop; limits.

## Risks

- Sensitive Areas: auth (a bearer-like secret in a URL), public API (new unauthenticated route), schema (new table). The token is 256-bit and stored hashed; the route returns a bare 404 for anything else; the app writes no request logs, but Render's own request logs may record paths — noted in the docs; "Get a new link" is the remedy if a link leaks.
- Calendar refresh is outside our control; documented, and Web Push (next Feature) covers last-minute reminders.
- Large accounts: cap of 1000 events and one query with includes keeps the response bounded.
- Timezones/DST: avoided by emitting UTC instants from the existing occurrence code.

## Test Strategy

- Requirements 1–6: API tests with supertest on the local DB (`ourkit gate run test`), plus unit tests for the serializer and feed builder; output parsed by `ical.js` in a test (criterion 4).
- Requirement 7–8: web build QA in the browser pane (Account section, links, dialogs, reload); feed fetched with curl from the local API (criterion 7).
- Real-device subscription and alarm (criterion 8) cannot be done here: Test Handoff.
- Requirement 9: read-through.
