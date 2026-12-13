# Evidence: site timeline (re-visit checks, treatment log, acres)

Date: 2026-12-13. Branch: `feat/site-timeline`. **Needs `supabase/site-history.sql` to be run once** (after `members.sql`).

## Why

The map showed where Phragmites was seen, often years ago, but not what had happened since. Land managers need to know whether a patch is still there and what has been tried on it. Items 1–3 of the feature list asked for a treatment log, dated re-visits on an existing pin, and a rough patch size.

## Changes

- **Site history on every dot** (iNaturalist, GBIF, community reports): the popup lists checks and treatments, newest first, with **Add a check** and **Log a treatment**. Both open an **Update this site** form in the panel.
  - **Check:** anyone can add one, with no sign-in. It records a date and one of still there, bigger, smaller or gone, plus notes.
  - **Treatment:** needs a sign-in. It records the method, the date, who did it and **Did it work?**. Whoever logged it, or any expert or editor, can change **Did it work?** later and can delete the entry.
- **The dots change:**
  - An old record that was checked recently and found still there is no longer faded. This fixes stale data one site at a time.
  - A dot whose last check found none is hollow, and a new filter hides those.
  - Treated sites get an outer black ring, explained in the legend.
- **Acres:** reports have an optional acres box. Acres show in the popup, on the review dashboard and in downloads.
- **Downloads** have four new columns: `acres`, `last_checked`, `last_condition` and `treatments`.
- **Security (SQL):**
  - The database takes the user ID from the sign-in, never from the browser.
  - A report must exist and not be rejected before history can be added to it.
  - Site IDs, dates, text lengths and the check/treatment fields are all validated.
  - Spam limit: 10 entries an hour per connection, and 200 an hour overall.
  - The public read the `public_site_events` view, which leaves out who added each entry.
  - Deleting a report deletes its history.
- **Before the SQL is run:** the popups show no history and reports save without acres. The reporter is told the acres couldn't be saved.

## How it was checked

- **SQL:** **33/33** in PGlite, an in-memory Postgres, with stand-ins for Supabase's auth functions and default table permissions.
  - Re-running `schema.sql` and `site-history.sql` in either order works.
  - Acres are shown in `public_reports`, and negative acres are refused.
  - Visitors can add checks but not treatments, and a user ID sent by the browser is thrown away.
  - Bad site IDs, wrong field combinations, future dates and long notes are refused, and so are checks on missing or rejected reports.
  - The spam limit lets 10 entries an hour through from one connection and blocks the 11th.
  - The view sets `is_mine` and `by_expert` correctly and hides the user ID.
  - Only the person who logged a treatment, experts and editors can change **Did it work?** or delete an entry. Visitors and other signed-in people can't, and direct updates change nothing.
  - Deleting a report deletes its history.
- **Browser:** `tests/site-timeline.check.js` passed **25/25** in demo mode, plus a stand-in database with no real one contacted. It checks:
  - the dot changes: un-faded after a recent check, hollow when gone, the ring on treated sites;
  - the stats line;
  - the popup contents for visitors and for experts;
  - that visitors are asked to sign in for treatments;
  - saving a check, which turns a "gone" dot solid again;
  - the "gone" filter;
  - the CSV columns;
  - changing **Did it work?**, logging and deleting a treatment;
  - acres on a new report, with 0 refused;
  - the popup fitting a phone screen;
  - before the SQL is run: no history section, and acres dropped with a message;
  - no page errors.
- **Older checks:** all 19 pass. `small-features` needed a test update, because its credit check assumed the credit was the last CSV column.

## Screenshots

- [testing/timeline-expert-popup.png](../testing/timeline-expert-popup.png): a treated report's history as an expert sees it (taken while the popup fades in)
- [testing/timeline-form.png](../testing/timeline-form.png): the Update this site form
- [testing/timeline-phone.png](../testing/timeline-phone.png): the popup on a phone
