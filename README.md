# Steam Library Checker for Humble Bundle

A browser extension that shows which games in a Humble Bundle or Humble Choice month you already own on Steam. Owned games get a green **Owned** badge, and a counter near the top shows "X / Y games owned".

Install from [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/humble-bundle-owned-overlay/) or the [Chrome Web Store](https://chromewebstore.google.com/detail/humble-bundle-owned-overl/bkbliccgapgfedaploklillhkmlailik). Problems or requests: [open an issue](https://github.com/Armadyl00/library-checker-for-humble-bundle/issues).

> **Disclaimer:** This extension was built collaboratively with [Claude](https://claude.com) for personal use and learning. I am not a software engineer. The code is published as-is, so review it yourself before installing.

## Screenshots

<img src="docs/screenshots/bundle.jpg" alt="Humble bundle with a counter showing four of eight games owned and green Owned badges on two of the visible games" width="780">

<img src="docs/screenshots/settings.png" alt="Settings page with fields for a Steam profile link and Steam Web API key" width="640">

## Setup

1. Get a Steam Web API key at https://steamcommunity.com/dev/apikey (the domain can be `localhost`).
2. Set your Steam profile and game details to Public (Steam → Privacy → Game details).
3. Click the toolbar icon and choose **Set up Steam library**.
4. Paste your Steam profile link or SteamID64 and your key, then click **Fetch library**.

Then open a Humble game bundle or Choice page. After buying new games, paste your key and fetch again.

## What it does and doesn't match

- Works on game bundles and Humble Choice, not books or software.
- Renamed games can still match on bundle pages.
- If you own a different edition or remaster, it isn't marked.
- Free games don't show as owned.
- The extension can't tell which DLC you own.

## Missing an Owned badge?

Fetch your library again if you bought the game recently. If it's still missing, [report it](https://github.com/Armadyl00/library-checker-for-humble-bundle/issues) with the bundle link and the game's title on Humble and Steam. Never share your API key.

## Privacy

Your API key is never saved. Your game list stays in your browser. On bundle pages, Steam is sent the bundle's game IDs to check renamed titles. No tracking.

See [PRIVACY.md](PRIVACY.md) for the details.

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
