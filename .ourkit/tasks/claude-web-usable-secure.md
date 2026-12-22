## Tasks

Spec: `.ourkit/specs/claude-web-usable-secure.md`. Plan: `.ourkit/plans/claude-web-usable-secure.md`. Native behaviour must not change: put web-only code in `*.web.ts(x)` files or behind `Platform.OS === "web"`. The API test suite uses a shared local Postgres, so only one task runs it at a time.

### 1. API: CORS allowlist and security headers

In `apps/api`:
- Add the `cors` and `helmet` dependencies.
- In `src/config.ts`, parse `WEB_ORIGINS`: comma-separated, trimmed, empty means none.
- In `src/app.ts`:
  - `app.disable("x-powered-by")`.
  - `helmet()` with `contentSecurityPolicy: false` and `crossOriginResourcePolicy: { policy: "cross-origin" }`.
  - `cors({ origin: <allow only exact matches from WEB_ORIGINS, else false>, credentials: false })`, placed before the routers, so preflight works on every route.
- Requests without `Origin` are unaffected.
- Add `WEB_ORIGINS` to `.env.example` if there is one.

Tests (supertest, following the existing app tests):
- An allowed origin gets `Access-Control-Allow-Origin`.
- A foreign origin doesn't.
- No `Origin` header works as before.
- An `OPTIONS` preflight from the allowed origin returns 204 with the allowed headers, including `Authorization`.
- A response has `X-Content-Type-Options: nosniff` and no `X-Powered-By`.

Depends on: none
Verify: `ourkit gate run test` passes, including the new tests; `ourkit gate run build` passes

### 2. API: 30-day absolute expiry for web sessions

In `apps/api`:
- Add a nullable `expiresAt DateTime?` to `model Session` in `prisma/schema.prisma`, with a new additive migration that follows the naming of the existing migrations.
- In `src/auth/sessions.ts`:
  - `createSession` gets an optional absolute expiry.
  - `resolveSession` treats a session past `expiresAt` as expired, alongside the 90-day sliding rule, and deletes or ignores it as it does today.
  - `cleanupExpiredSessions` also deletes rows past `expiresAt`.
- In `src/auth/routes.ts`, sign-up and sign-in accept an optional `client: "web" | "app"`. `"web"` sets `expiresAt = now + 30 days`. Leaving it out keeps today's behaviour.
- Export the 30-day constant.

Tests with the injected clock:
- A web session used daily is rejected with 401 after 30 days.
- An app session used daily stays valid after 30 days.
- Sign-in without `client` creates a session with a null `expiresAt`.
- An invalid `client` value gets a 400, like other validation errors.

Depends on: none
Verify: `ourkit gate run test` passes (run it alone, not in parallel with task 1's run); the migration applies with `npx prisma migrate deploy --config prisma7.config.ts` on the local DB

### 3. App: web token store and web sign-in client

In `apps/mobile`:
- Add `src/auth/token-store.web.ts` with exactly the same exports as `src/auth/token-store.ts`, backed by `window.localStorage`. `clearKeychainOnFreshInstall` is a no-op, and the clear functions remove the key.
- Where the app calls `/auth/sign-in` and `/auth/sign-up`, add `client: "web"` to the body when `Platform.OS === "web"`, and `"app"` otherwise.
- Unit tests for the web store (round trip, clear), and for the request body on each platform where existing tests cover these calls.

Depends on: none
Verify: `ourkit gate run test` passes

### 4. App: notifications, reminders and photos on the web

In `apps/mobile`:
- Add `src/tasks/reminders/notifications.web.ts`, with the same exports as `notifications.ts`, all safe no-ops: permission reported as "unsupported" or "denied" in whatever shape callers expect, and scheduling does nothing.
- Add `NotificationGlue.web.tsx`, which returns null.
- In `RemindersSection.tsx`, on web, replace the "notifications are off… Open Settings" banner with a note. English: "This browser won't remind you. Reminders arrive in the earnm app on your phone." Add a Vietnamese version, with new i18n keys in `en.json` and `vi.json`.
- Reminders stay creatable and editable on the web.
- In `usePhotoPicker.ts` and `PhotosSection.tsx`, never call `Linking.openSettings` on web, and show browser wording for denied access (new i18n keys).

Depends on: none
Verify: `ourkit gate run test` passes; on web the app opens after sign-in without a white screen (checked in QA)

### 5. App: dialogs and menus that work on the web

In `apps/mobile`:
- Add `src/ui/alert.ts`, which re-exports React Native's `Alert` unchanged.
- Add `src/ui/alert.web.ts`, whose `Alert.alert(title, message?, buttons?, options?)` pushes to a small module-level dialog queue.
- Add `src/ui/DialogHost.tsx`, which renders the current dialog in a themed RN `Modal`:
  - Title, message, and one button per entry (`cancel` and `destructive` styled from theme).
  - Pressing a button closes the dialog and calls its `onPress`.
  - The backdrop or Escape counts as cancel.
  - No buttons means a single OK.
- Mount `DialogHost` once in `src/app/_layout.tsx`. It renders nothing on native.
- Change the `Alert` import to `src/ui/alert` in every file found by `grep -rn "Alert.alert" apps/mobile/src`, about 19 files. Keep the `ActionSheetIOS` branches iOS-only, since their non-iOS branches already fall back to `Alert.alert` with buttons.
- Unit tests for the queue: show, press, cancel, a second dialog waits for the first.

Depends on: none
Verify: `ourkit gate run test` passes; `grep -rn "from \"react-native\"" apps/mobile/src | grep -w Alert` finds no remaining Alert import from react-native outside `src/ui/alert.ts`

### 6. App: date and time inputs on the web

In `apps/mobile`:
- Add `src/tasks/DueField.web.tsx` and `src/tasks/reminders/PickerField.web.tsx`. Each exports the same component, with the same props as the native file, rendering a browser `<input type="date">` and/or `<input type="time">` styled to match the field. Values convert to and from the same `Date`/string values the native versions produce, in local time. Clearing works where the native field allows clearing.
- Put the conversions in a small tested helper, for example `src/tasks/webDateInput.ts`.

Depends on: none
Verify: `ourkit gate run test` passes, including tests for the conversion helper

### 7. App: show and copy the invite code on the web

In `apps/mobile/src/app/(app)/(home)/projects/[id]/members.tsx`, on web, after an invite is created:
- Show its code (and link if present) in a card on the screen, with a Copy button that uses `navigator.clipboard.writeText` and confirms with "Copied". The card stays until dismissed or the screen is left.
- The phone keeps `Share.share`.
- Add i18n keys in en and vi.

Depends on: 5
Verify: `ourkit gate run test` passes; checked in QA

### 8. App: navigation that survives reloads and deep links

In `apps/mobile`:
- Add `src/navigation/goBack.ts`: `goBack(router, fallbackHref)`, which calls `router.back()` when `router.canGoBack()` and otherwise `router.replace(fallbackHref)`, with tests.
- Use it at every save, cancel and back call in forms and detail screens. Each fallback is the natural parent route, for example a task form goes to its project's task list.
- Make `HeaderBack` usable when history is empty, so detail screens keep a Back button after a reload.
- Make the Home tab link a plain path with no query params.
- When a signed-out user opens a protected URL, remember it and go there after sign-in or sign-up, instead of the default home. Only same-app paths are allowed, never an absolute URL.
- In the task list row, stop nesting the status control's button inside the row's button. Make them siblings, keeping the look and the press behaviour.

Depends on: 5
Verify: `ourkit gate run test` passes, including the goBack and redirect tests; checked in QA

### 9. App: desktop layout and themed controls

In `apps/mobile`:
- In `src/ui/Screen.tsx`, on web, cap the content width at 600px and center it, including bottom action buttons.
- Give screen titles on screens without a Back button the same side padding as the others.
- Set `Switch` track and thumb colours from the theme on web, so they match the orange track.
- Align the idea status pill and its chevron on one line.

Depends on: 8
Verify: `ourkit gate run test` passes; checked with screenshots in QA

### 10. App: web build, iPhone and PWA

In `apps/mobile`:
- In `app.json`, set `web.output` to `"single"`, and add web `name`, `shortName`, `themeColor` and `backgroundColor`.
- Add `src/app/+html.tsx` (the expo-router root HTML) with:
  - `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`
  - the apple-mobile-web-app-capable, status-bar-style and title meta tags, and `theme-color`
  - links to `/manifest.json` and an apple-touch-icon
  - a style block: `html, body, #root { height: 100%; } body { overflow: hidden; }` with `100dvh` where supported, and `input, textarea, select { font-size: max(16px, 1em); }`
  - no inline script
- Add `public/manifest.json` and a 180px and 512px icon from the existing app icon.

Depends on: none
Verify: `npx expo export -p web` in apps/mobile succeeds, and `dist/index.html` has the viewport, apple meta and manifest link; `ourkit gate run test` passes

### 11. Deploy: Render static site and docs

- In `render.yaml`:
  - Add a `WEB_ORIGINS` env var (`sync: false`) to `earnm-api`.
  - Add a static service `earnm-web`: `runtime: static`, `rootDir: apps/mobile`, `branch: main`, `buildCommand: npm ci && npx expo export -p web`, `staticPublishPath: dist`, and an env var `EXPO_PUBLIC_API_URL=https://earnm-api.onrender.com`.
  - `routes`: rewrite `/*` to `/index.html`.
  - `headers` on `/*`: a Content-Security-Policy, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, and a `Permissions-Policy` turning off camera, microphone and geolocation (photos use a file input).
  - The CSP is `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://res.cloudinary.com; font-src 'self' data:; connect-src 'self' https://earnm-api.onrender.com; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`.
- In `docs/deploy.md`, add a section in the doc's language that covers:
  - syncing the Blueprint to create `earnm-web`
  - setting `WEB_ORIGINS=https://earnm-web.onrender.com` (or the actual URL) on `earnm-api`
  - that the site rebuilds on each merge to `main`

Depends on: none
Verify: the YAML parses, and QA serves the exported `dist` with these exact headers and rewrite without CSP errors
