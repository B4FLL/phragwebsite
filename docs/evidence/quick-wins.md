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
