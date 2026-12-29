# Evidence: "Is this suitable for cows?" on every map dot

Date: 2026-12-29. Branch: `feat/grazing-card`. No SQL changes.

## Request

Team feedback:
- "We want the phrag locations to be like an Airbnb for cows, where it tells whether or not it is suitable for grazing."
- "Add in each card 'Is this suitable for cows'."
- "Research more suitable areas for cows and where cows are."

## Research

- **USU Extension fact sheet** (Duncan, Hansen, Hambrecht, Cranney, Follstad Shah, Veblen & Kettenring, 2019; home page source [1]):
  - Grazing should only be used where water can be drawn down, cattle have limited access to native plants, nitrogen and phosphorus impacts can be managed, and cattle can be contained.
  - Utah wildlife managers typically begin grazing between May 1 and June 1, once Phragmites is about 2–3 feet tall, and graze before it goes to seed.
  - In the study, 1.2 AUM/acre over a summer cut Phragmites biomass by 67% compared with ungrazed areas, with negligible water-quality impact.
  - With fall herbicide, cattle come off by mid-July to early August.
- **Great Lakes Phragmites Collaborative, 2016:** in Great Salt Lake wetlands, cattle have been used on a larger scale since 2007, and more than 7,500 acres of Phragmites were to be grazed that summer, mostly on UDWR-managed public land plus private hunting clubs and conservation areas.
- **Public map services checked** (from a browser at `b4fll.github.io`, all answer cross-site requests):
  - Utah land ownership (`gis.trustlands.utah.gov/mapping/rest/services/Land_Ownership`, Utah Trust Lands Administration, the layer UGRC points to). Its owner/admin codes were listed: UDWR, BLM, SITLA, FFSL, USFWS, USFS, NPS, DOD, DOE, BR, UDOT, USP, DNR, OS, Tribal, Private.
  - Utah Water Related Land Use 2021 (UGRC on ArcGIS Online). Classes: Agricultural (with crop groups such as Pasture Land and Hay/Turf), Riparian/Wetland, Urban, Water, Other.
  - BLM National Grazing Allotments (`gis.blm.gov`, layer 12).
  - Spot checks: Farmington Bay comes back as UDWR wildlife management area + Riparian; the Bear River refuge as USFWS refuge + Riparian; downtown Salt Lake City as Urban; a point near Delta as the "Hardpan" BLM allotment.
- **Not done:**
  - USDA cattle-per-county numbers (2022 Census of Agriculture) couldn't be downloaded (the USDA site redirected the automated request), so they aren't on the site. A student can get them from USDA Quick Stats.
  - The FFSL, Trust Lands, USFWS, Forest Service and State Parks websites refused automated checks, so the card names those agencies without linking them. Only `wildlife.utah.gov` and `blm.gov/utah` are linked (both loaded).

## What changed

- **New `grazing.js`**, loaded before `map.js`, because `map.js` attaches the card while drawing dots, which can happen before later scripts have run. Every Phragmites popup (public records and community reports, not photo pins or herds) gets a closed **🐄 Suitable for cows?** box. Opening it gives a verdict, a list of reasons marked ✓ / ! / ✗ / i, **Who to ask**, and a note that it's an estimate, with a link to "How grazing works".
  - **From the site's own data:** the kind, the last check, patch size and acres (turned into "enough for about N cows for a summer"), herbicide in the last year or grazing in the site history, the nearest herd (`herdList`, now kept by `map.js`), and the season.
  - **From the services:** who manages the land (with the refuge or lake name when the map has one), land use, the BLM allotment name, and whether pasture or hay fields lie within 3 km.
  - **Verdict rules:** any ✗ gives **Not suitable**. **Good candidate** needs invasive, no "check first" reasons, and at least one land reason in its favor. Everything else is **Maybe: check first**.
- **Lookups happen only when the box is opened**, not when the map loads or a popup opens. They ask about the spot rounded to 3 decimals (~100 m), or 2 decimals (~1 km) for community reports, the same as their public spot. Results are cached for the visit. If they fail, the card shows "Couldn't look up who manages this land right now" and **Try again**, and the cache drops the failure.
- **Where cows could graze** (new map panel section): two layers, off by default and not remembered.
  - **Who manages the land:** the Utah ownership map at 55% opacity, with a legend whose colors come from the service's own renderer.
  - **BLM grazing allotments.**
  - Both are drawn by the agencies' map servers as one picture per tile, and credited in the map's attribution.
- **Popups** can now be up to `min(340px, 55vh)` tall (was 260px), and the card scrolls inside them.
- **Privacy page:** lists the Utah and federal map services, what is sent (only the rounded spot, never who you are), and when.

## How it was checked

- **New `tests/grazing-card.check.js`, 37/37 PASS** in demo mode. The record files are replaced by 4 made-up records, plus 2 made-up reports, a herbicide event and a herd. The three services are answered by the test.
  - No lookups on map load, or when a popup opens with the box closed.
  - **Wildlife area wetland near pasture and a herd:** Good candidate, the UDWR reason and link, the draining caveat, the herd distance, and grazing season in July. Exactly 4 requests to 3 hosts, about the spot rounded to ~100 m. Opening it again asks nothing new.
  - **Native:** Not suitable, with no "Who to ask".
  - **Private land in town:** Not suitable; no pasture nearby, so cows would be trucked in.
  - **Refuge, kind unknown:** Maybe, starting "Bear River National Migratory Bird Refuge: national wildlife refuge…".
  - **BLM allotment, 20-acre report:** Good candidate, "Hardpan" allotment, "about 7 cows for a summer"; a herd 300 km away isn't listed. Reports are looked up at the rounded spot.
  - **Private pasture, small, sprayed last month:** Maybe, with the label warning, the fencing-cost warning, and the landowner as who to ask.
  - **Layers:** unticked at start; tiles requested from both servers; legend shows and hides; both are credited.
  - **December:** "Best time to graze: about May to mid-September". **Failed land lookup:** Maybe plus Try again.
  - **Phone:** the card fits the popup with no sideways scroll. No page errors.
- **Against the real services** (a one-off script, demo mode, read-only public queries), on the nearest real invasive record to four places:
  - **Farmington Bay:** Good candidate (wildlife area, wetland, pasture nearby).
  - **Bear River:** Maybe (refuge, no pasture within 3 km).
  - **Jordan River in Salt Lake City:** Not suitable (in town, private).
  - **Utah Lake:** Maybe (state sovereign land, open water).
  - Both layers drew real tiles. No page errors.
- **Full browser suite run before merging:** all 35 test files pass. `tests/critic-fixes.check.js` failed once, on purpose: it capped popups at 260 px, and this change raised that to 340 px. Its limit was updated, and it passes again (33/33).

## Not built (and why)

- **A full "Airbnb for cows"**, where landowners offer land and ranchers ask to graze it. It would need new tables and SQL. It also means strangers contacting each other through a students' website, which needs the coach's decision on privacy and safety first. A smaller next step would be an "I'd welcome grazing here" tick box on landowner reports, shown only to experts.
- **A "show only spots good for cows" filter.** The verdict needs three lookups per dot, too many to run for every dot on the map.
