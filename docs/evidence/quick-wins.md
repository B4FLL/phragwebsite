# Evidence: quick wins from the feature list

Date: 2026-12-13. No database change is needed for any of these. The parts below were done on separate branches.

## 1. GIS downloads and Darwin Core (branch `feat/downloads`)

- **Map:** **Share and download** adds **KML** and a zipped **Shapefile**.
  - `map-export.js` builds both in the browser with no library: the Shapefile's `.shp`, `.shx`, `.dbf`, `.prj` (WGS84) and `.cpg` (UTF-8) files, and a plain zip with checksums.
  - They contain the same records and columns as the CSV, including acres and site history.
- **Review dashboard:** **Share verified (Darwin Core)** exports every verified report in Darwin Core columns.
  - It includes exact locations, the subspecies from the reporter's guess, the expert note, the patch size and the acres.
  - It never includes reporters' names or emails.
  - The help box explains how to copy these into EDDMapS's Bulk Data Entry Template. EDDMapS's own columns weren't confirmed, so the site doesn't claim a direct EDDMapS format.
- **How it was checked:** `tests/gis-downloads.check.js` passed 13/13 in demo mode. It checks that:
  - the KML parses as XML, with one placemark per shown record (1,999), `lng,lat` order, `&` and `<` escaped, and colors by kind;
  - the zip holds all five files with correct checksums;
  - **pyshp, a separate Shapefile reader, opens the Shapefile**: 1,999 points, the acres and history fields present, and the community report's acres and treatment text intact;
  - the Darwin Core file has only verified reports, the right columns, exact coordinates, the subspecies, the expert note and the acres, and no name or email.

## 2. "Not sure which kind?" checklist and "This time of year" (branch `feat/id-helper-seasons`)

- **Checklist** (`id-helper.js`): five questions taken from the Identify page's traits. Stems and leaf sheaths count 2 points, the others 1. It gives a hint only when one side leads by 2 or more; otherwise it says "can't tell" and suggests Not sure, so it can't nudge people toward a confident wrong answer.
  - It's on the Identify page.
  - It's also folded inside the map's report form, where **Use this answer** fills in the guess and the answers are added to the notes for the expert.
- **This time of year:** a box in the map panel for the current season, with the others folded. It uses only facts the home page already cites.
  - **Winter:** stems and seed heads standing, sheaths that stay on, dead stems mowed after herbicide.
  - **Spring:** high protein in young shoots, water lowered by May 1, grazing from May at 2–3 ft.
  - **Summer:** poorer feed later, cows off by mid-July to early August before herbicide.
  - **Fall:** herbicide works best on regrowth.
- **How it was checked:** `tests/id-seasons.check.js` passed 16/16 in demo mode. It checks that:
  - the Identify page has all five questions;
  - the scoring is right: stems alone lean invasive, stems against height is too close to call, stems against sheaths can't tell;
  - **Use “Native”** fills in the guess, the answers are added to the saved notes, and the checklist resets for the next report;
  - the right season shows for December, July, October and April (with a fixed browser clock), with the other three folded;
  - the checklist fits a phone screen, and there are no page errors.
- Screenshots: [testing/id-checklist-form.png](../testing/id-checklist-form.png), [testing/seasons.png](../testing/seasons.png)

## 3. Measure an area and estimate costs (branch `feat/area-cost`)

- `area-tool.js` lets people outline an area by clicking corners, or by panning and pressing **Add the center of the map** with the keyboard. It shows:
  - the acres and hectares (spherical polygon area);
  - the records shown on the map inside the outline, by kind, with how many were treated or last checked as gone;
  - a cost line for each method in the home page's comparison table. Costs are read from `index.html` and overridden by saved edits in `site_content`. Only per-acre costs are multiplied by the area.
- **How it was checked:** `tests/area-tool.check.js` passed 16/16 in demo mode. It checks that:
  - a 0.01° square at 40°N measures 949,215 m², within 0.1% of the expected value;
  - the cost reader picks out "$100 per acre", "$80–120 per acre" and "$1,200 an acre", and ignores per-AUM, per-collar and no-number costs;
  - clicking four corners gives about 235 acres and counts the report inside, mowing comes to about $23,540, and grazing, collars and herbicide are quoted;
  - Undo, Done, Start over, keyboard outlining, and stopping when a report is started all work;
  - a cost changed with Edit page (a range) and an added fifth method are used;
  - there are no page errors.
- Screenshot: [testing/area-tool.png](../testing/area-tool.png)
- **Caught by an older test:** `critic-fixes` blocks both map CDNs, and with the map library missing the area tool raised a second error ("map is not defined"). It now checks for Leaflet before touching the map. All 23 checks pass.
