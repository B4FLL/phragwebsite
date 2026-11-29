# Evidence: map fixes from the "real person" test

Date: 2026-11-29. Branch: `map-usability`, built on `feedback-fixes`.

Two AI agents used a local test copy of the map in demo mode:
- an everyday visitor, on a phone and then a laptop;
- a first-time expert.

Some of what they reported came from the test setup, not the site:
- I typed the four sample reports' coordinates by hand and got them wrong.
- The phone and laptop used separate test browsers, so their demo data didn't carry over between them.
- The "Demo mode" banner appears only in the test copy.

Those were not changed. The test browsers and sample reports were deleted afterwards. Nothing was written to the live database. A read-only check of the public map data after the test returned no reports.

## What changed, as a visitor or expert sees it

| Found in the test | Fix |
|---|---|
| Popups on a phone opened behind the search bar, hiding what the dot is | Popups now move the map so they open below the search bar |
| Your report pin looked the same as the search pin | Your pin is orange and labelled **Your sighting** |
| On a phone, "Place a pin" said "Click the map" while the map was off screen | On a phone it scrolls up to the map, says "Tap the map above", and after the pin is placed says "Scroll down to fill in the details" |
| Address search listed the same place twice | Duplicates are removed |
| The gesture tip covered the opened legend | Opening the legend hides the tip |
| Patch sizes in m² meant nothing to the visitor | Each has an everyday comparison: a parking space, a classroom |
| A plain "Thank you!" browser pop-up, with no idea what happens next | A panel explains where the report shows, that an expert will check it, and that they can also tell the land manager or county weed control office |
| No photos on reports | Optional photo. It's re-saved without hidden data, and the location saved in it places the pin. Only experts see it, on the review page. It's deleted with the report |
| No way for an expert to ask the reporter for more | Optional email, seen only by experts, with an **Email the reporter** link that opens a ready-made email |
| Reviewing was buried at the bottom of the map panel | Experts get a **Review reports (N waiting)** shortcut under the map title |
| An expert's typed note was lost on reload | Unsaved notes are kept in that browser until a decision is saved |
| Nearby records were off screen on the review map | The review map shows the whole 1 km circle the "nearby" count uses, outlined |
| The review list was cut off on a phone | The page fits the screen. Long notes end with … |

## Database

The photo and email need `supabase/report-extras.sql`, run once after `members.sql`. It adds:
- two columns on `reports`;
- a private `report-photos` bucket (JPEG only, 5 MB each);
- upload rules that need no sign-in, capped at 60 photos per hour across the site;
- read and delete rules for experts only.

The public map's `public_reports` view lists its columns by name, so it never shows the photo or the email.

**Until the SQL is run,** reports still save without the extras, and the reporter is told so. This is checked with a fake database.

## How it was checked

- **New test:** `tests/map-usability.check.js` passed 20/20 in Chromium (Playwright) against `tests/serve.py`. It covers:
  - the phone visitor flow;
  - popups clear of the search bar;
  - the expert shortcut, photo, email link, kept notes and review map zoom;
  - the review page fitting a phone;
  - a fake database: the photo is uploaded under a random `.jpg` name, and the report is saved without extras when the new columns are missing.
- **Older tests:** all passed on the same branch:
  - `feedback-fixes` 18/18;
  - `delete-rejected` 13/13;
  - `risk-fixes` 7/7;
  - `bug-fixes` 6/6;
  - `small-features` 18/18;
  - `cows` 14/14;
  - `mobile-menu` (6/6 links on top).
- **Screenshots:** checked by eye: the orange pin with its label and the phone tip, and the thank-you panel, which lands below the sticky header.

## Not checked

- `report-extras.sql` against the real database (there is no local Postgres). In particular, the upload cap counts files in `storage.objects` from a security-definer function, and that hasn't been tried on Supabase. If uploads fail, the report is still sent without the photo. After running the SQL, file one test report with a photo and an email, check it on the review page, then reject it and use **Delete forever**.
- Reading the location from a real phone photo. The code is the same as on the Neighborhood page, but it wasn't tried here.
- Real phones.
- The privacy page now mentions the photo and email. A coach should read it.
