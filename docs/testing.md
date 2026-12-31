# Testing

The site has no automated test suite. Changes are checked by hand or with one-off Playwright scripts, and each fix gets its own evidence file in [evidence/](evidence/).

## Evidence index

| Date | Fix | Evidence |
|---|---|---|
| 2026-11-19 | Mobile menu hidden behind the map | [evidence/mobile-menu-fix.md](evidence/mobile-menu-fix.md) |
| 2026-11-19 | First batch of small features and bug fixes | [evidence/small-features.md](evidence/small-features.md) |
| 2026-11-21 | Cow herds layer, map legend, expert photos, social links | [evidence/cows-and-herding.md](evidence/cows-and-herding.md) |
| 2026-11-22 | Scan fixes: doubled map records, stale photo count, editor bar over footer | [evidence/bug-fixes.md](evidence/bug-fixes.md) |
| 2026-11-22 | Risk fixes: reject undo, dismiss reports, show more photos, private photos, report limit, edit conflicts, refresh retry | [evidence/risk-fixes.md](evidence/risk-fixes.md) |
| 2026-11-22 | Visual polish: one menu, aligned header, slimmer sign-in bar, folded map panel, site icon | [evidence/visual-polish.md](evidence/visual-polish.md) |
| 2026-11-28 | Experts can delete rejected reports for good (map list and review dashboard) | [evidence/delete-rejected.md](evidence/delete-rejected.md) |
| 2026-11-29 | Fixes from reviewer feedback: current page in menu, invasive count, focus outline, footer, headings, phone map tip | [evidence/feedback-fixes.md](evidence/feedback-fixes.md) |
| 2026-11-29 | Map fixes from the real-person test: report pin, phone flow, thank-you panel, photo and email on reports, expert shortcut, review notes and zoom | [evidence/map-usability.md](evidence/map-usability.md) |
| 2026-11-30 | Visual polish from the web designer's review: stats band, Our Solution drawing, calmer Neighborhood, larger map sidebar text, grouped legend, one content width | [evidence/visual-polish.md](evidence/visual-polish.md) |
| 2026-11-30 | Professionalism pass: page titles and previews, canonical links, one footer with data credits, not-found page, wording | [evidence/professionalism.md](evidence/professionalism.md) |
| 2026-11-30 | Home page: Does grazing work?, Our journey, What we've done so far | [evidence/grazing-features.md](evidence/grazing-features.md) |
| 2026-12-08 | Language picker: translate the whole site, including editors' saved text | [evidence/translate.md](evidence/translate.md) |
| 2026-12-08 | Neighborhood fixes from the QA pass: photo date, Utah date, blank names, long words, comment moderation, labels | [evidence/neighborhood-qa.md](evidence/neighborhood-qa.md) |
| 2026-12-08 | Map and review fixes from the QA pass: Utah dates, CSV longitudes, compass, two experts at once, Escape, phone scrolling | [evidence/map-qa.md](evidence/map-qa.md) |
| 2026-12-08 | Home page, editing and language fixes from the QA pass | [evidence/home-editing-qa.md](evidence/home-editing-qa.md) |
| 2026-12-09 | Two editors adding a box to the same list at once: both boxes kept | [evidence/two-editors.md](evidence/two-editors.md) |
| 2026-12-09 | Smaller QA leftovers: in-page Report form, comment panels kept open, keyboard map pins, label position, review tab hint, photo box labels, 404 account button, grazing sources | [evidence/qa-leftovers.md](evidence/qa-leftovers.md) |
| 2026-12-10 | Critical review fixes: review keys on the focused report, Leaflet CDN fallback, pins on dense dots, Utah outline, number boxes, filters, translation of names and diagram labels, layout fixes | [evidence/critic-fixes.md](evidence/critic-fixes.md) |
| 2026-12-10 | Critical review suggestions: integrity hashes on CDN libraries, "My account" naming, hero eyebrow contrast, plant height matching Identify | [evidence/suggestion-fixes.md](evidence/suggestion-fixes.md) |
| 2026-12-13 | Ask for access and approve it on the website, Members section for editors, Continue with Google | [evidence/access-requests.md](evidence/access-requests.md) |
| 2026-12-13 | Account button said "Sign in" for seconds after signing in, while the role check waited on the database | [evidence/account-label.md](evidence/account-label.md) |
| 2026-12-13 | Site timeline: re-visit checks and treatment log on every map dot, hollow/ringed dots, acres on reports | [evidence/site-timeline.md](evidence/site-timeline.md) |
| 2026-12-13 | Phragmites near me: live location on the map with alerts near invasive Phragmites | [evidence/nearby-alerts.md](evidence/nearby-alerts.md) |
| 2026-12-13 | Neighborhood moderation: new members' photos wait for approval, auto-hide after 3 reports, moderator number on My account, blocking, emails for experts and editors | [evidence/moderation.md](evidence/moderation.md) |
| 2026-12-13 | Quick wins: KML and Shapefile downloads, Darwin Core export, "Not sure which kind?" checklist, This time of year, Measure an area with cost estimates | [evidence/quick-wins.md](evidence/quick-wins.md) |
| 2026-12-13 | Insider safeguards: owners, activity log, read-only views, limits and stamps for editors, experts and moderators | [evidence/insider-abuse.md](evidence/insider-abuse.md) |
| 2026-12-14 | Remaining gaps: random Neighborhood photo names, per-connection report photo limit, hourly activity alerts by GitHub email | [evidence/remaining-gaps.md](evidence/remaining-gaps.md) |
| 2026-12-14 | Phragmites near me on iPhones: location problems shown on screen with steps, sound unlocked by the tap, notification limits explained, Add to Home Screen manifest | [evidence/nearby-iphone.md](evidence/nearby-iphone.md) |
| 2026-12-14 | Better reporting: plant stage, landowner and private reports, "already on the map near here" | [evidence/better-reporting.md](evidence/better-reporting.md) |
| 2026-12-14 | Reminders without email: private status link, Your reports, calendar reminder after a site update, `map.html?site=` links | [evidence/reminders.md](evidence/reminders.md) |
| 2026-12-14 | Map filters (county, years, status) and the "What to do first" guide | [evidence/map-filters.md](evidence/map-filters.md) |
| 2026-12-29 | Team moved to its own page (`team.html`) | [evidence/team-page.md](evidence/team-page.md) |
| 2026-12-29 | "Neighborhood" renamed "Report Phragmites", with two ways to report | [evidence/report-phragmites.md](evidence/report-phragmites.md) |
| 2026-12-29 | Life-stage photos on the Identify page | [evidence/life-stages.md](evidence/life-stages.md) |
| 2026-12-29 | "Is this suitable for cows?" on every map dot, and grazing land layers | [evidence/grazing-card.md](evidence/grazing-card.md) |
| 2026-12-29 | Automatic checks: hold text with rude words, links, emails or phone numbers; refuse, hold or blur inappropriate photos | [evidence/auto-moderation.md](evidence/auto-moderation.md) |
| 2026-12-31 | Simpler map (the team found it confusing): three kind chips, pins for reports, older and gone records hidden by default, folded panel, shorter popups, How to read this map | [evidence/simpler-map.md](evidence/simpler-map.md) |

Screenshots used by the evidence files are in [testing/](testing/). To add an entry, create `evidence/<fix-name>.md` and add a row above.

## Running the Playwright checks

Install Playwright once in a folder outside the project, so `node_modules` doesn't end up in the repo:

```
mkdir ~/playwright-tools && cd ~/playwright-tools
npm install playwright && npx playwright install chromium
```

Then, from the project root, in two terminals:

```
python3 tests/serve.py
NODE_PATH=~/playwright-tools/node_modules TARGET_URL=http://localhost:8000 OUT_DIR=/tmp node tests/mobile-menu.check.js
```

Use `tests/serve.py` rather than `python3 -m http.server`: the built-in server queues only 5 waiting connections and drops the rest when a page opens many at once, which made tests time out at random.

Scripts live in [tests/](../tests/). Each prints its results and saves screenshots to `OUT_DIR`. See the evidence file for how to read the output.
