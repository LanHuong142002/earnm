# Change Report: Reminders in the phone calendar (webcal)

## Summary

Each person can turn on a private calendar link in Account; Apple Calendar, Google Calendar or any iCalendar client then shows their task reminders as events that ring at the reminder time.
Why: the web build can't ring by itself, and the owner wants people to receive reminders however they use earnm; the phone calendar rings even while the API sleeps.
Verified by the test, lint and build gates (mobile 1665 tests, full API suite incl. 24 new calendar tests), a general and a sensitive review, and QA on the web build against the local API (8 of 9 criteria pass, 1 by hand).
Watch for: the link is a bearer secret in a URL (stored hashed, renewable, rate limited); calendars refresh on their own schedule (Apple ~hourly, Google up to a day), so last-minute reminders may not reach the calendar in time.
Left: a real iPhone / Google Calendar subscription and alarm check by a person; Web Push is the next Feature.

## Details

**Decisions (no questions asked, per the owner).** The server expands occurrences with the existing `occurrences.ts` (7 days back, 90 ahead, max 1000) rather than writing RRULEs, so calendar times match push times exactly, DST and month-end included. One feed per person; only the sha256 of a 256-bit token is stored, so the full link is shown once, with Get a new link / Turn off afterwards. Events last 15 minutes with a 0-minute alarm; DESCRIPTION carries the project name and the task link.

**Public API / schema.** New `GET|POST|DELETE /me/calendar-feed` (signed in) and public `GET /calendar/<token>.ics` (404 for anything unknown; 429 after 60 failed lookups a minute per IP or 30 served feeds a minute per link; `Cache-Control: private, no-store`). Migration `20261222140000_calendar_feed` adds the `CalendarFeed` table only.

**Review.** No blocking findings. Non-blocking, acted on: the per-IP limit would hit calendar services that fetch many feeds from few IPs (now failures per IP, served feeds per link); task link added to DESCRIPTION; docs warn that the link can appear in logs. Not acted on: an unset EXPO_PUBLIC_API_URL would give a relative link (every build sets it); feed cost per request (bounded by the per-link limit).

| # | Acceptance Criterion | How it was checked | Result |
|---|---|---|---|
| 1 | API tests: turning the feed on returns a path with a token of at least 43 base64url characters and stores only a hash; a second "turn on" or "new link" invalidates the old token; turning off makes the old token 404; the status endpoint never returns the token. | Against the local API: turn on returned a 43-char token; a second turn on / Get a new link gave a new one with the old link 404 and new 200; status returns {on, createdAt} only (401 without auth); turn off 204 then link 404 and on:false. CalendarFeed has only userId, tokenHash, createdAt. routes.test.ts covers hash-only storage (gate). | ✅ pass |
| 2 | API tests: the feed for a valid token returns 200 `text/calendar` with VCALENDAR/VEVENT/VALARM; an invalid token returns 404; a person sees only reminders they receive, not done tasks, and not projects they left. | Temp project with qa-f2 as member: feed 200 text/calendar; charset=utf-8, no-store, VCALENDAR/VEVENT/VALARM; only the open task's reminder to qa-f2 appeared (done task and owner-only reminder excluded); after leaving the project no events; unknown/malformed tokens 404. | ✅ pass |
| 3 | Unit tests: occurrences in the feed match `occurrences.ts` for once, daily, weekly and monthly rules across a timezone; text escaping and line folding follow RFC 5545; the event cap and window hold. | Script calling buildFeed/escapeText/foldLine with a fake source: once/daily/weekly/monthly match occurrencesBetween in America/New_York incl. DST and month-end clamp; cap keeps soonest 1000; window 7 days back to 90 ahead; escaping and 75-octet folding correct. Unit tests in apps/api/src/calendar pass in the gate. | ✅ pass |
| 4 | The produced feed passes an iCalendar parser check (e.g. parsed by a library such as `ical.js` or `node-ical` in a test) without errors. | Feeds fetched from the running API parsed by ical.js without errors: 18 events, 18 unique UIDs, 18 alarms at 0 offset, CRLF only. | ✅ pass |
| 5 | On the web build, Account → turn on → the link, Add to Apple Calendar, Add to Google Calendar, Copy, New link and Turn off work; reloading shows "On since …". | Web build at :8090 in en and vi, desktop and 375px: Turn on shows link, Apple (webcal://...), Google (calendar.google.com/calendar/r?cid=webcal%3A...), Copy ('Copied', window.open/clipboard stubbed), New link and Turn off confirm and work; reload shows 'On since 12/22/2026'. | ✅ pass |
| 6 | On the web, a task's reminders note links to the Account section. | On task 'Mua hạt cà phê' the web note's 'Get them in your phone calendar' link opens /account with the section (page opens at top; at 375px the section needs a scroll). | ✅ pass |
| 7 | Fetching the feed URL from the local API with a reminder set for a time returns an event at that UTC instant with a 0-minute alarm. | One-off reminder 30 Dec 14:37 Asia/Saigon → feed DTSTART:20261230T073700Z, DTEND +15 min, TRIGGER:PT0S, project name and task link; daily 8:15 at 01:15Z. | ✅ pass |
| 8 | Subscribing on a real iPhone / Google Calendar and receiving the alarm is checked by a person (Test Handoff). | No real phone/Google account here. Person check on the deployed site: iPhone Safari → Account → Turn on → Add to Apple Calendar, make a reminder a few hours ahead, keep earnm closed; expect an alert at the time. Google: Add to Google Calendar, enable sync/notifications on Android; Google may ignore alarms in subscribed calendars. | 🙋 by hand |
| 9 | A reader can follow the new docs section to add the calendar. | docs/calendar-reminders.md labels and steps match the UI; QA notes on the iPhone manual path (needs 'Khác', newer iOS under Ứng dụng) and Google notifications were fixed in the doc. | ✅ pass |


**Not verified.** Subscribing on a real iPhone or Google Calendar and receiving the alarm; whether Google Calendar rings for subscribed calendars. The migration was applied to the shared development database (as docs/test-on-phone.md describes); production applies it on start (`npm run db:deploy`).
