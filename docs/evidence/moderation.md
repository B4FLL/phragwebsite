# Evidence: Neighborhood moderation (approval, auto-hide, moderator number, blocking, emails)

Date: 2026-12-13. Branch: `feat/moderation`. **Needs `supabase/moderation.sql` to be run once** (after `community.sql`).

## Problem

The team asked how to deal with bots, human spammers and people posting inappropriate pictures in Neighborhood photos. Anyone who signed in could post a photo that went public straight away. Reports only drew a red line for moderators, who had no way to see who was behind a post. Nothing stopped one account from posting again and again.

## Changes

1. **New members' photos wait for approval.** A photo from someone with fewer than 3 approved photos is saved with `approved = false`. Only the poster and moderators (experts and editors) can see it. The poster sees it under "Your photos waiting for approval", with a message after posting. Moderators see it under **Waiting for approval** with **Approve**, **Hide** and **Block account**. Experts' and editors' photos never wait. The database sets `approved` in a trigger, so whatever the browser sends is ignored.
2. **3 reports hide an item.** When 3 different people report the same photo or comment, it is hidden at once with `hidden_by` left empty. **Hidden items** labels it "Hidden automatically after 3 reports" and lists the reasons, with **Restore** or **Keep hidden**. Any moderator decision clears that item's reports, so a restored item isn't hidden again by old reports. Items with fewer reports are listed under **Reported**.
3. **A number for moderators.** The **My account** menu button shows how many things wait: photos to approve, reported items and items hidden automatically, plus access requests for editors. It links to `community.html#moderation`, or to the Members section when access requests are waiting. My account also has a line saying how many Neighborhood items need a look.
4. **Blocking.** **Block account** hides everything the account posted and stops it posting, commenting or reporting. An optional reason is seen only by moderators. **Blocked accounts** shows the email, the reason and who blocked it. **Unblock** puts back only what the block hid. Experts, editors and yourself can't be blocked.
5. **Emails for experts and editors only.** Moderators see the sign-in email next to the name on every photo and comment, and in every moderation list. The email comes from `author_emails()`, which returns nothing to anyone else; the public views never include it. The privacy page now says moderators can see it. It also lists the approval step, auto-hide and blocking under the community rules.

**Without the SQL:** the page works as before. There are no Block buttons and no emails, and nothing waits for approval. **Hidden items** still works.

**Demo mode:** the same rules are kept in localStorage. `localStorage.phragDemoRole = "member"` turns the demo member into an ordinary member, so the approval step can be tried.

**Not done:** a CAPTCHA (Cloudflare Turnstile) against bots that make many accounts. It needs a Cloudflare account and a setting in Supabase.

## How it was checked

- **SQL:** `schema`, `cms`, `members`, `community` and `moderation` were run in PGlite, an in-memory Postgres. Stand-ins were used for Supabase's `auth`/`storage` schemas, its roles and default grants. **61/61 checks passed.** They covered:
  - both files re-run in either order;
  - a new member's photo waits, even when `approved = true` is sent;
  - experts' and editors' photos go straight up;
  - visitors and other members can't see a waiting photo, its file or its comments;
  - the poster and moderators can see it;
  - the poster can't approve it;
  - `approve_post` is refused for members and visitors;
  - the 3rd approved photo makes a member trusted;
  - one person can't report twice;
  - 2 reports keep an item up, and 3 different reporters hide it with `hidden_by` empty;
  - restore, hide and keep-hidden clear the reports, and a new report after a restore doesn't re-hide;
  - comments auto-hide too;
  - `block_author` is refused for members and visitors, and refuses experts;
  - blocking hides all posts and comments, and stops posting, commenting and reporting;
  - `list_blocked` shows the email, who blocked, the count and the reason, and is refused for members;
  - the `blocked_users` table can't be read directly;
  - unblocking puts back only what the block hid;
  - `author_emails` answers moderators, returns nothing to members and is refused for visitors;
  - the public view has no email or user id.

  One first failure was in the test itself: the expert tried to block their own post, and "can't block yourself" correctly answered first.
- **Browser:** `tests/moderation.check.js` passed **33/33** in Chromium. Part 1 runs in demo mode. Part 2 uses a stand-in database at `fakeproj.invalid`, answered by the script. `*.supabase.co` is blocked, so no real database was contacted. It checks:
  - members see no emails, no moderation panel and no Block buttons;
  - a member's photo waits and says so;
  - the 3rd report hides a photo;
  - visitors see neither waiting photos nor emails;
  - My account says "2 Neighborhood photos or comments need a moderator";
  - the account button shows 2, links to the panel and scrolls to it;
  - emails show next to posts and comments, and in the hidden list;
  - there's no Block button on an expert's photo;
  - Approve publishes the photo;
  - Keep hidden clears the reports, and the number goes away;
  - Block hides the photo and the comment, and the blocked list shows the email and reason;
  - Unblock restores them but leaves the auto-hidden photo hidden;
  - connected as an editor or an expert, emails are requested and shown;
  - a plain member or a visitor never calls `author_emails`;
  - with `moderation.sql` not run, only Hidden items shows, there are no Block buttons and the `approved` column is never asked for;
  - there are no page errors.

  First-run failures were test timing, plus one wrong expectation: Ann's photo was correctly still blockable.
- **The other Neighborhood checks still pass:** small-features, neighborhood-fixes, qa-leftovers, risk-fixes, access-requests, account-label and translate.
  - risk-fixes first failed because **Dismiss reports** in the feed didn't update the new Reported list. It now refreshes the panel and the menu number.
- **Screenshots** (demo mode):
  - [moderation-1-waiting.png](../testing/moderation-1-waiting.png): a new member's view after posting.
  - [moderation-2-panel.png](../testing/moderation-2-panel.png): the moderator panel with a waiting photo, an auto-hidden photo and emails.
  - [moderation-3-blocked.png](../testing/moderation-3-blocked.png): after blocking.
