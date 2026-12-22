## Tasks

### 1. API: calendar feed token, feed builder, iCalendar serializer and routes

Implement spec requirements 1–6 in `apps/api` (spec: `.ourkit/specs/claude-webcal-reminders.md`, plan: `.ourkit/plans/claude-webcal-reminders.md`).
- Prisma: `CalendarFeed { userId String @id, user User @relation(onDelete: Cascade), tokenHash String @unique, createdAt DateTime @default(now()) }` and a migration under `prisma/migrations/` (timestamped name after the latest one); apply it to the local DB with the project's migrate command.
- `src/calendar/ics.ts`: pure serializer (CRLF line endings, RFC 5545 text escaping of `\\ ; , \n`, folding lines at 75 octets counting UTF-8 bytes without splitting a character, VCALENDAR with PRODID, VERSION:2.0, CALSCALE:GREGORIAN, METHOD:PUBLISH, X-WR-CALNAME:earnm, REFRESH-INTERVAL;VALUE=DURATION:PT1H, X-PUBLISHED-TTL:PT1H; VEVENT with UID, DTSTAMP, DTSTART/DTEND in UTC `YYYYMMDDTHHMMSSZ`, SUMMARY, DESCRIPTION, optional URL, VALARM ACTION:DISPLAY TRIGGER:PT0S DESCRIPTION).
- `src/calendar/feed.ts`: given prisma, userId, now, optional webOrigin: reminders where the user is a recipient, task status not done, user is a member of the task's project; expand with `src/reminders/occurrences.ts` from now-7d to now+90d; keep the 1000 soonest; event per occurrence (UID `<reminderId>-<epochMs>@earnm`, 15-minute duration, SUMMARY task title, DESCRIPTION project name, URL `<webOrigin>/projects/<projectId>/tasks/<taskId>` when webOrigin is set).
- `src/calendar/routes.ts`: `/me/calendar-feed` (requires the normal auth used by `/me`): GET `{ on: boolean, createdAt: string | null }`; POST replaces any existing token, returns `{ path: "/calendar/<token>.ics", createdAt }`; DELETE removes it (204). Public `GET /calendar/:file`: file must match `^[A-Za-z0-9_-]{43,}\.ics$`, look up by sha256 hash, else 404 with empty body; per-IP fixed-window limit 60/minute using `normalizeIp` from `src/auth/rate-limit.ts` (429 over it); headers `Content-Type: text/calendar; charset=utf-8`, `Cache-Control: private, no-store, max-age=0`. Reuse `newToken`/`hashToken` from `src/auth/sessions.ts`.
- `src/app.ts`: mount; pass the first `webOrigins` entry (if any) to the feed for links.
- Tests: unit tests for ics.ts (escaping, folding incl. multibyte, structure) and feed.ts (once/daily/weekly/monthly across a timezone match `occurrences.ts`; window; cap; done task excluded; non-recipient excluded; left project excluded); supertest route tests (on/renew/off, status never returns token, 404s, 200 text/calendar, only own reminders, 429). Parse the produced feed with `ical.js` added as a devDependency (criterion 4).
- Do not run the whole API suite more than needed; it shares one local DB. Run only your test files while iterating.

Depends on: none
Verify: `ourkit gate run test` (API part) and `npx tsc --noEmit` in apps/api; the new test files pass.

### 2. Mobile/web: Account calendar section and reminders pointer

Implement spec requirements 7–8 in `apps/mobile`.
- `src/lib/api.ts`: `getCalendarFeed()`, `enableCalendarFeed()` (POST), `disableCalendarFeed()` (DELETE), following the existing client patterns and types (validate responses with small guards).
- `src/account/calendarLinks.ts` (+ test): from the API base URL and path build the https feed URL, the `webcal://` URL (replace the scheme), and the Google Calendar add URL `https://calendar.google.com/calendar/r?cid=` + encodeURIComponent(webcal URL).
- `src/account/CalendarFeedSection.tsx`: on Account (`src/app/(app)/account.tsx`). States: off (explain + "Turn on"); just turned on (show URL text, "Add to Apple Calendar" → `Linking.openURL(webcal)`, "Add to Google Calendar" → open Google URL, "Copy" using `src/members/inviteCopy.ts` helpers with its fallback message); on but link not known (show "On since <date>", "Get a new link", "Turn off"); "Get a new link" and "Turn off" confirm through `src/ui/alert` (destructive style) explaining old subscriptions stop. Errors use existing error patterns. Match existing Account styling (theme tokens, `Screen`, buttons) and the 600px web width.
- `src/tasks/reminders/RemindersSection.tsx`: the web note adds a pressable link "Get them in your phone calendar" to `/account`.
- i18n keys in both English and Vietnamese locale files.
- Tests for pure helpers; keep `npx tsc --noEmit` and lint clean.

Depends on: 1
Verify: `ourkit gate run lint`, `ourkit gate run build`, mobile vitest for new tests; manual check in QA.

### 3. Docs

Write `docs/calendar-reminders.md` in Vietnamese (requirement 9): what the link is; turn it on in Account; iPhone (tap Add to Apple Calendar, or Settings → Calendar → Accounts → Add subscribed calendar); Android via Google Calendar (Add to Google Calendar on a computer or the web, then enable the calendar's sync/notifications in the Google Calendar app); desktop; limits (refresh timing, Google notifications for subscribed calendars, keep the link private, Get a new link if it leaks, Render request logs may contain paths). Link it from `docs/deploy.md` section 12.

Depends on: none
Verify: read-through.
