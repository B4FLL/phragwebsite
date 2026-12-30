# Evidence: automatic checks on text and photos

Date: 2026-12-29. Branch: `feat/auto-moderation`. **New SQL:** `supabase/auto-moderation.sql` (run last). Small matching changes to `community.sql`, `moderation.sql`, `schema.sql` and `site-history.sql`.

## Request

"Can you make something that flags suspicious text or images for moderation review, like it blurs heavily NSFW and other stuff."

The user chose:
- **Flagged photo:** blurred, with no way for visitors to un-blur it. Visitors see "Hidden: may be inappropriate. A moderator will check it." Only moderators get a **Show** button.
- **Flagged text:** held for a moderator, not refused. It is saved but hidden from everyone except the poster and moderators until it's allowed. The reason shows in the moderation panel, and the poster is told it's waiting.

## What changed

### Text
- **`text_flag()`** in `supabase/auto-moderation.sql` checks for:
  - rude or hurtful words, including look-alike characters (5h1t), spaced-out letters (f u c k) and stretched letters (fuuuck);
  - email addresses and phone numbers;
  - links to other sites (`.gov`, `.edu`, iNaturalist, GBIF and this site are fine);
  - 10 or more of the same character in a row.
- **The word list** (69 entries) is stored base64-encoded in a `moderation_words` table that has no policies. Visitors and signed-in people can't read it or call `text_flag()`.
- **Some words match only as whole words,** so "grass", "class", "assess", "Sussex", "cocklebur", "woodcock", "rapeseed", "Shiitake" and "pussy willow" all pass.
- **Insert triggers** hold text from anyone who isn't an expert or editor:
  - **Photo post:** checks the caption and display name. A hit sets `approved = false` and `held_reason`, so the post waits under **Waiting for approval**.
  - **Comment:** a hit sets `held_reason`, which keeps the comment out of `public_comments` and out of `comment_count`.
  - **Map report:** a hit keeps the report on the map, but `public_reports` shows its notes as empty.
  - **Site check or treatment:** a hit keeps the entry, but `public_site_events` shows its notes and "done by" as empty.
- **Any `held_reason` the browser sends is ignored,** except on photo posts. There, any value becomes "the photo check", for a borderline photo.
- **Matching public views:** the views are defined identically in the files that already define them, so re-running an older file can't make held text public.
- **`text-check.js`** has the same rules and the same word list. It does two jobs:
  - It warns before sending: "Heads-up: this has a phone number, so a moderator will check it before anyone else sees it. Please don't share phone numbers or email addresses here. Change it, or send again to send it anyway."
  - It holds text in demo mode.
- **Where the warning appears:** comments, the share-a-photo form, the map's report form, and the check/treatment form.
- **What posters see:**
  - Held comments are marked **Waiting for a moderator** and visible only to the poster.
  - Held photo posts say why they are held.
  - Map reporters are told their notes show after a check.

### Photos
- **`photo-check.js`** runs **NSFWJS 4.4.0** (MIT) **in the browser**, so photos are never sent anywhere to be checked.
  - The library (2.7 MB, includes TensorFlow.js 4.22.0) and the MobileNetV2 model (model.json + a 2.6 MB weights file) are served from this site, in `models/nsfw/` with the MIT license. Both were taken from the npm package.
  - The library has an `integrity` hash, which matches the npm package, jsDelivr and unpkg, and jsDelivr is a backup.
  - Both load only when a photo needs checking, and choosing a photo starts the download.
- **At upload:**
  - In the photo feed, a photo scoring Porn + Hentai ≥ 0.85 is refused: "This photo can't be posted: our automatic photo check says it may be inappropriate…".
  - Porn + Hentai + Sexy ≥ 0.5 is posted but held, with the reason "the photo check".
  - In the map's report form, a refused photo is left off, and the report is still sent.
  - Experts and editors skip the check.
- **On display:** the photo feed, the moderation lists, the map's photo pins and the expert review dashboard all check photos.
  - While a photo is checked it is lightly blurred ("Checking photo…"), then either shown or kept heavily blurred (48px blur).
  - On the review dashboard, the blurred photo's link can't be opened.
- **Time limits:** the upload check gives up after 15 seconds and the display check after 20. When it gives up, the photo goes ahead or is shown.
- **Skipped photos:** photos a moderator has approved or marked fine (`photo_cleared`) and experts' photos are not checked.
- **Remembered results:** each result is stored in the browser (`phragPhotoChecks`, newest 500).
- **If the library can't load,** photos are shown. New members' photos are still approved by a person first.
- **`auto_flag_photo()`** (callable by visitors) is how a browser reports a blurred photo.
  - It only adds the photo to the moderators' list. It never hides anything, so nobody can hide other people's photos with it.
  - Each photo is listed once. Cleared photos are ignored.
  - Limits: at most 30 an hour from one connection and 300 an hour overall.

### For moderators
- **Held for a check** in the Moderation panel uses `list_held()` and shows each item with its reason:

  | Item | Allow | Other button |
  |---|---|---|
  | Comment | **Allow** | **Hide** |
  | Report or site-entry notes | **Allow** | **Remove the notes** |
  | Blurred photo | **Looks fine** (stops the blur for everyone) | **Hide photo** |

- **Logging:** each decision goes through `release_held()` and is logged. Removed words are kept in the activity log.
- **Waiting for approval** says why a post was held. A photo held by the photo check is blurred there too, with **Show**.
- **Approving** a waiting photo sets `photo_cleared`.
- **The moderators' number** (`count_moderation()` in `moderation.sql`) counts held items once `auto-moderation.sql` is there.
- **Expert review dashboard:** says when a report's notes are held, and leaves held notes out of the Darwin Core download shared with agencies.
- **Privacy page:** explains the automatic checks and that photos are checked in the browser.

## Tests

### SQL (PGlite)
SQL was run in PGlite (Postgres 17 in WebAssembly), with stand-ins for Supabase's `auth`/`storage` schemas, roles and default grants. **42/42 checks passed.** They covered:
- main's nine files, then the new ten-file chain twice, with an old post still public afterwards;
- `text_flag()` and `text-check.js` agreeing on 42 sentences, and the two word lists being identical;
- visitors and members unable to read the word list or call the helpers, and non-moderators refused by `list_held()`/`release_held()`;
- held posts, comments, report notes, site-check notes and treatment "done by", with experts not held;
- held items left out of every public view and of `comment_count`;
- held values sent by the browser being ignored, and posters unable to clear their own hold or set `photo_cleared`;
- `auto_flag_photo()` (one row per photo, unknown ids ignored, hides nothing, 30-an-hour cap);
- `list_held()`, `count_moderation()`, every `release_held()` decision and its log entry, a cleared photo that can't be flagged again, and `approve_post()` setting `photo_cleared`;
- re-running `community`, `schema`, `members`, `site-history` and `moderation` afterwards: held text stays hidden, and the count still includes held items;
- function grants: only `auto_flag_photo` is open to visitors.

Upgrade paths: main's nine files + `auto-moderation.sql` alone, and main's nine + `moderation.sql` + `auto-moderation.sql`, both run without errors and hide held notes.

### Browser (`tests/auto-moderation.check.js`)
**All checks passed** (Chromium). No real inappropriate image is used. The model is swapped for a tiny stand-in that scores by colour: pure red counts as "Porn", pink as half, and green as fine.
- **Demo mode:**
  - A visitor sees a red photo heavily blurred, with the note and no Show button.
  - The plant photo and a cleared photo aren't blurred.
  - The blurred photo is listed for moderators once, and results are cached.
  - A comment with a phone number gets the heads-up, nothing is saved, then it is sent again and held, and only the poster sees it.
  - A normal comment goes straight up.
  - A red photo is refused before upload. A caption with a link gets a heads-up, then is held with the reason. A pink photo is held for the photo check.
  - Map report notes with an email get a heads-up, are held, and stay off the public map.
  - The moderator sees all four held items with reasons and a count of 4. The blurred photo has Show, which works.
  - Waiting photos show their reasons. **Looks fine**, **Allow**, **Remove the notes** and **Allow** each do what they say.
  - Experts get no heads-up and nothing held. Visitors no longer see the cleared photo blurred.
- **Fake connected site:**
  - A visitor's browser calls `auto_flag_photo` for the red photo only.
  - An editor sees `list_held` results, and **Allow** calls `release_held('comment', id, true)`. The editor has Show on the blurred photo.
  - With an older database (no `held_reason` column), the post is sent again without it, and the Held panel stays hidden.
- **Real model:** all four life-stage photos pass (scores 0, 0.001, 0.012, 0.001). That took about 8 s, including the 5 MB download.

Screenshots: `automod-card-visitor.png` and `automod-card-moderator.png` (the blurred card for a visitor and a moderator), `automod-visitor-feed.png`, `automod-member-pending.png`, `automod-moderator-held.png`.

### Found while testing
The first full-suite run failed on a dozen older tests with page-load timeouts.
- **Most of these were the machine.** Several of them failed the same way against an unchanged copy of `main` on a second scratch server, with single tests taking 15–35 minutes.
- **`moderation` was real.** It failed only on the branch: sharing a photo waited for the photo checker to download. A direct check then showed jsDelivr sending this one file extremely slowly (199 KB in 960 s), while Leaflet and supabase-js from the same CDNs took about 1 s.
- **Fixes:**
  - the library is served from the site, with the CDN as a backup;
  - choosing a photo starts the download;
  - the upload check gives up after 15 s and the display check after 20 s, so a stalled download can't leave photos on "Checking photo…" indefinitely.
- **After the fixes:** sharing a photo with the real checker took 6.7 s, including the first download. `moderation` passes (33/33) and `auto-moderation` passes.

### Full suite
All 36 `tests/*.check.js` files exit 0 on the final run (Chromium, plus WebKit in `nearby-phones`), including `critic-fixes`, `moderation`, `map-usability` and `translate`, which had timed out during the slow-network runs above.

## Limits
- **Words, not meaning:** the text check matches words, not intent. Insults without listed words, or new spellings, get through, and the Report button and moderators remain the backstop. Names like "Dick" aren't on the list on purpose.
- **The photo model can be wrong.** A borderline photo is held for a person, not deleted, and a moderator can clear a wrong blur for everyone. Someone who changes the page's code can skip the upload check, but the display check still runs in every visitor's browser, and new members' photos are still approved by a person.
- **First visit:** the first visit to a page with unchecked photos downloads about 5 MB once (it is cached after that). Until it arrives, those photos show lightly blurred.
- **Not tested on the live database** (the rule is to never write to it). The team should run the SQL and try it as described in the handoff's open items.
