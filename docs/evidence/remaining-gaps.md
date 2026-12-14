# Evidence: the three gaps left after the insider safeguards

Date: 2026-12-14. Branch: `fix/remaining-gaps`. Changes `supabase/community.sql`, `moderation.sql`, `report-extras.sql` and `members.sql`. The team runs all nine files once more, in order.

## Request

After [insider-abuse.md](insider-abuse.md), three gaps were left open. The user said: "fix the last three gaps too".

## What changed

**1. User ids in Neighborhood photo addresses.** Every photo used to live in a folder named after the poster's account id, so each public photo address carried that id. Anyone could use it to link a person's posts across different display names.
- New photos are saved as `<random id>/photo.jpg`.
- Who uploaded a photo now comes from Supabase's own record (`storage.objects.owner_id`), not the folder name. This applies to reading, deleting and the 20-an-hour limit.
- A new `check_post_photo()` trigger allows a post only with a photo its poster uploaded, and refuses a photo that is already in another post. Before, the folder name enforced this.
- Old `<user id>/...` photos keep working. The live database had no public posts, so nothing needed renaming.
- The website falls back to the old name if the database hasn't run the new SQL yet.

**2. The report-photo limit was site-wide only.** One person could use up all 60 uploads an hour.
- Before uploading, the website asks `report_photo_slot()` for a one-time name. One connection gets at most 6 names an hour. The connection is judged by the same secret-mixed hash as reports, and the hash is deleted after 2 hours.
- Storage accepts only names handed out in the last 30 minutes. Each name works once, and the 60-an-hour site-wide cap still applies.
- When the limit is reached, the report is sent without the photo and the page says why.
- Before the new SQL is run, the website makes up a random name as before.

**3. No email when team members change things.**
- A new GitHub Action, `.github/workflows/activity-alerts.yml` running `scripts/activity-alert.py`, checks every hour. It reads `activity_digest()`, which gives counts only: page edits with the item names, member changes, report deletes, hidden posts, blocks and so on, and how many people acted. It never includes names, emails or saved words.
- If something worth checking happened, it comments on the **Website activity alerts** issue, and GitHub emails everyone watching the repository. "Worth checking" means any of those changes, or 25 or more routine actions such as report decisions.
- The issue body keeps a hidden marker of how far the last check got, so nothing is reported twice.
- The repository is public, which is why the comments carry counts only. Names stay on **My account > Activity log**.
- No secret or new account is needed: the job uses the public values in `config.js` and GitHub's built-in token.

## How it was checked

**Database (PGlite, the same stand-in as before, with `storage.objects.owner_id`):**
- New suite: **37/37** passed:
  - photos: random names accepted, old-style and odd names refused;
  - posts: another person's photo, a never-uploaded photo, or a photo already in another post are refused, and the photo can't be swapped later;
  - access: who can see and delete waiting photos, and the public address has no user id;
  - report photos: 6 names per connection, other connections unaffected, made-up, reused and expired names refused, the slot list unreadable, only a hash kept, names deleted after 2 hours, the site-wide limit still holding;
  - the summary: counts, item names, no emails or saved words, nothing new after the latest ids, at most 7 days back.
- Earlier suites still pass: attacks **93/93**, moderation **62/62**, site history **32/32**.
- The combined nine-file script runs twice as one query, both on a fresh database and on top of today's.

**Alert script:** run against a fake Supabase and a fake GitHub on this computer.
- The first run creates the issue and starts from the current activity.
- Nothing new: no comment.
- A few routine actions: no comment, but the marker moves on.
- Notable changes: one comment, worded as in the README.
- 30 routine actions: one comment.
- A database without the function: the run ends quietly with a message.

**Website (Playwright):**
- New `tests/remaining-gaps.check.js`, **8/8** passed:
  - the Neighborhood upload uses a random folder, and the post points at it;
  - it falls back to the old name on an old database;
  - a report photo uses the handed-out name;
  - over the limit, nothing is uploaded and the reason is passed on;
  - before the new SQL, a random name is used.
- The full suite: all 27 `tests/*.check.js` pass. `map-usability` first caught that an odd answer from the slot function gave a photo the name ".jpg". The website now accepts only a real id from it, and the check passes.
