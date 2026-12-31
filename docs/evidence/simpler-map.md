# Evidence: a simpler map

Date: 2026-12-31. Branch: `feat/simpler-map`. No SQL.

## Request

The team said the map was too confusing.

## What was confusing

A phone-size and desktop review of `map.html` found:
- **Six visual signals on every dot:**
  - four colours: red, blue, grey and orange;
  - small or large;
  - a solid or dashed outline;
  - faded (old);
  - hollow (gone);
  - a black outer ring (treated).
  The cows, herd rings and photo pins were on top of that.
- **Most of the 2,083 dots were grey** ("not identified to subspecies"), so the map looked like grey noise and the red ones were hard to find.
- **The key was hidden** behind a Legend button. It had thirteen entries.
- **Technical words:** "subsp. *australis*", "Type unknown (not identified to subspecies)".
- **The side panel had eight sections,** one after another.

## What changed

- **Three colours only,** shown as chips across the top of the map:
  - 🔴 Invasive · 🔵 Native · ⚪ Not sure which kind.
  - The last chip covers records nobody identified to subspecies and community reports marked "not sure" (`data-also="unsure"`).
  - Each chip shows how many records of its kind pass the other filters.
  - Tapping a chip hides or shows that kind. The chips are the kind filter, and downloads follow them.
  - With every chip off, a message under them says how to bring them back.
- **Grey dots are quieter:** smaller and lighter, and drawn under the red and blue ones.
- **Community reports are pins** in their kind's colour, with a ✓ once an expert verified them. They used to be large dots with a solid or dashed ring.
- **Older records and gone sites are hidden by default.** Switches under **Filters** bring them back, still drawn faded or hollow.
  - The counts line says how many older records are hidden.
  - Filter choices are stored under a new key, `phragMapFilters`, so everyone starts from the new defaults once.
  - "Show it" links (from "already on the map near here" and the near-me alert) still open a hidden record by showing that one dot.
- **No treated ring.** A **Treated** line in the popup says what was done and when.
- **Popups read top-down:**
  1. a big title (the kind);
  2. one line: verified or waiting, date seen, county, source;
  3. the **Suitable for cows?** card;
  4. last check and treatment;
  5. **More details** (folded): what it was recorded as, dataset, size, notes, links;
  6. the site history, which keeps **Add a check** and **Log a treatment**.
- **Popups open below the search box and the chips.** leaflet-rotate ignores Leaflet's auto-pan padding, so `map.js` measures the open popup and pans the map itself.
- **The panel starts with two big buttons:** **📍 Report Phragmites** and **🧭 Find Phragmites near me**. Everything else is folded, with the same content as before: Filters, Map layers (photos, herds, grazing range, land managers, BLM allotments, the herd list), This time of year, Tools (measure, share, download), and About this data.
- **How to read this map** replaces the legend:
  - three short points (the colours, pins and ✓, what tapping does) and a **Got it** button;
  - it opens by itself on the first visit in a browser, and after that from the **?** button at the bottom right;
  - on a phone it leaves out the extra line, so **Got it** stays in view;
  - on touch screens, the "drag to move" tip shows after it's closed.

## Tests

- **New `tests/simpler-map.check.js`** (Chromium, desktop and phone, demo mode, map services blocked) checks:
  - the chips, their counts and filtering;
  - the "Not sure" chip covering two kinds;
  - the nothing-shown message;
  - only three dot colours;
  - older and gone records hidden by default and brought back by the switches;
  - pins, the ✓ and pin colours;
  - no treated rings;
  - the popup order, the folded More details, the Treated line, and the popup clearing the chips;
  - the two buttons and five folds;
  - the CSV download following the chips;
  - phone fit, with no sideways scroll;
  - the help box opening once, ?, Esc, and Got it in view on a phone.
- **Older tests updated for the new controls:**
  - they open the folded section before using a control in it (`unfold()`);
  - the legend checks moved to How to read this map;
  - report checks use pins instead of radius-9 dots;
  - the button text is new;
  - `tests/site-timeline.check.js` expects no ring.
- **Whole suite (all 37 checks, demo mode, scratch server):**
  - 29 passed with four checks running at once;
  - the 8 that timed out under that load passed when re-run two at a time, except one;
  - that one, `qa-leftovers` "Space presses the map's zoom button", used a fixed 600 ms wait and now waits for the zoom to change.

## Screenshots

Saved by the test to `OUT_DIR`:
- `simpler-map-first-visit.png`
- `simpler-map-popup.png`
- `simpler-map-desktop.png`
- `simpler-map-phone.png`
