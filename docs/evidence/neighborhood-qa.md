# Evidence: Neighborhood fixes from the QA pass

Date: 2026-12-08. Branch: `fix/neighborhood-qa`.

A tester went through the Neighborhood page, sign-in and moderation in demo mode and reported 19 issues. Nothing serious was found: no script injection, no leaked emails, no exact locations shown when they shouldn't be. This branch fixes the bugs and the quick usability problems.

## Fixed

| Problem | Fix |
|---|---|
| The date a photo was taken was never read from it (the `lite` exifr build throws on a tag list, and the error was swallowed) | `exifr.parse(file)` with the default tags (`community.js`) |
| "Date taken" defaulted to tomorrow on Utah evenings (it used the UTC date) | `localDate()` uses the visitor's own date |
| A name or comment of only spaces was accepted (the live database would refuse it with no reason given) | Checked after trimming, with "Please type your name / a comment" |
| A link to one photo (`#post-…`) put its author line under the sticky header | `scroll-margin-top` on `.post` |
| Very long words or pasted links ran off the card and were cut off | `overflow-wrap: anywhere` on names, captions, comments and report lines |
| Hiding a comment didn't ask first and didn't update the Hidden items count | Asks, then refreshes the panel |
| Deleting your own comment happened at once | Asks first, like deleting a photo |
| Comment fields had no labels for screen readers; opening the composer didn't move focus; Escape didn't close it | `aria-label`s, focus on the photo field, Escape closes it and returns to Share a photo |
| "0 of 0 photos" on an empty feed with a filter | Shows "0 photos" |
| A 1–2 letter address search did nothing | Says "Type at least 3 letters" |
| A non-image file showed a broken preview | Refused straight away with a message |
| The composer said "Experts always see the exact spot", but nobody sees it on the site (the public view rounds for everyone) | Wording now says everyone sees it rounded (`community.html`, `README.md`) |
| Members page: the demo message stayed after Sign out; the "local preview" email note showed in demo mode | Cleared on Sign out; note only shown when an email would be sent |

## Not changed (left for later)

All of these except demo-only storage were fixed afterwards: see [qa-leftovers.md](qa-leftovers.md).

Sign-in links on the Neighborhood page go to the Members page, whose wording targets the team; reporting uses the browser's built-in `prompt`/`alert`; restoring a comment whose photo is still hidden gives no feedback; hiding or restoring redraws the feed and closes open comment panels; photos show dates as `2026-10-30` while comments show `Nov 2, 2026`; demo-only storage limits. The map's report and herd forms have the same UTC date bug; that is being fixed with the map findings.

## How it was checked

- **New test:** `tests/neighborhood-fixes.check.js` passed 20/20 in Chromium (Playwright), in demo mode, in the America/Denver time zone with the clock set to 8:30pm on 2026-12-08. It uses a real JPEG with an EXIF date and GPS position.
- **Older tests:** `small-features` 18/18, `bug-fixes` 6/6, `risk-fixes` 7/7, `feedback-fixes` 18/18.

Screenshot: [long words wrapping at 375px](../testing/neighborhood-long-words.png).
