# Evidence: Phragmites near me (live location alerts on the map)

Date: 2026-12-13. Branch: `feat/nearby-alerts`. No database changes.

## Request

The user asked for "a live tracking system of the user" that "showed phragmites near them and would notify them if it's near".

## What was built

- **Phragmites near me** is a new section at the top of the map panel (`nearby.js`).
- **Start following me** follows the location live with `watchPosition`. The map shows a blue dot and a dashed red ring for the alert distance, and follows you until you drag it; **Back to me** re-centers.
- **The 5 closest invasive records** are listed with distance and direction (for example "150 m south"). Each one opens its popup on the map.
- **When you come within the chosen distance** (100 m to 5 km; the default is 250 m and your choice is remembered), you get:
  - a banner on the map with **Show it** and **Dismiss**;
  - a vibration and a short beep, which can be turned off;
  - optionally, a system notification while the page is in the background. This uses the small `notify-sw.js` service worker, which phones need in order to show notifications. It caches nothing.
- **Alert rules:**
  - Each record alerts once, and again only after you've moved 1.5 × the distance away.
  - Only invasive records count, and sites last checked as gone are skipped.
  - Older records and community reports are labelled. Community reports are shown publicly rounded to about 1 km, so their distance is approximate.
- **The location stays on the device.** Nothing sends or stores it. The privacy page now says so.
- **The limits are stated on the page and in the README:**
  - It only works while the page is open. It keeps the screen on with Wake Lock where supported.
  - iPhones show notifications only for sites added to the home screen.
  - Real background tracking would need a phone app.

## How it was checked

`tests/nearby.check.js` passed **24/24** in Chromium. It runs in demo mode with Playwright's pretend GPS position, and `*.supabase.co` is blocked.

The test picks a real invasive record from the data that has no other invasive record within 8 km. It starts 3 km north, then "walks" toward it:

- The status reads "Nearest invasive record: 3 km south", 5 records are listed, there is no alert, and the map follows.
- At 600 m the distance updates, still with no alert.
- At 150 m the banner appears ("about 150 m south of you (iNaturalist, 2019, older record)"), with one vibration, and the status counts the record.
- Moving to 100 m doesn't alert again.
- **Show it** opens the record's popup and shows **Back to me**.
- With notifications blocked, the box unticks and says the map alert still works. With them allowed, walking away to 1 km and back to 120 m with the page in the background gives one notification and a second vibration.
- Switching to 100 m puts 120 m outside the range, and the choice is saved.
- **No request contains the location.**
- **Stop** clears the dot, the list and the banner.
- At phone width (390 px), **Start** scrolls the map into view below the sticky header and the banner is fully on screen.
- With location blocked, the status explains how to allow it and following stops.
- There are no page errors.

### Found and fixed while testing

- **Distance text:** 999.9 m read "1000 m". It now rounds first and reads "1 km".
- **Banner position:** it was hidden behind the map's search box, so it was moved below it.
- **Phones:** the banner was off-screen because the map sits above the panel. **Start** now scrolls the map into view.
- **Alert label:** the doubled brackets "(2019 (older record))" became "(iNaturalist, 2019, older record)".
- **Test-only fixes:**
  - The first starting point was 670 m from a different record.
  - Headless Chromium always answers "denied" for notifications, so the test sets the answer itself.
  - The phone check measured during the smooth scroll.

The other 25 checks were re-run against these changes.

Screenshots: [nearby-alert.png](../testing/nearby-alert.png) (desktop, alert showing) and [nearby-phone.png](../testing/nearby-phone.png) (phone).
