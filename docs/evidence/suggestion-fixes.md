# Evidence: code-side suggestions from the critical review

Date: 2026-12-10. Branch: `fix/review-suggestions`. Follows [critic-fixes.md](critic-fixes.md). No database change is needed.

## Changes

- **Integrity hashes on CDN libraries.**
  - Leaflet (CSS and JS), leaflet-rotate and exifr now load with `integrity="sha384-…"` and `crossorigin="anonymous"` in `map.html`, `community.html` and `review.html`, including the jsDelivr fallback lines.
  - The hashes were taken from the files themselves, and unpkg and jsDelivr serve byte-identical copies, so the fallback passes the same check.
  - supabase-js has no hash. jsDelivr builds its `.min.js` on the fly (unpkg returns "Not found" for that path), so its bytes could change and a hash would break sign-in on every page.
  - **If a library version changes, its hash must change too** (see README).
- **One name for the account page.** The editor bar's link says **My account**, like the menu button. The account page is headed "My account" (tab title "My Account") when signed in, and "Sign in" when not.
- **Hero contrast.** The tan eyebrow above the home page title was 2.8:1 on the lightest green of the hero. It now uses a lighter tan (`#f0dcb4`): 4.7:1 there and 8.9:1 on the darkest green.
- **Plant height.** The Problem section said "more than 4 meters (15 feet)" while the Identify page says "up to about 4–5 m (13–16 ft)". The Problem section now says "up to about 4–5 meters (13–16 feet)". The Problem's facts still need a cited source. That is for the team to add with **Edit page** in Sources.

## How it was checked

- **New test:** `tests/suggestion-fixes.check.js` passed 9/9 in Chromium (Playwright), in demo mode. It checks that:
  - every library tag has a hash, and the libraries still load on all three pages with no integrity errors;
  - the account naming is right, signed in and signed out;
  - the eyebrow contrast, measured from the rendered colour, is 4.71:1;
  - the plant height matches.
- **Older tests:** all passed. These were:
  - `critic-fixes` 33/33, including unpkg blocked, which loads the hashed jsDelivr copies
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
