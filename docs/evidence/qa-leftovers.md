# Evidence: the smaller items left over from the QA pass

Date: 2026-12-09. Branch: `fix/qa-leftovers`.

These were listed under "Not changed (left for later)" in [neighborhood-qa.md](neighborhood-qa.md), [map-qa.md](map-qa.md) and [home-editing-qa.md](home-editing-qa.md). No database change is needed.

## Neighborhood

- **Report without pop-ups:** **Report** opens a small form under the photo or comment instead of the browser's `prompt`/`alert`. A blank reason, "thank you" and "already reported" all show in that form. Escape or Cancel closes it.
- **Restoring a comment whose photo is hidden** now says: "Comment restored. Its photo is still hidden, so nobody will see the comment until you restore the photo too." Restoring a photo or a comment also says so (`#hidden-msg`). The hidden-items list now reads each comment's `post_id` to know this. Moderators could already read that column.
- **Open comment panels stay open** when a photo is hidden or restored, or the filter changes. Before, every redraw closed them.
- **Dates:** photo dates show as `Oct 30, 2026`, like comment dates, instead of `2026-10-30`. The date is read as a local day, so it isn't shown as the day before in Utah.
- **Sign-in links:** "Sign in to share or comment" and "Sign in to comment" open the header's sign-in form on the same page (`data-signin`, handled in `signin-bar.js`). Before, they went to the Members page, which was worded for the team. The Members page itself now says "Sign in" and that anyone can sign in to share and comment.

## Map and review dashboard

- **Pin with the keyboard only:** the report form and the Add a herd form have **Pin the center of the map**. Move the map with the arrow keys or the search box, then press it.
- **Space on Leaflet's buttons:** the zoom and layer buttons are links with `role="button"`, which Space didn't press. Space now presses them, like Enter.
- **"Your sighting" label:** it sat 31 px above the pin and 15 px to the right, because Leaflet's default icon anchors tooltips off to one side. It now sits 8 px above the pin, centered.
- **Demo mode rounding:** demo mode now rounds report locations to 2 decimals (about 1 km), like the database's `public_reports` view, so it shows what visitors see.
- **Review tabs on a phone:** when the tabs scroll sideways, the side with more tabs fades out. Arrow keys also scroll the chosen tab into view.

## Home page and editing

- **Blank photo description:** leaving the description blank asks once more, with an example. If it is still blank, the photo is kept, and the status line says it has no description.
- **Photo boxes for screen readers:** while editing, each photo box has `role="button"` and a label such as "Add a photo: Phragmites growing in Utah" or "Change photo: …". These are removed again when editing stops, along with `tabindex`, which used to stay.
- **404 page:** says **My account** when the browser has a saved sign-in (a Supabase `sb-…-auth-token` or demo `phragDemoMember` in localStorage). It still loads no database code.
- **Grazing sources:** the three sources for "Does grazing work?" are also listed at the end of the main Sources section. They are fixed text, not editor boxes, so editors' saved `source-N` values can't replace them. Comments in `index.html` say to change both copies.

## Still not changed

Demo mode keeps everything in one browser's storage, which is how demo mode is meant to work.

## How it was checked

- **New test:** `tests/qa-leftovers.check.js` passed 29/29 in Chromium (Playwright), in demo mode. It covers every item above, and checks that no browser pop-up opens while reporting. It also measures the label's position against the pin image.
- **Older tests:** all passed. These were:
  - `neighborhood-fixes` 20/20
  - `map-fixes` 22/22
  - `home-editing-fixes` 16/16
  - `two-editors` 9/9
  - `small-features` 18/18
  - `bug-fixes` 6/6
  - `risk-fixes` 7/7
  - `feedback-fixes` 18/18
  - `map-usability` 20/20
  - `delete-rejected` 13/13
  - `cows` 14/14
  - `grazing-features` 14/14
  - `translate` 21/21
  - `mobile-menu` 6/6 links on top
- `mobile-menu` also prints "zoom control covered". That line is the same on `main`: the test leaves the phone menu open over the map.

Screenshots: [report form](../testing/neighborhood-report-form.png), ["Your sighting" label](../testing/map-pin-label.png), [review tabs on a 320 px phone](../testing/review-tabs-phone.png).
