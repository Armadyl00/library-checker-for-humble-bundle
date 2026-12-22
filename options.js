'use strict';

const apiKeyInput = document.getElementById('api-key');
const steamIdInput = document.getElementById('steam-id');
const toggleKeyBtn = document.getElementById('toggle-key');
const refreshBtn = document.getElementById('refresh-btn');
const clearSection = document.getElementById('clear-section');
const clearBtn = document.getElementById('clear-library');
const statusEl = document.getElementById('status');
const cacheInfoEl = document.getElementById('cache-info');

// ── Init ────────────────────────────────────────────────────────────────────
// Load saved Steam ID + cache info. The API key field is intentionally NOT
// pre-populated — we don't store it anywhere.
showExtensionVersion();

loadSettings();

async function loadSettings() {
  try {
    const result = await chrome.storage.local.get(['steamId', 'ownedGamesCache', 'steamApiKey']);
    steamIdInput.value = result.ownedGamesCache?.steamId || result.steamId || '';
    updateCacheInfo(result.ownedGamesCache);
    // Migration: scrub any legacy API key left over from v1.0.0.
    if (result.steamApiKey) await chrome.storage.local.remove('steamApiKey');
  } catch {
    showStatus('Could not load saved settings. Try reloading the extension.', 'err');
  }
}

// ── Show/hide API key ────────────────────────────────────────────────────────
toggleKeyBtn.addEventListener('click', () => {
  const isPassword = apiKeyInput.type === 'password';
  apiKeyInput.type = isPassword ? 'text' : 'password';
  toggleKeyBtn.textContent = isPassword ? 'Hide' : 'Show';
});

// ── Fetch library ────────────────────────────────────────────────────────────
function readProfile(value) {
  if (/^\d{17}$/.test(value)) return { steamId: value };
  const profile = /^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/profiles\/(\d{17})\/?(?:[?#].*)?$/i.exec(value);
  if (profile) return { steamId: profile[1] };
  const custom = /^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/id\/([a-z0-9_-]{2,64})\/?(?:[?#].*)?$/i.exec(value);
  if (custom) return { vanity: custom[1] };
}

document.getElementById('library-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (refreshBtn.disabled) return;
  const apiKey = apiKeyInput.value.trim();
  const profile = steamIdInput.value.trim();

  if (!apiKey || !profile) {
    clearKey();
    showStatus('Both fields are required.', 'err');
    return;
  }

  const account = readProfile(profile);
  if (!account) {
    clearKey();
    showStatus('Enter your 17-digit SteamID64 or a Steam profile link with /profiles/ or /id/.', 'err');
    return;
  }

  showStatus('Fetching your Steam library…', 'info');
  setBusy(true);

  try {
    const response = await chrome.runtime.sendMessage({
      type: 'refreshNow',
      apiKey,
      ...account,
    });
    if (!response) {
      await refreshFailed('Something went wrong. Try reloading the extension.');
      return;
    }
    if (response.error === 'superseded') {
      showStatus('', '');
      await loadSettings();
      return;
    }
    if (response.error) {
      const messages = {
        missing_params: 'Enter your Steam profile link or SteamID64 and API key.',
        empty: `Steam returned an empty library. ${response.hint || 'Check your profile privacy settings.'}`,
        invalid_response: 'Steam returned an unexpected library format.',
        invalid_cache: 'The saved library could not be read. Fetch your library again.',
      };
      await refreshFailed(messages[response.error] || response.message || 'Could not refresh your library. Try again.');
      return;
    }
    if (!Array.isArray(response.owned)) {
      await refreshFailed('Something went wrong. Try reloading the extension.');
      return;
    }
    const count = response.gameCount ?? response.owned.length;
    steamIdInput.value = account.steamId || response.steamId;
    updateCacheInfo({ fetchedAt: response.fetchedAt }, count);
    showStatus(`Got ${gamesLabel(count)} from Steam. Open a Humble bundle or Choice to see your matches.`, 'ok');
  } catch {
    await refreshFailed('Something went wrong. Try reloading the extension.');
  } finally {
    clearKey();
    setBusy(false);
  }
});

// ── Helpers ──────────────────────────────────────────────────────────────────
async function refreshFailed(message) {
  try {
    const { ownedGamesCache: cache } = await chrome.storage.local.get('ownedGamesCache');
    updateCacheInfo(cache);
    if (cache?.fetchedAt && cache.games?.length) {
      message += ' Still using your last saved library.';
    }
  } catch {
    // Keep the original error when storage is unavailable.
  }
  showStatus(message, 'err');
}

function setBusy(busy) {
  for (const control of [refreshBtn, steamIdInput, apiKeyInput, toggleKeyBtn, clearBtn]) {
    control.disabled = busy;
  }
}

function clearKey() {
  apiKeyInput.value = '';
  apiKeyInput.type = 'password';
  toggleKeyBtn.textContent = 'Show';
}

clearBtn.addEventListener('click', async () => {
  setBusy(true);
  try {
    const result = await chrome.runtime.sendMessage({ type: 'clearLibrary' });
    if (!result?.cleared) throw new Error('Clear failed');
    steamIdInput.value = '';
    clearKey();
    updateCacheInfo(null);
    showStatus('Saved library removed from this browser.', 'ok');
  } catch {
    showStatus('Could not clear your saved library. Try again.', 'err');
  } finally {
    setBusy(false);
  }
});

function showExtensionVersion() {
  const version = document.getElementById('version');
  if (version) version.textContent = `v${chrome.runtime.getManifest().version}`;
}

function gamesLabel(count) {
  return `${count.toLocaleString('en-GB')} game${count === 1 ? '' : 's'}`;
}

function showStatus(message, type) {
  statusEl.textContent = message;
  statusEl.className = type;
}

function updateCacheInfo(cache, count = cache?.games?.length ?? 0) {
  clearSection.open = false;
  clearSection.hidden = !cache;
  if (!cache?.fetchedAt) {
    cacheInfoEl.textContent = 'No library fetched yet.';
    return;
  }

  const ageMs = Date.now() - cache.fetchedAt;
  const ageMin = Math.floor(ageMs / 60000);
  const ageHr = Math.floor(ageMs / 3600000);
  const ageDay = Math.floor(ageMs / 86400000);

  let when;
  if (ageMin < 1) when = 'just now';
  else if (ageMin < 60) when = `${ageMin} min ago`;
  else if (ageHr < 24) when = `${ageHr} hour${ageHr === 1 ? '' : 's'} ago`;
  else when = `${ageDay} day${ageDay === 1 ? '' : 's'} ago`;

  cacheInfoEl.textContent = `${gamesLabel(count)} · fetched ${when}`;
}
