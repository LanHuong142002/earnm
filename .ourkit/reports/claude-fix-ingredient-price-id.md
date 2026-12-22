# Change Report: ingredients no longer disappear after they are saved

## Summary

What: the client now accepts the integer price-history id the API sends (`PriceEntry.id: number`, `isPriceEntry` checks `Number.isInteger`).
Why: every ingredient was rejected when read, so the list stayed empty and Products always said "Add ingredients first".
Verified: a reproduction test that failed before the fix now passes; the test, lint and build gates pass; checked on the web build.
Watch for: nothing else uses the price id except a React key; the API is unchanged.
Left: not checked on a phone (the user decided on 2026-12-22 to verify on the web only).

## Details

- Root cause: `apps/mobile/src/ingredients/store.ts` `isPriceEntry` required a string id, but `IngredientPrice.id` is an `Int` autoincrement and `apps/api/src/ingredients/response.ts` sends it as a number. Both the refresh filter (`syncCycle.ts`) and the cache read dropped every ingredient.
- Decision: fix on the client, not the API (approved by the user), so the public API that production clients use stays the same. No cache migration is needed, because the cache never held an ingredient with a price entry.
- Review: the general and sensitive (data) reviewers found nothing blocking. Non-blocking: (1) no test checks that a non-integer id is still rejected; the user chose to ship without it. (2) The review packet's diff is built against a stale local `main` (ab68743 vs origin/main 5883c58), so it lists unrelated files; the real diff is 3 files.
- Verification on the web: the existing "Hạt Arabica" (invisible before) shows in the list and the cache, its detail opens with "Price history (1)", Products no longer asks to add ingredients first, and a new ingredient created in the app appears straight away (total 370.000 ₫). Sign-in on the web used temporary shims that were not committed; the web Feature fixes that properly.
- Not verified: behaviour on iOS/Android.
