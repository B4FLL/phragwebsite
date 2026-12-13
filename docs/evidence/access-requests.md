# Evidence: ask for access, approve on the website, Continue with Google

Date: 2026-12-13. Branch: `feat/access-requests`. **Needs `supabase/access-requests.sql` to be run once** (after `members.sql`); Google sign-in also needs the setup in the README.

## Problem

Anyone could make an account, but an editor or expert role only came from a row in `member_emails`, typed in the Supabase dashboard. The team had no way to know when a new teammate or expert had signed up, or that they wanted access.

## Changes

- **Ask for access.** A signed-in person with no role (or one of the two) sees **Ask for access** on My account. They pick team or expert and write who they are. The request stores the email they actually signed in with (taken by the database, not typed), and they can see it waiting or cancel it.
- **Editors are told.** Editors get a number on their **My account** menu button while anyone is waiting (for screen readers: "2 access requests waiting"). It links to the **Members** section of My account.
- **Members section (editors only).** It lists the waiting requests with **Approve** and **Decline**, has an **Add someone** form (add an email ahead of time), and lists **Current members** with **Remove**. An editor can't remove their own editor role.
- **Continue with Google** is on the sign-in page and in the menu's sign-in panel. It appears by itself once Google is switched on in Supabase (the page checks Supabase's public auth settings) and stays hidden until then and in demo mode.
- **Security.** All of this goes through `security definer` functions that check `is_editor()`. The `access_requests` table has row-level security with no policies, so the website can't read or write it directly. Notes are capped at 300 characters, with one request per person per role.
- **Without the SQL:** the request form, Members section and number stay hidden, and the old "ask an admin" text shows.
- The privacy page now mentions Google sign-in and that editors see access requests.

## How it was checked

- **SQL:** `supabase/members.sql` (the part before the policies) and `access-requests.sql` (run twice, to check it is re-runnable) were tested in PGlite, an in-memory Postgres, with stand-ins for Supabase's `auth.uid()`/`auth.jwt()` and the `anon`/`authenticated` roles. **27/27** passed. The checks covered:
  - signed-out visitors can't call the functions;
  - direct reads and writes to the table are blocked;
  - non-editors can't list, approve or add members, including themselves;
  - approving grants the role, a second approval says the request is gone, and declining doesn't grant it;
  - asking for a role you already have does nothing;
  - emails are stored lowercase, bad emails are refused, and long notes are cut to 300 characters;
  - editors can't remove their own editor role;
  - removing a role takes it away, cancelling works, and adding someone clears their matching request.
- **Browser:** `tests/access-requests.check.js` passed **24/24** in Chromium. Part 1 runs in demo mode. Part 2 uses a stand-in Supabase answered by the script, with a fake signed-in session; no real database was contacted. It checks:
  - the menu number and its link;
  - approve, decline, add (lowercased), bad email, and remove;
  - the phone layout;
  - the Google button shown or hidden by Supabase's settings, and that it goes to Google's sign-in with this page as the return address;
  - the request form: sends role and note but never an email, shows the waiting state, cancels;
  - everything hidden when the SQL hasn't been run;
  - no page errors.
- **Older checks:** all 17 others still pass.

## Not tested

- A real Google sign-in, which needs the Google Cloud setup in the README.
- The SQL on the real Supabase project.

## Screenshots

- [testing/access-members.png](../testing/access-members.png): an editor's Members section with two requests
- [testing/access-members-phone.png](../testing/access-members-phone.png): the same at phone width
- [testing/access-request-sent.png](../testing/access-request-sent.png): a new person's request, waiting
- [testing/access-google-bar.png](../testing/access-google-bar.png): Continue with Google in the menu's sign-in panel
