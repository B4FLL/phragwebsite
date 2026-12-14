# Evidence: "Phragmites near me" on iPhones and with location blocked

Date: 2026-12-14. Branch: `fix/nearby-iphone`. No database changes.

## Report

A friend tried **Start following me** on an iPhone in Brave. He said it "clicked it a hundred times nun popped up", that it won't show your location "if there is a location blocker", and that it "doesn't notify his phone, it just says it in app".

## What was wrong

- **The message was off screen.** Reproduced on an emulated iPhone 13 (WebKit, location not allowed):
  - On phones, Start scrolled the page up to the map first.
  - The browser then refused location, and the panel printed "Location is blocked…" under the button. That was about 990 px down a 664 px screen.
  - The button went back to "Start", so every tap looked like nothing happened.
- **No help for blockers.** A blocker that never answers left "Finding you…" up forever. The message didn't say where to turn location on, which on iPhone is in Settings, per browser.
- **No sound on iPhone.** iPhones only play sound that a tap started. The beep's sound system was first created by an alert, long after the tap, so it stayed silent.
- **Notifications on iPhone.** Every iPhone browser is Safari underneath. A web page there can't vibrate, and it can only notify when it was added to the Home Screen and opened from there. The site had no web app manifest, so even that route opened a plain bookmark. The page didn't explain any of this until someone ticked the box.

## What changed (`nearby.js`, `map.css`, `manifest.webmanifest`, `icons/`, every page's `<head>`)

- Problems show in a highlighted box right under the button and are scrolled into view. The page scrolls to the map only once the location is found.
- The steps match the device:
  - iPhone: Settings > Privacy & Security > Location Services > your browser > While Using the App, or in Safari aA > Website Settings.
  - Android: quick settings, then the site's Location permission.
  - A computer: the icon left of the address.
- Every message mentions that privacy apps, VPNs and extensions can block or fake location.
- If nothing answers within 15 seconds, the page says location may be off or blocked.
- "Position unavailable" (code 2) asks to turn on GPS or step outside, and keeps trying.
- The tap on Start switches the sound on (a silent moment, which iPhones need). Alerts now beep three times.
- On iPhone, the notification box is greyed out with the Home Screen steps, and the sound option says "Beep" instead of "Vibrate and beep".
- `manifest.webmanifest` (opens the map, standalone) and icons from `favicon.svg` (180, 192, 512 px) are linked from every page. **Add to Home Screen** now gives an app that can ask for notifications on iPhone.

What a website still can't do: alert with the phone locked or the browser closed. That needs a phone app, as the README says.

## How it was checked

- New `tests/nearby-phones.check.js` (Playwright, WebKit iPhone 13 and Chromium Pixel 7): **16/16** passed:
  - **iPhone, location blocked:** the message is fully on screen right away, with the iPhone steps (naming Brave) and the blocker note, and pressing Start again shows it again;
  - **a blocker that never answers:** "Finding you…", then after 15 seconds the explanation, on screen;
  - **iPhone, location allowed:** the notification box is greyed out with the Home Screen steps, "Beep" without vibration, it follows you, the map comes into view once found, the sound is switched on by the tap itself, and the manifest and icons load;
  - **Android, location blocked:** on screen, with Android steps, and notifications still offered.
- The same check on the old code fails 8 times, including "the message is on screen" and "the sound was switched on by the tap". That confirms it reproduces the report.
- `tests/nearby.check.js` still passes after one wording update to the "blocked" message.
- The full suite: all 28 `tests/*.check.js` pass.

Screenshots: `nearby-iphone-blocked.png`, `nearby-iphone-following.png`, `nearby-android-blocked.png`.
