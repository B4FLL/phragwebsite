# Evidence: translating the whole site

Date: 2026-12-08. Branch: `feat/translate-site`.

The user asked for everything on the site to be translatable, including text editors changed with Edit page (which lives in the database, not the HTML). They chose automatic translation with the free Google Translate widget, and these languages: Spanish, Tamil, Telugu, Hindi, Mandarin (Simplified), Arabic, Hebrew, Russian and most European languages (33 choices with English).

## What changed, as a visitor sees it

- A **language picker** in the menu on every page, listing each language in its own name (Español, தமிழ், العربية …). Picking one translates the page and the choice stays on across pages. English switches it off.
- Google translates the page as it is shown, so the HTML text, saved edits and everything our scripts add (map panel and legend, popups, Neighborhood feed, buttons, messages) are all covered.
- Arabic and Hebrew flip the page right-to-left. Maps and the editor bar stay left-to-right so their controls work.
- Google's own bar and hover boxes are hidden.
- While translated, **Edit page** shows "Switch the language back to English to edit the page" and a **Switch to English** button, so translated words are never saved as the English text.
- Scientific names, the site name and the contact email are marked `translate="no"`.
- `privacy.html` now says that picking another language sends page text to Google, and that English never does.

## How it was checked

- **New test:** `tests/translate.check.js` passed 16/16, five runs in a row, in Chromium (Playwright) in demo mode against `tests/serve.py`. It checks:
  - English: 33 choices, no request to Google at all, saved edit shown;
  - Spanish: heading and a saved edit translated, scientific name left alone, no Google bar and page not pushed down, Edit page blocked, choice kept on the Identify page, picking English clears the cookie and the translation;
  - Arabic on the map: page right-to-left, map left-to-right, panel translated;
  - Hindi at phone width: picker visible in the open menu.
- **Connected mode** (live Supabase content) was watched by a separate probe. When saved edits arrive after Google's first pass, the heading shows English for about half a second and is then translated again. The test waits for the translated text rather than a fixed time, because an earlier version with a fixed wait failed 1 run in 6 for this reason.
- **Older tests** all passed on this branch: `mobile-menu` (6/6 links on top), `feedback-fixes` 18/18, `small-features` 18/18, `bug-fixes` 6/6.

Screenshots: [Spanish home, Edit page blocked](../testing/translate-es-edit-blocked.png), [Arabic map](../testing/translate-ar-map.png), [Hindi phone menu](../testing/translate-hi-phone.png).

## Known limits

- Machine translation can be awkward. For example, "Phragmites" in a sentence becomes "carrizo" (its common Spanish name).
- The "switch to English" message in the editor bar can stay in English. It is only seen by editors, who edit in English.
- Google no longer officially offers this widget to new sites. If it stops working, pages stay in English.
