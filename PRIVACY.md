The extension uses SteamID64, a Steam Web API key entered by the user, cached Steam owned-games data, and Humble Bundle page content only to compare Humble Bundle games against the user’s Steam library.

The extension does not persist the Steam Web API key. It sends the key and SteamID64 to Steam over HTTPS only when the user submits the library form. The API key input is cleared after the attempt. Older stored API keys are removed on extension installation/update and when settings are opened.

Numeric profile links are converted to SteamID64 locally. For a custom /id/ link, the extension sends the profile name and API key to Steam’s ResolveVanityURL service when you submit the form. It omits the link’s query string and fragment. The extension saves the resolved numeric ID after a successful fetch and does not save the custom name. Successful refreshes store only the SteamID64, game names, available app IDs and refresh time in local extension storage. Earlier versions may have stored playtime and image references. A successful refresh replaces those records. Clear saved library in settings removes the saved account number and library from this browser.

On Humble game bundle pages, the extension can request English store names from Steam using the public Steam app IDs listed in the bundle. It sends the same batch regardless of which games match. It omits the API key, SteamID64, cookies, page URL and referrer. Steam receives your IP address and may infer which bundle you viewed from the IDs. The browser compares titles and ownership locally. The extension can reuse the public app IDs and store titles for up to 72 hours within the current browser session. This cache is separate from the saved library and contains no account ID, API key or ownership results. It clears when the browser session ends. No Humble page data is sent to the developer.

If bundle data is missing or stale, the extension may request the current public game bundle page once per visit. It sends no cookies, referrer, query parameters or Steam data to Humble.

If the Choice page lacks game data, the extension may request https://www.humblebundle.com/membership once per visit to read the public lineup. It omits cookies and the referrer and sends no Steam information. Humble receives standard network information such as the IP address. The lineup is kept in memory for the current page.

No data is sold or used for advertising.

The use of information complies with the Chrome Web Store User Data Policy, including the Limited Use requirements.

The Firefox manifest declares authentication and personally identifying information for library refreshes, plus website content and browsing activity for public bundle IDs. There is no telemetry or advertising data transmission.
