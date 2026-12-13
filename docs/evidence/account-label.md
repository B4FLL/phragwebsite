# Evidence: account button said "Sign in" after signing in

Date: 2026-12-13. Branch: `fix/account-label`. No database change is needed.

## Problem

After signing in, the menu's account button on other pages (for example the map) kept saying **Sign in**. It only changed to **My account** after the page had asked the database for the person's role (`is_editor` and `is_expert`). The free-tier database can take several seconds to answer, more while it wakes up or while the map is loading its records, so for that whole time the button looked signed out.

Reproduced with a stand-in database whose role check takes 2.5 seconds: the button read "Sign in" at 0.3, 1 and 2 seconds, and "My account" only at 3.5 seconds.

## Fix

- `auth.js` has a new `savedSignIn()`, which checks whether the browser has a saved sign-in. It doesn't use the network.
- `signin-bar.js` uses it to label the button as soon as the page loads. It then checks the session (still without the database), which also picks up a sign-in that has just come back from Google or an email link. The final label comes from the full role check, which also adds an editor's waiting-requests number and turns an expired sign-in back to "Sign in".
- `login.js` labels its own menu button from the saved sign-in in the same way.

## How it was checked

- **New test:** `tests/account-label.check.js` passed 10/10. It uses a stand-in database with role checks delayed by 3 seconds, and contacts no real database. It checks that:
  - the map, home, Neighborhood and My account pages say "My account" within 0.5 seconds;
  - clicking the button goes to My account;
  - an editor's number appears once the role check answers;
  - a signed-out visitor sees "Sign in", and the button opens the sign-in panel;
  - an expired saved sign-in that can't be renewed ends as "Sign in";
  - there are no page errors.
- **Against the old code**, the same test fails 6 checks.
- **Older tests:** all 18 still pass.
