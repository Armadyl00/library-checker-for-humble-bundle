The extension uses SteamID64, a Steam Web API key entered by the user, cached Steam owned-games data, and Humble Bundle page content only to compare Humble Bundle games against the user’s Steam library.

The extension does not persist the Steam Web API key. It sends the key and SteamID64 to Steam over HTTPS only when the user clicks Fetch library. The API key input is cleared after the attempt. Older stored API keys are removed on extension installation/update and when settings are opened.

The successful SteamID64, returned game records, and refresh timestamp are saved in browser-local extension storage. Steam game records may include app IDs, game names, image references, and playtime fields. This cache is kept until it is replaced by a successful manual refresh or the extension's data is removed. Humble page content is processed locally and is not sent to Steam or the developer.

If the Choice page lacks game data, the extension may request https://www.humblebundle.com/membership once per visit to read the public lineup. It omits cookies and the referrer and sends no Steam information. Humble receives standard network information such as the IP address. The lineup is kept in memory for the current page.

No data is sold or used for advertising.

The use of information complies with the Chrome Web Store User Data Policy, including the Limited Use requirements.

The Firefox development manifest declares required transmission of authentication information and personally identifying information for the API key and SteamID64 sent to Steam. There is no telemetry or advertising data transmission.
