# Plan: A comment can be saved as an idea or a drink draft (#51), revision 2

Spec: `.ourkit/specs/claude-ourkit-51-comment-to-idea.md` (revised 2026-12-02). Mockup: `.ourkit/mockups/claude-ourkit-51-comment-to-idea.html` (revision 2).

Revision 1 (built, in PR #58): the long-press menu, the screen-reader actions and the prefilled New idea and New draft forms with the source line, all mobile-only. This revision adds two things the user asked for on 2026-12-02: "Sao chép" (R10), and storing and showing the source comment (R11–R15).

## Approach

**Copy (R10).** Add `expo-clipboard` with `npx expo install` (it ships in Expo Go, which `dev:phone` uses). Add "Sao chép" first in the comment menu and in the accessibility actions. It calls `Clipboard.setStringAsync(text)` and announces "Đã sao chép" with `AccessibilityInfo.announceForAccessibility`. No other UI.

**Stored source (R11–R15).** Two nullable foreign keys on each of `Idea` and `Draft`:
- `sourceTaskCommentId → TaskComment`, `onDelete: SetNull`.
- `sourceIdeaCommentId → IdeaComment`, `onDelete: SetNull`.

Why foreign keys and not a snapshot: deleting the comment, or the task or idea it is on (which cascades to its comments), clears the source by itself (R13). The title and author shown also stay current.

The create bodies (`POST /ideas`, `POST /drafts`) accept an optional `source: { kind: "task" | "idea", commentId: uuid }`. In the create transaction, the server looks the comment up joined to its task or idea and keeps it only if that parent's `projectId` matches. Anything else (unknown, other project, a comment still waiting on the phone) is silently dropped, so the idea or draft is still created (R12). The source is set only on create; PATCH schemas stay strict without it (R15).

Responses add `source: { kind, commentId, parentId, parentTitle, authorName | null } | null`, built from includes on the two relations (R13).

**Mobile.**
- The prefilled forms already know the comment. `commentSourceParams` gains `commentKind` and `commentId`, and saving puts `source` into the queued create change.
- The idea detail and draft detail screens show a link card (the same `LinkCard` as #50's "Từ ý tưởng") when `source` is set, and push to the task or idea (R14).
- Types default `source` to `null` for older cached data.

## Prior Art

- #50's `Draft.ideaId` link with `onDelete: SetNull`, and its `idea`/`draft` response blocks: **same pattern** for the source relations and the `source` response block.
- `drafts/LinkCard.tsx`: **reuse** for the source card on both screens.
- The idea and draft create routes and their offline queue changes: **extend**, don't add new endpoints.
- `expo-clipboard`: the official Expo module. Nothing in the app does clipboard today. **Add.**

## Changes

- **Schema:** the 4 columns, their relations and indexes; back-relations on `TaskComment` and `IdeaComment`. One additive migration timestamped after `20261127120000_draft_idea_photos` (nullable columns, `ON DELETE SET NULL`).
- **API:**
  - `ideas/routes.ts` and `drafts/routes.ts`: an optional `source` in the create schema, resolved under the existing project lock.
  - `ideas/response.ts` and `drafts/response.ts`: includes and the `source` block. Shared helpers live in a new `comments/source.ts` (resolve + response).
  - `ideas/toDraft.ts` creates drafts without a source (unchanged).
- **Mobile:**
  - `package.json` gains `expo-clipboard`.
  - `tasks/comments/commentMenu.ts`, `CommentBubble.tsx`: "Sao chép" (mockup C1, C1b).
  - `commentSource.ts`: kind and id in the params; idea and draft create changes carry `source`.
  - Types and defaults for `source`.
  - Idea detail and draft detail: the source card (mockup C5, C6).
  - i18n in both languages.

**Navigation map** (adds to revision 1): source card on an idea or a draft → push the task or idea; back returns to the idea or draft.

## Risks

- **Sensitive Areas: schema, data, public API.**
  - A client could name a comment from another project. The server checks the project and never echoes another project's data (R12, tested).
  - The migration is additive, so the running server is unaffected while it deploys.
- **Offline ordering:** an idea made from a waiting comment may reach the server before the comment does, and is then stored without a source. This is accepted in the spec (R12) and listed in the PR.
- **Response size:** the ideas and drafts lists now join the comment and its parent. This is one extra join per row on small projects; it is acceptable.
- **Migration order:** if another branch merges a migration first, re-timestamp this one after it.
- **PR #58 is already open with revision 1.** This revision adds commits to the same branch, and the PR description gets updated.

## Test Strategy

Commands: `ourkit gate run test`, `ourkit gate run lint`, `ourkit gate run build`. Run the API suite once at a time.

- **R11–R13, R15:** API tests in `ideas/routes.test.ts` and `drafts/routes.test.ts`:
  - a source on a task comment and on an idea comment;
  - no source;
  - another project's comment, an unknown id and a malformed value: created with no source and nothing leaked;
  - deleting the comment, the task and the idea, and removing the author, each clears or nulls as specified;
  - a PATCH can't change the source;
  - an offline retry of the same create keeps the first result.
- **Schema:** a migration test for the 4 columns, their FKs and `SET NULL`.
- **Mobile unit tests:** the menu builder with "Sao chép", params with kind and id, `source` in the create changes, and type defaults.
- **Test Handoff (phone):**
  - copy and paste, and the screen-reader announcement (R10);
  - the source card on both screens and its navigation (R14);
  - a waiting comment turned into an idea offline: created without a source.
