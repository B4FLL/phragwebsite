# Evidence: safeguards against insiders abusing their access

Date: 2026-12-13. Branch: `fix/insider-abuse`. Changes all nine `supabase/*.sql` files. The team runs them all once, in order.

## Request

The user pointed out that editors can remove each other and asked: "What if someone abuses that power?" Four audit agents then reviewed the site "really seriously". Each took the view of a malicious editor, a malicious expert or moderator, an ordinary member, or an anonymous visitor. They tested their attacks against a copy of the SQL in PGlite and never touched the real database. The user then asked to "fix all of them".

## What the audits found, and what changed

**Editors and the member list**
- Any editor could remove every other editor, or add their own second account. Now only **owners** can add, approve or remove editors (`owners` table, set only in the Supabase dashboard and seeded once from the current editors). Owners can't be removed from the website, nobody can add themselves or approve their own request, and every change is logged.
- Roles could come from an unconfirmed email. Roles and requests now use `my_email()`, which reads the confirmed sign-in email. The old `editors` and `experts` tables no longer grant anything: their rows were moved into `member_emails`, so removing someone in one place is enough.

**Editors and site content**
- A social link could point anywhere, for example "Instagram" to a scam login page. The database and `cms.js` now both require the matching network.
- A saved photo could point to any address, including tracking pixels and other sites. Photos must now be the site's own uploads in `site-images` (JPEG, named the way `cms.js` names them, at most 30 an hour). The page also refuses to show anything else.
- Unlimited saves could bury history, and renaming a key could hide a change. Now one person can make at most 300 saves an hour, keys can't be renamed, and **Previous versions** shows who saved each version (`content_history()`).

**Experts and map reports**
- An expert could rewrite a report's location, words or date, set `verified_by` to someone else, and delete rejected reports at once with no trace. Experts can now change only status and note. `verified_by` and `decided_at` are stamped by the database. Deleting goes through `delete_rejected_report()`: it is allowed only 7 days after the rejection, at most 30 a day, and is logged with a copy of the report.
- Experts could delete any report photo. They can now delete only photos that no report uses.

**Moderators (experts and editors) in Neighborhood**
- A moderator could hide something and record another person as the one who hid it, and could quietly delete reports from the record. `hidden_by` is now always the person signed in. Reports are kept as resolved (`dismiss_flags()`), not deleted, and every hide, restore, keep-hidden, approval and dismissal is logged.
- Blocking had no limit, and a removed team member could be blocked straight away to hide their posts. Blocking is now limited to 10 an hour, refused for 7 days after someone loses a role, and logged.
- Each look at posters' emails is logged, with at most 200 at a time.
- Moderators could delete any post or comment outright. Now only the author can delete; moderators hide.

**Members and visitors**
- Through the public views, a visitor could **change or delete rows** (Supabase grants everything on new views by default, and a simple view skips row-level security). Every view is now read-only. This was the most serious finding. The user was sent a hotfix for it the same day.
- New accounts could mass-report something to hide it, including team members' posts. Auto-hide now counts only accounts at least a day old and never hides team members' items.
- Commenting was possible on hidden or unapproved posts. It is now refused (`can_comment_on()`).
- Members' photo uploads had no rate limit (now 20 an hour, refused while blocked). `created_at` could be set in the future to stay on top (now forced to the current time).
- The connection hash was plain MD5 of the IP address, which can be reversed by trying every address. It now uses a secret pepper kept in `private_settings`, and the hash is wiped after 2 hours. Old hashes were wiped.
- A map address-search result was shown as HTML in its popup. It is now plain text.
- supabase-js had no integrity hash. It now loads `dist/umd/supabase.js` (the published file) with a SHA-384 hash. That hash matches jsDelivr's published SHA-256 and unpkg's copy.

**The activity log**
- `audit_log` has no policies. It is written only by `log_action()`, which no visitor can call directly, from inside the database functions and triggers. Editors read it on **My account > Activity log**, in plain sentences, 50 at a time with **Load older**.

## How the website copes with a database that hasn't been updated yet

Report deletes, dismissing reports, the history list and the owner checks all try the new database function first. If it doesn't exist yet (`PGRST202`), they fall back to the old way. The Activity log hides itself until `members.sql` has been run.

## How it was checked

**Database (PGlite with Supabase's roles, default privileges, `auth.users` and storage stubbed; scripts kept outside the repo):**
- Attack suite: every audit finding, re-tried as the attacker after the fix. **93/93** passed. All nine files load twice in a row (re-runnable).
- Earlier moderation suite: **62/62** passed. Five expectations were updated because of intended changes: an expert's post is no longer auto-hidden, and reports are resolved instead of deleted.
- Earlier site-history suite: **32/32** passed.
- Upgrade test: today's live SQL with sample data (an editor only in the old `editors` table, an old MD5 hash, an open report, a rejected report), then the new files on top. **10/10** passed. It covers:
  - old editors become owners and keep editing;
  - old hashes are wiped;
  - old reports still show;
  - a report rejected before the change can still be deleted;
  - the views are read-only.

**Website (Playwright, Chromium):**
- New `tests/insider-safeguards.check.js`, **35/35** passed:
  - demo mode: owner and non-owner, the activity log, social-link refusal, an outside photo not shown;
  - a fake connected site (`fakeproj.invalid`): supabase-js loads with its hash, the search popup is text only;
  - report delete: the refusal shown on the map and on the review dashboard, and the fallback;
  - dismiss reports and its fallback;
  - who saved each version;
  - photo addresses;
  - owner badge and buttons, and the activity log text.
- `tests/delete-rejected.check.js` now covers the fallback path (the new function itself is in the check above): **13/13** passed.
- The full suite: all 26 `tests/*.check.js` pass against the final code. `critic-fixes` failed one step once, while other checks were running at the same time, then passed 4 runs in a row on its own.

Nothing touched the real database. Every check blocks `*.supabase.co`.

Screenshot: `insider-account.png` (My account as a non-owner editor: owner badge, disabled Remove buttons, Activity log).

## Supabase settings for the team

- **Confirm email:** on.
- **Allow anonymous sign-ins:** off.
- **Secure email change:** on.

## Left for later

- Community photo paths still contain the poster's user id.
- The report-photo quota is site-wide, so one person can use it up.
- Editors aren't emailed when content changes.
