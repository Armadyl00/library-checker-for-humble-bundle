import assert from 'node:assert/strict';
import test from 'node:test';
import { bundle, card, content, flush, nextBundle, nextCard, page, source } from './helpers.mjs';

test('bundle badges and counts exclude cross-promotions and review headings', async t => {
  const state = await content({ html: bundle(card('Game', 'owned') + card('Another Game') + '<h4>94% Positive on Steam</h4>') +
    `<aside class="js-other-bundles-view">${card('Promo')}</aside>` });
  t.after(state.close);
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 1);
  assert.match(state.document.getElementById('hbo-counter').textContent, /1 \/ 2 games/);
});

test('one external mutation settles without repeated scans or duplicate counters', async t => {
  const state = await content({ html: bundle(card('Game')) });
  t.after(state.close);
  const before = state.scans;
  state.document.querySelector('h3').textContent = 'Game';
  await state.settle();
  assert.equal(state.scans, before + 1);
  assert.equal(state.timers.size, 0);
  assert.equal(state.document.querySelectorAll('#hbo-counter').length, 1);
});

test('reused cards lose stale badges when their title becomes unowned', async t => {
  const state = await content({ html: bundle(card('Game', 'reused')) });
  t.after(state.close);
  state.document.querySelector('h3').firstChild.data = 'Unowned Game';
  await state.settle();
  assert.equal(state.document.querySelector('.hbo-badge'), null);
  assert.match(state.document.getElementById('hbo-counter').textContent, /0 \/ 1 game/);
});

test('lazy cards update the counter and storage changes update the owned set', async t => {
  const state = await content({ html: bundle(card('Game')) });
  t.after(state.close);
  state.document.querySelector('section').insertAdjacentHTML('beforeend', card('New Game'));
  await state.settle();
  assert.match(state.document.getElementById('hbo-counter').textContent, /1 \/ 2 games/);
  state.owned = ['new game'];
  state.storageChanged({ ownedGamesCache: { newValue: {} } }, 'local');
  await state.settle();
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 1);
  assert.equal(state.document.querySelector('.hbo-badge').parentElement.querySelector('h3').textContent, 'New Game');
  assert.equal(state.requests, 2);
});

test('bundle copies are all decorated while the counter counts unique titles', async t => {
  const state = await content({ html: bundle(card('Game', 'first') + card('Game', 'copy') + card('Other Game')) });
  t.after(state.close);
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 2);
  assert.match(state.document.getElementById('hbo-counter').textContent, /1 \/ 2 games/);
  state.document.getElementById('copy').querySelector('h3').textContent = 'Changed Game';
  await state.settle();
  assert.equal(state.document.getElementById('copy').querySelector('.hbo-badge'), null);
  assert.ok(state.document.getElementById('first').querySelector('.hbo-badge'));
});

test('an empty desktop bundle view falls back to the populated mobile view', async t => {
  const state = await content({ html: '<h1>Bundle</h1><div class="js-desktop-tiers-view"></div>' +
    `<section class="js-mobile-tiers-view">${card('Game')}</section>` });
  t.after(state.close);
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 1);
  assert.match(state.document.getElementById('hbo-counter').textContent, /1 \/ 1 game/);
  state.window.dispatchEvent(new state.window.Event('resize'));
  await state.settle();
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 1);
});

test('unrelated non-Latin titles cannot match an empty owned key', async t => {
  const state = await content({ html: bundle(card('大神 絶景版')), owned: [''] });
  t.after(state.close);
  assert.equal(state.document.querySelector('.hbo-badge'), null);
  assert.match(state.document.getElementById('hbo-counter').textContent, /0 \/ 1 game/);
});

test('Next.js bundle cards are badged on the thumbnail with the counter above the grid', async t => {
  const state = await content({ html: nextBundle(nextCard('Game') + nextCard('Another Game') + nextCard('Game', 'books')) });
  t.after(state.close);
  const badges = state.document.querySelectorAll('.hbo-badge');
  assert.equal(badges.length, 1);
  assert.equal(badges[0].parentElement.dataset.testid, 'product-thumbnail');
  assert.equal(badges[0].parentElement.querySelector('img').alt, 'Game');
  const counter = state.document.getElementById('hbo-counter');
  assert.match(counter.textContent, /1 \/ 2 games/);
  assert.equal(counter, state.document.querySelector('[data-testid="bundle-item-section-games"]').firstElementChild);
});

test('Next.js bundle layout ignores legacy heading guesses and follows card changes', async t => {
  const state = await content({ html: nextBundle('') });
  t.after(state.close);
  assert.equal(state.document.querySelector('#hbo-counter'), null);
  state.document.querySelector('ul').innerHTML = nextCard('Other Game') + nextCard('Other Game');
  await state.settle();
  assert.match(state.document.getElementById('hbo-counter').textContent, /0 \/ 1 game/);
  state.document.querySelector('ul').innerHTML = nextCard('Game');
  await state.settle();
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 1);
  assert.equal(state.document.querySelectorAll('#hbo-counter').length, 1);
  assert.match(state.document.getElementById('hbo-counter').textContent, /1 \/ 1 game/);
});

test('Next.js bundle cards fall back to the title text when the image has no alt', async t => {
  const state = await content({ html: nextBundle(nextCard('Game').replace(' alt="Game"', '')) });
  t.after(state.close);
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 1);
});

for (const path of ['/games', '/books/example', '/software/example', '/store']) {
  test(`unsupported page ${path} does not request or tag a library`, async t => {
    const state = await content({ html: bundle(card('Game')), url: `https://www.humblebundle.com${path}` });
    t.after(state.close);
    assert.equal(state.requests, 0);
    assert.equal(state.scans, 0);
    assert.equal(state.document.querySelector('#hbo-counter'), null);
  });
}

test('SPA navigation removes overlays and resumes on supported pages', async t => {
  const state = await content({ html: bundle(card('Game')) });
  t.after(state.close);
  state.window.history.pushState({}, '', '/books/example');
  state.document.querySelector('h1').textContent = 'Books';
  await state.settle();
  assert.equal(state.document.querySelector('.hbo-badge'), null);
  assert.equal(state.document.querySelector('#hbo-counter'), null);
  state.window.history.pushState({}, '', '/games/next');
  state.document.querySelector('h1').textContent = 'Next Bundle';
  await state.settle();
  assert.ok(state.document.querySelector('.hbo-badge'));
  assert.equal(state.requests, 2);
});

test('same-URL body replacement reconnects tagging', async t => {
  const state = await content({ html: bundle(card('Game')) });
  t.after(state.close);
  const body = state.document.createElement('body');
  body.innerHTML = bundle(card('Game'));
  state.document.body.replaceWith(body);
  await state.settle();
  assert.ok(body.querySelector('.hbo-badge'));
  body.querySelector('h3').textContent = 'Other';
  await state.settle();
  assert.equal(body.querySelector('.hbo-badge'), null);
});

test('a delayed response from the previous route cannot replace the current library', async t => {
  const pending = [];
  const state = await content({ html: bundle(card('Game')), sendMessage: () => new Promise(resolve => pending.push(resolve)) });
  t.after(state.close);
  state.window.history.pushState({}, '', '/games/next');
  state.document.querySelector('h1').textContent = 'Next Bundle';
  await flush();
  assert.equal(pending.length, 2);
  pending[1]({ owned: [] });
  await state.settle();
  pending[0]({ owned: ['game'] });
  await state.settle();
  assert.equal(state.document.querySelector('.hbo-badge'), null);
  assert.match(state.document.getElementById('hbo-counter').textContent, /0 \/ 1 game/);
});

test('missing configuration and rejected messages leave no misleading zero counter', async t => {
  for (const sendMessage of [async () => ({ error: 'not_configured' }), async () => { throw new Error('disconnected'); }]) {
    const state = await content({ html: bundle(card('Game')), sendMessage });
    t.after(state.close);
    assert.equal(state.document.querySelector('#hbo-counter'), null);
    assert.equal(state.document.querySelector('.hbo-badge'), null);
  }
});

function choiceHtml() {
  const data = JSON.stringify({ game: { title: 'Game', image: 'game.jpg', delivery_methods: ['steam'] } });
  const other = JSON.stringify({ other: { title: 'Non Steam', image: 'other.jpg', delivery_methods: ['gog'] } });
  const playtest = JSON.stringify({ play: { title: 'Game Playtest', image: 'play.jpg', delivery_methods: ['steam'] } });
  return `<section><h2>This Month's Games</h2><p>Discover this month's selection.</p></section>
    <div class="js-discover-game-slide"><div data-machine-name="game" data-content-choice-data='${data}'></div>
      <div class="main-image-wrapper" id="choice-card"><img alt="Game"></div></div>
    <div class="js-discover-game-slide"><div data-machine-name="other" data-content-choice-data='${other}'></div></div>
    <div class="js-discover-game-slide"><div data-machine-name="play" data-content-choice-data='${playtest}'></div></div>`;
}

test('public Choice keeps its centered counter and counts Steam games only', async t => {
  const state = await content({ html: choiceHtml(), url: 'https://www.humblebundle.com/membership', badges: true });
  t.after(state.close);
  assert.match(state.document.getElementById('hbo-counter').textContent, /1 \/ 1 game/);
  assert.ok(state.document.getElementById('hbo-counter-row').classList.contains('hbo-public-choice-counter-row'));
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 1);
  state.document.querySelector('p').textContent += ' Updated.';
  await state.settle();
  assert.equal(state.timers.size, 0);
});

function nextChoiceHtml() {
  const product = (id, title, deliveryMethods) => ({ id, productType: 'humble-choice',
    thumbnail: `https://hb-prd.imgix.net/product-media/${id}.jpg`, title, deliveryMethods });
  const stream = `18:["$","$L71",null,${JSON.stringify({ subscriptionProducts: [product('game', 'Game', ['steam']),
    product('hidden', 'Hidden "Quoted" Game', ['steam']), product('other', 'Non Steam', ['blizzard']),
    product('play', 'Game Playtest', ['steam']), product('ign', 'IGN Plus Subscription', ['external_key'])] })}]`;
  const img = id => `<img alt="" src="/_next/image?url=${encodeURIComponent(`https://hb-prd.imgix.net/product-media/${id}.jpg`)}&w=640&q=75">`;
  return `<section><h2>This Month's Games</h2></section>
    <section aria-label="Media carousel"><figure id="main">${img('game')}</figure>
      <button id="thumb">${img('game')}</button><button id="other">${img('other')}</button><button>Next slide</button></section>
    <script>self.__next_f.push(${JSON.stringify([1, stream])})</script>`;
}

test('Next.js Choice counts games from page data and badges rendered thumbnails', async t => {
  const state = await content({ html: nextChoiceHtml(), url: 'https://www.humblebundle.com/membership', badges: true });
  t.after(state.close);
  assert.match(state.document.getElementById('hbo-counter').textContent, /1 \/ 2 games in this month's Choice/);
  assert.ok(state.document.querySelector('#main > .hbo-badge'));
  assert.ok(state.document.querySelector('#thumb > .hbo-badge'));
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 2);
  state.document.querySelector('#thumb img').setAttribute('src', '/_next/image?url=' +
    encodeURIComponent('https://hb-prd.imgix.net/product-media/hidden.jpg'));
  await state.settle();
  assert.equal(state.document.querySelector('#thumb > .hbo-badge'), null);
  assert.match(state.document.getElementById('hbo-counter').textContent, /1 \/ 2 games/);
});

test('Next.js member Choice cards are badged and counted above the grid', async t => {
  const memberCard = title => `<button type="button" aria-label="View details for ${title}"><div data-testid="product-card">
    <div data-testid="product-thumbnail" style="position:relative"><img alt=""></div><div>${title}</div></div></button>`;
  const state = await content({ html: `<div data-testid="member-home-extras-group"><h1>November 2026 Humble Choice</h1>
    <div id="grid">${memberCard('Game') + memberCard('Non Steam') + memberCard('IGN Plus Subscription')}</div>
    <div id="extras">${memberCard('Game') + memberCard('Extra Game')}</div></div>`,
  url: 'https://www.humblebundle.com/membership/home', badges: true });
  t.after(state.close);
  assert.match(state.document.getElementById('hbo-counter').textContent, /1 \/ 2 games in this month's Choice/);
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 1);
  assert.equal(state.document.querySelector('.hbo-badge').parentElement.dataset.testid, 'product-thumbnail');
  assert.equal(state.document.getElementById('grid').previousElementSibling.id, 'hbo-counter-row');

  // The dialog adds delivery data. Keep the grid badge and exclude the Blizzard offer.
  state.document.body.insertAdjacentHTML('beforeend', nextChoiceHtml());
  await state.settle();
  assert.match(state.document.getElementById('hbo-counter').textContent, /1 \/ 1 game/);
  assert.ok(state.document.querySelector('#grid .hbo-badge'));
  assert.ok(state.document.querySelector('#main > .hbo-badge'));
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 3);
});

test('Choice carousel clones keep their badges and do not inflate the count', async t => {
  const state = await content({ html: choiceHtml(), url: 'https://www.humblebundle.com/membership', badges: true });
  t.after(state.close);
  const clone = state.document.querySelector('.js-discover-game-slide').cloneNode(true);
  clone.querySelector('#choice-card').removeAttribute('id');
  state.document.body.append(clone);
  await state.settle();
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 2);
  assert.match(state.document.getElementById('hbo-counter').textContent, /1 \/ 1 game/);
  state.owned = [];
  state.storageChanged({ ownedGamesCache: {newValue:{}} }, 'local');
  await state.settle();
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 0);
});

test('logged-in Choice Steam-icon fallback ignores non-Steam cards', async t => {
  const state = await content({ html: `<div class="subhub-page"><section><h2>October 2026 Games</h2>
    <article><img alt="Game"><span class="hb-steam"></span></article>
    <article><img alt="Other Game"><span class="hb-steam"></span></article>
    <article><img alt="Non Steam"><span class="hb-gog"></span></article></section></div>`,
  url: 'https://www.humblebundle.com/membership/home' });
  t.after(state.close);
  assert.match(state.document.getElementById('hbo-counter').textContent, /1 \/ 2 games/);
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 1);
});

test('Choice owned badges adapt when CLAIMED appears and disappears', async t => {
  const state = await content({ html: choiceHtml(), url: 'https://www.humblebundle.com/membership', badges: true });
  t.after(state.close);
  const card = state.document.getElementById('choice-card');
  card.getBoundingClientRect = () => ({ top: 0, left: 0, width: 200, height: 100 });
  const claimed = state.document.createElement('span');
  claimed.textContent = 'CLAIMED';
  claimed.getBoundingClientRect = () => ({ top: 6, left: 6, bottom: 26, width: 60, height: 20 });
  card.append(claimed);
  await state.settle();
  const badge = card.querySelector('.hbo-badge');
  assert.ok(badge.classList.contains('hbo-badge-below-claimed'));
  assert.equal(badge.style.top, '30px');
  claimed.remove();
  await state.settle();
  assert.equal(badge.classList.contains('hbo-badge-below-claimed'), false);
  assert.equal(badge.style.top, '');
});

test('changing only a bundle image alt updates a reused thumbnail and the singular count', async t => {
  const s = await content({ html: nextBundle(nextCard('Game')) });
  t.after(s.close);
  const img = s.document.querySelector('img');
  assert.match(s.document.querySelector('#hbo-counter').textContent, /1 \/ 1 game in/);
  img.alt = 'Unowned';
  await s.settle();
  assert.equal(s.document.querySelector('.hbo-badge'), null);
  img.alt = 'Game';
  await s.settle();
  assert.ok(s.document.querySelector('.hbo-badge'));
});

test('the first update deadline survives more mutations and skips unrelated text ticks', async t => {
  const s = await content({ html: nextBundle(nextCard('Game')) + '<p>Clock</p>' });
  t.after(s.close);
  const before = s.scans;
  for (let i = 0; i < 10; i++) {
    s.document.querySelector('p').textContent = String(i);
    await s.settle();
  }
  assert.equal(s.scans, before);
  const img = s.document.querySelector('img');
  img.alt = 'Other';
  await flush();
  const [first] = s.timers.keys();
  assert.ok(first);
  for (let i = 0; i < 10; i++) {
    img.alt = 'New ' + i;
    await flush();
    assert.ok(s.timers.has(first));
  }
  await s.runTimers(50);
  assert.equal(s.document.querySelector('.hbo-badge'), null);
});

test('Next.js waits for a quiet interval without extending the maximum deadline', async t => {
  const s = page(nextBundle(nextCard('Game')));
  t.after(s.close);
  s.window.chrome = {
    runtime: { sendMessage: async () => ({ owned: ['game'] }) },
    storage: { onChanged: { addListener() {} } }
  };
  s.window.eval(source('lib/normalize.js'));
  s.window.eval(source('content.js'));
  await flush();
  const [deadline, quiet] = s.timers.keys();
  assert.equal(s.timers.get(deadline).delay, 1000);
  assert.equal(s.timers.get(quiet).delay, 200);
  s.document.body.append(s.document.createElement('aside'));
  await flush();
  assert.ok(s.timers.has(deadline));
  assert.ok(!s.timers.has(quiet));
  assert.equal(s.document.querySelector('#hbo-counter'), null);
  await s.runTimers(200);
  assert.ok(s.document.querySelector('#hbo-counter'));
  assert.equal(s.timers.size, 0);
});

test('bundle badges clear the review pill only while a rating is present', async t => {
  const s = await content({ html: nextBundle(nextCard('Game')) });
  t.after(s.close);
  const style = s.document.createElement('style');
  style.textContent = source('content.css');
  s.document.head.append(style);
  const badge = s.document.querySelector('.hbo-badge');
  const thumbnail = badge.parentElement;
  assert.equal(s.window.getComputedStyle(badge).top, '6px');
  thumbnail.insertAdjacentHTML('afterend',
    '<div class="absolute"><div><div><svg></svg><span>87%</span></div></div></div>');
  assert.equal(s.window.getComputedStyle(badge).bottom, '6px');
  assert.equal(s.window.getComputedStyle(badge).top, 'auto');
  thumbnail.nextElementSibling.remove();
  assert.equal(s.window.getComputedStyle(badge).top, '6px');
});

function storeBundle(slug = 'test') {
  const bundleItems = ['Renamed Game', 'Game Gold Edition', 'Other', 'Original', 'Non Steam'].map((title, index) =>
    ({ title, steamAppId: index + 1, deliveryMethods: [index === 4 ? 'other' : 'steam'],
      thumbnailImageUrl: 'https://example.org/' + index + '.jpg' }));
  const data = { bundlePage: { slug, tiers: [{ bundleItems }] } };
  const tiles = bundleItems.map(item => nextCard(item.title).replace('<img ', `<img src="${item.thumbnailImageUrl}" `));
  return nextBundle(tiles.join('')) + `<script>self.__next_f.push(${JSON.stringify([1, JSON.stringify(data)])})</script>`;
}

test('store title and owned ID must agree on the same card, including when it is reused', async t => {
  const batches = [];
  const state = await content({ html: storeBundle(), sendMessage: async message => {
    if (message.type === 'getOwnedSet') return { owned: ['original'], appIds: [1, 2, 4, 5] };
    batches.push(Array.from(message.ids));
    return [[1, 'Renamed Game'], [2, 'Game'], [3, 'Other'], [5, 'Non Steam']];
  } });
  t.after(state.close);
  assert.deepEqual(batches, [[1, 2, 3, 4]]);
  const badges = () => [...state.document.querySelectorAll('.hbo-badge')].map(x => x.parentElement.querySelector('img').alt);
  assert.deepEqual(badges(), ['Renamed Game', 'Original']);
  assert.match(state.document.querySelector('#hbo-counter').textContent, /2 \/ 5/);
  state.document.querySelector('img').src = 'https://example.org/replaced.jpg';
  await state.settle();
  assert.deepEqual(badges(), ['Original']);
});

test('store verification never blocks existing badges or leaks across navigation', async t => {
  let finish;
  const state = await content({ html: storeBundle(), sendMessage: async message =>
    message.type === 'getOwnedSet' ? { owned: ['original'], appIds: [1] } : new Promise(resolve => { finish = resolve; }) });
  t.after(state.close);
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 1);
  state.window.history.pushState({}, '', '/games/another');
  state.window.dispatchEvent(new state.window.Event('popstate'));
  await state.settle();
  finish([[1, 'Renamed Game']]);
  await state.settle();
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 1);
});

test('offline store or old cache preserves title matches without adding badges', async t => {
  for (const appIds of [undefined, [1]]) {
    let requests = 0;
    const state = await content({ html: storeBundle(), sendMessage: async message => {
      if (message.type === 'getOwnedSet') return { owned: ['original'], appIds };
      requests++;
      throw new Error('unavailable');
    } });
    t.after(state.close);
    assert.equal(requests, appIds ? 1 : 0);
    assert.equal(state.document.querySelectorAll('.hbo-badge').length, 1);
    assert.match(state.document.querySelector('#hbo-counter').textContent, /1 \/ 5/);
  }
});

async function openBundleFromGames(t, fetch, pending = false) {
  const state = await content({
    url: 'https://www.humblebundle.com/games',
    html: storeBundle('previous-bundle'),
    sendMessage: async message => message.type === 'getOwnedSet'
      ? { owned: ['original'], appIds: [1] } : [[1, 'Renamed Game']]
  });
  t.after(state.close);
  state.window.fetch = fetch;
  state.window.history.pushState({}, '', '/games/test?source=listing#games');
  state.window.dispatchEvent(new state.window.Event('popstate'));
  if (pending) {
    await flush();
    await state.runTimers();
  } else await state.settle();
  return state;
}

test('bundle navigation retrieves public metadata once and preserves the current matches', async t => {
  const calls = [];
  const state = await openBundleFromGames(t, async (url, options) => {
    calls.push({ url, options });
    return { ok: true, text: async () => storeBundle() };
  });
  assert.match(state.document.querySelector('#hbo-counter').textContent, /2 \/ 5/);
  state.storageChanged({ ownedGamesCache: {} }, 'local');
  await state.settle();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://www.humblebundle.com/games/test');
  assert.equal(calls[0].options.credentials, 'omit');
  assert.equal(calls[0].options.referrerPolicy, 'no-referrer');
  assert.equal(calls[0].options.redirect, 'error');
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 2);
});

test('failed, malformed or unrelated public bundle pages keep ordinary matches', async t => {
  for (const fetch of [
    async () => { throw new Error('offline'); },
    async () => ({ ok: false }),
    async () => ({ ok: true, text: async () => '<html>missing</html>' }),
    async () => ({ ok: true, text: async () => storeBundle('unrelated') })
  ]) {
    const state = await openBundleFromGames(t, fetch);
    assert.equal(state.requests, 1);
    assert.match(state.document.querySelector('#hbo-counter').textContent, /1 \/ 5/);
  }
});

test('leaving a bundle cancels the public lookup and ignores late results', async t => {
  let signal, finish;
  const state = await openBundleFromGames(t, (_, options) => {
    signal = options.signal;
    return new Promise(resolve => { finish = resolve; });
  }, true);
  assert.equal(signal.aborted, false);
  assert.equal(state.document.querySelectorAll('.hbo-badge').length, 1);
  state.window.history.pushState({}, '', '/games');
  state.window.dispatchEvent(new state.window.Event('popstate'));
  assert.equal(signal.aborted, true);
  finish({ ok: true, text: async () => storeBundle() });
  await state.settle();
  assert.equal(state.requests, 1);
  assert.equal(state.document.querySelector('.hbo-badge'), null);
});

test('a timed-out bundle lookup keeps the original badge and ignores late HTML', async t => {
  let finish, signal;
  const state = await openBundleFromGames(t, (_, options) => {
    signal = options.signal;
    return new Promise(resolve => { finish = resolve; });
  }, true);
  await state.runTimers(10000);
  assert.equal(signal.aborted, true);
  finish({ ok: true, text: async () => storeBundle() });
  await state.settle();
  assert.equal(state.requests, 1);
  assert.match(state.document.querySelector('#hbo-counter').textContent, /1 \/ 5/);
});

test('slow verification marks the counter busy without changing its wording and clears on failure', async t => {
  let finish;
  const state = await content({ html: storeBundle(), sendMessage: async message =>
    message.type === 'getOwnedSet' ? { owned: ['original'], appIds: [1] } : new Promise(resolve => { finish = resolve; }) });
  t.after(state.close);
  const counter = state.document.getElementById('hbo-counter');
  assert.equal(counter.getAttribute('aria-busy'), 'true');
  const text = counter.textContent;
  finish([]);
  await state.settle();
  assert.equal(counter.hasAttribute('aria-busy'), false);
  assert.equal(counter.textContent, text);
});

test('verified namesakes require the right app ID unless a matching record lacks one', async t => {
  for (const [appIds, titlesWithoutIds, expected] of [[[99], [], 0], [[99], ['original'], 1], [[4], [], 1]]) {
    const state = await content({ html: storeBundle(), sendMessage: async message =>
      message.type === 'getOwnedSet' ? { owned: ['original'], appIds, titlesWithoutIds } : [[4, 'Original']] });
    t.after(state.close);
    assert.equal(state.document.querySelectorAll('.hbo-badge').length, expected);
    assert.ok(state.document.querySelector('#hbo-counter').textContent.includes(expected + ' / 5'));
  }
});
