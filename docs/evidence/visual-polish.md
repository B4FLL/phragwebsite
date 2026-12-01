# Visual polish

## Second pass (2026-11-30): the web designer's points

Branch: `visual-polish`. Source: the "Web designer (6/10)" section of [feedback/2026-11-29-reviewers.md](../feedback/2026-11-29-reviewers.md). Layout and colour only: no wording, features or editable keys (`data-edit`, `data-edit-img`) were changed or removed.

### What changed, as a visitor sees it

| Designer's point | Before | After |
|---|---|---|
| Home: eight sections look the same | Every section was a heading, text and cards in the same pattern | Each heading has a short tan bar above it. The "How our idea works" cards have a green top edge (on the site now) or tan (our idea). The Problem cards have a red left edge |
| Home: stat numbers float with a tiny grey caption | Three left-aligned numbers at the end of "How our idea works" | A full-width pale green band of its own, with the numbers centred, about 64px tall, divided by thin lines, and darker captions. On a phone they stack, one per row |
| Home: Our Solution gets the weakest treatment | One sentence and two cards | Two columns: the sentence and cards on the left, a drawing on the right of a phone setting a dashed GPS fence around a reed patch, with a collared cow inside it. Captioned "How the idea would work. A sketch, not a tested system." On a phone the drawing sits under the cards |
| Home: Team is a large empty band | 70px of padding above and below one sentence, plus space kept for the hidden member cards | Team, Sources and Contact use less padding. A row of cards that are all still hidden takes no space. Sources is in smaller, quieter type |
| Map: sidebar is small grey text | Notes at 13.6px in #5d5b52 | Notes at 15px in #333, the rest of the panel at 15.5px |
| Map: "No herds" text is oversized | 16px, larger than the notes around it | Same size as the notes, in a quiet tinted box |
| Map: the legend has 11 entries in one list | One list | The same 11 entries in three labelled groups: "Colour: which kind", "Size and ring: where from" and "Also on the map" (that last group in one row). It still starts closed on phones and short screens |
| Neighborhood: yellow box in a colour used nowhere else | Bright yellow "Before you post" and demo-mode boxes | Cream with a tan edge, matching the map's "How old is this data?" box. The same cream now replaces the yellow on every note (map demo banner, Members page) |
| Neighborhood: three rows of controls | Two rows of large chips | Smaller chips, and the filter row sits under a thin line, so it reads as "actions" then "filters" |
| Neighborhood: narrower column than the other pages | 680px of content | 720px, the same as the Privacy page |
| One content width | Mixed | 960px for normal pages and 720px for text pages (Privacy, Neighborhood, and the Identify paragraphs), set once in `styles.css` (`--max-width`, `--text-width`) |
| Identify (extra) | Two identical white cards | The invasive card has a red top edge and the native card a blue one, the same colours as the map dots |

Not done: real photos (the team adds them with **Edit page**), and the hero photo.

### How it was checked

- Before and after screenshots of the home, map, Neighborhood and Identify pages at 1280px and 390px (demo mode), and a close-up of the drawing at 2x. Privacy was also looked at after the width change. No page scrolls sideways at 390px.
- The first drawing had stiff brown seed heads that looked like cattails, which would be confusing on a plant ID site. They were changed to loose, nodding plumes.
- All Playwright checks pass against this branch: feedback-fixes 18/18, map-usability 20/20, small-features 18/18, cows 14/14, bug-fixes 6/6, risk-fixes 7/7, delete-rejected 13/13, mobile-menu 6/6 links on top. No test needed changing: the legend still has 11 entries and the record counts keep their ids.

Screenshots (after): [home](../testing/visual-index-desktop.png), [home on a phone](../testing/visual-index-phone.png), [map](../testing/visual-map-desktop.png), [map on a phone](../testing/visual-map-phone.png), [Neighborhood](../testing/visual-community-desktop.png), [Neighborhood on a phone](../testing/visual-community-phone.png), [Identify](../testing/visual-identify-desktop.png), [Identify on a phone](../testing/visual-identify-phone.png).

### Not checked

- Connected mode (the live database), and editing mode with a real editor account. The editable keys are unchanged, and `small-features` checks editing in demo mode.
- Real phones, Safari and Firefox. The "hide an empty card row" and "No herds box" rules use `:has()`, which older browsers ignore. They then just show the old spacing.

## First pass (2026-11-22)

Follows a screenshot review of every page at 1280 px and 375 px (demo mode).

| Problem | Change | Checked |
|---|---|---|
| Menu differed on every page (5 to 10 links) | One 8-link menu everywhere; Sources moved to the footer | All 6 pages |
| Logo not lined up with the page text | Header uses the page width; logo and text both start 20 px in at 941 and 1000 px | Measured |
| Sign-in bar too loud and tall | Slimmer, lined up with the page; on phones it starts as one line (44 px, was about 200) and opens on tap | Opens and focuses the email box |
| Map panel long | "Report a sighting" moved to the top; "Share and download" and the data-age note fold away | Screenshot |
| Map search hint cut off on phones | Shorter hint "Search a place" | Screenshot |
| Neighborhood rules box always open | Folds to one line | Screenshot |
| No site icon, no top headings | `favicon.svg`; each page's title is now an `<h1>` | Icon loads (200) |

The Menu button now takes over below 940 px (was 1180 px), since the shorter menu fits.

Tests: bug-fixes 6/6, risk-fixes 7/7, small-features 18/18 (now opens the "Share and download" fold first), cows 14/14, mobile menu 8/8.

![Home page](../testing/polish-home.png)
![Map on a phone](../testing/polish-map-phone.png)
