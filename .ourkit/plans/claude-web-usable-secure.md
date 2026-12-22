# Plan: earnm works well and safely on the web

## Approach

Keep Expo + react-native-web and fix the web gaps where they occur:
- Platform-specific files (`*.web.ts(x)`) for code that is device-only: the token store, notifications, date pickers and the dialog host.
- A drop-in `Alert` module, so the ~32 dialog call sites change only their import.
- Small shared helpers for the rest: going back with a fallback, and a centered content width.

Native code paths stay exactly as they are. On the API:
- A CORS allowlist and helmet.
- An optional absolute expiry on sessions, which web sign-ins set to 30 days.

The site deploys as a Render static site from `expo export -p web` with `web.output: "single"`.

## Prior Art

- **Dialogs:** react-native-web's `Alert` is a no-op. No web dialog library is in the project, and the app already has `Card`, `Button` and theme tokens. Decision: write a small `DialogHost` (RN `Modal`) fed by a module-level queue, exposed through an `Alert`-compatible API (`src/ui/alert.ts` re-exports RN `Alert`; `alert.web.ts` uses the host). Every `ActionSheetIOS` site already falls back to `Alert.alert` with buttons when not on iOS, so the menus come along for free.
- **Date and time:** `@expo/ui`'s `DateTimePicker` renders nothing on web. Browsers have native `<input type="date|time">`, and react-native-web renders through react-dom, so `DueField.web.tsx` and `PickerField.web.tsx` use them. No new dependency is needed.
- **Clipboard:** `navigator.clipboard.writeText` on web. `expo-clipboard` isn't installed and isn't needed, because the phone keeps `Share`.
- **Safe area:** `react-native-safe-area-context` already reads CSS `env(safe-area-inset-*)` on web once the viewport has `viewport-fit=cover`. Reuse it.
- **API:** add `cors` and `helmet`, the standard Express middleware, instead of writing header code by hand.
- **Back:** expo-router has `router.canGoBack()`, so wrap it in a `goBack(router, fallback)` helper.

## Changes

API (`apps/api`):
- `src/app.ts`: `app.disable("x-powered-by")`, `helmet()` (with CSP off on the JSON API), and `cors` with an origin function that allows only the `WEB_ORIGINS` list. `credentials: false`, and the methods and headers the client uses (`Authorization`, `Content-Type`, `If-*` if used). `src/config.ts` parses `WEB_ORIGINS`.
- Session cap:
  - New nullable `Session.expiresAt` column, through an additive migration.
  - `createSession` takes an optional absolute lifetime. `resolveSession` rejects a session past `expiresAt`, as well as the existing sliding check.
  - Sign-up and sign-in accept an optional `client: "web" | "app"`. `"web"` sets `expiresAt = now + 30 days`.
  - Cleanup also deletes sessions past `expiresAt`.
- `render.yaml`:
  - Add a `WEB_ORIGINS` env var (sync: false) to `earnm-api`.
  - New static service `earnm-web`: `runtime: static`, `rootDir: apps/mobile`, build `npm ci && npx expo export -p web`, `staticPublishPath: dist`, `EXPO_PUBLIC_API_URL=https://earnm-api.onrender.com`.
  - `routes`: rewrite `/*` to `/index.html`.
  - `headers`: CSP, HSTS, nosniff, Referrer-Policy, frame-ancestors none, Permissions-Policy.
- `docs/deploy.md`: a new section on creating the web site and setting `WEB_ORIGINS`.

App (`apps/mobile`):
- `app.json`: `web.output: "single"`, plus `name`, `shortName`, `themeColor` and `backgroundColor` for the manifest.
- `src/app/+html.tsx`: viewport with `viewport-fit=cover`, apple-mobile-web-app meta tags, the theme colour, and the manifest and icon links.
- `public/manifest.json` and an icon.
- A global web CSS rule: inputs at least 16px, `100dvh` root.
- `src/auth/token-store.web.ts`: localStorage, with the same exports.
- The sign-in and sign-up calls send `client: "web"` on web (`Platform.OS`).
- On a 401, the app already signs out, so nothing else changes there.
- `src/tasks/reminders/notifications.web.ts`: no-op stubs with the same exports. `NotificationGlue.web.tsx` returns null.
- `RemindersSection` shows a web note in place of the permission banner, from a new i18n key in en and vi.
- `usePhotoPicker` and `PhotosSection`: no `Linking.openSettings` on web, and the browser wording.
- `src/ui/alert.ts` + `alert.web.ts` + `DialogHost.tsx` (mounted in the root `_layout.tsx`). Swap the `Alert` import in every call site listed by the grep (about 19 files). The `ActionSheetIOS` branches stay iOS-only.
- `DueField.web.tsx` and `PickerField.web.tsx`, which render native inputs with the same props.
- `members.tsx`: on web, show the created invite's code and link in a card with a Copy button, instead of `Share.share`.
- `src/navigation/goBack.ts`: `goBack(router, fallbackHref)`. Use it at save, cancel and back sites in forms and detail screens. `HeaderBack` shows a Back button whenever there is a parent route, even with an empty history. Fix the Home tab `href` so it drops query params.
- Auth redirect: keep the requested URL when sending a signed-out user to sign-in, and return to it afterwards.
- Task row: make the status control a sibling of the row button (no nested `<button>`).
- Layout:
  - `Screen` caps content at 600px and centers it on wide screens.
  - Title side padding on screens without Back.
  - Switch `thumbColor` and `activeThumbColor` set from theme.
  - Fix the alignment of the idea status pill.

## Risks

- **Sensitive Areas: auth, public API, schema.**
  - **CORS.** A wrong origin check could open the API to any site. Mitigations: exact-match allowlist, no credentials, and tests for allowed, foreign and absent origins. When `WEB_ORIGINS` is unset, no cross-origin is allowed (safe default).
  - **Session cap.** It must not log phones out. `expiresAt` is null for existing and app sessions, and tests cover both. The migration is additive and nullable, so it is backward-compatible with the running version.
  - **Token in localStorage** can be read by XSS. Mitigations: a strict CSP on the site (no inline scripts, `connect-src` only the API), the 30-day cap, and sign-out deletes the token.
- **CSP breaks the app.** react-native-web injects `<style>` tags, so `style-src` needs `'unsafe-inline'`. Scripts must be same-origin only. Verify the built site with the exact headers before shipping.
- **Shared code regressions on the phone**, which can't be re-verified on a device.
  - Native files stay untouched where `.web` files are used.
  - The `Alert` wrapper re-exports RN `Alert` unchanged on native.
  - The full mobile test suite and tsc still run.
- **The free Render static site** needs the owner to create it from the Blueprint and set `WEB_ORIGINS`. That goes in the hand-over.

## Test Strategy

Commands: `ourkit command test` (API + mobile tests), lint, and build (the API build). The web export (`npx expo export -p web`) isn't a gate command, so QA runs it.

| Req | How |
|---|---|
| R1, R2 | API tests (supertest) for CORS allowed, foreign and absent origin plus preflight, and for the headers |
| R3 | QA on web: sign up, reload, sign out, check localStorage |
| R4 | API tests on sessions with a fake clock: web expires at 30 days despite use, and the app session keeps sliding. Migration applied locally |
| R5, R9, R10 | QA on web: no white screen, no crash, browser wording, and a reminder saved |
| R6 | Unit test for the date/time conversion helpers; QA picks a date and time |
| R7 | Unit tests for the dialog queue (resolve and cancel); QA on each dialog group |
| R8 | QA: create an invite, copy it |
| R11–R13 | QA: deep link, reload, Back, sign-in redirect, console free of nested-button warnings |
| R14, R18 | QA: export, then serve `dist` locally with the same rewrite and headers (small static server script), then reload a deep URL with no CSP errors |
| R15–R17 | QA screenshots at 1280px and 375×812 (emulation). Not on a real iPhone, so this goes in the Test Handoff |
| R19 | Read-through of `docs/deploy.md` |
