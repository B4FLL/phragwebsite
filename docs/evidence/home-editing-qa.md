# Evidence: home page, editing and language fixes from the QA pass

Date: 2026-12-08. Branch: `fix/home-editing-qa`.

A tester went through the home page, in-page editing, the language button and every page's menu and links in demo mode, and reported 12 issues. All 8 pages loaded without errors, every internal link worked, and HTML typed into editable text was shown as plain text. This branch fixes the bugs and most of the usability problems.

## Fixed

| Problem | Fix |
|---|---|
| Picking a language with unsaved edits, then choosing to stay, still switched the language on the next page | `translate.js` asks first (through `window.phragEditor` from `cms.js`); "No" changes nothing |
| A box added with + Add another and later cleared couldn't be restored from Previous versions | History also lists keys of growable lists; Restore re-adds the box first (`growTo`) |
| Signing out on the Members page left the editor bar on screen | `login.js` sends `phrag:member-changed`; `cms.js` re-checks and hides the bar |
| A "0" in the impact band was shown to visitors | Number boxes (`data-number`) count 0 as empty |
| A box cleared with the keyboard lost its "(empty)" hint (a stray `<br>` defeats `:empty`) | Emptied on input |
| Some translations (Ukrainian, Tamil) overflowed the menu at 941–1010px and the page scrolled sideways | `.nav-tight`: tighter menu, globe-only language button, applied only when the menu doesn't fit |
| The language card stayed open after keyboard focus left it | Closes on focus leaving it |
| Team cards' name and role boxes had the same hint; new plan steps had none; a new comparison row said "Name" | "Name" / "Role on the team…", "A step in the plan", and the column heading ("Method") |
| On pages with only social links, the editor bar talked about dashed text, photo boxes and + Add another | Instructions match what the page has |
| The editor bar took about a quarter of a phone screen while editing (178px) | Short instructions and no Members link while editing on phones (85px) |
| "espanol" didn't find Español | Language search ignores accents |
| The privacy page's "In your browser" list was incomplete | Lists the map filters, review note drafts and the phone-tip flag too |

## Not changed (left for later)

All of these were fixed afterwards: see [qa-leftovers.md](qa-leftovers.md).

Two editors adding a box at the same moment was fixed afterwards: see [two-editors.md](two-editors.md). Still open: no nudge for a blank photo description; photo boxes have no screen-reader role while editing; the 404 page always says "Sign in"; the three grazing sources aren't in the main Sources list.

## How it was checked

- **New test:** `tests/home-editing-fixes.check.js` passed 16/16 in Chromium (Playwright), in demo mode. The Ukrainian menu check uses Google Translate.
- **Older tests:** all passed. These were `translate`, `grazing-features` 14/14, `feedback-fixes` 18/18, `small-features` 18/18, `bug-fixes` 6/6, `risk-fixes` 7/7, `neighborhood-fixes`, `map-fixes`, `map-usability` 20/20, `delete-rejected` 13/13 and `cows` 14/14. `mobile-menu` had 6/6 links on top.

Screenshots: [Ukrainian at 960px](../testing/translate-uk-960.png), [editor bar on a phone](../testing/editor-bar-phone.png).
