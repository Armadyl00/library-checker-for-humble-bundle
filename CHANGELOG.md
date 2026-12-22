# Changelog

## v3.6.1

- Recognise renamed games when the Steam app ID is in your library and the English Steam Store title matches the bundle listing. This also works when you click through from Humble’s Games page in Chrome or Firefox.
- Fetch your library again to include games Steam normally filters out. Paste a custom or numeric Steam profile link or SteamID64 and press Enter. Custom links use one extra Steam lookup. Failed refreshes identify the saved library still in use.
- Start setup from the toolbar. A small spinner beside the bundle counter indicates a pending check. Public store results can be reused for up to 72 hours within a browser session.
- After a successful refresh, the saved library contains only your SteamID64, game names, available app IDs and refresh time. You can clear this local data in settings.
- To verify renamed games, the extension sends public bundle app IDs to Steam together. Steam may infer which bundle you viewed. This lookup omits your API key, SteamID64, cookies and referrer. Firefox now declares website content and browsing activity.
- When bundle details are missing, the extension can retrieve the public Humble page once per visit. Existing matches stay visible if either lookup fails.
- Skip unnamed entries in Steam's response instead of rejecting the whole library.
- Show in settings that your Steam profile and game details must be Public.

## v3.6.1-canary.8

- Shorten the settings page and link the privacy policy at the bottom.

## v3.6.1-canary.7

- Show in settings that your Steam profile and game details must be Public.
- Refresh the README screenshots, add a problem report form and update the build tools.

## v3.6.1-canary.6

- Skip unnamed entries in Steam's response instead of rejecting the whole library.

## v3.6.1-canary.5

- Show a small spinner during slow title checks without changing the counter text.
- Identify the active saved library after a failed refresh.
- Offer a setup button the first time you open the toolbar panel.
- Reuse public store results for up to 72 hours within a browser session.
- Accept custom Steam profile links alongside numeric links and SteamID64. Steam resolves the profile name once, then the extension saves the numeric ID after a successful fetch.

## v3.6.1-canary.4

- Fix missing renamed-game badges in Chrome after clicking through from Humble’s Games page. The extension now checks the current tab URL even when Chrome reports the original page as the message source.

## v3.6.1-canary.3

- Restore renamed-game badges when opening a bundle from Humble’s Games page without a reload.
- If the listing data is missing or stale, retrieve the public bundle once per visit. Existing matches stay visible while the check runs.

## v3.6.1-canary.2

- Check renamed games against English Steam Store titles on Humble game bundles. The extra match requires both the owned Steam app ID and the matching store title.
- Fetch your library again to include games Steam filters out by default. Existing saved IDs work for the new title check without refreshing.
- Steam receives the public app IDs in a bundle together and may infer which bundle you viewed. This lookup omits your API key, SteamID64, cookies and referrer. Firefox now declares website content and browsing activity.

## v3.6.1-canary.1

- Paste a numeric Steam profile link or SteamID64 and press Enter to fetch your library.
- Get clearer guidance when Steam refuses or rate limits a request.
- Save only game names and available app IDs alongside the account number and refresh time on the next successful fetch.
- Remove your local library from settings without affecting Steam.

## v3.6.0

- Move the Owned badge to the bottom left when Humble shows a review score on a bundle thumbnail.
- Keep editions and remasters separate, recognise curly apostrophes and match Choice delivery details despite punctuation differences.
- Refresh reused cards promptly, keep monthly games separate from extras and fix singular ownership counts.
- Reuse the Choice heading while it remains valid and wait for the page to settle before rendering the overlay.
- Restore Choice badges and totals when navigating from Games without a reload. If the lineup is missing, the extension requests the public Choice page without cookies or a referrer.
- Exclude offers marked for other launchers from Steam totals. Match member cards inside list wrappers and refresh reused carousel images and changed months.
- Match titles containing the trademark symbol more reliably.
- Prevent Steam library requests from following redirects or using the browser HTTP cache.

## v3.5.2

- Rename the extension to Steam Library Checker for Humble Bundle in the store package, settings page, popup and toolbar tooltip.

## v3.5.1

- Update the Chrome Web Store summary to mention bundle and Humble Choice games in your Steam library.

## v3.5.0

- Support Humble's redesigned (Next.js) game bundle pages: find game cards by their `data-testid` markers, badge the card thumbnail, and place the counter above the games grid.
- Wait briefly after a full page load before tagging the redesigned layout so the overlay does not cause a React hydration error.
- Keep the previous bundle discovery unchanged for the legacy layout in case Humble restores it.
- Support the redesigned public Humble Choice page: count games from the page's embedded data and badge the carousel thumbnails that are on screen. After in-site navigation to Choice from another page, reload once if no counter appears.
- Support the redesigned signed-in Choice page (`/membership/home`): badge the titled cards and show the counter above the grid. Its details dialog is badged too. On both redesigned Choice pages, games for other launchers count toward the total but cannot be marked owned; playtests and the IGN Plus offer are not counted.
- Simplify the settings page and toolbar popup: plainer wording, less text on screen, and colours that follow the browser's light or dark theme. Fetch behaviour is unchanged.
- Rewrite the README.
- Replace the gamepad icon with a red and navy tile and a green tick.

## v3.4.7

- Add a gamepad and ownership-check icon for the extensions page, toolbar, and installation screens in Chrome and Firefox.
- Include declared icon files in browser packages and validate them before release.

## v3.4.6

Chrome and Firefox release; browser-store submissions are separate.

The Firefox package is unsigned and uses temporary installation until Mozilla signs it.

Includes the reviewed reliability and Firefox work first tested locally as v3.3.10, while preserving the v3.4.5 canary toolbar popup.

- Add separate Chrome and Firefox MV3 packages from the same runtime files.
- Stop counter updates from repeatedly triggering DOM scans.
- Keep the public Choice counter visible across Humble's full grid width and support the populated mobile bundle view.
- Decorate responsive/carousel copies while counting each title only once.
- Remove stale owned badges and adapt Choice badges when CLAIMED changes.
- Update open Humble pages after a successful manual library refresh.
- Preserve the previous library and account when a refresh fails, and reject malformed game records before caching them.
- Add bounded Steam requests, structured errors, and reliable API-key input cleanup.
- Prevent unrelated titles from matching through empty normalized names.
- Add regression tests and browser-package validation to normal CI.

## v3.4.5

- Remove expanded bundle title Steam links because exact app links were not available consistently across Humble panels.

## v3.4.4

- Remove experimental Humble Library and Purchases page badging until those account layouts can be revisited.

## v3.4.3

- Fix Humble Library and Purchases badge detection on account list rows.
- Link more expanded bundle titles by reading exact Steam app links already present in the expanded panel.

## v3.4.2

- Link expanded bundle game titles to exact Steam store pages when the cached Steam library includes an app ID.

## v3.4.1

- Add a toolbar popup with library cache status and an options shortcut.

## v3.4.0

- Add `Owned` badges to matching Steam games on Humble Library and Purchases pages.

## v3.3.9

- Center the owned-games counter on the public Humble Choice membership page for signed-out and non-Choice users.

## v3.3.8

- Open the extension options page when the pinned toolbar icon is clicked.
- Add clean release package tooling for Chrome Web Store uploads.
- Move the README version history into this changelog.

## v3.3.8-canary.1

- Open the extension options page when the pinned toolbar icon is clicked.

## v3.3.7-canary.1

- Add canary prerelease automation that validates the extension, runs tests, builds a clean ZIP, and uploads it to GitHub Releases.
- Move the README version history into this changelog.

## v3.3.6

- Keep OWNED badges below Humble site navigation and Store dropdown menus.

## v3.3.5

- Show the loaded extension version on the options page.
- Position Humble Choice OWNED badges dynamically below CLAIMED badges.

## v3.3.4

- Move Humble Choice OWNED badges farther below CLAIMED badges so the two labels no longer overlap.

## v3.3.3

- Detect Humble Choice's plain `div` month headers and `.subhub-page` grid so the counter anchors above the real games panel.

## v3.3.2

- Keep the Humble Choice counter in the page flow above the games grid instead of letting Humble's layout push it to the top-right.

## v3.3.1

- Fix Humble Choice `/membership/home` by detecting Steam game cards in the logged-in claimed-games grid.

## v3.3.0

- Add Humble Choice page support for Steam-delivered games only.
- Ignore non-Steam Choice items and playtests.

## v3.2.0

- Only run on game bundle pages.
- Scope tile discovery to the tier container so cross-promo bundles are not counted.

## v3.1.0

- Restore the proven-working v1.1 architecture after v2.x and v3.0.x experiments were reverted.

## v3.0.x / v2.x

- Experiment with session-based auth. This never worked reliably and was reverted.

## v1.1.0

- Stop persisting the Steam API key.
- Keep library refresh manual-only.

## v1.0.0

- Initial release.
