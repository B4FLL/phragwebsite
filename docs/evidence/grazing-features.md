# Evidence: home page grazing evidence, journey and impact

Date: 2026-11-30. Branch: `grazing-features`, built on `visual-polish` and `professionalism`.

The user approved these from the brainstorm list (numbers 1, 2 and 6). A fourth, a "try a virtual fence" simulation, was started and then turned down by the user, so it was removed before committing.

## What changed, as a visitor sees it

| Section | What it shows | When it shows |
|---|---|---|
| **Does grazing work?** (after Our Solution) | "Partly": three fact cards (67% less Phragmites, it grows back, cows eat it young), where grazing fits in a plan (lower the water, graze May to mid-July, herbicide in the fall, replant), a table comparing herbicide, mowing, grazing and virtual fence collars, and three linked sources. On phones the table becomes one card per method. | Always. Every number comes from a source listed under it. See [research/cow-herds.md](../research/cow-herds.md). |
| **Our journey** (after Experts) | A timeline of steps: when, what we did, who we talked to, what we learned, what we changed | Hidden until a step is filled in with Edit page. Empty fields within a step stay hidden. |
| **What we've done so far** (before Our Team) | Live counts: sightings reported, sightings checked by an expert, Neighborhood photos, herds. Typed-in numbers: presentations given, people reached, experts consulted | Each number only when it is above zero or filled in. The whole band is hidden until one shows. |

All text in the new sections can be changed with Edit page. Only change a grazing number if a source supports it.

The live counts read the same public views as the map and Neighborhood pages (`public_reports`, which already leaves out rejected reports, `public_posts` and `cow_herds`). No database change is needed.

## How it was checked

- **New test:** `tests/grazing-features.check.js` passed 14/14 in Chromium (Playwright) in demo mode against `tests/serve.py`. It covers:
  - the facts and the table;
  - that every `[n]` has a linked source;
  - that Our journey and the impact band stay hidden when empty;
  - the counts with demo data: rejected reports and hidden photos left out, zero herds hidden;
  - the hints editors see in edit mode;
  - no sideways scrolling on a phone.
- **Older tests:** all passed on this branch:
  - `feedback-fixes` 18/18;
  - `map-usability` 20/20;
  - `small-features` 18/18;
  - `cows` 14/14;
  - `bug-fixes` 6/6;
  - `risk-fixes` 7/7;
  - `delete-rejected` 13/13;
  - `mobile-menu`: 6/6 links on top. Its "zoom control covered" line was already there before this branch.
- **Screenshots** were checked by eye: [the grazing section](../testing/grazing-desktop.png) and [the impact band with demo data](../testing/impact-desktop.png).

## Not checked

- The live counts against the real database. The code uses `count: "exact", head: true` on public views visitors can already read.
- Editing the new fields as a real editor. Edit mode was imitated by adding the `editing` class.
- **An expert has not checked the grazing section.** The team should ask USU Extension before presenting it.
