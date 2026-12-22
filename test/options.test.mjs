import assert from 'node:assert/strict';
import test from 'node:test';
import { page, source, steamId, flush } from './helpers.mjs';

async function options({ sendMessage = async () => ({ owned: ['game'], gameCount: 1, fetchedAt: Date.now() }), storage = {}, readError = false } = {}) {
  const state = page(source('options.html'));
  state.writes = [];
  state.window.chrome = {
    runtime: { getManifest: () => ({ version: '3.3.10' }), sendMessage },
    storage: { local: {
      async get() { if (readError) throw new Error('read failed'); return storage; },
      async remove(keys) { for (const key of [keys].flat()) delete storage[key]; },
      async set(value) { state.writes.push(value); },
    } },
  };
  state.window.eval(source('options.js'));
  await flush();
  state.key = state.document.getElementById('api-key');
  state.button = state.document.getElementById('refresh-btn');
  state.status = state.document.getElementById('status');
  state.fetch = async () => {
    state.key.value = 'temporary-secret';
    state.document.getElementById('steam-id').value = steamId;
    state.button.click();
    await flush();
  };
  return state;
}

test('successful fetch clears and hides the key and displays the returned count', async t => {
  const state = await options();
  t.after(state.close);
  state.document.getElementById('toggle-key').click();
  assert.equal(state.key.type, 'text');
  await state.fetch();
  assert.equal(state.key.value, '');
  assert.equal(state.key.type, 'password');
  assert.equal(state.button.disabled, false);
  assert.equal(state.status.className, 'ok');
  assert.match(state.status.textContent, /Got 1 game from Steam/);
  assert.match(state.document.getElementById('cache-info').textContent, /^1 game · fetched/);
  assert.deepEqual(state.writes, []);
});

for (const response of [undefined, { error: 'storage_failed', message: 'Could not save your library.' },
  { error: 'timeout', message: 'Steam took too long.' }, { error: 'empty', hint: 'Check privacy.' },
  { error: 'invalid_response' }, { unexpected: true }]) {
  test(`failed refresh resets the key and button: ${JSON.stringify(response)}`, async t => {
    const state = await options({ sendMessage: async () => response });
    t.after(state.close);
    await state.fetch();
    assert.equal(state.key.value, '');
    assert.equal(state.button.disabled, false);
    assert.equal(state.status.className, 'err');
    assert.doesNotMatch(state.status.textContent, /Fetching/);
    assert.deepEqual(state.writes, []);
  });
}

test('a rejected background message displays an error and restores controls', async t => {
  const state = await options({ sendMessage: async () => { throw new Error('disconnected'); } });
  t.after(state.close);
  await state.fetch();
  assert.equal(state.key.value, '');
  assert.equal(state.button.disabled, false);
  assert.match(state.status.textContent, /Something went wrong/);
});

test('loading settings removes a legacy key and prefers the cached account ID', async t => {
  const storage = { steamId: '76561198000000001', steamApiKey: 'legacy', ownedGamesCache: { steamId, fetchedAt: 1, games: [] } };
  const state = await options({ storage });
  t.after(state.close);
  assert.equal(state.document.getElementById('steam-id').value, steamId);
  assert.equal(storage.steamApiKey, undefined);
  assert.equal(state.key.value, '');
});

test('settings storage failure is visible and does not disable fetching', async t => {
  const state = await options({ readError: true });
  t.after(state.close);
  assert.equal(state.status.className, 'err');
  assert.equal(state.button.disabled, false);
});

test('profile links submit a number only and repeated submits wait for the fetch', async t => {
  const calls = [];
  let finish;
  const state = await options({ sendMessage(message) {
    calls.push(message);
    return new Promise(resolve => { finish = resolve; });
  } });
  t.after(state.close);
  const field = state.document.getElementById('steam-id');
  field.value = `https://steamcommunity.com/profiles/${steamId}/?l=english#home`;
  state.key.value = 'test';
  field.form.requestSubmit();
  field.form.requestSubmit();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].steamId, steamId);
  finish({ owned: ['game'], fetchedAt: Date.now() });
  await flush();
  assert.equal(field.value, steamId);
  assert.equal(state.key.value, '');
  assert.equal(field.disabled, false);
});

test('invalid, incomplete and unrelated URLs stay local', async t => {
  let calls = 0;
  const state = await options({ sendMessage() { calls++; } });
  t.after(state.close);
  for (const value of ['steamcommunity.com/id/person/games', 'steamcommunity.com/id/abc%2Fxyz', 'steamcommunity.com/profiles/123',
    `https://other.example/profiles/${steamId}`, `steamcommunity.com/profiles/${steamId}9`]) {
    state.document.getElementById('steam-id').value = value;
    state.key.value = 'test';
    state.document.getElementById('toggle-key').click();
    state.button.click();
    assert.equal(state.key.value, '');
    assert.equal(state.key.type, 'password');
    assert.match(state.status.textContent, /SteamID64/);
  }
  assert.equal(calls, 0);
});

test('clearing library waits for the background to confirm removal', async t => {
  const storage = { steamId, ownedGamesCache: { steamId, fetchedAt: 1, games: [] }, other: 1 };
  let message;
  const state = await options({ storage, sendMessage: async request => {
    message = request;
    return { cleared: true };
  } });
  t.after(state.close);
  const section = state.document.getElementById('clear-section');
  assert.equal(section.hidden, false);
  assert.equal(section.open, false);
  section.open = true;
  state.key.value = 'test';
  state.document.getElementById('clear-library').click();
  await flush();
  assert.equal(message.type, 'clearLibrary');
  assert.equal(section.hidden, true);
  assert.equal(state.key.value, '');
  assert.equal(state.document.getElementById('steam-id').value, '');
});

test('vanity links drop tracking parameters and display the resolved SteamID64', async t => {
  let message;
  const state = await options({ sendMessage: async request => {
    message = request;
    return { owned: ['game'], steamId, fetchedAt: Date.now() };
  } });
  t.after(state.close);
  const field = state.document.getElementById('steam-id');
  field.value = 'https://steamcommunity.com/id/Example_Name/?query=ignored#home';
  state.key.value = 'test';
  state.button.click();
  await flush();
  assert.equal(message.vanity, 'Example_Name');
  assert.equal(message.steamId, undefined);
  assert.equal(field.value, steamId);
  assert.equal(state.key.value, '');
});

test('a failed account switch says the saved library is still used and keeps the retry', async t => {
  const previous = '76561198000000001';
  const storage = { ownedGamesCache: { steamId: previous, fetchedAt: Date.now(), games: [{ name: 'Test' }] } };
  const state = await options({ storage, sendMessage: async () => ({ error: 'fetch_failed', message: 'Denied.' }) });
  t.after(state.close);
  await state.fetch();
  assert.match(state.status.textContent, /^Denied\. Still using your last saved library\.$/);
  assert.equal(state.document.getElementById('steam-id').value, steamId);
  assert.equal(state.key.value, '');
  assert.deepEqual(state.writes, []);
});
