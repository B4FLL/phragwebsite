# Evidence: better reporting (plant stage, landowners, "already on the map")

Date: 2026-12-14. Branch: `feat/better-reporting`. Changes `supabase/schema.sql` and `supabase/site-history.sql` (the same `public_reports` view in both).

## Request

The user pasted a wish list of features. Most of it already existed. They picked "Better reporting": plant stage, an "I'm a landowner" option that keeps the spot private, and duplicate or nearby detection.

## What changed

- **Plant stage** (optional): green, flowering, fluffy seed heads, or dry brown stalks.
  - It's public in the dot's popup ("Looked like"). Experts see it in the map queue and on the review dashboard, and it's in the review spreadsheet.
- **"I own or manage this land"**: tells experts who reported the plant. It is never public.
  - Ticking it offers **Keep this report off the public map**.
  - A private report is left out of `public_reports`, so only experts see it, exact location included.
  - The review dashboard says "Don't share the exact spot", and **Share verified (Darwin Core)** leaves private reports out and says how many.
  - If the database doesn't have the new columns yet, the site refuses to send a private report rather than publish it. The landowner is told to untick the box or try later.
- **"Already on the map near here"**: when the pin lands within 150 m of a record, the form says so, with the distance, source and year. Community reports count within about 1 km, because their public spot is rounded.
  - A **Show it** button opens that record, so the reporter can add a check to it.
  - Sending anyway is still fine: a new report shows the patch is still there.
- New columns: `plant_stage` (checked against the four values), plus `landowner` and `private` (default false). The new fields are sent only when used, so an older database still takes ordinary reports, and the reporter is told the stage couldn't be saved yet.

## How it was checked

- **Database** (PGlite, same harness as the earlier SQL work): **9/9** passed.
  - Reports with and without the new fields are accepted, and an unknown stage is refused.
  - The public view leaves out the private report and has no `landowner` or `private` columns, but shows the stage.
  - Experts see the private report, and the view is still read-only.
  - The attack, site-history and gaps suites still pass, and the combined nine-file script runs twice on a fresh database and on top of today's.
- **Website**: new `tests/better-reporting.check.js`, **17/17** passed.
  - **Demo mode:**
    - the nearby note, 50 m from an iNaturalist record, with Show it;
    - no note far from everything;
    - the private box shows only for landowners and clears when unticked;
    - a private report is saved but not on the public map, and the reporter is told;
    - a public report's popup shows the stage;
    - the expert queue and review dashboard show the landowner details;
    - Darwin Core leaves out the private report.
  - **Fake older database:** a private report is not sent without its privacy, and a normal report goes through with the "plant stage couldn't be saved" note.
- The full suite: all 29 `tests/*.check.js` files exit 0 (503 PASS lines; `mobile-menu.check.js` prints counts instead of PASS).

Screenshot: `better-reporting-review.png`.
