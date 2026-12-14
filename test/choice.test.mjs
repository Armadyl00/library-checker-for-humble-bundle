import assert from 'node:assert/strict';
import test from 'node:test';
import { content, flush } from './helpers.mjs';

const url = 'https://www.humblebundle.com/membership';
const image = id => `https://hb-prd.imgix.net/product-media/${id}.jpg`;
const products = ['Neva', 'Echo Point Nova', 'DOOM The Dark Ages'].map((title, i) => ({
  title, thumbnail: image(i), deliveryMethods: i === 2 ? ['blizzard'] : ['steam'], productType: 'humble-choice'
}));
const carousel = `<section aria-label="Media carousel"><figure><img src="${image(0)}"></figure></section>`;
const data = `<script>self.__next_f.push(${JSON.stringify([1, JSON.stringify({ subscriptionProducts: products })])})</script>`;
const html = "<h2>This Month's Games</h2>" + carousel + data;

test('wrapped member cards count together even with translated controls', async t => {
  const cards = products.map(({ title }) => `<li><button aria-label="Details: ${title}">
    <div data-testid="product-card"><div data-testid="product-thumbnail"><img></div>
    <div data-testid="product-title">${title}</div></div></button></li>`).join('');
  const s = await content({ url: url + '/home', html: '<ul>' + cards + '</ul>' + data,
    owned: ['neva', 'echo point nova', 'doom the dark ages'] });
  t.after(s.close);
  assert.equal(s.document.querySelectorAll('.hbo-badge').length, 2);
  assert.equal(s.document.querySelector('ul').previousElementSibling.id, 'hbo-counter-row');
});

test('matching Steam title cannot earn a badge on a Battle.net offer', async t => {
  const s = await content({ url, html: html.replace(image(0), image(2)), owned: ['doom the dark ages'] });
  t.after(s.close);
  assert.equal(s.document.querySelector('figure .hbo-badge'), null);
  assert.match(s.document.querySelector('#hbo-counter').textContent, /0 \/ 2 games/);
});

test('changing the month in the same document replaces cached products', async t => {
  const s = await content({ url, html, owned: ['neva'] });
  t.after(s.close);
  s.window.history.pushState({}, '', url + '?month=next');
  s.document.body.innerHTML = html.replaceAll('Neva', 'Cuisineer');
  await s.settle();
  assert.match(s.document.querySelector('#hbo-counter').textContent, /0 \/ 2/);
});

async function navigate(t, fetch, pending = false) {
  const s = await content({ url: 'https://www.humblebundle.com/games', html: '<main>Games</main>', owned: ['neva'] });
  t.after(s.close);
  s.window.fetch = fetch;
  s.window.history.pushState({}, '', url + '?source=games');
  s.document.body.innerHTML = carousel;
  if (pending) await flush();
  else await s.settle();
  return s;
}

test('in-site navigation recovers the public lineup once without cookies or referrer', async t => {
  const requests = [];
  const s = await navigate(t, async (input, options) => {
    requests.push({ input, options });
    return new Response(html);
  });
  assert.ok(s.document.querySelector('figure .hbo-badge'));
  assert.match(s.document.querySelector('#hbo-counter').textContent, /1 \/ 2/);
  s.document.querySelector('img').src = image(1);
  await s.settle();
  assert.equal(s.document.querySelector('figure .hbo-badge'), null);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].input, url);
  assert.equal(requests[0].options.credentials, 'omit');
  assert.equal(requests[0].options.referrerPolicy, 'no-referrer');
  assert.equal(requests[0].options.redirect, 'error');
});

test('a failed public request does not loop or prevent later inline discovery', async t => {
  let count = 0;
  const s = await navigate(t, async () => {
    count++;
    return new Response('', { status: 503 });
  });
  s.document.querySelector('img').src = image(1);
  await s.settle();
  assert.equal(count, 1);
  assert.equal(s.document.querySelector('#hbo-counter'), null);
  s.document.body.insertAdjacentHTML('beforeend', data);
  await s.settle();
  assert.match(s.document.querySelector('#hbo-counter').textContent, /1 \/ 2/);
});

test('leaving Choice cancels the pending request and ignores its response', async t => {
  let resolve, signal;
  const s = await navigate(t, (input, options) => {
    signal = options.signal;
    return new Promise(done => { resolve = done; });
  }, true);
  assert.equal(signal.aborted, false);
  s.window.history.pushState({}, '', '/games');
  s.document.body.innerHTML = '<main>Games</main>';
  await flush();
  assert.ok(signal.aborted);
  resolve(new Response(html));
  await s.settle();
  assert.equal(s.document.querySelector('#hbo-counter'), null);
});
