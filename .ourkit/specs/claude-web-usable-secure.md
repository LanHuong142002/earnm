# Spec: earnm works well and safely on the web

## Goal

A member can use every current earnm feature from a browser, on a desktop or in Safari on an iPhone (also added to the Home Screen), without anything blocking them. The web app is published as a free Render Static Site that calls the production API. The web build must not make the API or anyone's account less safe: the API accepts browser calls only from the earnm web origin, both the API and the site send security headers, and a session signed in from the web lasts at most 30 days.

Today the web build is unusable. The walk-through in `web-audit/README.md` found seven blockers (A1–A7), five web bugs (C1–C5) and several layout problems (D). This change fixes them and deploys the site. The phone apps keep working as they do now, but they are not re-verified (the owner decided on 2026-12-22 to verify on the web only).

## Requirements

### Reaching the API

1. The API answers browser requests, including preflight, from the origins listed in a `WEB_ORIGINS` setting (comma-separated, exact match), and from no others. Requests without an `Origin` header (the phone apps, cron) work as before. No cookies or credentials are allowed cross-origin.
2. Every API response carries security headers (for example `X-Content-Type-Options: nosniff`, `Referrer-Policy`, frame-ancestors denied, HSTS) and no `X-Powered-By`. Existing JSON behaviour and status codes are unchanged.

### Signing in and staying signed in

3. A user can sign up, sign in and sign out on the web. After a reload they're still signed in, and after sign-out the token is gone from the browser.
4. A session created from the web expires 30 days after it was created, whatever its use. A phone session keeps today's 90-day sliding lifetime. An expired web session gets the same 401 as any other expired session, and the web app returns to sign-in.

### Blockers in the app

5. The app opens on the web without a white screen. Nothing that depends on device notifications runs in the browser.
6. Due dates on tasks, and the date, time and end date of reminders, can be picked on the web with the browser's date and time inputs. A cleared or invalid value is handled like on the phone.
7. Every confirmation and choice menu works on the web (today about 32 `Alert.alert`/`ActionSheetIOS` calls). This covers task status (list and detail), the checklist menu (rename, delete), adding a photo, deleting a comment, revoking an invite, leaving a project, and deleting an ingredient, product, cost, label or draft. A confirmation shows its title, message and buttons, with Cancel and destructive actions labelled as on the phone. Nothing happens unless the user confirms. The phone keeps its native dialogs.
8. After creating an invite on the web, the code (and link, if one exists) is shown on screen with a Copy button. The phone keeps its share sheet.
9. Nothing on the web calls a device-only API that crashes (for example `Linking.openSettings`). Where the phone shows "Open Settings", the web shows a message written for a browser.

### Reminders on the web

10. Reminders can be created, edited and deleted on the web, and are synced to the server as today, so a member's phone still gets them by push. The reminder screen on the web says plainly that this browser won't alert, and that reminders arrive on the phone app. The phone's banner text is not shown on the web.

### Navigation

11. After a reload or opening a URL directly, "Back" and save-and-return lead to the sensible parent screen, never to an error ("GO_BACK was not handled"). The Home tab link never carries another screen's query parameters.
12. Opening a link to a task's detail while signed out leads to that task after sign-in, not to the task list.
13. The HTML is valid: no `<button>` inside another `<button>` (task row and its status control).
14. Any URL of the app loads on refresh or when opened directly on the deployed site (single-page routing, no 404).

### Layout and iPhone

15. On a wide screen, forms and content are at most about 600px wide and centered. Titles on screens without a Back button have the same side margin as other screens.
16. Switches and status pills match the app's theme and line up with their labels.
17. In Safari on an iPhone (and as a Home Screen app), content clears the notch and the home indicator, the page doesn't zoom in when a text field is focused, and the app has a name, icon and theme colour when added to the Home Screen.

### Deploy

18. `render.yaml` describes a free static site for the web build. It builds from `main`, points the app at the production API, rewrites every path to the app, and sends security headers, including a Content-Security-Policy that allows only what the app needs. Nothing secret is stored in the repository.
19. `docs/deploy.md` says how to create the site from the Blueprint and set `WEB_ORIGINS` on the API.

## Acceptance Criteria

1. With `WEB_ORIGINS` set to the web origin: a request from that origin gets the CORS headers and succeeds; a request from another origin gets no `Access-Control-Allow-Origin`; a request without `Origin` behaves as before. An API test covers all three, and a preflight.
2. An API test checks that a response has the security headers and no `X-Powered-By`. The existing API test suite still passes.
3. On the web build: sign up, reload (still signed in), sign out (the token is gone from `localStorage`), sign in again.
4. API tests: a web session is rejected after 30 days even if used every day; a phone session still slides as today. The migration adds what's needed without touching existing sessions.
5. On the web, the app loads after sign-in, and the console has no errors from notifications.
6. On the web, set a task's due date, then a reminder's date, time and end date; they're saved and show after a reload.
7. On the web, each of the dialogs listed in requirement 7 opens and does what it says, and Cancel does nothing. Unit tests cover the cross-platform dialog helper.
8. On the web, create an invite; the code shows with a Copy button, and copying puts it on the clipboard.
9. On the web, the reminder and photo screens show browser wording, and no click crashes the app.
10. On the web, create a reminder. The API has it, and the screen shows the "this browser won't alert" note.
11. On the web, open a form by URL, save, and you're returned to its parent screen. Reload a detail screen; Back is there and works. The Home tab link has no stray query parameters.
12. Signed out, open a task's detail URL, sign in, and you land on that task.
13. The browser console shows no nested-button or hydration warning on the task list.
14. In the production build served locally with the same rewrite rule, reload a deep URL; the app loads.
15–16. Screenshots at desktop width (about 1280px) show centered forms, aligned titles, themed switches and aligned pills.
17. At iPhone size (375×812), the built page has `viewport-fit=cover`, the apple web-app meta tags and a manifest; text inputs use at least 16px; the layout uses safe-area insets. This is checked in the browser pane's mobile emulation, not on a real iPhone.
18. `render.yaml` validates as a Blueprint. The built site served locally with its headers runs the app with no CSP violation in the console.
19. A reader can follow `docs/deploy.md` to create the site and set `WEB_ORIGINS`.

## Out of Scope

- Putting reminders into the phone's calendar (a webcal feed), Web Push notifications, and offline storage in IndexedDB or sync shared across tabs. These are later Features.
- Moving the web token to an httpOnly cookie. It isn't possible on `*.onrender.com`, which is a public suffix, and it would need a custom domain.
- Redesigning full-page sheets. They keep working as pages for now.
- Email enumeration on sign-up (409 `email_in_use`), and moving the in-memory rate limiter to shared storage.
- Re-testing on iOS or Android devices.
- Creating the Render site and setting its variables in the dashboard. Only the owner does that.

## Open Questions

None. The owner settled the 30-day web session cap, keeping reminders on the web with a note, and including the layout fixes on 2026-12-22.
