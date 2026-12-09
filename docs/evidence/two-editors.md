# Evidence: two editors adding a box at the same time

Date: 2026-12-09. Branch: `fix/two-editors-add-box`.

## The problem

**+ Add another** numbers a new box as "the highest number this page can see, plus one". Two editors with the page open at the same time both got, for example, `expert-7`. Saving used an upsert (insert or overwrite), so the second save replaced the first editor's box. In connected mode the "someone else changed this" warning appeared, but its "Save anyway" also replaced the box instead of keeping both. Found by the QA pass (see [home-editing-qa.md](home-editing-qa.md)).

## The fix (`cms.js`, no database change)

- Boxes added with **+ Add another** are marked as new until they are saved (`data-fresh`). Boxes re-created on load for saved content are not.
- Before saving, `claimFreeNumbers()` reads which numbers of that list are already saved. A new box whose number is taken moves to the next free number (`renumber()`), along with any photo or link waiting to be saved. Blank new boxes are skipped, since they are dropped anyway.
- New boxes are saved with a plain **insert**, never an upsert. `site_content.key` is the primary key, so if another editor saved the same number in the same instant, the database refuses the duplicate (`23505`). The save then renumbers and tries again, up to 3 times. Edits to existing boxes are still saved with an upsert, as before. Editors already have permission to insert.
- New boxes are left out of the "someone else changed this" warning, because they can't overwrite anyone now.
- When a box was renumbered, the page reloads after saving, so the other editor's box appears in its place before ours. It then shows: "Saved. Another editor added a box to the same list at the same time, so yours got the next number. Both are kept."

## How it was checked

- **New test:** `tests/two-editors.check.js` passed 9/9 in Chromium (Playwright), in demo mode. Two tabs share the browser's storage, like two editors sharing the database. It covers:
  - Alice and Bob both add expert 7 and both boxes are kept (7 and 8), shown in order, and Bob is told why;
  - the same-instant case, where the number looks free when checked but is taken at save time, so the duplicate is refused and the save retries;
  - a blank new box (no renumbering, no reload);
  - a single editor (box kept as 7, no reload, and editing it later updates it in place).
- **Against the old code:** the same test showed Bob's save overwriting Alice's box with no reload.
- **Older tests:** all passed. These were `home-editing-fixes`, `grazing-features` 14/14, `translate`, `feedback-fixes` 18/18, `small-features` 18/18, `bug-fixes` 6/6, `risk-fixes` 7/7, `neighborhood-fixes` and `map-fixes`.
- **Not tested against the live database:** testing there would write to the real site. The connected path uses the same steps with Supabase's `insert` and its standard duplicate-key code (`23505`).

Screenshot: [Bob's page after saving](../testing/two-editors-after.png).
