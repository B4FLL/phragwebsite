# Evidence: the team gets its own page

Date: 2026-12-29. Branch: `feat/team-page`. No SQL changes.

## Request

Team feedback: "The team page needs to be its own page and not just a scroll down, especially when coming from the maps page."

## What changed

- **New `team.html`:** the **Our Team** section moved off the bottom of `index.html` into its own page. It has the same header, footer, language picker and sign-in button as the other pages. The heading is now the page's `h1`.
- **Same editable keys:** `team-heading`, `team-text`, `team-photo` and `member-N-name`/`member-N-role` are unchanged, so everything already saved on the live site (the team photo and 14 members) shows on the new page with no database change. **+ Add another team member** still works.
- **Menu:** every page's **Team** link goes to `team.html` (home, map, Neighborhood, Identify, privacy, sign-in, review, 404). On the team page the link is marked as the current page.
- **Old links:** `home.js` sends `index.html#team` to `team.html`, both when the link is opened from another page and when only the hash changes on the home page.
- `tests/home-editing-fixes.check.js` read the team card hints from the home page; it now reads them from `team.html`.

## How it was checked

New `tests/team-page.check.js`, **21/21 PASS**, in demo mode. It covers:
- the Team link on all 8 other pages;
- Map > Team lands at the top of `team.html`, with Team marked current;
- saved members show, including one past the 10 cards in the HTML;
- the home page has no team section;
- both kinds of old `#team` link redirect;
- editing and saving a member keeps the same key;
- the phone menu, with no sideways scroll.

`tests/home-editing-fixes.check.js` still passes after its change.
