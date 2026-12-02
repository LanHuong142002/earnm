# Spec: A comment can be saved as an idea or a drink draft (#51)

Ticket: https://github.com/LanHuong142002/earnm/issues/51
Mockup: `.ourkit/mockups/claude-ourkit-spec-15-idea-product.html`, group C (C1–C2), reviewed by the user on 2026-11-20; this change's own mockup adds the draft variant and states.
Builds on #50 (branch `claude/ourkit-50-idea-to-draft`): the New draft form already takes a prefilled source.
Tier: Feature, Sensitive Areas schema, data and public API (revised 2026-12-02: the source comment is now stored).

## Goal

Something said in a comment can become an idea or a drink draft without retyping it: long-press the comment, pick "Thêm thành ý tưởng" or "Thêm thành nháp món", and the new form opens prefilled from the comment.

Decisions (see the Decision Log); the user answered both open questions on 2026-12-02:
- Comments exist today on tasks and ideas only. Drafts get comments in #53, which will reuse this menu; nothing here is draft-comment specific.
- The new idea or draft remembers the comment it came from, and shows "Từ bình luận của …" on its own screen (user, 2026-12-02).
- The menu also has "Sao chép", which copies the comment text, using the `expo-clipboard` module (user, 2026-12-02).
- #51's first version (form-only source line, no copy) is in PR #58; this revision adds to it.

## Requirements

1. Long-pressing a comment in a task's or an idea's comment list opens a menu titled "Bình luận của <author name>" with "Sao chép", "Thêm thành ý tưởng", "Thêm thành nháp món" and "Huỷ" (mockup C1). It uses the same kind of menu the comments sort already uses: an action sheet on iOS, an alert with buttons elsewhere.
2. The menu is available on every comment the person can see, their own or someone else's, including one still waiting to send or that failed to send. It is not offered on a comment that is being edited.
3. The comment offers "Sao chép" and the two add choices as accessibility actions, so they can be reached without a long-press gesture.
4. "Thêm thành ý tưởng" opens the New idea form of the same project prefilled (mockup C2): title = the comment's first sentence, cut to 120 characters at a word boundary where possible; description = the whole comment (comments are at most 1000 characters, descriptions 2000, so no cut). Both stay editable. Labels start empty.
5. "Thêm thành nháp món" opens the New draft form of the same project prefilled: name = the first sentence, cut to 60 characters at a word boundary where possible; note = the whole comment, cut to 500 characters (the draft form's note limit). Sizes and price start as on the normal New draft form.
6. The first sentence is the text up to and including the first ".", "!", "?" or "…" that is followed by a space, a line break or the end, or up to the first line break, whichever comes first, trimmed. If that is empty, the whole comment is used.
7. Both forms show the line "Từ bình luận của <author name> ở “<task or idea title>”" above the fields. If the author's name isn't known, it reads "Từ một bình luận ở “<title>”".
8. Saving goes through the normal create of that form, so it works offline and queues exactly like a normal new idea or new draft. After saving, the app opens what the normal form opens. Cancel or back returns to the screen with the comment.
9. Nothing about the comment itself changes: it is not edited or moved.
10. "Sao chép" puts the comment's whole text on the clipboard and announces "Đã sao chép" to screen readers. Nothing else is shown.
11. A new idea or draft made from a comment stores which comment it came from (a task comment or an idea comment). The create request carries it as an optional field; a normal create without it is unchanged.
12. The server keeps the source only if that comment exists and belongs to a task or idea of the same project. Otherwise (unknown id, another project, or a waiting comment not yet on the server) the idea or draft is still created, without a source. The source is never sent to the client unless the comment is in the same project.
13. The idea's and the draft's responses carry `source`: the comment's kind (task or idea), the task or idea id and title, the author's name (null if unknown), or `null` when there is none. Deleting the comment, or the task or idea it is on, clears the source; the idea or draft stays.
14. The idea detail and draft detail screens show "Từ bình luận của <author> ở “<title>”" (fallback "Từ một bình luận ở “<title>”") when there is a source; tapping it opens that task or idea. With no source nothing is shown.
15. The source is set only at creation; editing an idea or draft never changes it.

## Acceptance Criteria

1. R1: long-press a comment on a task: the menu shows its title and the three items. Same on an idea's comment.
2. R2: the menu appears on your own comment, on another member's comment, and on a waiting comment; it does not appear while that comment is in edit mode.
3. R3: with a screen reader, the comment offers "Sao chép", "Thêm thành ý tưởng" and "Thêm thành nháp món" as actions.
4. R4: from the comment "Hay mình làm thêm cà phê muối đi, quán bên kia bán chạy lắm. Kem muối…", the New idea form shows title "Hay mình làm thêm cà phê muối đi, quán bên kia bán chạy lắm." and the whole comment as description.
5. R5: from the same comment, the New draft form shows a name of at most 60 characters ending at a word boundary, and the comment (cut to 500) as note.
6. R6: unit tests for the first-sentence rule: ".", "!", "?", "…", line break, no punctuation, a dot inside a number ("3.5k" is not an end), only whitespace, and emoji counted as one character when cutting.
7. R7: the line names the author and the task or idea; an unknown author gives the fallback text.
8. R8: with the phone offline, saving the prefilled idea and the prefilled draft each shows them as waiting, and they reach the server after reconnecting. Cancel returns to the comment's screen.
9. R9: after saving, the source comment's text and position are unchanged.
10. R10: "Sao chép" then paste in another app gives the comment's exact text; VoiceOver announces "Đã sao chép".
11. R11: API tests: creating an idea and a draft with a task-comment source and with an idea-comment source stores it; creating without it behaves as before.
12. R12: API tests: a source from another project, an unknown id, or a malformed value creates the idea or draft without a source and reveals nothing about the other project.
13. R13: API tests: responses carry `source` with kind, parent id and title, and author name; deleting the comment or its task or idea makes it null and keeps the idea or draft; a removed author gives a null name.
14. R14: on the phone, the idea and draft made from a comment show the source line and tapping it opens the task or idea; ideas and drafts without a source show nothing.
15. R15: API test: editing the idea or draft leaves its source unchanged.
16. Existing tests pass; `ourkit gate run test`, lint and build pass.

## Out of Scope

- Sharing from other apps (Zalo and others).
- Showing the source in the ideas or drafts list.
- Scrolling to the exact comment when the source is tapped.
- Comments on drafts (#53).
- Creating a task from a comment.

## Open Questions

None.
