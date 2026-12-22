// Firefox loads this helper first through background.scripts.
if (typeof importScripts === 'function') importScripts('lib/normalize.js');

const CACHE_KEY = 'ownedGamesCache';
const FETCH_TIMEOUT_MS = 20000;
let libraryGeneration = 0;

// Scrub any legacy API key on install/update (v1.0.0 used to persist it).
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.remove('steamApiKey').catch(() => {});
});

chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});

function isBundleSender(sender) {
  const origin = 'https://www.humblebundle.com';
  if (sender.frameId !== 0 || !sender.url?.startsWith(origin + '/')) return false;
  if (sender.origin !== undefined && sender.origin !== origin) return false;

  // Chrome can keep the document's original URL after in-site navigation.
  // Prefer the current tab, falling back only when its URL is unavailable.
  const url = sender.tab?.url ?? sender.url;
  return /^https:\/\/www\.humblebundle\.com\/games\/[a-z0-9_-]+\/?(?:[?#]|$)/i.test(url);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;

  let request;
  if (message?.type === 'getOwnedSet') request = getOwnedSet();
  else if (message?.type === 'storeTitles' && isBundleSender(sender)) {
    request = storeTitles(message.ids);
  } else {
    if (sender.url?.split(/[?#]/)[0] !== chrome.runtime.getURL('options.html')) return;
    if (message?.type === 'clearLibrary') request = clearLibrary();
    else if (message?.type === 'refreshNow') request = refreshFromKey(message.apiKey, message.steamId, message.vanity);
    else return;
  }

  request.then(sendResponse, () => sendResponse({
    error: 'storage_failed',
    message: 'Could not read or save the local Steam library. Try reloading the extension.'
  }));
  return true;
});

async function getOwnedSet() {
  const result = await chrome.storage.local.get(CACHE_KEY);
  const cache = result[CACHE_KEY];
  if (!cache) return { error: 'not_configured' };
  if (!isValidGames(cache.games)) return { error: 'invalid_cache' };
  return buildResult(cache.games, cache.fetchedAt);
}

async function clearLibrary() {
  ++libraryGeneration;
  await chrome.storage.local.remove(['steamId', CACHE_KEY, 'steamApiKey']);
  return { cleared: true };
}

async function refreshFromKey(apiKey, steamId, vanity) {
  const useVanity = typeof vanity === 'string' && /^[a-z0-9_-]{2,64}$/i.test(vanity);
  const useId = typeof steamId === 'string' && /^\d{17}$/.test(steamId);
  if (typeof apiKey !== 'string' || !apiKey.trim() || useId === useVanity) {
    return { error: 'missing_params' };
  }

  const generation = ++libraryGeneration;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const options = {
    headers: { 'x-webapi-key': apiKey },
    signal: controller.signal, cache: 'no-store', credentials: 'omit',
    redirect: 'error', referrerPolicy: 'no-referrer'
  };

  let data;
  try {
    if (useVanity) {
      const query = new URLSearchParams({ vanityurl: vanity, url_type: '1' });
      const lookup = await fetch(`https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?${query}`, options);
      if (!lookup.ok) return steamError(lookup.status);
      const profile = (await lookup.json())?.response;
      if (profile?.success !== 1 || typeof profile.steamid !== 'string' || !/^\d{17}$/.test(profile.steamid)) {
        return { error: 'unknown_profile', message: 'Steam could not find this profile. Check the link or enter your SteamID64.' };
      }
      steamId = profile.steamid;
    }
    const params = new URLSearchParams({ steamid: steamId, include_appinfo: '1', skip_unvetted_apps: 'false', format: 'json' });
    const res = await fetch(`https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?${params}`, options);
    if (!res.ok) return steamError(res.status);
    data = await res.json();
  } catch (err) {
    // Do not echo network errors that could include the request URL and key.
    return controller.signal.aborted
      ? { error: 'timeout', message: 'Steam took too long to respond. Try again.' }
      : { error: 'fetch_failed', message: 'Could not reach or read the Steam API. Check your connection and try again.' };
  } finally {
    clearTimeout(timeout);
  }

  const response = data?.response;
  if (!response || typeof response !== 'object' || Array.isArray(response)) return { error: 'invalid_response' };
  const { games: records = [], game_count } = response;
  // Steam counts unnamed games too. Check completeness before skipping them.
  if (!Array.isArray(records) || (game_count !== undefined && game_count !== records.length)) {
    return { error: 'invalid_response' };
  }
  if (!records.length) {
    return { error: 'empty', hint: 'Steam profile game details may not be set to Public' };
  }

  const games = [];
  for (const record of records) {
    const { appid, name } = record ?? {};
    if ((appid !== undefined && !validAppId(appid)) || (name !== undefined && typeof name !== 'string')) {
      return { error: 'invalid_response' };
    }
    if (!name?.trim()) {
      if (!validAppId(appid)) return { error: 'invalid_response' };
      continue;
    }
    games.push(appid ? { appid, name } : { name });
  }
  const fetchedAt = Date.now();
  const result = buildResult(games, fetchedAt);

  if (!result.owned.length && !result.appIds.length) return { error: 'invalid_response' };

  // Another settings tab may have cleared or replaced the library mid-fetch.
  if (generation !== libraryGeneration) return { error: 'superseded' };
  // Save the successful account and library together. Never persist the key.
  await chrome.storage.local.set({
    steamId,
    [CACHE_KEY]: { steamId, fetchedAt, games }
  });

  return useVanity ? { ...result, steamId } : result;
}

function steamError(status) {
  const message = status === 429 ? 'Steam is rate limiting requests. Wait a few minutes before trying again.'
    : [401, 403].includes(status) ? 'Steam denied access. Check your API key and try again.'
    : `Steam returned HTTP ${status}. Try again later.`;
  return { error: 'fetch_failed', message };
}

function validAppId(id) {
  return Number.isSafeInteger(id) && id > 0;
}

function buildResult(games, fetchedAt) {
  const owned = [], appIds = [], titlesWithoutIds = [];
  for (const { name, appid } of games) {
    const title = normalizeTitle(name);
    if (title) owned.push(title);
    if (validAppId(appid)) appIds.push(appid);
    else if (title) titlesWithoutIds.push(title);
  }
  return { owned, appIds, titlesWithoutIds, fetchedAt, gameCount: games.length };
}

function isValidGames(games) {
  return Array.isArray(games) && games.every(game => typeof game?.name === 'string' && game.name.trim());
}

// Share concurrent lookups. Only public store results survive worker restarts.
const pendingBatches = new Map();
const STORE_TTL = 72 * 60 * 60 * 1000;
const STORE_PREFIX = 'storeTitles:';

async function storeTitles(ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 50 ||
      !ids.every(id => Number.isInteger(id) && id > 0 && id <= 2147483647)) return [];

  const batch = [...new Set(ids)].sort((a, b) => a - b);
  const key = STORE_PREFIX + batch.join(',');
  if (pendingBatches.has(key)) return pendingBatches.get(key);
  const request = cachedStoreTitles(key, batch);
  pendingBatches.set(key, request);
  try {
    return await request;
  } finally {
    pendingBatches.delete(key);
  }
}

async function cachedStoreTitles(key, batch) {
  const session = chrome.storage.session;
  if (!session) return fetchStoreTitles(batch);
  try {
    const cached = (await session.get(key))[key];
    if (cached?.expires > Date.now() && Array.isArray(cached.titles)) return cached.titles;
  } catch {
    return fetchStoreTitles(batch);
  }

  const titles = await fetchStoreTitles(batch);
  if (!titles.length) return titles;
  try {
    const now = Date.now();
    const entries = Object.entries(await session.get(null))
      .filter(([name]) => name.startsWith(STORE_PREFIX) && name !== key)
      .sort((a, b) => b[1].expires - a[1].expires);
    const stale = entries.filter(([, entry], i) => i >= 31 || entry.expires <= now);
    if (stale.length) await session.remove(stale.map(([name]) => name));
    await session.set({ [key]: { titles, expires: now + STORE_TTL } });
  } catch {
    // A storage failure must not discard the verified results.
  }
  return titles;
}

async function fetchStoreTitles(ids) {
  const params = new URLSearchParams({ input_json: JSON.stringify({
    ids: ids.map(appid => ({ appid })),
    context: { language: 'english', country_code: 'GB' }
  }) });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?${params}`, {
      signal: controller.signal, cache: 'no-store', credentials: 'omit',
      redirect: 'error', referrerPolicy: 'no-referrer'
    });
    if (!res.ok) return [];
    const items = (await res.json())?.response?.store_items;
    if (!Array.isArray(items)) return [];
    return items.filter(item =>
      item?.success === 1 && item.visible === true && item.item_type === 0 &&
      item.type === 0 && item.id === item.appid && ids.includes(item.id) &&
      typeof item.name === 'string' && item.name.trim()
    ).map(item => [item.id, item.name]);
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}
