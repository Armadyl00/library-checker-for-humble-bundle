# Steam Library Checker for Humble Bundle

A browser extension that shows which games in a Humble Bundle or Humble Choice month you already own on Steam. Owned games get a green **Owned** badge, and a counter near the top shows "X / Y games owned".

Install from [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/humble-bundle-owned-overlay/) or the [Chrome Web Store](https://chromewebstore.google.com/detail/humble-bundle-owned-overl/bkbliccgapgfedaploklillhkmlailik). Problems or requests: [open an issue](https://github.com/Armadyl00/library-checker-for-humble-bundle/issues).

> **Disclaimer:** This extension was built collaboratively with [Claude](https://claude.com) for personal use and learning. I am not a software engineer. The code is published as-is, so review it yourself before installing.

## Screenshots

These show Humble's old layout and will be redone once the redesign settles.

<img src="docs/screenshots/bundle-counter.png" alt="Bundle page counter showing seven of eight games owned" width="943">

<img src="docs/screenshots/owned-badge.png" alt="Owned badges over Humble Bundle game tiles" width="949">

## Setup

1. Get a Steam Web API key at https://steamcommunity.com/dev/apikey (the domain can be `localhost`).
2. Copy your Steam profile link (`steamcommunity.com/id/yourname` or `steamcommunity.com/profiles/` followed by 17 digits) or use your SteamID64 from https://steamid.io.
3. Set your Steam profile and game details to Public (Steam → Privacy → Game details).
4. Click the toolbar icon, choose **Set up Steam library**, paste both in and click **Fetch library** or press Enter.

Then open a Humble game bundle or Choice page. A green **Owned** badge marks matches. A small spinner beside the counter means the extension is still checking store titles. A missing badge can also mean that the title differs from your Steam library.

The library doesn't update on its own. After buying games, open the options, paste the key again and fetch. Pages you already have open pick up the new list straight away. If a fetch fails, the previous list is kept. The toolbar popup shows how many games are cached and when they were last fetched.

## What it does and doesn't match

The extension compares titles with your cached Steam library. On game bundles, a renamed game can also match when its Steam app ID is in your library and the English Steam Store game title matches the Humble listing. If the store is unavailable, ordinary title matching still works. It keeps edition and remaster names separate, so a differently labelled edition may go unmarked. A title match cannot confirm which DLC you own.

- Book and software bundles and playtests are ignored. Choice excludes games marked for other launchers unless Steam is also listed. If delivery details are unavailable, member cards are compared by title.
- Free games aren't in the list Steam returns, so they never show as owned.
- Names that are entirely non-Latin characters are skipped.
- The extra store check requires Steam delivery. Ordinary title matching on game bundles does not check the launcher.

## Missing an Owned badge?

Open the toolbar icon to check when your library was last fetched. If you bought the game since then, fetch again. If a game is still missing, compare the exact Steam and Humble titles, including the edition. When reporting a mismatch, include the bundle link, both titles and your browser and extension version. Never share your API key.

## Privacy

- Custom profile links require one extra request to Steam to resolve the profile name. Future refreshes use the saved numeric ID. The API key is never saved. It's sent to Steam over HTTPS for the fetch and the box is cleared afterwards. Keep it in a password manager. If you want to rotate it, revoke it at https://steamcommunity.com/dev/apikey and generate a new one.
- Stored in the browser's local storage: your SteamID64, game names, available app IDs and the last fetch time. A successful refresh replaces older records that may contain playtime or image details. Use **Clear saved library** in settings to remove the local copy.
- For the extra title check, Steam receives the bundle’s public Steam app IDs together. This can reveal the bundle being viewed. The request omits your API key, SteamID64, cookies, referrer and ownership results. Public store results can be reused for up to 72 hours within one browser session.
- If bundle data is missing or stale, the extension may request the current public game bundle page once per visit. It sends no cookies, referrer, query parameters or Steam data to Humble.
- If Choice opens without game data, the extension can request Humble’s public Choice page once per visit. This request omits cookies and the referrer. Your Steam library stays in the browser.
- No analytics and no remote code. Host permissions are `humblebundle.com` and `api.steampowered.com` only.

See [PRIVACY.md](PRIVACY.md) for the full policy.

## Installing from source

Browser packages are on [GitHub Releases](https://github.com/Armadyl00/library-checker-for-humble-bundle/releases/latest).

Chrome: extract the Chrome ZIP (or clone this repo) to a folder that won't move, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the folder.

Firefox: extract the Firefox ZIP, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select `manifest.json` (`dist/firefox/manifest.json` for a source build). Temporary add-ons disappear when Firefox restarts. The Firefox build needs desktop Firefox 140 or later and is unsigned, so it can't be permanently installed in release Firefox until Mozilla signs it. Android hasn't been tested.

## Development and packaging

Use Node.js 22.22.2 or later in the 22.x series, or a newer compatible LTS version. Runtime files have no third-party dependencies. `jsdom` and Mozilla `web-ext` are pinned development tools for DOM regression tests and Firefox validation.

```sh
npm ci --ignore-scripts
npm test
npm run validate
npm run build:zip
npm run lint:firefox
```

`build:zip` produces unpacked directories at `dist/chrome` and `dist/firefox`, plus a separately named ZIP for each browser. `npm run build:chrome` and `npm run build:firefox` rebuild one browser without deleting the other. Only the generated manifests differ between browsers; all runtime JavaScript, HTML, and CSS is shared. The root manifest remains the Chrome source manifest.

To name a canary package, set `RELEASE_TAG=v3.4.7-canary.1` in your shell before building. GitHub tag builds validate that the tag agrees with the manifest version. A GitHub canary label does not create a distinct installable manifest version or a Mozilla-signed package.

Successful CI on `main` publishes the current version's Chrome and Firefox ZIPs as a GitHub release. Existing releases are left unchanged. Browser-store submission is separate.

Icon PNGs are checked in. To regenerate them after editing `icons/icon.svg`, run `bash scripts/render-icons.sh` with librsvg's `rsvg-convert` installed. Normal builds do not require this tool.

## Files

```
manifest.json       # MV3 manifest
background.js       # service worker: Steam API fetch and cache
content.js          # runs on humblebundle.com: finds games and adds badges
content-choice-badges.js  # badges on the redesigned Humble Choice pages
content.css         # badge and counter styling
icons/              # vector source and PNG extension icons
popup.html/.js      # toolbar popup with cache status
options.html/.js    # settings page
lib/normalize.js    # title normalisation (edition suffixes etc.)
```

Version history is in [CHANGELOG.md](CHANGELOG.md).

## License

See [LICENSE](LICENSE).
