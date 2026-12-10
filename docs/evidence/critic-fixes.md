# Evidence: fixes from the critical review

Date: 2026-12-10. Branch: `fix/critic-findings`.

A critical review agent explored the site, in demo mode locally and the live site as a visitor. It reported 12 bugs, a list of visual problems, and content suggestions. This change fixes every code-side bug and the visual problems that are in the code. Content (wording, typos, photos, sources) is saved through **Edit page** and is left to the team. No database change is needed.

## Bugs fixed

1. **Review dashboard keys acted on the wrong report.** V, R, U and X used the report that was highlighted earlier, not the one with keyboard focus. Tabbing to a row now shows that report in the detail panel (`review.js`, a `focusin` on each row, without redrawing the list), so the keys act on what is focused and shown.
2. **Map dead when unpkg.com is blocked.** Leaflet, its CSS and leaflet-rotate now fall back to the same versions on jsDelivr (`map.html`, `review.html`, `community.html`). If both are blocked:
   - the map says it couldn't load, and the "Place a pin" button is hidden;
   - the review dashboard and the Neighborhood composer work without their small maps.
3. **Couldn't drop a pin on top of record dots, and clicking the pin deleted it.** While a report or herd form is open, the map gets a `picking` class: record dots let clicks through, and the cursor is a crosshair. Clicking the pin no longer deletes it. Click elsewhere or drag the pin to move it.
4. **"Inside Utah" was a rectangle**, which took in Wyoming's corner and part of Arizona. A shared `window.phragUtah.contains()` in `geocode.js` uses Utah's real outline, with about 1 km of slack for GPS error. It covers map reports, herds and Neighborhood photos. The database still checks only the outer box.
5. **Back on a phone left the review dashboard.** Opening a report on a phone adds a history entry, so Back closes the report.
6. **"Verify 1 reports?"** now says "1 report".
7. **Number boxes accepted any text.** Save refuses anything that isn't a number like 12, 1,200 or 100+ and says why. A box with text in it no longer counts as filled in.
8. **The report date had no lower limit.** Report and herd dates can't be before 2000.
9. **All filters off left an empty map with no explanation,** including after a reload. A message says why, and the filters open.
10. **PNG photos gave no location feedback in Neighborhood.** The "lite" photo reader reads only JPEG. PNG and WebP now say straight away that they have no location saved, and a failed read says the same.
11. **Translation damaged names.**
    - "FIRST LEGO League" and "Phragmites australis" are now kept as names, even in editor-saved text (`translate.js` wraps them, with their spaces, so they don't run into the next word).
    - The Problem paragraph now starts "Common reed (*Phragmites australis*) has…", which Google translates cleanly.
    - The diagram's labels are now HTML over the drawing, so they get translated. Google skips SVG text.
12. **The garbled data-failure message** ("…from iNaturalist failed to load, GBIF failed to load + 0…") now says "iNaturalist records and GBIF records couldn't be loaded. Reload the page to try again."

## Visual problems fixed

- **Expert cards:** a card with no photo shows a placeholder circle, so the names line up.
- **Diagram labels:** at least 12.8px at every width (they were about 10px on phones and tablets). They wrap instead of overlapping.
- **Map popups:**
  - long notes scroll inside a popup at most 260px tall;
  - popup links are the site's green.
- **Map stats line** reads as a sentence: "1,997 public records from iNaturalist and GBIF (updated Dec 7, 2026) · no community reports yet." There are no ISO dates and no "+ 0".
- **Phone editor bar** is one 60px row. The Members link is hidden on phones; it's in the menu as My account.
- **Small controls:**
  - review checkboxes are 22px on phones;
  - legend headings and the legend cow are larger.
- **Naming:**
  - "Colour" became "Color";
  - the CSV and GeoJSON credit says "Phragmites Project", like the rest of the site.

## How it was checked

- **New test:** `tests/critic-fixes.check.js` passed 33/33 in Chromium (Playwright), in demo mode. It covers:
  - every bug above;
  - the diagram at 1280, 768, 375 and 320px;
  - unpkg blocked, and unpkg plus jsDelivr blocked;
  - Spanish through Google Translate (needs internet).
- **Older tests:** all passed. These were:
  - `qa-leftovers` 29/29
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
- **Updated tests:**
  - `cows` now expects the expert photo placeholder instead of a hidden slot;
  - `small-features` expects the new credit name.

Screenshots: [diagram on a phone](../testing/critic-diagram-375.png), [expert placeholders](../testing/critic-experts.png), [map when the library is blocked](../testing/critic-map-blocked.png).
