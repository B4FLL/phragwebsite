# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Website and Utah tracking map for a FIRST LEGO League innovation project on invasive Phragmites. `AGENTS.md` holds the same guidelines for other agents, and `docs/project-handoff.md` is the full overview, change history and open items: read it before larger changes. Keep `AGENTS.md` and this file consistent when either changes.

## Workflow rules (junior developer)

- Every change gets its own new branch off an up-to-date `main` (e.g. `fix/menu-overlap`, `feat/herd-filter`, `docs/...`). Never commit directly to `main`.
- When the change is final: merge the branch into `main`, push `main` to GitHub, then delete the branch locally (`git branch -d`) and on GitHub (`git push origin --delete <branch>`) if it was pushed.
- Commit subjects are short, imperative and capitalized, with no prefixes (e.g. "Fix community views: compute expert tag inline so visitors can read them").
- Update `README.md` when behavior, setup steps or SQL files change. For a fix with evidence, add `docs/evidence/<fix-name>.md` and a row in the index in `docs/testing.md`.

## Commands

No build step, package.json, linter, formatter or type checker. The site is deployed as-is by GitHub Pages under `/phragwebsite/`.

- Serve locally: `python3 tests/serve.py` (port 8000). Don't open files directly (the map uses `fetch`), and don't use `python3 -m http.server` (it drops connections under load and makes the Playwright checks time out).
- Run one Playwright check (Playwright is installed outside the repo, in `~/playwright-tools`; see `docs/testing.md`):
  ```
  NODE_PATH=~/playwright-tools/node_modules TARGET_URL=http://localhost:8000 OUT_DIR=/tmp node tests/mobile-menu.check.js
  ```
  The `tests/*.check.js` files are one-off scripts written for specific fixes: they print results and save screenshots to `OUT_DIR`; there is no test runner or suite.
- Refresh observation data (PowerShell): `powershell -ExecutionPolicy Bypass -File scripts/fetch-inat.ps1` and `scripts/fetch-gbif.ps1`.

Verify changes by hand in both **demo mode** (empty values in `config.js`) and connected mode.

## Architecture

Static multi-page site: plain HTML pages plus vanilla JS loaded by `<script>` tags (IIFEs, `async/await`, two-space indent, double quotes, explanatory header comments). The Supabase client is a CDN global (`window.supabase`).

- **Config and demo mode:** `config.js` sets `window.PHRAG_CONFIG` (Supabase URL + publishable key, public by design). With empty values, `auth.js` and every page fall back to `localStorage`. Any data-code change must keep the demo-mode path working. `.github/workflows/keep-database-awake.yml` and `activity-alerts.yml` (hourly counts-only team activity alert posted to a GitHub issue by `scripts/activity-alert.py`; the repo is public, so never add names or emails to it) grep `config.js`, so keep the `supabaseUrl: "..."` / `supabaseKey: "..."` format.
- **Auth:** `auth.js` creates the single Supabase client and exposes `getMember` (roles via `is_editor`/`is_expert` RPCs, with retry and cached fallback). Script order on each page: CDN libraries, then `config.js`, then `auth.js`, then the page scripts. `login.js` and `signin-bar.js` do email-link sign-in, plus Google sign-in (`signInWithOAuth`), whose button shows only when Supabase's `/auth/v1/settings` says Google is on. Roles come from the `member_emails` table (`supabase/members.sql`). People ask for a role on My account and editors approve them there through RPCs in `supabase/access-requests.sql` (`phrag.access()` in `auth.js`, with a localStorage version for demo mode); the request table itself has no policies.
- **In-page CMS:** `cms.js` makes any element with `data-edit="key"` or `data-edit-img="key"` editable by members, saved to `site_content` (history in `site_content_history`). HTML text is only the default; saved values override it. `data-optional` (plus `hidden`) hides a blank card/section; `data-grow="name"` makes a list growable, cloning its last child with numbered keys like `expert-7-name`. CMS fields are plain text only. Photos are re-encoded client-side to JPEG, which strips EXIF.
- **Pages:** `index.html` + `home.js` (project story; stats computed from `data/`), `map.html` + `map.js` (Leaflet map, public reports, expert verification, cow herds; reporters follow their reports through a private key kept in localStorage `phragMyReports` and checked with `report_status()`, whose key is stored only hashed, and reminders are calendar files or Google Calendar links, never email; `area-tool.js` and `nearby.js` load after it and use its globals such as `map` and `markers`; `nearby.js` must keep working on iPhones, where every browser is WebKit: no vibration, notifications only from the Home Screen app (`manifest.webmanifest`), sound only after a tap; `tests/nearby-phones.check.js` runs WebKit), `review.html` + `review.js` (expert review dashboard; `review-csv.js` builds and reads back CSVs and guards against spreadsheet formula injection from public text), `community.html` + `community.js` (photo feed, comments, flags, and the moderation panel: approvals, auto-hidden items, blocking and posters' emails for experts/editors, from `supabase/moderation.sql`), `identify.html`, `login.html`, `privacy.html`, `404.html` (its `<base href="/phragwebsite/">`, the `og:`/canonical tags and `social-preview.png` must change if the site moves).
- **Security is in the database:** `supabase/*.sql` define tables, row-level security, public views (`public_reports`, `public_posts`), RPCs and storage. Order: `schema`, `cms`, `members`, `community`, `herds`, `report-extras`, `access-requests`, `site-history`, `moderation`; all are re-runnable. Re-running `schema.sql` or `cms.sql` resets some permissions, so `members.sql` must be run again after them. Schema changes need matching client updates and a README note, and the client should degrade gracefully when a newer SQL file hasn't been run yet. Insider safeguards (README "Keeping insiders honest"): `members.sql` holds `owners` (only they add/approve/remove editors; set in the dashboard), `audit_log` (written only by `log_action()` inside definer functions and triggers, read through `list_audit_log`), `my_email()` (confirmed sign-in email), and `private_settings` + `connection_hash()` live in `schema.sql`. Supabase grants anon/authenticated everything on new tables, views and functions by default, so every new view needs `revoke insert, update, delete ...` and every new helper function an explicit `revoke execute`. Test SQL changes on the whole nine-file chain, run twice, and on top of the previous version.
- **CDN libraries:** Leaflet, leaflet-rotate, exifr and supabase-js (`dist/umd/supabase.js`, never jsDelivr's generated `.min.js`) have `integrity` hashes (and a jsDelivr fallback for unpkg). Changing a version means updating its hash in every page that loads it, or the page breaks. See README.
- **Translation:** `translate.js` (load after `script.js` on every page) adds the language picker and, only when a non-English language is chosen, loads the Google Translate widget, which translates the live page including CMS text and text added by scripts. The choice lives in the `googtrans` cookie; `window.phragTranslate.active()` tells `cms.js` to refuse editing while translated. Mark text that must not be translated with `translate="no"`. `tests/translate.check.js` covers it.
- **Data:** `data/inat-utah.json` and `data/gbif-utah.json` are generated by `scripts/fetch-*.ps1` and committed weekly by `.github/workflows/refresh-data.yml` (Windows runner; fails if record counts drop too low). Don't hand-edit them. Store only location, date, taxon and link (no photos or usernames).
