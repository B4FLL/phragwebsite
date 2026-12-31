# Phragmites Website

Website and Utah tracking map for our FIRST LEGO League innovation project on invasive Phragmites.

## Files

- `index.html` – project story (Problem, Research, Solution, Experts, Sources)
- `team.html` – **Our Team**: the team photo and member cards (its own page, so the menu's Team link opens it directly; old links to `index.html#team` are sent there by `home.js`)
- `map.html`, `map.js`, `map.css` – Utah map, report form, expert verification
- `home.js` - the home page's record counts (total, reported as the invasive kind, and seen in the last 5 years) and the small Utah map beside the title, both worked out from the files in `data/`; it also counts reports, verified reports, shared photos and herds for the "What we've done so far" band (hidden while every number is zero)
- `404.html` - the "page not found" page. Its `<base href="/phragwebsite/">` line must change if the site moves to another address. It loads no database code; its account button says **My account** when the browser has a saved sign-in
- `social-preview.png` - the picture shown when a link is shared. It is a fixed drawing, so its map dots don't update with the data. The `og:` tags near the top of each public page point to it and use the live address, and so do the `canonical` links. Change both if the site moves
- `identify.html` – guide to telling invasive from native Phragmites, **How it changes through the year** (`#life-stages`: four photos, from green shoots to winter stalks), and **What to do first** (`#first-steps`) for people who found some
- `images/life/` – the four life-stage photos: invasive Phragmites in Utah from iNaturalist, under CC BY or CC0. Each photo's credit (photographer, observation link, license) is written under it in `identify.html` and must stay with it. Captions are editable with **Edit page**, but the photos aren't (the editor can't keep a built-in photo as a default); to use the team's own photos, replace the files (640 px on the long side keeps them small) and change the credit lines
- `login.html`, `login.js` – sign-in (Google or email link), the **Ask for access** form, and for editors the **Members** section that approves requests and manages the member list
- `signin-bar.js` – the **Sign in** button at the end of the menu and the one-line email form it opens (hidden until clicked), with **Continue with Google** once Google is switched on in Supabase. It has a **Team or expert sign-in** link to the Members page. Other sign-in links marked `data-signin` (Report Phragmites's "Sign in to share or comment" and "Sign in to comment") open the same form instead of leaving the page. For signed-in visitors the button reads **My account** and opens the Members page
- `translate.js` – the language picker in the menu, which translates the whole site with Google Translate (see **Languages** below)
- `auth.js` – shared sign-in code; `cms.js` – lets members edit text and photos on the page
- `supabase/cms.sql` – tables and rules for editable content and photos
- `supabase/members.sql` – approved-email list for editors and experts, owners, the activity log, and what experts may do with reports
- `id-helper.js` – the "Not sure which kind?" checklist on the Identify page and in the map's report form
- `nearby.js` – "Phragmites near me" on the map: follows your location while the page is open and alerts you near invasive Phragmites (load after `map.js`); `notify-sw.js` is the tiny service worker it uses to show notifications on phones
- `area-tool.js` – "Measure an area" on the map: outline an area to see its acres, the records inside and rough costs (load after `map.js`)
- `map-export.js` – builds the KML and Shapefile downloads on the map (load before `map.js`)
- `grazing.js` – the **Suitable for cows?** box in every Phragmites popup and the **Where cows could graze** map layers (load before `map.js`; see "Is this suitable for cows?")
- `supabase/site-history.sql` – re-visit checks and the treatment log on map dots, and acres on reports (run it after `members.sql`)
- `supabase/auto-moderation.sql` – automatic checks: holds comments, captions and notes with rude words, links, emails or phone numbers for a moderator, and the list of photos a visitor's browser blurred (run it last)
- `text-check.js` – the same text rules in the browser, for the heads-up before sending and for demo mode
- `photo-check.js`, `models/nsfw/` – the photo check (NSFWJS, runs in the browser): refuses or holds inappropriate photos at upload, and blurs them on display
- `supabase/moderation.sql` – Photo feed (Report Phragmites page) moderation: new members' photos wait for approval, 3 reports hide an item, blocking accounts, and posters' emails for experts and editors (run it after `community.sql`)
- `supabase/access-requests.sql` – lets people ask for access and editors approve them and manage members from the website (run it after `members.sql`)
- `community.html`, `community.js`, `community.css` – the **Report Phragmites** page: two ways to report, and the photo feed with comments and expert tags
- `supabase/community.sql` – tables, privacy rules and photo storage for the photo feed on Report Phragmites
- `supabase/herds.sql` – the cow herds table for the map (run it after `members.sql`)
- `supabase/report-extras.sql` – optional photo and email on map reports, seen only by experts, and the reporter's private status link (run it after `members.sql`)
- `review.html`, `review.js`, `review-csv.js`, `review.css` – expert review dashboard (see "Expert review dashboard")
- `privacy.html` – privacy notice and community rules
- `favicon.svg` – the site icon in the browser tab
- `docs/project-handoff.md` – overview for an AI assistant or new developer: how the site fits together, rules, tests, what was checked, history and open items
- `docs/system-flow.html` – open in a browser: diagrams of how the whole system works (pages, database, who can do what)
- `.github/workflows/` – the two automatic jobs (data refresh, database keep-alive)
- `data/inat-utah.json` – Utah observations pulled directly from iNaturalist (newest data)
- `data/gbif-utah.json` – museum/herbarium and other records from GBIF (iNaturalist records are excluded here to avoid duplicates)
- `data/utah-counties.json` – Utah's county outlines (US Census Bureau, simplified) for the map's county filter; not refreshed weekly
- `scripts/fetch-inat.ps1`, `scripts/fetch-gbif.ps1` – re-download those two files (see "Refreshing the data")
- `supabase/schema.sql` – database tables and privacy rules
- `config.js` – database connection settings (empty = demo mode)

## Viewing locally

The map loads its data with `fetch`, so open it through a local server, not by double-clicking the file.
In PowerShell, any static server works; VS Code's "Live Server" extension is the easiest.

## Hosting on GitHub Pages

1. Create a new repository on github.com (e.g. `phragmites-website`), empty, no README.
2. In this folder run:
   ```
   git remote add origin https://github.com/<your-account>/phragmites-website.git
   git push -u origin main
   ```
3. On GitHub: **Settings > Pages > Build and deployment > Source: Deploy from a branch > main / (root)**.
4. After a minute the site is live at `https://<your-account>.github.io/phragmites-website/`.

## Connecting the database (needed for real reports)

GitHub Pages only serves static files, so community reports are stored in Supabase (free tier).

1. Make a project at supabase.com.
2. **SQL Editor**: paste and run `supabase/schema.sql`, then run `supabase/cms.sql` as a second query, then `supabase/members.sql` as a third, then `supabase/community.sql` as a fourth, then `supabase/herds.sql` as a fifth (cow herds on the map), then `supabase/report-extras.sql` as a sixth (photos and emails on reports), then `supabase/access-requests.sql` as a seventh (access requests and the Members section), then `supabase/site-history.sql` as an eighth (checks, treatments and acres on the map), then `supabase/moderation.sql` as a ninth (photo feed approval, auto-hide, blocking and emails), then `supabase/auto-moderation.sql` as a tenth (automatic text and photo checks). After updating the site, re-run `schema.sql` (report spam limit), then `members.sql`, then `community.sql` (private photo storage) once; they are safe to re-run. **After the December 2026 safeguards update, run all ten files again once, in this order** (or paste them one after another into a single query): they are safe to re-run, and later files rely on what earlier ones set up.

   **Whenever you re-run `schema.sql` or `cms.sql`, run `members.sql` again afterwards.** Those two scripts reset some permission rules to the old user-ID tables, so people who are experts or editors only through the email list lose the ability to review reports or save edits until `members.sql` restores them.
3. **Project Settings > API**: copy the Project URL and the `anon` public key into `config.js`.
4. **Authentication > URL Configuration**: set Site URL to your GitHub Pages address.
   Optional: switch on **Continue with Google** (see "Signing in with Google" below).
5. Add members (see "Members and editing" below).
6. Commit and push `config.js`. The anon key is meant to be public; the rules in `schema.sql` protect the data.

Until step 3 is done the map runs in **demo mode** (reports stay in your own browser only).

## How the data works

- GBIF records are colored by subspecies: invasive (*australis*), native (*americanus*), or unspecified (most records).
- Community reports start as **unverified**; experts mark them **verified** or **rejected**. Either decision can be undone. Under the review queue experts see a **Verified reports** list with **Undo approval** and a **Rejected reports** list with **Undo reject** (each shows the 50 most recently filed). Undo returns the report to the queue as unverified and clears the expert note. If another expert has already decided or undone the same report, the map's quick list refuses the change, says so, and refreshes, so one expert can't silently overwrite another (the review dashboard already worked this way). **Deleting for good:** rejected reports also have a **Delete forever** button (in the map's Rejected reports list, and on the review dashboard's Rejected tab, one at a time or **Delete selected forever**). It asks first and can't be undone. The database lets experts delete only reports that were rejected at least 7 days ago (so a wrong rejection can still be undone; until then the report is off the public map anyway), at most 30 a day, and writes each one to the activity log (see "Keeping insiders honest").
- **Spam limit:** anyone can report without signing in, so the database allows 6 reports per hour from one connection and 100 per hour overall (`limit_reports` in `supabase/schema.sql`). Each report stores only a one-way hash of the connection, never the address. The hash is mixed with a secret kept in the database (`private_settings`), so it can't be matched against a list of addresses, and it is wiped after 2 hours, once the limit no longer needs it. Re-run `schema.sql` once to turn this on, then run `members.sql` again (see "Connecting the database").
- If unpkg.com is blocked (some school networks filter it), the map, review and Report Phragmites pages load the map library from jsDelivr instead; if both are blocked, the map says it couldn't load.
- NSFWJS (`photo-check.js`) is kept in `models/nsfw/nsfwjs-4.4.0.min.js` (the npm package's browser build) and loaded with an `integrity` hash, with jsDelivr as a backup; change the file, `LIBS` and `LIB_HASH` together if you change its version. The model there was unpacked from the same npm package.
- Leaflet, leaflet-rotate and exifr are loaded with `integrity` hashes, so the browser refuses them if a CDN ever serves different code. **If you change one of their versions, update its hash** in `map.html`, `community.html` and `review.html` (including the jsDelivr fallback lines), or that page's map stops working. Get a hash with `curl -sL <url> | openssl dgst -sha384 -binary | openssl base64 -A`. supabase-js has a hash too, on every page that loads it. It loads `dist/umd/supabase.js` (the file as published to npm, already minified), not `supabase.min.js`, which jsDelivr builds on the fly and could change.
- Public coordinates for community reports are rounded to ~1 km (the exact point is visible only to experts). Demo mode rounds them the same way, so it shows what visitors would see.
- **Reporting on the map:**
  - **Pin:** **Report Phragmites** (the first big button in the map panel) puts an orange **Your sighting** pin, different from the blue search pin. While the form is open, clicks go to the map even on top of record dots, so the pin can be placed in busy areas; click somewhere else or drag the pin to move it. The date seen can't be before 2000. On a phone it scrolls back up to the map first. Without a mouse, move the map with the arrow keys (or search for a place) and press **Pin the center of the map**; the Add a herd form has the same button. The map's zoom buttons work with Enter or Space.
  - **Photo:** a report can include a photo, which is re-saved without its hidden data. If the photo has its location saved, that location places the pin.
  - **Email:** a report can include an email, so an expert can ask about it.
  - **Who sees them:** only experts see the photo and the email, never the public map. Both are deleted with the report.
  - **After sending:** a panel explains what happens next, instead of a browser pop-up.
  - **Setup:** this needs `supabase/report-extras.sql` to be run once. Until then reports still save, just without the photo and email, and the reporter is told so.
  - **Already on the map?** When the pin lands within 150 m of a record (or within about 1 km of a community report, whose public spot is rounded), the form says so, with the distance and a **Show it** button, so people can add a check to that record instead. They can still send the report: it shows the patch is still there.
  - **Plant stage:** optional "What do the plants look like now?" (green, flowering, seed heads, dry stalks). It shows in the dot's popup, for experts, and in the review spreadsheet.
  - **Landowners:** "I own or manage this land" tells experts who they're dealing with (never shown publicly). Ticking it offers **Keep this report off the public map**: the report is then left out of `public_reports`, so only experts see it, the review dashboard says not to share the spot, and **Share verified (Darwin Core)** leaves it out. A database that hasn't run the new `schema.sql` refuses to send a private report rather than publishing it.
  - **Private status link (no email needed):** each report gets a random key made in the reporter's browser. The thank-you panel shows a private link (`map.html#my-report=<key>`) with a **Copy** button, and the browser remembers the report under **Your reports** at the top of the panel: waiting, verified (with the date), or "not confirmed", plus the expert's note. When an expert has decided since the last visit, the box says so once and marks the report **New**. Opening the link on another device adds it there; the key is then taken out of the address bar. **Forget these** clears the list. The database keeps only a SHA-256 hash of the key, and `report_status()` returns only the status, the decision date, the date seen and the expert note (never the spot, name or email), at most 50 keys at a time. Needs the new `supabase/report-extras.sql`; until then reports save without a link, and Your reports says checking isn't switched on yet. Because the reporter sees the expert note, the note fields say so.
  - **Acres:** an optional "About how many acres?" box. It shows in the dot's popup, on the review dashboard and in downloads. Needs `supabase/site-history.sql`; until then the report saves without it and says so.
- **Site history (checks and treatments):** every dot (iNaturalist, GBIF and community reports) has a **Site history** in its popup, newest first, with **Add a check** and **Log a treatment**. Both open an **Update this site** form in the side panel.
  - **Check:** anyone, no sign-in, like reporting. Date and what they found: still there, bigger, smaller, or gone. Notes are optional.
  - **Treatment:** signed-in people only. Method (herbicide, mowing or cutting, grazing, burning, other), date, who did it (a crew or organization, not a student's name), and **Did it work?** (not checked yet, worked, partly, didn't work). The person who logged it, and any expert or editor, can change **Did it work?** later from the popup.
  - **How dots change:** an old record (over 5 years) that someone has checked in the last 5 years and found still there is no longer faded. A dot whose latest check found none is drawn **hollow**; those sites are hidden unless "Show places where it's gone" is ticked under **Filters**. Treatments show as a "Treated" line in the popup (no ring on the map).
  - **Remind me to check this site again:** after a check or treatment is saved, the panel offers a reminder in 2 weeks, 1 month, 3 months or next summer (July 15, when plumes show). Checks default to 3 months, treatments to next summer. **Download calendar file** saves an all-day `.ics` event with a 9 am alert (Apple Calendar, Outlook, phone calendars); **Add to Google Calendar** opens Google's own "add event" page. No account, email or server is involved. The event links back to the site with `map.html?site=<id>`, which zooms to that dot and opens its popup once the map has loaded (even if the filters would hide it), or says the site isn't on the map any more.
  - Entries from approved experts get a **✓ Expert** tag. Who added an entry is never shown. Experts and editors can delete any entry; signed-in people can delete their own. Deleting a report for good deletes its history.
  - **Downloads** (CSV and GeoJSON) gain four columns: `acres`, `last_checked`, `last_condition` and `treatments`.
- **What to do first** (Identify page, `identify.html#first-steps`, linked from the map's thank-you panel): stay safe, report it, don't cut, pull, dig or mow it (and clean seeds off boots and gear; crews bag cut seed heads), and tell the county weed control department and the USU Extension office (linked to USU's list of offices). Then advice by patch size, and for landowners: fall herbicide timing (source [1]), only water-labeled herbicides near water, applied by a licensed applicator, follow-up checks with a calendar reminder, and keeping a report private. Every text is editable with **Edit page**; the links sit outside the editable text. Only the fall-timing sentence comes from the cited sources, so the team's experts should confirm the rest (there's a TODO in the HTML).
- **"Not sure which kind?" checklist:** five questions on the Identify page and, folded, under "What do you think it is?" in the report form. They cover stems, leaf sheaths, the patch, height and seed heads, the same traits as the Identify page. Stems and sheaths count 2 points, since the Identify page calls them the easiest clues; the others count 1. It says **leans invasive** or **leans native** only with a lead of 2 points or more, and otherwise "can't tell" (choose Not sure). In the report form, **Use this answer** fills in the guess, and the answers are added to the report's notes so the expert sees what was observed. The questions are written in `id-helper.js`, not editable with Edit page: **if the Identify page's traits change, update them there too.**
- **This time of year:** the map panel shows what land managers do in the current season (by the visitor's own date), with the other three seasons folded under **Other seasons**. Every sentence comes from the "Does grazing work?" sources on the home page ([1] USU Extension 2019, [2] USU Extension Box Elder County); the text is in `map.html`. If those sources are renumbered, update the [1]/[2] there.
- **Measure an area:** in the map panel, **Outline an area**, then click the map at each corner. Keyboard users can pan the map and press **Add the center of the map**. **Undo last corner**, **Start over** and **Done** (or Escape) work as named. The panel shows:
  - the area in acres and hectares;
  - how many of the records shown on the map lie inside, by kind, and how many were treated or last checked as gone;
  - rough costs, from the home page's **How the methods compare** table, including any changes saved with Edit page. Only costs written per acre (like "About $100 per acre") are multiplied by the area. Others (per AUM, per collar, or "Not in our sources yet") are quoted as written, because turning them into an area cost would need numbers the sources don't give. To make a method's cost work out automatically, write it per acre in that table.
- **GIS downloads:** **Share and download** also offers **KML** (Google Earth and most GIS programs; dots colored by kind) and a zipped **Shapefile** (ArcGIS, QGIS; WGS84 points). Both are built in the browser by `map-export.js`, with no library. They hold the same records and columns as the CSV; Shapefile column names are cut to 10 letters (`LASTCHECK`, `LASTCOND`, `TREATMENTS`…) and long text to 254 bytes, as the format requires.
- **Sharing verified reports with other databases:** the review dashboard's **Share verified (Darwin Core)** button downloads every verified report in Darwin Core, the standard columns GBIF and many invasive-species databases read. It has exact locations, the expert note and acres, but never reporters' names or emails. EDDMapS uses its own Bulk Data Entry Template (download it from eddmaps.org); copy the date, latitude, longitude and species across from this file.
  - **Spam limit:** 10 entries per hour from one connection and 200 per hour overall (`prepare_site_event` in `supabase/site-history.sql`).
  - **Setup:** run `supabase/site-history.sql` once. Until then the popups show no history section and everything else works as before. Demo mode keeps entries in the browser (`phragSiteEvents`).
  - **Spam limit:** photo uploads are capped at 60 per hour across the whole site.

## Expert review dashboard

`review.html` is where approved experts work through many reports. Open it from the **Review reports (N waiting)** shortcut near the top of the map panel (experts only), the map's **Expert verification** section, or the Members page. The detail panel shows the reporter's photo (or "No photo attached") and an **Email the reporter** link when they left an email. The map opens showing the whole 1 km circle the nearby-records count uses. A note you've typed but not saved is kept in your browser until you save a decision, even through a reload. Anyone else sees a sign-in message, and the database refuses them the data. No database change is needed.

- **Queue:** tabs for To review, Verified and Rejected, with search, a filter by the reporter's guess, and sorting.
- **Evidence:** a satellite view of the exact spot, public iNaturalist and GBIF records within 1 km, and a warning when another report is within 100 m.
- **Speed:** the next report opens after each decision. Keys: `J`/`K` next and previous, `V` verify, `R` reject, `U` return to review, `X` tick, `N` note, `/` search. Holding a key down decides only one report. Tabbing to a report in the list shows it, so the keys always act on the report that has focus. On a phone, the browser's Back button closes an open report instead of leaving the dashboard.
- **Batches:** tick several reports to verify, reject or return them together (it asks first). **Undo** appears after every change.
- **Two experts at once:** a decision is saved only if the report is still in the state you saw. Otherwise it's skipped and the list reloads.
- **Spreadsheet:** **Download spreadsheet** saves the reports in view as CSV (Excel or Google Sheets). Type `verify`, `reject` or `undo` in the `decision` column, optionally fill `expert_note`, save as CSV, and press **Upload decisions**. A summary is shown before anything changes, and rows changed by someone else since the download are skipped.
- **Privacy:** the downloaded file has exact locations and reporters' names. Keep it private and delete it afterwards. The spreadsheet never holds a login, so only the signed-in dashboard can change the database. Text that a spreadsheet would run as a formula is neutralised in the download.
- **Expert notes are public:** they appear on the map.
- Map reports don't include photos, so many can only be confirmed by a site visit. Skip those instead of guessing.

## Report Phragmites (photo feed)

`community.html` is the **Report Phragmites** page (called **Neighborhood** until December 2026). It opens with two ways to report:
- **Put it on the map** opens `map.html#report`, where the report form is already open and waiting for a pin. These are the official reports that experts verify.
- **Share a photo** jumps to the photo feed below, like a neighborhood app: people share photos of Phragmites near them, with a location, and others comment.

- **Anyone can look; posting and commenting need an email sign-in** (the same link sign-in as members). This keeps spam out and makes the expert tag trustworthy.
- **Location:** read from the photo's GPS data when it has one (phone photos usually do; only JPEG photos are read, so a PNG says it has no location), then adjustable on a small map. Locations must be inside Utah: the pages check Utah's real outline (`window.phragUtah` in `geocode.js`), which leaves out Wyoming's corner and the edge of Arizona. The database still checks only a box around Utah.
- **Privacy:** the saved copy of each photo is re-drawn without hidden data. Locations are shown rounded to about 1 km to everyone, experts and moderators included, unless the poster ticks "show my exact location". The exact spot is still stored in the database. Only the poster chooses to make it public.
- **Expert tag:** a green **✓ Expert** tag appears on posts and comments from anyone on the `expert` list in `member_emails`. It's looked up live, so removing someone from the list removes their tag. A commenter's typed name can say anything, so trust the tag, not the name.
- **Moderation:** experts and editors see a **Hide** button on other people's posts and comments (hidden items disappear from the public feed but stay in the database; moderators bring them back with **Restore** in the Hidden items panel, see "Hidden items" below). Authors can delete their own. See "Keeping out spam and bad photos" below for approval, auto-hide and blocking.
- **Limits:** 10 posts and 30 comments per person per hour. Photos are shrunk before upload and capped at 5 MB. The feed loads 100 photos at a time; **Show more photos** at the bottom loads older ones.
- **Hidden photos are really hidden:** the photo storage is private. The site asks for a temporary link (valid an hour) for each visible photo, so a hidden photo's old address stops working. Re-run `supabase/community.sql` to switch the storage to private. Until then the site falls back to the old public addresses and keeps working.
- **On the map:** neighbor photos also appear as purple pins on the map page.

## Reporting problem photos and comments

Signed-in visitors see a **Report** button on other people's photos and comments and give a short reason (once per item) in a small form that opens under the item. Moderators (experts and editors) see a red "⚑ Reported" line with the reasons under the item, and can press **Hide** or **Dismiss reports** (clears the line once it has been dealt with). With `supabase/moderation.sql` run, 3 reports from different people hide the item automatically (see "Keeping out spam and bad photos"). The button appears only after the database script in `supabase/community.sql` has been run (it includes the `flags` table), so re-run that file once after updating.

## Keeping out spam and bad photos

These need `supabase/moderation.sql` (run once, after `community.sql`). Until it's run, the Report Phragmites page works as before: no approval step, no Block buttons and no emails, and the Hidden items panel still works. "Moderators" means experts and editors.

- **New members' photos wait for approval.** A photo from someone with fewer than 3 approved photos is saved but not public. The poster sees it under **Your photos waiting for approval** (and can delete it). Moderators see it under **Waiting for approval** in the **Moderation** panel on the Report Phragmites page, with **Approve**, **Hide** and **Block account**. After 3 approved photos a member's photos go up straight away. Experts' and editors' photos never wait. Comments don't wait. The database decides this (`prepare_post()` trigger), so the browser can't skip it.
- **3 reports hide an item.** When 3 different signed-in people report the same photo or comment, it is hidden at once and shows in **Hidden items** as "Hidden automatically after 3 reports" with the reasons. A moderator then chooses **Restore** or **Keep hidden**. Any moderator decision (hide, keep hidden, restore) clears the reports, so old reports can't hide a restored item again. Items with fewer reports are listed under **Reported**, with **Hide**, **Dismiss reports** and **Block account**.
- **A number for moderators.** The menu's **My account** button shows how many things wait for a moderator (photos to approve, reported items and items hidden automatically), added to the access-request number for editors. It links to the Moderation panel (`community.html#moderation`), or to the Members section when access requests are waiting. My account also says how many Neighborhood items need a look.
- **Blocking.** **Block account** (on a post, comment, or any item in the Moderation panel) asks for an optional reason, then hides everything that account posted and stops it posting, commenting or reporting. Experts and editors can't be blocked (remove their role first), and you can't block yourself. **Blocked accounts** lists each one with its email, the reason and who blocked it; **Unblock** lets it post again and puts back what the block hid (things hidden for another reason stay hidden). Sign-in itself isn't stopped; the account just can't add anything.
- **Emails for moderators only.** Experts and editors see the sign-in email next to the name on every photo and comment, and in the moderation lists. Nobody else does: the email comes from the `author_emails()` function, which returns nothing to anyone else, and the public views never include it. The privacy page says so.
- **Demo mode:** works in the browser too (`phragBlocked` holds blocks). To see what a new member sees, set `localStorage.phragDemoRole = "member"` and reload; remove it to be a moderator again.
- **Not done yet:** a CAPTCHA on sign-up (Cloudflare Turnstile, free) for bots that make many accounts.

## Automatic checks (text and photos)

These need `supabase/auto-moderation.sql` (run it last, after `moderation.sql`). **To add it to a site that's already set up:** re-run `moderation.sql` (so the moderators' number counts held items and approving clears a photo), then run `auto-moderation.sql`. Until it's run, everything works as before and the browser checks only warn. Experts and editors are never held or checked.

- **Text is held, not refused.** Captions, comments, map report notes and site-history notes (and "done by" on treatments) are checked when they're saved for rude or hurtful words, email addresses, phone numbers, links to other sites (`.gov`, `.edu`, iNaturalist, GBIF and this site are fine) and long runs of one character. A hit is saved but held: a photo post waits for approval, a comment is seen only by its poster (marked "Waiting for a moderator"), and a map report or site entry stays on the map without its notes. The database decides this (`text_flag()` in triggers), so it can't be skipped.
- **A heads-up first.** Before sending, the page runs the same rules (`text-check.js`) and says what it found ("this has a phone number…"). Sending the same text again sends it anyway. Email addresses and phone numbers get a "please don't share" line, since many visitors are kids.
- **Held for a check.** Moderators see everything held in the **Held for a check** list in the Moderation panel, with the reason: **Allow** or **Hide** a comment, **Allow** or **Remove the notes** on reports and site entries. Held photo posts are under **Waiting for approval** with the reason. Removed notes are kept in the activity log. The **My account** number counts held items too. The expert review dashboard says when a report's notes are held, and the Darwin Core download leaves held notes out.
- **The word list** is in `supabase/auto-moderation.sql` and `text-check.js`, base64-encoded so it isn't readable at a glance. A `*` at the end means "and longer words that start with it". To add a word to the database only, run `insert into public.moderation_words values (encode(convert_to('word', 'UTF8'), 'base64'));`. To change the list for good, change both files (`tests/auto-moderation.check.js` checks they match).
- **Photos** are checked by NSFWJS (MIT) **in the browser**: nothing is sent anywhere to check a photo. The library (2.7 MB with TensorFlow.js) and the model (2.6 MB) are both served from this site (`models/nsfw/`, jsDelivr as a backup for the library) and load only when a photo needs checking; each result is remembered in the browser (`phragPhotoChecks`). Choosing a photo starts the download, so the check at upload is quick.
  - At upload (photo feed and map report photos): a photo the check calls clearly inappropriate is refused; a borderline one is posted but waits for a moderator ("the photo check").
  - On display (photo feed, the map's photo pins, the expert review dashboard): a photo is lightly blurred while it's checked ("Checking photo…"), then shown, or kept heavily blurred with "Hidden: may be inappropriate. A moderator will check it." Visitors can't un-blur it; moderators get a **Show** button. The browser then tells the database (`auto_flag_photo()`), which only adds the photo to **Held for a check**; it never hides anything, so nobody can hide other people's photos with it (at most 30 an hour from one connection). **Looks fine** stops the blur for everyone (`photo_cleared`); **Hide photo** hides the post. Approving a waiting photo also clears it, so photos a moderator has seen aren't checked again. Experts' photos aren't checked.
  - If the checker can't load or a photo can't be checked within 20 seconds, the photo is shown; at upload, the photo goes ahead after 15 seconds and is still checked on display. New members' photos are still approved by a person first.
  - Thresholds are in `photo-check.js`: Porn + Hentai ≥ 0.85 refuses; Porn + Hentai + Sexy ≥ 0.5 holds or blurs. The four life-stage photos score 0.012 or less.
- **Demo mode** keeps held items and blurred photos in this browser (`phragPhotoFlags` holds the blurred photos).

## Is this suitable for cows? (grazing card)

Like a listing on a rental site, but for cows: every Phragmites dot on the map has a **🐄 Suitable for cows?** box in its popup (`grazing.js`). Opening it gives a verdict, **Good candidate**, **Maybe: check first** or **Not suitable**, the reasons, and **Who to ask**.

- **What it looks at:**
  - **The kind:** invasive is good; native is "leave it"; not sure or not identified means check first.
  - **Whether the last check found none.**
  - **Who manages the land**, from Utah's land ownership map (Utah Trust Lands Administration, shared through UGRC):
    - state wildlife management areas, BLM and state trust land count in its favor;
    - refuges, national forests, lake and river beds, tribal and private land mean ask first;
    - national parks, military land and road land are ruled out.
  - **What the land is used for**, from Utah's Water Related Land Use map (2021): wetland or farmland counts in its favor, open water means it must be drained first, and town rules it out.
  - **Inside a BLM grazing allotment.**
  - **Pasture or hay fields within 3 km** (likely cattle nearby).
  - **The nearest herd on our map** (within 50 km; within 15 km counts in its favor).
  - **Patch size:** acres are turned into "enough for about N cows for a summer" at USU's 1.2 cow-months per acre over 3.5 months. Small patches mean check first, because fencing may cost more.
  - **Herbicide or grazing logged in the site history:** herbicide in the last year means check the label.
  - **The season:** about May to mid-September, before seed heads form.
- **Verdict:** any ✗ makes it **Not suitable**. Otherwise **Good candidate** needs invasive, no "check first" reasons, and at least one land reason in its favor. Everything else is **Maybe**.
- **It's an estimate.** The rules follow USU Extension's fact sheet (source [1] under "Does grazing work?": grazing suits places where water can be drained, cows can be fenced in and kept off native plants, and water quality is protected). Water depth, fencing and the owner's OK can only be checked on site, and the card says so.
- **When it asks:** the three map services are asked only when someone opens the box, about that spot rounded to about 100 m (1 km for community reports, the same as their public spot). Answers are kept for the visit. If the land lookup fails, the card says so and offers **Try again**. The privacy page lists these services.
- **Where cows could graze** (map panel): two layers, off by default.
  - **Who manages the land:** the Utah ownership map, with a legend.
  - **BLM grazing allotments:** land where cattle graze under permit.
  - Both are pictures drawn by those agencies' servers (`gis.trustlands.utah.gov`, `gis.blm.gov`) and credited on the map.
- **Changing the rules:** the land types and their wording are the `LAND` table near the top of `grazing.js`; the thresholds (`PASTURE_KM`, `AUM_PER_ACRE`, `HERD_NEAR_KM`…) are constants beside it. Only the Utah Division of Wildlife Resources and BLM Utah websites are linked under **Who to ask**; the other agencies' sites refused automated checks, so they're named without a link.
- `tests/grazing-card.check.js` answers the map services with made-up data, so it never depends on them.

## Cow herds (digital herding)

The map shows where our herds are and how they relate to Phragmites.

- **Cow herds layer:** each herd is a cow marker with a dashed ring (2 km, roughly how far it can graze). Tick or untick "Cow herds" and "Grazing range" under **Map layers** (folded until opened). The choice is remembered.
- **Connection to Phragmites:** each herd's popup and its entry in the **Cow herds** panel say how many invasive Phragmites records lie within 2 km, or how far away the nearest one is. The count uses the records currently loaded (iNaturalist, GBIF and community reports).
- **Adding herds:** signed-in editors and experts see **Add a herd** in the panel: name, number of cows, activity, date and notes, then click the map for the spot. They can also **Remove herd** from a herd's popup. Everyone else can only look. This needs `supabase/herds.sql` to be run once; until then the herd list says it couldn't load. In demo mode herds stay in the browser.
- **The key (simpler map, December 2026):** the team found the map confusing, so it now uses three colours only, shown as chips across the top of the map: 🔴 Invasive, 🔵 Native, ⚪ Not sure which kind (records not identified to subspecies and "not sure" reports together). Each chip shows its count and hides or shows that kind when tapped; downloads follow them. Grey dots are drawn smaller and under the red and blue ones. Community reports are **pins** (✓ once an expert verified them), public records are dots. Older records (over 5 years) and places where it's gone are hidden by default (switches under **Filters**). A **How to read this map** box opens on the first visit and from the **?** button. Popups show a big title, one line (verified, seen, county), the cow card, the last check and treatment, then **More details** (folded) and the site history. The panel starts with two big buttons, **Report Phragmites** and **Find Phragmites near me**; everything else is folded under Filters, Map layers, This time of year, Tools, and About this data. Filters are remembered under a new key (`phragMapFilters`), so older choices reset once. `tests/simpler-map.check.js` covers it.
- **Herd locations are shown exactly as entered.** Put the herd where the grazing area is, not at a private home or corral.

## Experts' photos and social links

- Each card in **Experts We Talked To** has a photo box. Editors add a photo with **Edit page**, same as other photos. Empty boxes are hidden from visitors.
- The footer has social links (Instagram, Facebook, YouTube, TikTok). Editors press **Edit page**, click a name, and type the https:// address. The team's Instagram and Facebook are built in (taken from https://b4fll.wordpress.com/); an address saved by an editor replaces the built-in one, and saving an empty address removes the link. Links with no address stay hidden. Only https:// addresses are accepted. These links appear on the home, identify, team, privacy, Report Phragmites and Members pages. The not-found page (`404.html`) shows only the built-in Instagram and Facebook addresses, so if an editor changes one, change it in `404.html` too.

## Phragmites near me (live alerts)

Near the top of the map panel, **Find Phragmites near me** follows the visitor's location live on the map (a blue dot with a dashed red ring showing the alert distance) and lists the 5 closest invasive Phragmites records with their distance and direction ("150 m south"). When they come within the distance they picked (100 m, 250 m, 500 m, 1 km or 5 km; remembered), they get an alert on the map with **Show it**, plus a vibration (phones that support it, not iPhones) and three short beeps (can be turned off; the sound is switched on by the Start tap, since iPhones mute sound a page starts on its own). If they tick **Also notify me when this page is in the background**, they also get a phone or computer notification while the tab isn't showing. Each record alerts once, and again only after you've gone well past it (1.5 × the distance).

- **Which records:** invasive only (iNaturalist, GBIF and community reports marked invasive), not sites last checked as gone. Older records and community reports (shown rounded to about 1 km) are labelled as such.
- **Privacy:** the location stays in the browser. Nothing is sent or saved; `tests/nearby.check.js` checks that no request contains it.
- **Limits of a website:** it works only while the map page is open. It can't track with the browser closed or the phone locked, so it keeps the screen on while following (Wake Lock, where supported). A real background alert would need a phone app.
- **iPhone and iPad:** every browser there (Safari, Brave, Chrome) is Safari underneath. They don't vibrate, and they show notifications only for a site added to the Home Screen: in Safari, **Share > Add to Home Screen**, then open it from that icon (`manifest.webmanifest` and `icons/` make it open the map as an app). Until then the notification box is greyed out with that explanation, and alerts show and beep on the page. Signing in inside the Home Screen app may need doing again, since it keeps its own cookies.
- **When location doesn't work** (turned off, blocked for the site, or blocked by a privacy app or extension), the panel says so right under the button, with steps for iPhone, Android or a computer. If nothing answers at all within 15 seconds, it says so too instead of "Finding you…" forever.
- Moving the map yourself stops it following you; **Back to me** re-centers. On phones, the page scrolls up to the map once your location is found, so the alert is visible (not before, so a location problem stays on screen).

## Map extras

- **Remembered filters:** the map's checkboxes are restored the next time the same browser opens it.
- **County, year and status filters:** under **Filters**, pick a county (it is outlined and the map zooms to it), a range of years seen (from/to, built from the records' dates; a backwards range is swapped), and a status: verified by an expert or waiting for one (community reports), treated, or last check found none. The panel says "Showing N of M records" (or that nothing matches), and **Clear county, year and status** resets them. Picking years also shows records older than 5 years, and "Last check found none" also shows hollow sites, even if those switches are off. Unlike the chips and switches, these choices aren't remembered, so the map never opens half-empty. Every popup says its county, and the downloads (CSV, GeoJSON, KML, shapefile) gain a `county` column. County outlines come from `data/utah-counties.json`: Utah's 29 counties from the US Census Bureau's 1:20,000,000 cartographic boundaries, rounded to about 10 m (17 KB). They are simplified, so a dot within about a kilometer of a county line can be counted in the neighbouring county; community reports are placed by their rounded public spot. The file isn't refreshed by any workflow (county lines rarely change).
- **Copy link to this view:** gives a link that opens the map at the same position and zoom.
- **Download shown records:** CSV or GeoJSON of the records that pass the current filters, with a credit for each source. Community reports use the rounded public locations. GBIF and iNaturalist records are licensed per record, so credit them if the data is reused.

## Hidden items

On the Report Phragmites page, experts and editors see a **Hidden items** panel (inside the **Moderation** panel) listing hidden photos and comments, each with a **Restore** button. This replaces editing `status` in the Table Editor by hand. Restoring a comment whose photo is still hidden won't show it publicly until the photo is restored too, and the panel says so. Hiding or restoring keeps open comment panels open. The photo feed also has filter chips (All, Looks invasive, Looks native, Not sure).

## Automatic jobs (GitHub Actions)

Three jobs run on GitHub's servers with nobody online. Check them under the repository's **Actions** tab. To run one now: pick it, then **Run workflow**.

- **Refresh map data** (`.github/workflows/refresh-data.yml`): every Monday it re-downloads the iNaturalist and GBIF records and commits them if they changed. Each download is tried up to 3 times, and the push is retried if someone changed `main` meanwhile. If the new data looks wrong (too few records) it stops and publishes nothing.
- **Keep database awake** (`.github/workflows/keep-database-awake.yml`): twice a week it asks Supabase for one row so the free plan doesn't pause the project after a quiet week. If the project is ever paused, this job fails and GitHub emails the repository admins. Restore the project from the Supabase dashboard.

- **Activity alerts** (`.github/workflows/activity-alerts.yml`, `scripts/activity-alert.py`): every hour it asks the database what team members changed (`activity_digest()` in `supabase/members.sql`). If anything worth checking happened (page edits, members added or removed, reports deleted, photos hidden, accounts blocked, or an unusual amount of routine work), it comments on the **Website activity alerts** issue, and GitHub emails everyone watching the repository. **To get the emails:** on the repository page, **Watch > All Activity** (or **Custom > Issues**), and make sure email notifications are on in your GitHub settings. The comments show counts only, because the repository is public; who did what is on **My account > Activity log**. The first run creates the issue; keep it open.

GitHub switches scheduled jobs off after 60 days with no activity in the repository. The weekly data commits count as activity, so this shouldn't happen while the refresh job is working.

## Languages

The menu has a language button (a globe and the current language). It opens a card with a search box and every language, each written in its own script with the English name under it: English, Spanish, then Vietnamese, Korean, Samoan and Tongan (languages many Utah families speak at home), then Tamil, Telugu, Hindi, Mandarin, Arabic, Hebrew, Russian and most European languages (37 choices in all). Typing filters the list, Enter picks the first match, the arrow keys move through it, and Escape or a click elsewhere closes it. Picking one translates everything on the page with Google Translate: the text in the HTML, the text editors saved with **Edit page**, and the map, Report Phragmites and review screens. The choice is remembered in a cookie (`googtrans`), so it stays on as visitors move between pages. Picking **English** switches it off.

- Translations are automatic, so the wording can be imperfect. There is nothing to translate by hand, and new edits are translated as soon as they are saved.
- **Editing happens in English only.** While another language is on, **Edit page** shows a **Switch to English** button instead of starting to edit, because saving would otherwise store Google's translation in place of the English text. Picking a language while you have unsaved edits asks first; choosing to stay keeps the edits and the language.
- If a translation makes the menu too wide for a laptop screen, the menu tightens and the language button shows just its globe.
- Arabic and Hebrew turn the page right-to-left; the maps and the editor bar stay left-to-right.
- In English the site never contacts Google. Only visitors who pick another language load Google's script, and the privacy page says so.
- Words that must stay as they are (the scientific names in italics, the site name, the contact email) are marked `translate="no"` in the HTML. Do the same for any new ones.
- **Adding or removing a language:** edit the `LANGS` list at the top of `translate.js`: Google's language code (Hebrew is `iw`), the name in that language, and the English name.
- Google no longer officially offers this widget to new websites. It still works, but it could stop one day; if it does, the picker still shows and pages stay in English.

## Privacy page

`privacy.html` explains what the site collects, who else handles it, and the rules for photos and comments. The team's contact email is written into this page and into the **Contact Us** section at the bottom of the home page; changing it means editing both HTML files. A coach or teacher should read it before the site is shared widely; it was written by students and hasn't been reviewed by a lawyer.

## Refreshing the data

```
powershell -ExecutionPolicy Bypass -File scripts/fetch-inat.ps1
powershell -ExecutionPolicy Bypass -File scripts/fetch-gbif.ps1
```

The same two scripts also run automatically every week (see "Automatic jobs"), so you only need to run them by hand to refresh the map between those runs. Records older than 5 years are hidden by default and drawn faded when shown (`OLD_YEARS` in `map.js`). GBIF data is licensed per record (CC0, CC-BY, or CC-BY-NC); credit both GBIF and iNaturalist on the site and in Sources. We store only location, date, taxon, and link, never photos or usernames.

## Keeping insiders honest

A signed-in editor, expert or moderator could misuse their access, or their account could be taken over. These rules live in the database, so they hold even if someone skips the website. They need all nine SQL files run once after updating (see "Connecting the database").

- **Owners.** Only owners can add, approve or remove editors, so one editor can't lock the rest of the team out. Owners are set only in the Supabase dashboard (**Table Editor > `owners`**, one email per row); the first run makes everyone who was an editor at the time an owner. Owners show an **Owner** badge on My account, and nobody can remove them from the website. Nobody can add themselves or approve their own request.
- **Activity log.** Member changes, report decisions and deletions, hiding, restoring, approving, dismissing reports, blocking, unblocking, viewing posters' emails, deleted cow herds and treatment records, and changes to other people's treatment results are written to `audit_log` with who did it and when. Editors read it on **My account > Activity log**. Nobody can change or delete it from the website (only from the Supabase dashboard).
- **Editors' content.** A social link must go to its own network (the Instagram link to instagram.com, and so on). Photos must be uploaded through the website (JPEG, named the way the site names them, at most 30 an hour). A saved item can't be renamed, and one person can save at most 300 changes an hour. **Previous versions** shows who saved each version.
- **Experts' reports.** Experts can only change a report's status and note. The database records who decided and when, whatever the browser sends. Deleting for good waits 7 days after the rejection.
- **Moderators.** Whoever hides something is recorded as the person signed in. Dismissed reports are kept as resolved, not deleted. At most 10 blocks an hour, and someone who lost a team role in the last 7 days can't be blocked (ask an owner). Each look at posters' emails is logged.
- **Automatic hiding** counts reports only from accounts at least a day old, and never hides posts by team members or experts.
- **Alerts.** Every hour, team activity is summed up (counts only) on the GitHub issue **Website activity alerts**, which emails everyone watching the repository (see "Automatic jobs").
- **Photo addresses.** New shared photos are stored under a random folder name, not the poster's account id; who uploaded a photo comes from Supabase's own record, and a post can only use a photo its poster uploaded.
- **Report photos.** Besides 60 an hour for the whole site, one connection can attach at most 6 photos an hour: the site first asks `report_photo_slot()` for a one-time name (valid for 30 minutes), and storage accepts only such names.
- **Read-only views.** The public views (`public_reports`, `public_posts` and others) can't be written to.

**Supabase settings to check** (**Authentication > Sign In / Providers** and **Email**): keep **Confirm email** on (roles and requests need a confirmed email), keep **Allow anonymous sign-ins** off, and keep **Secure email change** on.

## Members and editing

Anyone can make an account: they sign in at `login.html` (or the **Sign in** button in the menu) with Google or with an email link, and the first sign-in creates the account. That alone lets them post and comment in Neighborhood. Two roles give more:

- **Editors** can change website text and photos without touching code, and approve new members.
- **Experts** can verify or reject map reports.

**How someone gets a role (no dashboard needed):**
1. They sign in, then on **My account** they pick **On the team** or **An expert**, write who they are (for example "Dr. Lee, USU Extension"), and press **Send request**.
2. Every editor sees a number on their **My account** button in the menu (for example **My account 2**) whenever someone is waiting. It links to the **Members** section of their My account page.
3. The editor reads the note and presses **Approve** or **Decline**. Approving adds the person's email to `member_emails`; they get the role on their next page load.

Only check the note: anyone can sign up and ask, so approve only people you know. The email shown is the one they actually signed in with (the database takes it from the sign-in, not from anything they typed).

**Adding someone ahead of time:** in **Members > Add someone**, type their email and pick a role. They get it whenever they first sign in with that email, so you don't need to know when that will be. The same section lists **Current members** with a **Remove** button (an editor can't remove their own editor role, so the team can't lock itself out; another editor can). A role counts from the person's next page load. Only **owners** can add, approve or remove editors, and nobody can remove an owner from the website (see "Keeping insiders honest").

**From the Supabase dashboard** (still works, and is how the very first editor is added): **Table Editor > `member_emails` > Insert row**, type the email, pick `editor` or `expert`, Save. Use two rows if someone needs both roles. Emails can be typed in any capitalization. The older `editors` and `experts` tables (by user ID) no longer grant anything: `members.sql` moved everyone in them to `member_emails`.

**Setup:** run `supabase/access-requests.sql` once (after `members.sql`). Until then the request form and the Members section stay hidden, and roles can only be added from the dashboard. Demo mode keeps the request list and member list in the browser (`phragDemoRequests`, `phragDemoMembers`).

### Signing in with Google

The **Continue with Google** button appears on the sign-in page and in the menu's sign-in panel by itself once Google is switched on in Supabase; until then only the email link shows. It needs a Google account for the team (a coach's or a team account, not a student's) and about 15 minutes:

1. Go to **console.cloud.google.com**, create a project (e.g. "Phragmites website").
2. **APIs & Services > OAuth consent screen**: choose **External**, enter the app name ("Phragmites Project"), a support email and the website address, and save. Leave scopes as they are (email and profile). Then **Publish app**, so people outside the team can sign in.
3. **APIs & Services > Credentials > Create credentials > OAuth client ID**, type **Web application**.
   - **Authorized JavaScript origins:** `https://b4fll.github.io`
   - **Authorized redirect URIs:** `https://<your-project>.supabase.co/auth/v1/callback` (Supabase shows this exact address on its Google provider page).
4. Copy the **Client ID** and **Client secret**.
5. In Supabase: **Authentication > Sign In / Providers > Google**: switch it on, paste both, Save.
6. Check **Authentication > URL Configuration > Redirect URLs** includes the site's pages (e.g. `https://b4fll.github.io/phragwebsite/**`), as for email links.

If the site moves to a new address, update the JavaScript origin in step 3 and the redirect URLs in step 6. School Google accounts sometimes block signing in to outside sites; those people can use the email link instead. Someone who used the email link and later uses Google with the same address gets the same account.

**Editing the site:** sign in, open any page, and press **Edit page** in the bar at the bottom. Click any dashed text to type; click a photo box to upload a photo; press **Save changes**. Changes go live for everyone right away, with no GitHub push.

- Photos are shrunk and re-saved as JPEG, which also removes hidden location data from phone photos. Add a short description for each photo (it is read aloud to blind visitors). Leaving it blank asks once more before accepting it. Number boxes (like "experts consulted") accept only numbers such as 12, 1,200 or 100+; Save refuses anything else and says why. An expert card with no photo shows a plain placeholder circle so the names line up. While editing, screen readers announce each photo box as a button ("Add a photo" or "Change photo").
- Blank cards, bullets and sources are hidden from visitors. **Our Research** is hidden entirely until it has some text (a heading alone doesn't count) or a photo. Press **Edit page** to see every blank, each with a hint about what to write. To add something, fill in a blank. To remove it, clear its text (and remove its photo). **Experts We Talked To** always shows. Its first three cards come from the team's presentation script, without the experts' names until they agree to be named; the other three are blanks to fill in.
- In the HTML, `data-optional` marks a card or section that hides while blank; give it `hidden` too, so it doesn't flash while the page loads.
- **Adding more boxes:** while editing, a dashed **+ Add another ...** button appears under each list that can grow: research bullets, plan steps, comparison-table rows, experts, journey steps, team members and sources. It adds a blank box (up to 40 per list), which is saved like any other text when you press **Save changes**. A new box you leave blank disappears, and so does one you add and then **Cancel**. Visitors see only boxes with text. To remove a box later, clear its text.
- In the HTML, `data-grow="expert"` on a list's container turns this on; its last child is the template that gets copied, and `data-grow-label` names the button. Keys are numbered, such as `expert-7-name`. Only lists that number their boxes this way work (not the Identify page's two lists, which share one numbering).
- Text is plain text only (no bold or links). Ask a developer if you need more.
- Every save is also kept in the `site_content_history` table. Press **Previous versions** in the bar (when not editing) to see earlier values of the text and photos on that page and **Restore** one. A restore is saved as a new change, so it can be undone the same way. The original text written in the HTML is not in the history, only values saved through the editor. A box added with **+ Add another** and later cleared is listed too, and **Restore** brings the box back. No database change is needed.
- **Two editors at once:** if someone else saved an item you are also changing since you opened the page, saving asks before replacing their version (theirs stays in Previous versions). If two editors both add a box to the same list at the same time (both get, say, expert 7), both are kept: the second one to save gets the next number, and their page reloads to show both and says so. No database change is needed.
- Replaced or removed photos are not deleted from storage, because **Previous versions** can bring them back. Each is small (shrunk before upload); if storage ever fills up, delete old files from the `site-images` bucket in the Supabase dashboard.
- The text inside the HTML files is just the starting default. Saved edits override it.


Supabase's free email sender is limited to a few sign-in emails per hour. If your team needs more, set up a custom SMTP sender under **Authentication > SMTP Settings**.

Until the database is connected, **demo mode** lets you try everything with a "demo member" button; edits then stay in your own browser only.

## Editing code

The starting text of each page is in the HTML files. Anything with `data-edit="..."` or `data-edit-img="..."` can be edited by members.
