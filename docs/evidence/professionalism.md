# Evidence: professionalism pass (page heads, wording, footer, not-found page)

Date: 2026-11-30. Branch: `professionalism`. No new features or behaviour; only page heads, wording and footer text.

## What changed, as a visitor sees it

| Where | Before | After |
|---|---|---|
| Browser tabs and bookmarks | Titles like "Utah Phragmites Map" or "Member Login", with no site name | Every title ends with "· Phragmites Project" (the home page reads "Phragmites Project: Taking On Invasive Phragmites in Utah"), so tabs and bookmarks say whose site it is |
| Search results | The home page description was one short line; the Members page had none | Home, map, privacy and Members pages have a fuller description of what's on the page |
| Search engines | No canonical address | The five public pages name their live address (`<link rel="canonical">`), so copies with `?lat=…` or `#…` count as the same page |
| Phone browsers | Default grey/white browser bar | The browser bar on phones that support it matches the dark green header (`theme-color`) |
| Shared links | Preview tags already there | Same, plus a language tag (`og:locale`). The home page preview text now says what the site contains |
| Footer, every page with one | "© 2026 Phragmites Project · FIRST LEGO League · …", no data credit | "© 2026 Phragmites Project, a FIRST LEGO League team from Utah · Sources · Privacy & community rules", then "Phragmites records on our map come from iNaturalist and GBIF" with links, then the social links. Identical on home, Neighborhood, Identify, Privacy, Members and the not-found page |
| Not-found page | Footer without Sources or social links, title "Page Not Found" | Same footer as the other pages, title with the site name |
| Members page | Heading "Member login", tab "Member Login", while the rest of the site says "Sign in" and "Members page" | Heading "Member sign-in" |
| Map expert section and the editor bar | Link called "Member page" | "Members page", as on the review dashboard and in the README |
| Map, "How old is this data?" | Text started with a lower-case "sightings" | "Sightings" |
| Identify | "…report it as 'not sure' and a reviewer will take a look" | "…an expert will take a look", matching the map and Neighborhood pages |

`README.md` and `docs/project-handoff.md` now say the canonical links hold the live address too, and that `404.html` has its own copy of the Instagram and Facebook addresses.

## How it was checked

- **All pages in demo mode** (a Playwright script that swaps `config.js` for empty values): index, map, Neighborhood, Identify, Privacy, Members, review and 404. No console errors or failed requests on any page. Every visible image has `alt` (map tiles have the empty `alt` Leaflet gives them, which is right for decoration). Every visible button and link has a name. Every same-site link opens a page that exists, and every `#anchor` points at a real id (the `#main` ones are added by `script.js` for the skip link).
- **Not-found page:** served the worktree the way GitHub Pages does (under `/phragwebsite/`, with `404.html` for any missing address) and opened `/phragwebsite/some/deep/missing-page` at 1280px and 390px. It returns 404, loads its styles, shows the same header and footer as other pages, and its home button, menu, Sources and Privacy links all open the right page. Screenshot: [professionalism-404.png](../testing/professionalism-404.png).
- **Existing checks**, served from this worktree on port 8002: `feedback-fixes` 18/18, `map-usability` 20/20, `small-features` 18/18, `cows` 14/14, `bug-fixes` 6/6, `risk-fixes` 7/7, `delete-rejected` 13/13, `mobile-menu` 6/6 menu links on top. No test needed changing. `mobile-menu` also prints "zoom control covered" on the map; it prints the same on `main`, so it isn't from this change.

## Not checked

- Connected mode against the live database (on purpose: tests never use it). Text that members have saved with **Edit page** overrides the HTML, so the live site may show different wording for `data-edit` items.
- A real link preview in Messages, Slack or social apps, and the live not-found page after a deploy.
- How search engines treat the new canonical links (takes days after a deploy).
