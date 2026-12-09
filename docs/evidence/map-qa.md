# Evidence: Map and review fixes from the QA pass

Date: 2026-12-08. Branch: `fix/map-qa`.

A tester went through the map page and the expert review dashboard in demo mode and reported 19 issues. Most features worked, including every expert action, the review dashboard's CSV round trip and safe handling of typed text. This branch fixes the bugs and most of the usability problems.

## Fixed

| Problem | Fix |
|---|---|
| "Date seen" on the report and herd forms was tomorrow on Utah evenings (UTC date) | `localDate()` in `map.js`; also the download file names in `map.js` and `review.js` |
| The map's CSV download put an apostrophe in front of every longitude, so spreadsheets and GIS read them as text | `csvCell` leaves real numbers alone, as `review-csv.js` already did |
| The compass needle turned the wrong way once the map was rotated | Needle turns by `+bearing`. Measured: after Rotate right, north on screen and the needle are both at 45° |
| On the map's quick list, one expert's Verify/Reject/Undo could silently overwrite another expert's decision | `setStatus` only changes a report still in the state the page showed (`.eq("status", from)`), and otherwise says "Another expert already changed this report" and refreshes |
| Escape anywhere (the search box, leaving full screen) closed the report form and threw away the pin; Escape kept the chosen photo | Escape only closes a form when pressed inside it, clears the photo like Cancel, and returns focus to the button |
| "Use my current location" outside Utah still moved the map there | The map only moves when the pin was placed |
| Phone: "Place a pin" scrolled the map under the header; "Show" / "Show on map" seemed to do nothing | `scroll-margin-top` on the map; those buttons scroll up to the map first |
| Long words in report notes, herd names and the queue ran across the map | `overflow-wrap: anywhere` |
| Non-image or empty photo files showed a broken preview with no warning | Refused when chosen |
| Share links like `map.html?lat=&lng=` opened in the Gulf of Guinea | Empty or impossible values are ignored |
| The stats line didn't count a herd added or removed until a reload | Stats are redrawn after herd changes |
| The "Expert verification" heading was crammed under the "Share and download" fold | Its own gap and line |
| 1–2 letter searches did nothing; old results stayed after clearing the box | Message, and results hide when the box is cleared |
| Queue showed "Size: undefined" for unexpected values | Shows the value or "not given" |
| Accessibility: the expert note box had no label and all Verify/Reject buttons had the same name; the review list dropped keyboard focus after each redraw; review tabs ignored the arrow keys | Labels and names, focus restored to the current row, left/right arrows move between tabs |

## Not changed (left for later)

All of these were fixed afterwards: see [qa-leftovers.md](qa-leftovers.md).

Placing a report pin with the keyboard only (it needs GPS, a photo or a click); Leaflet's buttons ignoring Space; the "Your sighting" label sitting a little above the pin; no hint that the review tabs scroll sideways on a phone; demo mode not rounding report locations (the live database view does).

## How it was checked

- **New test:** `tests/map-fixes.check.js` passed 22/22 in Chromium (Playwright), in demo mode, in the America/Denver time zone with the clock at 8:30pm on 2026-12-08. It covers both experts deciding the same report from two tabs, the downloaded CSV, the compass angle measured against the map, and the phone layout.
- **Older tests:** `map-usability` 20/20, `delete-rejected` 13/13, `cows` 14/14, `risk-fixes` 7/7, `feedback-fixes` 18/18, `small-features` 18/18, `bug-fixes` 6/6, `translate` and `neighborhood-fixes` all passed, `mobile-menu` 6/6 links on top.

Screenshot: [phone, after pressing Show in the expert list](../testing/map-phone-show.png).
