# Bug: ingredients disappear after they are saved

## Symptom

Found on 2026-12-22 while walking the web build (`expo start --web`, local API). After creating an ingredient, the save succeeds (`POST /projects/:id/ingredients` → 201) and `GET /projects/:id/ingredients` returns it, but the Ingredients screen shows "No ingredients yet". The local cache `ingredients.cache.v1` holds `[]` for the project. Products then always says "Add ingredients first", so no product can get a recipe. Reloading the page doesn't help. Expected: the saved ingredient appears in the list, and Products can use it.

The parsing code is shared with the native app, so the phone is affected too. The user asked on 2026-12-22 to verify on the web only.

## Reproduction

1. Web build, signed in, project "Quán cà phê test". Created ingredient "Hạt Arabica" (1 kg, 350.000 ₫). Network: `POST …/ingredients` → 201. Opened the Ingredients list: "No ingredients yet". Network: `GET …/ingredients` → 200, and the body contains the ingredient, with `"prices":[{"id":1,…}]`. `localStorage["ingredients.cache.v1"]` was `{"byProject":{"<project>":[]}}`.
2. Automated: a separate subagent wrote, from the Symptom alone, the test "accepts an ingredient exactly as the API returns it (numeric price-history id)" in `apps/mobile/src/ingredients/store.test.ts`. It feeds `isIngredient` the verbatim API reply. `npx vitest run src/ingredients/store.test.ts` (in `apps/mobile`) fails: `expected false to be true` at line 40. The other 3 tests pass.

## Root Cause

`apps/mobile/src/ingredients/store.ts`, `isPriceEntry`: requires `typeof v.id === "string"`, and `PriceEntry.id` is typed `string` in `types.ts`. The API's price history id is an integer: `IngredientPrice.id Int @default(autoincrement())` in `schema.prisma`, sent as-is by `ingredientResponse` (`apps/api/src/ingredients/response.ts`). Every ingredient has at least one price entry, so `isIngredient` rejects all of them. `syncCycle.refresh` filters the server list with `isIngredient`, which gives an empty list, and the cache `read` drops any list that fails it.

## Fix

Client only; the API is unchanged (the user approved this direction on 2026-12-22, instead of making the API send a string).
- `apps/mobile/src/ingredients/types.ts`: `PriceEntry.id` is now `number`, matching the integer id the API sends.
- `apps/mobile/src/ingredients/store.ts`, `isPriceEntry`: checks `Number.isInteger(v.id)` instead of `typeof v.id === "string"`. A non-integer id is still rejected.
- `apps/mobile/src/ingredients/store.test.ts`: the reproduction test (written before the fix, left as written).

No cache migration is needed: before the fix no ingredient with a price entry could ever be saved to the cache.

## Verification

- Reproduction test: before the fix, 1 failed / 3 passed in `store.test.ts`. After it, it passes.
- `ourkit gate run test`: pass (mobile: tsc clean, 118 files, 1577 tests; the command also runs the API suite).
- `ourkit gate run lint`: pass. `ourkit gate run build`: pass.
- Web (`expo start --web`, local API). To get past sign-in on `main`, a localStorage token store and a no-op NotificationGlue were added temporarily, as `.web` files; both were removed before commit and are being fixed properly in the separate web Feature.
  - The ingredient created before the fix ("Hạt Arabica"), which used to show "No ingredients yet", now appears in the list, and `ingredients.cache.v1` holds it.
  - The detail screen opens, with "Price history (1)" (the price id is used as a React key) and no console errors.
  - Products no longer says "Add ingredients first".
  - Created "Sữa tươi" (500 g, 20.000 ₫) in the app: back on the list, both ingredients show and the total is 370.000 ₫.
- Test Handoff: verified on the web only, as the user decided on 2026-12-22. Not checked on a phone.
