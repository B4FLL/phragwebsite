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
