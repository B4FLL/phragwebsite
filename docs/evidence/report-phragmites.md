# Evidence: "Neighborhood" becomes "Report Phragmites"

Date: 2026-12-29. Branch: `feat/report-phragmites-name`. No SQL changes.

## Request

Team feedback: "Change Neighborhood to Report Phragmites."

## What changed

- **Name:** the menu on every page, the page title and heading, and the wording on the sign-in page, My account, the privacy page and the moderator counts now say **Report Phragmites** (or "shared photos" where the photo feed is meant). The file names stay `community.html`, `community.js` and `community.css`, so old links keep working.
- **Two ways to report.** The page is a photo feed, but the official report that experts verify is the form on the map. A page called "Report Phragmites" that only offered a photo could leave people thinking they had reported a patch when they hadn't. So the page now opens with two buttons:
  - **Put it on the map** opens `map.html#report`. `map.js` opens the report form, ready for a pin, and takes `#report` out of the address so a reload doesn't reopen it. The handler runs last in `map.js`, because opening the form calls code declared further down (`closeSiteForm`).
  - **Share a photo** jumps to the photo feed ("Photos from neighbors") below.
- **Map:** the purple pins are still called "Neighbor photos", which describes them.
- **Tests:** `tests/feedback-fixes.check.js` (menu labels) and `tests/moderation.check.js` (moderator counts) were updated to the new wording.

## How it was checked

New `tests/report-phragmites.check.js`, **ALL PASSED** in demo mode. It covers:
- the menu on all 9 pages, with no "Neighborhood" left in their HTML;
- the title, heading and the two buttons;
- **Share a photo** scrolls to the feed;
- **Put it on the map** opens the map with the form open, asking for a pin, on screen, and `#report` removed (a reload doesn't reopen it);
- on phones the buttons stack, with no sideways scroll;
- at 961px (the narrowest desktop menu) the longer label still fits on one line.

The first run caught a real bug: opening the form straight away called `closeSiteForm` before its variables existed, so the handler was moved to the end of `map.js`.
