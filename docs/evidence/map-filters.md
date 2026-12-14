# Evidence: map filters (county, years, status) and "What to do first"

Date: 2026-12-14. Branch: `feat/map-filters`. No SQL changes.

## Request

From the user's wish list, they picked "Map filters + first-steps guide":
- filters for county, year and status on the map;
- a short "what should I do first?" guide by patch size: safety first, who to contact, and what not to do.

## What changed

- **County data:** `data/utah-counties.json` holds Utah's 29 counties, 17 KB, with only the name and FIPS code kept.
  - Source: the US Census Bureau's 1:20,000,000 cartographic boundary counties, taken from the `geojson-counties-fips.json` copy in plotly/datasets.
  - It was filtered to state 49 and rounded to 4 decimals.
  - The outlines are simplified, so a dot within about a kilometer of a county line can count for the next county. The README and the filter panel both say so.
- **Map filters**, under **Filter what's on the map**:
  - **County:** picking one outlines it with a dashed line and zooms the map to it.
  - **Seen from / to:** the years are built from the records' dates, and a backwards range is swapped.
  - **Status:** verified, or waiting for an expert (community reports); treated; last check found none.
  - A count line ("Showing N of M records" or "No records match these filters") and a **Clear** button.
  - Picking years also shows old records, and "Last check found none" also shows hollow sites, even if those checkboxes are unticked.
  - These choices aren't remembered between visits; the checkboxes still are.
- **County everywhere:** each popup has a County row, and CSV, GeoJSON, KML and shapefile downloads gain a `county` column. Downloads follow all the filters.
- **What to do first** (`identify.html#first-steps`), linked from the map's thank-you panel. It covers four steps, advice by patch size, and a landowner section.
  - **Four steps:** stay safe; report it; don't cut, pull, dig or mow it (plus clean seeds off gear, and crews bag seed heads); tell the county weed department and USU Extension.
  - **By patch size:** small, medium and large patches.
  - **Landowners:** fall herbicide timing (source [1]); only water-labeled herbicide near water, applied by a licensed applicator; follow-up checks with the calendar reminder; private reports.
  - Every text has its own `data-edit` key, and the links sit outside the editable text.
  - The USU Extension offices link (`https://extension.usu.edu/locations`) was checked: it loads and lists all 28 county offices.
  - The Utah Department of Agriculture and Food site refused automated fetches. Its county weed list couldn't be checked, so it isn't linked, and the guide says "your county's weed control department" instead.
  - Only the fall-timing sentence comes from the site's cited sources. An HTML TODO asks the team's experts to confirm the rest.
  - This guide replaces the Identify page's short "Please don't cut or pull" paragraph, which it covers.

## How it was checked

- New `tests/map-filters.check.js`, **25/25**, run in demo mode with three made-up reports and two site events.
  - **Counties:**
    - the list has 29 counties;
    - Salt Lake City, Provo, St. George, Logan, Moab and Vernal land in the right county, and Reno in none;
    - 100% of the records get a county.
  - **County filter:**
    - Box Elder shows only its 215 records, outlined and zoomed;
    - the count line is right and popups name the county;
    - the CSV download has only those rows, with the `county` column.
  - **Clear, years and status:**
    - **Clear** resets everything;
    - the year lists run from this year back to the oldest record;
    - 2010–2012 shows only those years, even with old records unticked, and a backwards range is swapped;
    - each status shows the right reports, and "last check found none" works with its box unticked;
    - "No records match" is shown when nothing matches, and the filters combine;
    - none of these choices survive a reload.
  - **Guide:**
    - the thank-you panel links to it;
    - it has every section, 20+ unique `data-edit` keys and no links inside editable text;
    - both links are there, and it fits a 375 px phone screen;
    - no page errors.
- The full suite: all 31 `tests/*.check.js` files exit 0 (558 PASS lines).

Screenshots: `map-filters-county.png`, `map-filters-status.png`, `map-filters-guide.png`.
