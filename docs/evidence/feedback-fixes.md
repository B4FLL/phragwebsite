# Evidence: fixes from the reviewer feedback

Date: 2026-11-29. Branch: `feedback-fixes`. Source: [feedback/2026-11-29-reviewers.md](../feedback/2026-11-29-reviewers.md).

## What changed, as a visitor sees it

| Feedback | Before | After |
|---|---|---|
| Designer: the menu doesn't show which page you're on | Nothing marked the current page except a hidden screen-reader attribute | The current page's link is tan and underlined (on the home page, "Project") |
| Ecologist: "1,968" looks like 1,968 invasive records | The home page showed only the total records and the recent ones | A third number shows how many are reported as the invasive kind (260), and the note says most aren't identified to the native or invasive kind |
| Ecologist: the herd count isn't an area | "…within 2 km of the herd, which is roughly what it can graze" | "…within 2 km of the herd. It counts sightings, not how much reed the herd could graze." |
| Neighbor: grey dots are unclear | "Not identified to subspecies" | Legend: "Phragmites, type unknown (not identified to subspecies)". Filter: "Type unknown (not identified to subspecies)" |
| Accessibility: the gold focus outline is faint on light backgrounds | Tan outline everywhere | Dark green on light areas; tan stays on the dark header, footer, hero and editor bar |
| Designer: the footer stops halfway up short pages | Blank cream below the footer on a tall window | The footer sits at the bottom of the window (not on the full-screen map or review pages) |
| Accessibility: footer links are too small to tap | About 17px tall | 31px tall |
| Accessibility: the phone gesture tip covers the Legend | A one-line tip across the bottom of the map | The tip wraps into a narrower bubble that stays clear of the Legend button |
| Accessibility: filter buttons don't say which one is on | The choice was shown by colour only | The Newest / Near me and All / Looks invasive / Looks native / Not sure buttons tell screen readers which one is on (`aria-pressed`) |
| Accessibility: no main landmark on the map page; headings skip a level | The map page had no `main`. Map, Identify, Privacy and the Neighborhood form went from h1 straight to h3 | The map layout is a `main`. Those sub-headings are now h2 (class `sub`), styled to look exactly as before |

The map buttons already had names and hover tooltips, so they were not changed. Labels a phone user can see without hovering would need a design decision.

## How it was checked

- **New test:** `tests/feedback-fixes.check.js` passed 18/18 in Chromium (Playwright) in demo mode, run against `tests/serve.py` on the Mac.
- **Older tests:** all passed on the branch: `delete-rejected` 13/13, `risk-fixes` 7/7, `bug-fixes` 6/6, `small-features` 18/18, `cows` 14/14, and `mobile-menu` (6/6 links on top).
- **Before and after screenshots** of all six pages, at 1280px and 390px:
  - Every page is exactly 16px taller, from the taller footer links.
  - The home page is also taller because of its new number.
  - Nothing else moved.
  - The first version of the heading change made the Neighborhood "Be the first to share a photo" heading much larger. The rule was rewritten so it no longer overrides that page's own style, and the screenshots were retaken.

Screenshots: [the home page with the new count and the underlined menu item](../testing/feedback-home.png), and [the map on a phone with the tip clear of the Legend](../testing/feedback-map-phone.png).

## Not checked

- Real phones and real screen readers.
- `404.html` on the live site. Locally it can't load its styles, because it expects the `/phragwebsite/` address.
