# Evidence: life-stage photos on the Identify page

Date: 2026-12-29. Branch: `feat/life-stage-photos`. No SQL changes.

## Request

Team feedback: "More pictures of beginning, middle and end of Phragmites life."

## What changed

- **How it changes through the year** (`identify.html#life-stages`), between the comparison cards and the checklist: four photos, each with a stage name, one sentence and a credit line.

| Stage | Photo | Photographer, place, date | License |
|---|---|---|---|
| Beginning: spring to early summer (dense green stand) | `images/life/spring.jpg` | Kaden Slone, Hooper, June 2024, [iNat 226310589](https://www.inaturalist.org/observations/226310589) | CC BY |
| Middle: late summer (plumes) | `images/life/summer.jpg` | Curtis Hansen, Draper, September 2022, [iNat 135470229](https://www.inaturalist.org/observations/135470229) | CC BY |
| Late: fall (seed heads) | `images/life/fall.jpg` | Reva Cork, South Salt Lake, October 2021, [iNat 99829250](https://www.inaturalist.org/observations/99829250) | CC BY |
| End: winter (dry stalks) | `images/life/winter.jpg` | Kate Harper, St. George, December 2021, [iNat 103875421](https://www.inaturalist.org/observations/103875421) | CC0 |

- **How the photos were chosen.** These were picked from iNaturalist's API.
  - The search covered research-grade observations in Utah identified as the invasive subspecies (*Phragmites australis australis*, taxon 556361), with photos licensed CC0 or CC BY. That gave 17 observations.
  - All 40 of their photos were laid out on one sheet and four were picked by eye.
  - The photos were shrunk to 640 px on the long side with `sips` (466 KB for all four) and are lazy-loaded.
- **Credits:** CC BY requires credit, so each photo has the photographer's name, a link to the observation, the place, the date and a license link. The credits aren't editable; the captions are (`life-heading`, `life-intro`, `life-N-title`, `life-N-text`).
- **Why the photos aren't editable:** the in-page editor has no way to keep a built-in photo as the default (a photo slot with nothing saved is empty). To use the team's own photos, replace the files and the credit lines.
- **Map:** the report form's "What do the plants look like now?" now links to the photos (in a new tab, so the half-filled report isn't lost).

## How it was checked

New `tests/life-stages.check.js`, **13/13 PASS**, in demo mode. It covers:
- the four photos, all loaded, in order from beginning to end;
- each photo has a credit with observation and license links, and a description (alt text);
- one row on desktop and one column on phones, with no sideways scroll;
- under 600 KB in total;
- captions are editable and credits are not;
- the report form's link opens in a new tab.
