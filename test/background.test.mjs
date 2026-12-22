import assert from 'node:assert/strict';
import test from 'node:test';
import { background, steamId } from './helpers.mjs';

const oldCache = { fetchedAt: 1, games: [{ appid: 2, name: 'Previous Game' }] };
const refresh = { type: 'refreshNow', apiKey: 'temporary-secret', steamId };

for (const firefox of [false, true]) {
  for (const reason of ['install', 'update']) {
    test(`${reason} only clears a legacy key and preserves the library (${firefox ? 'Firefox' : 'Chrome'})`, async () => {
      const state = background({ cache: oldCache, firefox });
      state.storage.steamApiKey = 'legacy-secret';
      await state.install({ reason });
      assert.equal(state.storage.steamApiKey, undefined);
      assert.deepEqual(state.storage.ownedGamesCache, oldCache);
      assert.equal(state.optionsOpened, undefined);
      assert.equal(state.fetches.length, 0);
      assert.equal(state.writes.length, 0);
    });
  }
}

for (const firefox of [false, true]) {
  test(`fetches and caches a library without persisting the key (${firefox ? 'Firefox scripts' : 'Chrome worker'})`, async () => {
    const state = background({ firefox });
    const response = await state.request(refresh);
    assert.deepEqual(response.owned, ['game']);
    assert.equal(response.gameCount, 1);
    assert.equal(state.listenerResult, true);
    assert.equal(state.storage.steamId, steamId);
    assert.equal(state.storage.ownedGamesCache.steamId, steamId);
    assert.equal(state.storage.ownedGamesCache.fetchedAt, response.fetchedAt);
    assert.equal(JSON.stringify(state.storage).includes(refresh.apiKey), false);
    assert.equal(JSON.stringify(state.writes).includes(refresh.apiKey), false);
    const { options } = state.fetches[0];
    assert.equal(options.cache, 'no-store');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.headers['x-webapi-key'], refresh.apiKey);
    assert.equal(state.fetches[0].url.includes(refresh.apiKey), false);
    assert.equal(new URL(state.fetches[0].url).searchParams.get('skip_unvetted_apps'), 'false');
    assert.equal(state.timers.size, 0);
  });
}

test('cached reads work with v3.3.9 data and make no API request', async () => {
  const state = background({ cache: oldCache });
  assert.deepEqual((await state.request({ type: 'getOwnedSet' })).owned, ['previous game']);
  assert.equal(state.fetches.length, 0);
});

test('missing and malformed caches return structured responses', async () => {
  assert.equal((await background().request({ type: 'getOwnedSet' })).error, 'not_configured');
  assert.equal((await background({ cache: { games: [{}] } }).request({ type: 'getOwnedSet' })).error, 'invalid_cache');
});

for (const games of [{ length: 1 }, [{ appid: 1 }], [{ name: ' ' }], ['Game']]) {
  test(`invalid Steam data preserves the previous cache: ${JSON.stringify(games)}`, async () => {
    const state = background({ cache: oldCache, fetchImpl: async () => ({ ok: true, json: async () => ({ response: { games } }) }) });
    assert.equal((await state.request(refresh)).error, 'invalid_response');
    assert.deepEqual(state.storage.ownedGamesCache, oldCache);
    assert.equal(state.writes.length, 0);
  });
}

for (const response of [{}, { games: [] }]) {
  test(`an unavailable or empty library preserves the cache: ${JSON.stringify(response)}`, async () => {
    const state = background({ cache: oldCache, fetchImpl: async () => ({ ok: true, json: async () => ({ response }) }) });
    assert.equal((await state.request(refresh)).error, 'empty');
    assert.deepEqual(state.storage.ownedGamesCache, oldCache);
    assert.equal(state.storage.steamId, undefined);
  });
}

test('HTTP and network failures do not overwrite the cache or expose the key', async () => {
  for (const fetchImpl of [async () => ({ ok: false, status: 403 }), async () => { throw new Error(`failed ${refresh.apiKey}`); }]) {
    const state = background({ cache: oldCache, fetchImpl });
    const response = await state.request(refresh);
    assert.equal(response.error, 'fetch_failed');
    assert.equal(JSON.stringify(response).includes(refresh.apiKey), false);
    assert.deepEqual(state.storage.ownedGamesCache, oldCache);
    assert.equal(state.timers.size, 0);
  }
});

test('a slow request is aborted and returns a timeout response', async () => {
  const state = background({ cache: oldCache, fetchImpl: (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }) });
  const response = state.request(refresh);
  assert.equal([...state.timers.values()][0].delay, 20000);
  for (const timer of state.timers.values()) timer.fn();
  assert.equal((await response).error, 'timeout');
  assert.deepEqual(state.storage.ownedGamesCache, oldCache);
});

test('storage errors always complete the message with an error', async () => {
  assert.equal((await background({ readError: true }).request({ type: 'getOwnedSet' })).error, 'storage_failed');
  const state = background({ cache: oldCache, writeError: true });
  assert.equal((await state.request(refresh)).error, 'storage_failed');
  assert.deepEqual(state.storage.ownedGamesCache, oldCache);
});

test('empty normalized titles cannot become owned keys, but library counts remain accurate', async () => {
  const state = background({ cache: { fetchedAt: 1, games: [{ name: '三國志' }, { name: 'Game' }] } });
  const response = await state.request({ type: 'getOwnedSet' });
  assert.deepEqual(response.owned, ['game']);
  assert.equal(response.gameCount, 2);
});

test('keeps key input out of URL parameters and validates the Steam ID', async () => {
  const state = background();
  await state.request({ ...refresh, apiKey: 'key&steamid=another' });
  const params = new URL(state.fetches[0].url).searchParams;
  assert.equal(params.has('key'), false);
  assert.equal(state.fetches[0].options.headers['x-webapi-key'], 'key&steamid=another');
  assert.equal(params.get('steamid'), steamId);
  assert.equal((await state.request({ ...refresh, steamId: 'invalid' })).error, 'missing_params');
  assert.equal(state.fetches.length, 1);
});

test('legacy keys are removed and unrelated senders are ignored', async () => {
  const state = background();
  state.storage.steamApiKey = 'legacy-secret';
  state.install();
  assert.equal(state.storage.steamApiKey, undefined);
  assert.equal(state.untrusted(refresh), undefined);
  assert.equal(state.untrustedResponse, undefined);
  assert.equal(state.fetches.length, 0);
  await state.clickAction();
  assert.equal(state.optionsOpened, true);
});

test('successful refresh discards playtime and image fields and keeps ID-less names', async () => {
  const games = [{ appid: 42, name: 'Test', playtime_forever: 12, img_icon_url: 'icon' }, { name: 'Other' }];
  const state = background({ cache: oldCache, fetchImpl: async () =>
    ({ ok: true, json: async () => ({ response: { games } }) }) });
  const result = await state.request(refresh);
  assert.equal(result.gameCount, 2);
  assert.deepEqual(result.titlesWithoutIds, ['other']);
  assert.deepEqual(state.storage.ownedGamesCache.games, [{ appid: 42, name: 'Test' }, { name: 'Other' }]);
  assert.deepEqual(await state.request({ type: 'getOwnedSet' }), result);
});

test('unnamed Steam entries are skipped without losing the rest of the library', async () => {
  const games = [{ appid: 1, name: 'Game' }, { appid: 2 }, { appid: 3, name: ' ' }, { appid: 4, name: 'New Game' }];
  const state = background({ cache: oldCache, fetchImpl: async () => ({ ok: true, json: async () => ({ response: { game_count: 4, games } }) }) });
  const result = await state.request({ type: 'refreshNow', apiKey: 'key', steamId });
  assert.deepEqual(result.owned, ['game', 'new game']);
  assert.equal(result.gameCount, 2);
  assert.deepEqual(state.storage.ownedGamesCache.games, [{ appid: 1, name: 'Game' }, { appid: 4, name: 'New Game' }]);
  assert.deepEqual((await state.request({ type: 'getOwnedSet' })).owned, ['game', 'new game']);
});

test('Steam rate limits and outages do not prompt key replacement', async () => {
  for (const status of [429, 503]) {
    const state = background({ cache: oldCache, fetchImpl: async () => ({ ok: false, status }) });
    const result = await state.request(refresh);
    assert.doesNotMatch(result.message, /key/i);
    assert.deepEqual(state.storage.ownedGamesCache, oldCache);
  }
});

test('store batches omit credentials, reject DLC and unexpected IDs, and reuse results', async () => {
  const game = { id: 1, appid: 1, name: 'Game', type: 0, item_type: 0, visible: true, success: 1 };
  const items = [game, { ...game, id: 2, appid: 2, type: 4 }, { ...game, id: 3, appid: 3 },
    { ...game, id: 4, appid: 4, visible: false }, { ...game, id: 5, appid: 5, item_type: 2 }];
  const state = background({ fetchImpl: async () =>
    ({ ok: true, json: async () => ({ response: { store_items: items } }) }) });
  const message = { type: 'storeTitles', ids: [5, 1, 2, 4, 1] };
  assert.deepEqual(await state.request(message), [[1, 'Game']]);
  assert.deepEqual(await state.request({ ...message, ids: [1, 2, 4, 5] }), [[1, 'Game']]);
  for (const ids of [[], [-1], ['1'], Array(51).fill(1)]) {
    assert.deepEqual(await state.request({ ...message, ids }), []);
  }
  assert.equal(state.fetches.length, 1);
  const { url, options } = state.fetches[0];
  const params = new URL(url).searchParams;
  assert.deepEqual([...params.keys()], ['input_json']);
  assert.deepEqual(JSON.parse(params.get('input_json')), {
    ids: [1, 2, 4, 5].map(appid => ({ appid })), context: { language: 'english', country_code: 'GB' }
  });
  assert.equal(options.credentials, 'omit');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.redirect, 'error');
  assert.equal(state.timers.size, 0);
});

test('failed store requests return no extra matches and can retry', async () => {
  const state = background({ fetchImpl: async () => { throw new Error('offline'); } });
  for (let i = 0; i < 2; i++) assert.deepEqual(await state.request({ type: 'storeTitles', ids: [1] }), []);
  assert.equal(state.fetches.length, 2);
  assert.equal(state.timers.size, 0);
});

const humbleOrigin = 'https://www.humblebundle.com';
const bundleUrl = humbleOrigin + '/games/example-2026?source=games';
const storeMessage = { type: 'storeTitles', ids: [42] };

test('Chrome can open a bundle from Games while the sender URL still points to Games', async () => {
  const state = background();
  await state.request(storeMessage, {
    origin: humbleOrigin, url: humbleOrigin + '/games', tab: { url: bundleUrl }
  });
  assert.equal(state.fetches.length, 1);
});

test('a top-level bundle can use its own URL when tab URL and origin are absent', async () => {
  const state = background({ firefox: true });
  await state.request(storeMessage, { url: bundleUrl, tab: {} });
  assert.equal(state.fetches.length, 1);
});

test('store verification rejects stale bundle senders, other origins and subframes', async () => {
  const state = background();
  for (const sender of [
    { tab: { url: humbleOrigin + '/games' } },
    { tab: { url: humbleOrigin + '/membership' } },
    { tab: { url: 'https://other.example/games/test' } },
    { url: 'https://www.humblebundle.com.example/games/test', tab: { url: bundleUrl } },
    { origin: 'https://other.example', tab: { url: bundleUrl } },
    { frameId: 1, tab: { url: bundleUrl } },
    { id: 'another-extension', tab: { url: bundleUrl } }
  ]) {
    assert.equal(await state.request(storeMessage, sender), undefined);
  }
  assert.equal(state.fetches.length, 0);
});

test('a custom profile resolves once and stores only the numeric ID', async () => {
  const state = background({ fetchImpl: async url => ({
    ok: true, json: async () => ({ response: url.includes('ResolveVanityURL')
      ? { success: 1, steamid: steamId } : { games: [{ appid: 1, name: 'Game' }] } })
  }) });
  const result = await state.request({ type: 'refreshNow', vanity: 'Sample-Profile', apiKey: refresh.apiKey });
  assert.equal(result.steamId, steamId);
  assert.equal(state.fetches.length, 2);
  for (const { url, options } of state.fetches) {
    assert.equal(url.includes(refresh.apiKey), false);
    assert.equal(options.headers['x-webapi-key'], refresh.apiKey);
  }
  const [profile, library] = state.fetches.map(r => new URL(r.url));
  assert.equal(profile.pathname, '/ISteamUser/ResolveVanityURL/v1/');
  assert.equal(profile.searchParams.get('vanityurl'), 'Sample-Profile');
  assert.equal(library.searchParams.get('steamid'), steamId);
  assert.equal(state.storage.ownedGamesCache.steamId, steamId);
  assert.doesNotMatch(JSON.stringify(state.storage), /Sample-Profile|temporary-secret/);
  assert.equal(state.fetches[0].options.credentials, 'omit');
  assert.equal(state.fetches[0].options.referrerPolicy, 'no-referrer');
  assert.equal(state.fetches[0].options.redirect, 'error');
  assert.equal(state.timers.size, 0);
});

test('invalid vanity names and failed lookups never replace a saved library', async () => {
  for (const response of [{ success: 42 }, { success: 1, steamid: 'invalid' }]) {
    const state = background({ cache: oldCache, fetchImpl: async () => ({ ok: true, json: async () => ({ response }) }) });
    const message = { type: 'refreshNow', apiKey: refresh.apiKey };
    assert.equal((await state.request({ ...message, vanity: 'name?other' })).error, 'missing_params');
    assert.equal((await state.request({ ...message, vanity: 'person' })).error, 'unknown_profile');
    assert.equal(state.fetches.length, 1);
    assert.deepEqual(state.storage.ownedGamesCache, oldCache);
    assert.equal(state.timers.size, 0);
  }
});

test('session results survive worker restarts, expire in three days and stay bounded', async () => {
  const session = {};
  const fetchImpl = async url => {
    const { ids: [{ appid }] } = JSON.parse(new URL(url).searchParams.get('input_json'));
    const game = { id: appid, appid, name: 'Game', type: 0, item_type: 0, visible: true, success: 1 };
    return { ok: true, json: async () => ({ response: { store_items: [game] } }) };
  };
  const first = background({ session, fetchImpl });
  await Promise.all([first.request(storeMessage), first.request(storeMessage)]);
  assert.equal(first.fetches.length, 1);
  assert.deepEqual(first.writes, []);
  const next = background({ session, fetchImpl });
  assert.deepEqual(await next.request(storeMessage), [[42, 'Game']]);
  assert.equal(next.fetches.length, 0);
  const record = Object.values(session)[0];
  assert.ok(Math.abs(record.expires - Date.now() - 72 * 3600000) < 5000);
  record.expires = Date.now() - 1;
  await next.request(storeMessage);
  assert.equal(next.fetches.length, 1);
  for (let id = 1; id <= 36; id++) await next.request({ type: 'storeTitles', ids: [id] });
  assert.equal(Object.keys(session).length, 32);
});

test('incomplete or corrupt responses preserve the last good account and library', async () => {
  const game = { name: 'Scorn', appid: 698670 };
  for (const response of [undefined, { game_count: 4, games: [game] }, { games: [{ name: '™' }] },
    ...[null, 42, {}, { name: 3 }, { name: 'Bad', appid: -1 }].map(bad => ({ games: [game, bad] }))]) {
    const state = background({ cache: oldCache, fetchImpl: async () => ({ ok: true, json: async () => ({ response }) }) });
    assert.equal((await state.request(refresh)).error, 'invalid_response');
    assert.deepEqual(state.storage.ownedGamesCache, oldCache);
    assert.equal(state.writes.length, 0);
  }
});

test('a later clear or refresh wins over a slow settings tab', async () => {
  for (const clear of [true, false]) {
    let finish;
    const success = { ok: true, json: async () => ({ response: { games: [{ name: 'Test' }] } }) };
    const state = background({ cache: oldCache, fetchImpl: () =>
      finish ? success : new Promise(resolve => { finish = resolve; }) });
    Object.assign(state.storage, { steamId, steamApiKey: 'legacy', other: 1 });
    const slow = state.request(refresh);
    const other = '76561198000000001';
    if (clear) assert.equal((await state.request({ type: 'clearLibrary' })).cleared, true);
    else await state.request({ ...refresh, steamId: other });
    finish(success);
    assert.equal((await slow).error, 'superseded');
    if (clear) assert.deepEqual(state.storage, { other: 1 });
    else assert.equal(state.storage.ownedGamesCache.steamId, other);
  }
});

test('Humble content scripts cannot clear or refresh a saved library', async () => {
  const state = background({ cache: oldCache });
  for (const message of [refresh, { type: 'clearLibrary' }]) {
    assert.equal(await state.request(message, { url: bundleUrl }), undefined);
  }
  assert.deepEqual(state.storage.ownedGamesCache, oldCache);
  assert.equal(state.fetches.length, 0);
});
