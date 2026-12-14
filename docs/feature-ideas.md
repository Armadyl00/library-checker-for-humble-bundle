# Feature ideas

This is a backlog, not a release plan. Record the date, status, user benefit and evidence needed for each new idea. Keep personal library records, keys and signed-in page captures out of this file.

## 2026-12-14 · Investigating · Base game owned

**Question.** When a bundle offers a larger edition of a game already in the Steam library, can the extension explain the overlap without guessing which extras the player owns?

**Example.** The [Humble CRPG bundle](https://www.humblebundle.com/games/crpg-pack-isometric-immersion-holiday-encore) listed Pathfinder GOTY with steamAppId 1184370. Steam identifies [1184370](https://store.steampowered.com/app/1184370/) as Enhanced Edition. The [GOTY package](https://store.steampowered.com/sub/1171676/) includes that app and additional content. The package ID and the base App ID serve different purposes.

### Proposed behaviour

| Evidence | Display | Count as owned |
| --- | --- | --- |
| Confirmed match for a standalone game | Owned | Yes |
| Verified package contains a base app present in the cached library, extras unknown | Base game owned · DLC unverified | No |
| Similar title alone, conflicting IDs, unknown package relationship or a different launcher | No edition badge | No |
| DLC, a season pass, sequel or separate remaster | Never infer ownership from the original game | No |

- Start with a small, reviewed set of package relationships, each linked to a public source. Match the exact offer and its Steam delivery method. Require the expected base App ID in the local library. Title similarity can suggest a case for review but cannot establish the relationship.
- Use the existing Steam refresh. The background worker already caches game records but currently returns only normalised titles for matching. Compare IDs locally and keep keys, playtime and account details out of the page.
- Never infer that DLC is missing from an absent library entry. Someone who owns the entire package might still see the base-game label. Explain that limitation without recommending a purchase.
- Treat missing metadata conservatively. The two public bundle pages sampled on this date exposed Steam IDs. Public Choice did not. The [Rogue Trader season pass](https://store.steampowered.com/app/2687230/) has its own ID, so an ID alone cannot establish the type of offer.

### Before shipping

Use synthetic fixtures for base only, all extras owned but unobservable, no base game, conflicting IDs, same-name games, a standalone remaster, a DLC-only offer, non-Steam delivery and an old cache without IDs. Check that a partial match never increments the green count and that the label fits beside ratings and claimed markers. Test on signed-in Choice before extending support there.

## Other ideas · 2026-12-14

| Status | Idea | First useful check |
| --- | --- | --- |
| Candidate | Detect layout changes before users lose badges | Run an opt-in public-page smoke test with a synthetic library. Report unavailable pages separately from missing game cards. |
| Candidate | Improve matching for renamed games | Measure how often verified Steam IDs resolve name changes without conflating editions or DLC. |
| Candidate | Make the counter accurate for mixed bundles | Check a bundle containing games, expansions and passes. Consider “items” when the total includes add-ons. |
| Parked | Expandable ownership breakdown | Confirm the list and counter agree across tiers, duplicate cards and unknown launchers. |
| Parked | Optional dimming of owned games | Keep titles, ratings and keyboard focus readable. Never dim a partial match. |
| Parked | New games per price tier | Verify tier membership and avoid counting repeated games or passes as new games. |
| Parked | Library freshness reminder | Test whether showing the last successful refresh in the existing popup is sufficient before adding prompts. |
