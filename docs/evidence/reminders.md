# Evidence: reminders without email (private status link, calendar reminders)

Date: 2026-12-14. Branch: `feat/reminders`. Changes `supabase/report-extras.sql`.

## Request

From the user's wish list, they picked "Reminders without email":
- after a treatment, an "add a follow-up check to my calendar" button (a calendar file, no account needed);
- a private link reporters can use to see when an expert verifies their report.

## What changed

- **Private status link.**
  - When a report is sent, the browser makes a random key (`crypto.randomUUID()`) and sends it with the report as `status_key`.
  - The thank-you panel shows the link `map.html#my-report=<key>` with a **Copy** button. The browser also remembers the key in localStorage (`phragMyReports`, up to 50).
  - **Your reports** at the top of the map panel lists each report: waiting, verified (with the date), "not confirmed" (rejected), or "no longer on file" (deleted), plus the expert's note.
  - When an expert has decided since the last visit, the box says so once and marks that report **New**.
  - On another device, opening the link adds the report there. The key is then removed from the address bar, and a bad key is ignored. **Forget these** clears the list.
  - Because the reporter now sees the expert note, both note fields say so.
- **Database** (`report-extras.sql`):
  - `reports.status_key` holds only a SHA-256 hash.
  - The `hash_status_key()` trigger hashes the key on insert, refuses anything that isn't a random UUID (including a ready-made hash), and never lets the key change on update.
  - `report_status(keys)` is open to visitors. It returns only the key asked for, the status, `decided_at`, `observed_on` and `expert_note`, never the location, name, email or photo. It takes at most 50 keys at a time.
  - Guessing a key isn't practical: it is 122 random bits.
- **Older database:** if the database doesn't have `status_key` yet, the report is sent without it: no link is offered and nothing is remembered. Without `report_status()`, Your reports says checking isn't switched on yet.
- **"Remind me to check this site again"** appears after a check or treatment is saved.
  - Options: 2 weeks, 1 month, 3 months, or next summer (July 15). Checks default to 3 months and treatments to next summer.
  - **Download calendar file** saves a standard `.ics` file: an all-day event with a 9 am alert, escaped text, CRLF line ends and lines folded at 75 bytes.
  - **Add to Google Calendar** opens Google's own "add event" page.
  - Both link back to the site with `map.html?site=<id>`.
- **`map.html?site=<id>`** zooms to that dot and opens its popup after the map loads, even if the filters would hide it. If the site is gone, it says so. Only `inat-…`, `gbif-…` and `report-<uuid>` ids are accepted.
- **Privacy page:** covers the private link, the keys kept in the browser, and that Google Calendar gets the reminder only if that button is pressed.

## How it was checked

- **Database** (PGlite, same harness as the earlier SQL work): new suite **17/17**.
  - A report is filed with a key; a bad key and a ready-made hash are refused; a report without a key still works.
  - Only a hash is stored, and the public view has no key column.
  - The keys' holder sees both statuses (a private report included), labelled with their keys, with no location, name or email. A made-up key finds nothing, and more than 50 keys is refused.
  - After an expert verifies, the reporter sees the status, note and date. An expert can't clear or change a key.
  - Visitors can't change a status or read keys from the table.
  - The attack (93), site-history (32), gaps (37) and reporting (9) suites still pass. The combined nine-file script runs twice on a fresh database and on top of today's.
- **Website:** new `tests/reminders.check.js`, **30/30**, and it passed again on 4 more runs in a row.
  - **Demo mode:**
    - the link and the remembered key;
    - "waiting" in Your reports;
    - after an expert verifies: the news line, "Verified by an expert on Aug 25, 2026", the note and **New**, shown only once;
    - reminder after a check: defaults to 3 months; the Google link has the right day, title and site link; the `.ics` file has the all-day event, the alarm, valid folding and the site link;
    - "next summer" is July 15; "No thanks" closes it; a treatment defaults to next summer;
    - `?site=` opens the popup, even with every filter off, and says so for a missing site;
    - another device: the link shows the status, leaves the address bar, and is kept; Forget these clears it; a bad key is ignored.
  - **Fake older database:** the report is still sent, without its key; no link; "isn't switched on yet".
  - **Fake new database:** the key is sent, `report_status` is asked with only that key, and a rejected report says "not confirmed" with the expert's note.
- The full suite: all 30 `tests/*.check.js` files exit 0 (533 PASS lines). `account-label`, `area-tool` and `better-reporting` timed out once while other work ran alongside, then passed when rerun on their own.

Screenshots: `reminders-link.png`, `reminders-status.png`, `reminders-calendar.png`.
