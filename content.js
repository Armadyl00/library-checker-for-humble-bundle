(function () {
  'use strict';

  let ownedSet = null;
  const verifiedCards = new Map();
  let verifying = false;
  let mutationObserver = null;
  let tagTimer = null;
  let lastUrl = location.href;
  let initVersion = 0;
  let observedBody = null;

  // Game bundle pages have a slug after /games, e.g. /games/some-bundle-slug.
  // Listing pages (/games) and non-game bundle categories (/books, /software)
  // are skipped because this extension only checks Steam game ownership.
  function isBundlePage() {
    return /^\/games\/[^/]+/.test(location.pathname);
  }

  function isChoicePage() {
    return /^\/membership(?:\/|$)/.test(location.pathname);
  }

  function getPageKind() {
    if (isChoicePage()) return 'choice';
    if (isBundlePage()) return 'bundle';
    return null;
  }

  async function init() {
    const version = ++initVersion;
    const url = location.href;
    const pageKind = getPageKind();
    if (!pageKind) {
      cleanupOverlay();
      return;
    }

    let response;
    try {
      response = await chrome.runtime.sendMessage({ type: 'getOwnedSet' });
    } catch {
      console.warn('[Humble Owned Overlay] Could not load the saved Steam library. Try reloading the extension.');
      return;
    }
    if (version !== initVersion || location.href !== url) return;

    if (!response || response.error === 'not_configured') return;

    if (response.error) {
      console.warn('[Humble Owned Overlay]', response.error, response.message || response.hint || '');
      return;
    }

    if (!Array.isArray(response.owned)) return;

    if (isNextLayout()) {
      await waitForNextHydration();
      if (version !== initVersion || location.href !== url) return;
    }

    ownedSet = new Set(response.owned.filter(title => typeof title === 'string' && title));
    tagPage();
    startMutationObserver();
    if (pageKind === 'bundle' && response.appIds?.length && isNextLayout()) {
      // Avoid flashing a spinner for fast, cached checks.
      const timer = setTimeout(() => {
        if (version !== initVersion || location.href !== url) return;
        verifying = true;
        document.getElementById('hbo-counter')?.setAttribute('aria-busy', 'true');
      }, 250);
      try {
        await verifyStoreTitles(version, url, new Set(response.appIds), new Set(response.titlesWithoutIds));
      } finally {
        clearTimeout(timer);
        if (version === initVersion) {
          verifying = false;
          document.getElementById('hbo-counter')?.removeAttribute('aria-busy');
        }
      }
    }
  }

  // Avoid inserting nodes while React is attaching to server-rendered markup.
  // Wait for a quiet DOM after load, bounded by the original one-second grace.
  async function waitForNextHydration() {
    if (document.readyState !== 'complete') {
      await new Promise(resolve => window.addEventListener('load', resolve, { once: true }));
    }

    const now = performance.now();
    const loadEnd = performance.getEntriesByType?.('navigation')[0]?.loadEventEnd || now;
    const remaining = 1000 - (now - loadEnd);
    if (remaining <= 0) return;
    await new Promise(resolve => {
      let quiet;
      const observer = new MutationObserver(schedule);
      const deadline = setTimeout(finish, remaining);
      function finish() {
        observer.disconnect();
        clearTimeout(quiet);
        clearTimeout(deadline);
        resolve();
      }
      function schedule() {
        clearTimeout(quiet);
        quiet = setTimeout(finish, 200);
      }
      observer.observe(document, { childList: true, subtree: true });
      schedule();
    });
  }

  // -- DOM tagging -----------------------------------------------------------

  function tagPage() {
    if (!ownedSet) return;

    const pageKind = getPageKind();
    if (!pageKind) {
      cleanupOverlay();
      return;
    }

    const tiles = pageKind === 'choice' ? findChoiceTiles() : findBundleTiles();
    const titles = new Set();
    const ownedTitles = new Set();
    const ownedCards = new Set();

    for (const { cardEl, titleText } of tiles) {
      titles.add(titleText);
      const norm = normalizeTitle(titleText);
      if (norm && (verifiedCard(cardEl, titleText) ?? ownedSet.has(norm))) {
        ownedTitles.add(titleText);
        if (!cardEl) continue;
        ownedCards.add(cardEl);
        if (!cardEl.querySelector('.hbo-badge')) {
          const badge = document.createElement('span');
          badge.className = pageKind === 'choice' && hasClaimedBadge(cardEl)
            ? 'hbo-badge hbo-badge-below-claimed'
            : 'hbo-badge';
          badge.textContent = 'Owned';
          cardEl.appendChild(badge);
          // cardEl needs relative positioning for the badge to anchor correctly;
          // force it if the element doesn't already establish a stacking context.
          const pos = getComputedStyle(cardEl).position;
          if (pos === 'static') cardEl.style.position = 'relative';
        }
        cardEl.querySelector('.hbo-badge').classList.toggle(
          'hbo-badge-below-claimed', pageKind === 'choice' && hasClaimedBadge(cardEl)
        );
      }
    }

    document.querySelectorAll('.hbo-badge').forEach(badge => {
      if (!ownedCards.has(badge.parentElement)) badge.remove();
    });

    updateCounter(ownedTitles.size, titles.size, pageKind);
  }

  function cleanupOverlay() {
    document.getElementById('hbo-counter-row')?.remove();
    document.getElementById('hbo-counter')?.remove();
    cleanupBadges();
  }

  function cleanupBadges() {
    document.querySelectorAll('.hbo-badge').forEach(badge => badge.remove());
  }

  function hasClaimedBadge(cardEl) {
    return /\bclaimed\b/i.test(cardEl.textContent || '');
  }

  // -- Bundle tile discovery ------------------------------------------------
  //
  // Approach: find candidate title elements with targeted selectors, filter
  // out obviously-non-title text (review %, deck status, prices, tier headers),
  // then walk up the DOM from each title to find the smallest ancestor that
  // also contains an <img>. That ancestor is the visual game card; the badge
  // sits in its top-left corner.

  // Containers Humble uses for cross-promotional content alongside the
  // actual bundle (other bundles, Humble Choice promo, book/software
  // recommendations). Anything inside these must be skipped.
  const EXCLUDE_CONTAINER_SELECTOR =
    '.js-other-bundles-view, .other-bundles-view-container, ' +
    '[class*="cross-sell"], [class*="recommend"], [class*="related-bundle"]';

  // Humble's Next.js bundle layout marks each game card with stable
  // data-testid attributes instead of the legacy class names.
  const NEXT_GAME_CARD_SELECTOR = '[data-testid="bundle-item-card"][data-bundle-type="games"]';
  const NEXT_GAMES_SECTION_SELECTOR = '[data-testid="bundle-item-section-games"]';

  function isNextLayout() {
    return !!document.querySelector('[data-testid^="bundle-"], script[src*="/_next/"]');
  }

  // The image alt text is the exact game title; the badge anchors to the
  // thumbnail, which Humble already positions relatively.
  function findNextBundleTiles() {
    const results = [];

    document.querySelectorAll(NEXT_GAME_CARD_SELECTOR).forEach(card => {
      const thumbnail = card.querySelector('[data-testid="product-thumbnail"]');
      const titleText = (
        thumbnail?.querySelector('img[alt]')?.getAttribute('alt') ||
        card.querySelector('[class*="line-clamp"]')?.textContent ||
        ''
      ).trim();
      if (!titleText) return;

      results.push({ titleEl: card, cardEl: thumbnail || card, titleText });
    });

    return results;
  }

  // A Steam ID alone can refer to the base game of a paid edition.
  // Keep extra matches tied to both the exact listing and its thumbnail.
  function verifiedCard(card, title) {
    const match = verifiedCards.get(title);
    if (!match || !card) return;
    const src = card.querySelector('img[alt]')?.getAttribute('src');
    if (!src) return;
    try {
      const url = new URL(src, location.href);
      const original = url.pathname === '/_next/image' ? url.searchParams.get('url') : url.href;
      if (getUrlPath(original) === match.image) return match.owned;
    } catch {
      // An unknown thumbnail leaves normal title matching unchanged.
    }
  }

  let bundleRequest = null;

  function publicPageScripts(html) {
    const scripts = html.matchAll(/<script\b[^>]*>([^<]*?__next_f\.push\(\[1,[\s\S]*?)<\/script>/gi);
    return Array.from(scripts, match => match[1]);
  }

  function readBundlePage(scripts, slug) {
    const stream = nextStream(scripts);
    const marker = '"bundlePage":';
    const at = stream.indexOf(marker);
    if (at === -1) return null;
    const page = parseJsonAt(stream, at + marker.length);
    return page?.slug === slug && Array.isArray(page.tiers) ? page : null;
  }

  // In-site navigation can leave the previous page's scripts in the document.
  // Share a single public lookup across library updates during this visit.
  async function fetchBundlePage(slug, controller) {
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch('https://www.humblebundle.com/games/' + slug, {
        credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: controller.signal
      });
      if (!response.ok) return null;
      const html = await response.text();
      if (!controller.signal.aborted) return readBundlePage(publicPageScripts(html), slug);
    } catch {
      // Existing title matches stay visible even if Humble is offline.
    } finally {
      clearTimeout(timeout);
    }
    return null;
  }

  async function verifyStoreTitles(version, url, ownedIds, titlesWithoutIds) {
    const slug = location.pathname.match(/^\/games\/([a-z0-9_-]+)\/?$/i)?.[1];
    if (!slug) return;
    let page = readBundlePage(Array.from(document.querySelectorAll('script:not([src])'), s => s.textContent), slug);
    if (!page && typeof fetch === 'function') {
      if (!bundleRequest) {
        const controller = new AbortController();
        bundleRequest = { slug, controller, result: fetchBundlePage(slug, controller) };
      }
      page = await bundleRequest.result;
    }
    if (!page || version !== initVersion || location.href !== url) return;

    const products = new Map();
    const ids = new Set();
    for (const tier of page.tiers) {
      if (!Array.isArray(tier?.bundleItems)) continue;
      for (const item of tier.bundleItems) {
        if (typeof item?.title !== 'string') continue;
        const title = item.title.trim();
        // Repeated title metadata is ambiguous, even across different tiers.
        if (products.has(title)) {
          products.set(title, null);
          continue;
        }
        const id = item.steamAppId;
        if ((item.bundleType && item.bundleType !== 'games') || !Array.isArray(item.deliveryMethods) ||
            !item.deliveryMethods.includes('steam') || !Number.isSafeInteger(id) || id <= 0) continue;
        products.set(title, item);
        ids.add(id);
      }
    }
    if (!ids.size || ids.size > 50) return;

    // Send the full public batch so the request reveals no ownership decisions.
    try {
      const entries = await chrome.runtime.sendMessage({ type: 'storeTitles', ids: [...ids] });
      if (version !== initVersion || location.href !== url || !Array.isArray(entries)) return;
      const titles = new Map(entries);
      for (const [title, item] of products) {
        if (!item) continue;
        const name = titles.get(item.steamAppId);
        const image = getUrlPath(item.thumbnailImageUrl);
        if (name && image && name.trim().toLowerCase() === title.toLowerCase()) {
          const owned = ownedIds.has(item.steamAppId);
          // A namesake with a different app ID is not this listing. Older
          // records without IDs cannot rule it out, so keep their title match.
          if (owned || !titlesWithoutIds.has(normalizeTitle(title))) {
            verifiedCards.set(title, { image, owned });
          }
        }
      }
      if (verifiedCards.size) tagPage();
    } catch {
      // The normal library badges already work without the store.
    }
  }

  function findBundleTiles() {
    // The legacy discovery below stays for the previous Humble layout; on the
    // Next.js layout its heading guesses only match unrelated section titles.
    if (isNextLayout()) return findNextBundleTiles();

    // Prefer scoping to the bundle's tier view when present; fall back to the
    // whole document for legacy layouts that don't expose that container.
    const scopes = [document.querySelector('.js-desktop-tiers-view'), document.querySelector('.js-mobile-tiers-view')]
      .filter(el => el?.childElementCount);
    const scope = scopes.find(el => el.getClientRects().length) || scopes[0] ||
      document.querySelector('.bundle-page') ||
      document;

    const candidates = new Set();

    // h3/h4 are the typical heading levels for game tiles on bundle pages.
    // h1/h2 are excluded - they tend to be bundle/tier headers.
    scope.querySelectorAll('h3, h4').forEach(el => candidates.add(el));

    // Class-name patterns used across various Humble layouts (specific
    // enough to avoid matching review-name / section-title / tier-name).
    scope.querySelectorAll(
      '[class*="entity-title"], [class*="entity-name"], ' +
      '[class*="game-name"], [class*="game-title"], ' +
      '[class*="GameName"], [class*="GameTitle"], ' +
      '[class*="item-title"], [class*="itemTitle"], ' +
      '[class*="product-name"], [class*="productName"]'
    ).forEach(el => candidates.add(el));

    // Classic dd-image-box layout (older bundle pages).
    scope.querySelectorAll('.dd-image-box-caption').forEach(el => candidates.add(el));

    const results = [];
    const seen = new Map();

    for (const titleEl of candidates) {
      // Defence-in-depth: if scope is the whole document (fallback), drop
      // anything inside a known cross-promo container.
      if (titleEl.closest(EXCLUDE_CONTAINER_SELECTOR)) continue;

      const text = (titleEl.textContent || '').trim();
      if (!isLikelyGameTitle(text)) continue;
      const cardEl = findCardAncestor(titleEl);
      if (!cardEl) continue;
      if (seen.get(cardEl)?.has(text)) continue;

      if (!seen.has(cardEl)) seen.set(cardEl, new Set());
      seen.get(cardEl).add(text);
      results.push({ titleEl, cardEl, titleText: text });
    }

    return results;
  }

  function isLikelyGameTitle(text) {
    if (!text || text.length < 2 || text.length > 100) return false;
    if (/^\d+%(?:\s|$)/.test(text)) return false;       // "94% Positive on Steam"
    if (/^steam deck\b/i.test(text)) return false;      // "Steam Deck Playable"
    if (/^steam$/i.test(text)) return false;
    if (/^claimed$/i.test(text)) return false;
    if (/^redeemed\b/i.test(text)) return false;
    if (/^pay\b/i.test(text)) return false;             // "Pay at least £8.80..."
    if (/\bitem bundle\b/i.test(text)) return false;    // "8 Item Bundle"
    if (/\bplaytest\b/i.test(text)) return false;
    if (/^[$£€]/.test(text)) return false;              // prices
    // Section headers Humble shows on bundle pages - not games.
    if (/^(bundle filters|bundle details|charity information|leaderboard|free with this purchase)$/i.test(text)) return false;
    return true;
  }

  // Walk up from the title until we find an ancestor that contains an <img>.
  // That's the visual game card; badge anchors there so it overlays the art.
  function findCardAncestor(el) {
    let current = el.parentElement;
    for (let i = 0; i < 10 && current; i++) {
      if (current.querySelector('img')) return current;
      current = current.parentElement;
    }
    return null;
  }

  // -- Humble Choice discovery ---------------------------------------------

  function findChoiceTiles() {
    const nextTiles = findNextChoiceTiles();
    if (nextTiles) return nextTiles;

    const results = [];
    const seen = new Set();

    document.querySelectorAll('.js-discover-game-slide').forEach(slide => {
      const dataEl = slide.querySelector('[data-machine-name][data-content-choice-data]');
      if (!dataEl) return;

      const choiceData = parseJsonAttribute(dataEl, 'contentChoiceData');
      const machineName = dataEl.dataset.machineName;
      const choice = choiceData?.[machineName];
      if (!isTrackableChoiceItem(choice)) return;

      const titleText = choice.title.trim();
      const cardEl =
        slide.querySelector('.main-image-wrapper') ||
        slide.querySelector('img')?.parentElement ||
        slide;

      if (seen.has(cardEl)) return;
      seen.add(cardEl);
      results.push({ titleEl: dataEl, cardEl, titleText });
    });

    if (results.length > 0) return results;

    return findChoiceSteamIconTiles(seen);
  }

  function findChoiceSteamIconTiles(seen) {
    const results = [];

    document.querySelectorAll('.hb-steam, [aria-label="Steam"], [title="Steam"], img[alt="Steam"]').forEach(steamEl => {
      const cardEl = findChoiceCardAncestor(steamEl);
      if (!cardEl) return;

      const titleText = findChoiceCardTitle(cardEl);
      if (!titleText || seen.has(cardEl)) return;

      seen.add(cardEl);
      results.push({ titleEl: steamEl, cardEl, titleText });
    });

    return results;
  }

  function findChoiceCardAncestor(el) {
    let current = el.parentElement;
    for (let i = 0; i < 8 && current; i++) {
      if (current.querySelector('img') && findChoiceCardTitle(current)) return current;
      current = current.parentElement;
    }
    return null;
  }

  function findChoiceCardTitle(cardEl) {
    const imageTitle = Array.from(cardEl.querySelectorAll('img[alt]'))
      .map(img => (img.getAttribute('alt') || '').trim())
      .find(isLikelyGameTitle);
    if (imageTitle) return imageTitle;

    const titleSelectors = [
      '[class*="game-title"]',
      '[class*="game-name"]',
      '[class*="human-name"]',
      '[class*="product-title"]',
      '[class*="product-name"]',
      '[class*="title"]',
      'h3',
      'h4',
      'h5'
    ];

    for (const selector of titleSelectors) {
      const title = Array.from(cardEl.querySelectorAll(selector))
        .map(el => (el.textContent || '').trim())
        .find(isLikelyGameTitle);
      if (title) return title;
    }

    return '';
  }

  // -- Next.js Humble Choice discovery -------------------------------------
  //
  // The public Choice carousel shows unlabelled thumbnails. Titles are only
  // in the page's embedded Next.js data, so each
  // carousel image is matched to its product by thumbnail URL.

  let nextChoiceProducts = null;
  let choiceRequest = null;
  let waitingForLineup = false;
  let cachedIntro = null;

  // Client-side navigation can render the carousel without the initial Next.js
  // stream. Retrieve only the public lineup, at most once per visit.
  async function requestChoiceProducts() {
    if (choiceRequest || !/^\/membership(?:\/home)?\/?$/.test(location.pathname)) return;
    const controller = new AbortController();
    choiceRequest = controller;
    waitingForLineup = true;
    const url = location.href;
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch('https://www.humblebundle.com/membership', {
        credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: controller.signal
      });
      if (!response.ok) return;
      // Read only the serialized chunks. Never render or execute fetched HTML.
      const html = await response.text();
      if (controller.signal.aborted || location.href !== url || nextChoiceProducts) return;
      const products = readNextChoiceProducts(publicPageScripts(html));
      if (products.length) nextChoiceProducts = products;
    } catch {
      if (!controller.signal.aborted) console.warn('[Humble Owned Overlay] Could not load the Choice lineup.');
    } finally {
      clearTimeout(timeout);
      if (choiceRequest === controller) {
        waitingForLineup = false;
        // On failure the member grid falls back to its visible titles.
        if (location.href === url) tagPage();
      }
    }
  }

  function findNextChoiceTiles() {
    const carousel = document.querySelector('section[aria-label="Media carousel"]');
    const grid = findMemberGrid();
    if (!carousel && !grid) return null;

    const products = nextChoiceProducts || readNextChoiceProducts(
      Array.from(document.querySelectorAll('script:not([src])'), script => script.textContent || '')
    );
    if (products.length) nextChoiceProducts = products;
    else if (typeof fetch === 'function') requestChoiceProducts();
    // Avoid briefly marking other launchers as owned before delivery data arrives.
    if (!products.length && waitingForLineup) return [];

    const games = products.filter(product => isNextChoiceGameTitle(product.title) && product.steam);
    const results = [];
    if (grid) {
      grid.querySelectorAll(NEXT_MEMBER_CARD_SELECTOR).forEach(card => {
        const label = card.closest('button')?.getAttribute('aria-label') || '';
        const titleText = /^View details for (.+)$/i.exec(label)?.[1].trim() ||
          card.querySelector('[data-testid="product-title"]')?.textContent.trim() || findChoiceCardTitle(card);
        if (!isNextChoiceGameTitle(titleText)) return;
        const key = normalizeTitle(titleText);
        const product = products.find(item => item.title === titleText) ||
          (key && products.find(item => item.key === key));
        if (product && !product.steam) return;
        const cardEl = card.querySelector('[data-testid="product-thumbnail"]') || card;
        results.push({ titleEl: card, cardEl, titleText: product?.title || titleText });
      });
    }

    if (!carousel) return results;
    const images = Array.from(carousel.querySelectorAll('img'), img => ({
      img, src: decodeImageSource(img.getAttribute('src') || '')
    }));
    // Avoid displaying a different month's totals on a mismatched carousel.
    if (!images.some(({ src }) => products.some(item => src.includes(item.thumbnailPath)))) return results;
    if (!grid) {
      for (const product of games) results.push({ cardEl: null, titleText: product.title });
    }
    const titles = new Set(results.map(tile => tile.titleText));
    for (const { img, src } of images) {
      const product = games.find(item => src.includes(item.thumbnailPath));
      const cardEl = img.closest('button, figure');
      if (cardEl && product && titles.has(product.title)) {
        results.push({ titleEl: img, cardEl, titleText: product.title });
      }
    }
    return results;
  }

  const NEXT_MEMBER_CARD_SELECTOR = '[data-testid="product-card"]';

  // Keep the monthly grid separate from extras, even with wrappers per card.
  function findMemberGrid() {
    const first = document.querySelector('button[aria-label^="View details for "] ' + NEXT_MEMBER_CARD_SELECTOR)
      || (location.pathname.startsWith('/membership/home') && document.querySelector(NEXT_MEMBER_CARD_SELECTOR));
    if (!first) return null;
    const item = first.closest('button') || first;
    const parent = item.parentElement;
    if (!parent) return null;
    if (parent.querySelectorAll(NEXT_MEMBER_CARD_SELECTOR).length > 1) return parent;
    const list = parent.closest('ul, ol, [role="list"], [role="grid"], .grid');
    if (list) return list;
    // A lone monthly card can sit beside a separate extras group. Only
    // cross a wrapper when the markup explicitly identifies a grid or list.
    return parent === document.body ? null : parent;
  }

  function isNextChoiceGameTitle(title) {
    return isLikelyGameTitle(title) && !/\b(subscription|ign plus)\b/i.test(title);
  }

  function decodeImageSource(src) {
    try {
      return decodeURIComponent(src);
    } catch {
      return src;
    }
  }

  function nextStream(scripts) {
    let stream = '';
    scripts.forEach(text => {
      if (!text.includes('__next_f.push([1,')) return;

      try {
        const chunk = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
        if (typeof chunk[1] === 'string') stream += chunk[1];
      } catch {
        // Ignore chunks that are not plain JSON; the overlay simply stays off.
      }
    });

    return stream;
  }

  function readNextChoiceProducts(scripts) {
    const stream = nextStream(scripts);
    const products = [];
    const marker = '"subscriptionProducts":';
    for (let at = stream.indexOf(marker); at !== -1; at = stream.indexOf(marker, at + 1)) {
      const list = parseJsonAt(stream, at + marker.length);
      if (!Array.isArray(list)) continue;

      for (const item of list) {
        const thumbnailPath = getUrlPath(item?.thumbnail);
        if (typeof item?.title !== 'string' || !item.title.trim() || !thumbnailPath) continue;

        const methods = item.deliveryMethods;
        const steam = !Array.isArray(methods) || !methods.length || methods.includes('steam');
        const title = item.title.trim();
        products.push({ title, key: normalizeTitle(title), thumbnailPath, steam });
      }
    }

    return products;
  }

  function getUrlPath(url) {
    try {
      return new URL(url).pathname;
    } catch {
      return '';
    }
  }

  // Parses the JSON array or object that starts at text[start], ignoring what follows.
  function parseJsonAt(text, start) {
    if (text[start] !== '[' && text[start] !== '{') return null;

    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (ch === '\\') i++;
        else if (ch === '"') inString = false;
      } else if (ch === '"') {
        inString = true;
      } else if (ch === '[' || ch === '{') {
        depth++;
      } else if ((ch === ']' || ch === '}') && --depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }

    return null;
  }

  function parseJsonAttribute(el, datasetKey) {
    try {
      const value = el.dataset?.[datasetKey];
      return value ? JSON.parse(value) : null;
    } catch {
      console.warn('[Humble Owned Overlay] Could not parse Choice data');
      return null;
    }
  }

  function isTrackableChoiceItem(choice) {
    if (typeof choice?.title !== 'string' || !choice.title.trim() || !choice.image) return false;
    if (/\bplaytest\b/i.test(choice.title)) return false;

    const deliveryMethods = Array.isArray(choice.delivery_methods) ? choice.delivery_methods : [];
    return deliveryMethods.includes('steam');
  }

  // -- Counter banner -------------------------------------------------------

  function updateCounter(ownedCount, total, pageKind) {
    let counter = document.getElementById('hbo-counter');

    if (total === 0) {
      document.getElementById('hbo-counter-row')?.remove();
      counter?.remove();
      return;
    }

    if (!counter) {
      counter = document.createElement('div');
      counter.id = 'hbo-counter';
      if (verifying) counter.setAttribute('aria-busy', 'true');
    }

    counter.classList.toggle('hbo-choice-counter', pageKind === 'choice');

    if (pageKind === 'choice') {
      placeChoiceCounter(counter);
    } else {
      placeBundleCounter(counter);
    }

    const label = buildCounterLabel(ownedCount, total, pageKind);
    if (counter.textContent !== label) counter.textContent = label;
  }

  function placeChoiceCounter(counter) {
    let row = document.getElementById('hbo-counter-row');
    if (!row) {
      row = document.createElement('div');
      row.id = 'hbo-counter-row';
    }

    if (counter.parentElement !== row) row.appendChild(counter);

    const placement = findChoiceCounterPlacement();
    row.classList.toggle('hbo-public-choice-counter-row', placement?.kind === 'public-choice-games');

    if (placement) {
      placeAdjacent(placement.element, placement.position, row);
    } else {
      if (document.body.firstElementChild !== row) document.body.prepend(row);
    }
  }

  function placeBundleCounter(counter) {
    document.getElementById('hbo-counter-row')?.remove();

    const gamesSection = document.querySelector(NEXT_GAMES_SECTION_SELECTOR);
    if (gamesSection) {
      if (gamesSection.firstElementChild !== counter) gamesSection.prepend(counter);
      return;
    }

    const anchor = findCounterAnchor('bundle');
    if (anchor) {
      placeAdjacent(anchor, 'afterend', counter);
    } else {
      if (document.body.firstElementChild !== counter) document.body.prepend(counter);
    }
  }

  function placeAdjacent(anchor, position, element) {
    const sibling = position === 'beforebegin' ? anchor.previousElementSibling : anchor.nextElementSibling;
    if (sibling !== element) anchor.insertAdjacentElement(position, element);
  }

  function findChoiceCounterPlacement() {
    const memberGrid = findMemberGrid();
    if (memberGrid) {
      return { element: memberGrid, position: 'beforebegin', kind: 'public-choice-games' };
    }

    if (cachedIntro?.isConnected && /^this month's games\b/i.test(normalizeElementText(cachedIntro))) {
      return { element: cachedIntro, position: 'afterend', kind: 'public-choice-games' };
    }
    cachedIntro = null;
    const monthHeader = findShortTextElement(/^[a-z]+\s+\d{4}\s+games$/i);
    const monthSection = monthHeader ? findChoiceMonthSection(monthHeader) : null;
    if (monthSection) {
      return { element: monthSection, position: 'beforebegin' };
    }

    const publicChoiceIntro = findPublicChoiceGamesIntro();
    if (publicChoiceIntro) {
      cachedIntro = publicChoiceIntro;
      return { element: publicChoiceIntro, position: 'afterend', kind: 'public-choice-games' };
    }

    const gamesContainer = findChoiceGamesContainer();
    if (gamesContainer) {
      return { element: gamesContainer, position: 'beforebegin' };
    }

    const yourGames = findShortTextElement(/^your games$/i) || findTextElement(/^your games$/i);
    if (yourGames) {
      return { element: yourGames, position: 'afterend' };
    }

    const choiceTitle = findShortTextElement(/^humble choice$/i) || findTextElement(/^humble choice$/i);
    if (choiceTitle) {
      return { element: choiceTitle, position: 'afterend' };
    }

    const gamesView = document.querySelector('.js-games-view, [class*="games-list"], [class*="content-choice"]');
    if (gamesView) {
      return { element: gamesView, position: 'beforebegin' };
    }

    return null;
  }

  function findPublicChoiceGamesIntro() {
    const heading = findShortTextElement(/^this month's games$/i) || findTextElement(/^this month's games$/i);
    if (!heading) return null;

    let current = heading.parentElement;
    for (let i = 0; i < 6 && current; i++) {
      const text = normalizeElementText(current);
      const imageCount = current.querySelectorAll('img').length;
      if (/^this month's games\b/i.test(text) && text.length <= 400 && imageCount === 0) {
        return current;
      }
      current = current.parentElement;
    }

    return heading;
  }

  function findChoiceMonthSection(monthHeader) {
    let current = monthHeader.parentElement;
    for (let i = 0; i < 8 && current; i++) {
      const steamIconCount = current.querySelectorAll(
        '.hb-steam, [aria-label="Steam"], [title="Steam"], img[alt="Steam"]'
      ).length;
      const imageCount = current.querySelectorAll('img').length;

      if (steamIconCount >= 2 || imageCount >= 4) return current;
      current = current.parentElement;
    }

    return monthHeader;
  }

  function findChoiceGamesContainer() {
    const steamSelector = '.hb-steam, [aria-label="Steam"], [title="Steam"], img[alt="Steam"]';
    const subhubPage = document.querySelector('.subhub-page');
    const candidates = subhubPage
      ? Array.from(subhubPage.children)
      : Array.from(document.querySelectorAll('.grid, [class*="games-list"], [class*="content-choice"]'));

    return candidates.find(el => (
      el.querySelectorAll(steamSelector).length >= 2 ||
      el.querySelectorAll('img').length >= 4
    )) || null;
  }

  function findCounterAnchor(pageKind) {
    if (pageKind === 'choice') {
      const placement = findChoiceCounterPlacement();
      return placement?.element || null;
    }

    return document.querySelector(
      'h1, h2, [class*="bundle-name"], [class*="page-title"], [class*="bundle-title"]'
    );
  }

  function findTextElement(pattern) {
    const selectors = 'h1, h2, h3, h4, [class*="title"], [class*="heading"], [class*="header"]';
    return Array.from(document.querySelectorAll(selectors)).find(el => {
      const text = (el.textContent || '').trim();
      return pattern.test(text);
    }) || null;
  }

  function findShortTextElement(pattern) {
    const selectors = 'h1, h2, h3, h4, div, span, p, [class*="title"], [class*="heading"], [class*="header"]';

    return Array.from(document.querySelectorAll(selectors)).find(el => {
      const text = normalizeElementText(el);
      if (!text || text.length > 80 || !pattern.test(text)) return false;

      return Array.from(el.children).every(child => normalizeElementText(child) !== text);
    }) || null;
  }

  function normalizeElementText(el) {
    return (el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function buildCounterLabel(ownedCount, total, pageKind) {
    const noun = total === 1 ? 'game' : 'games';
    const context = pageKind === 'choice' ? "this month's Choice" : 'this bundle';

    if (ownedCount === 0) return `You own 0 / ${total} ${noun} in ${context}`;
    if (ownedCount === total && total > 1) return `You own all ${total} ${noun} in ${context}`;
    return `You own ${ownedCount} / ${total} ${noun} in ${context}`;
  }

  // -- MutationObserver (lazy tiles + SPA navigation) ----------------------

  function startMutationObserver() {
    if (mutationObserver) mutationObserver.disconnect();

    mutationObserver = new MutationObserver(records => {
      if (!records.some(affectsOverlay)) return;
      scheduleTagging();
    });

    observedBody = document.body;
    const options = { childList: true, subtree: true, characterData: true };
    options.attributeFilter = isChoicePage() ? ['src', 'aria-label', 'alt'] : ['src', 'alt', 'data-bundle-type'];
    mutationObserver.observe(observedBody, options);
  }

  function scheduleTagging() {
    if (!ownedSet || !getPageKind()) return;
    // Keep the first deadline so a busy page cannot postpone corrections.
    if (tagTimer !== null) return;
    tagTimer = setTimeout(() => {
      tagTimer = null;
      tagPage();
    }, 50);
  }

  const CARD_SCOPE = '[data-testid="bundle-item-card"], [data-testid="product-card"], section[aria-label="Media carousel"]';

  function affectsOverlay(record) {
    if (isOverlayMutation(record)) return false;
    const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
    if (!target) return true;
    if (record.type === 'attributes') {
      return !!target.closest(CARD_SCOPE + ', button, .js-discover-game-slide') ||
        target.matches('section, img[alt]') || record.attributeName === 'alt';
    }
    // Keep structural changes and legacy layouts discoverable. Ignore text
    // ticks outside the active cards on the redesigned pages.
    if (record.type === 'childList' &&
        [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1)) return true;
    if (!document.querySelector(CARD_SCOPE)) return true;
    return !!target.closest(CARD_SCOPE + ', button, script, h1, h2, h3, h4') || !!cachedIntro?.contains(target);
  }

  function isOverlayMutation(record) {
    const selector = '.hbo-badge, #hbo-counter, #hbo-counter-row';
    const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
    if (target?.closest(selector)) return true;
    const nodes = [...record.addedNodes, ...record.removedNodes];
    return nodes.length > 0 && nodes.every(node => node.nodeType === 1 && node.matches(selector));
  }

  function reloadLibrary() {
    ownedSet = null;
    verifiedCards.clear();
    verifying = false;
    clearTimeout(tagTimer);
    tagTimer = null;
    cachedIntro = null;
    mutationObserver?.disconnect();
    observedBody = null;
    cleanupOverlay();
    init();
  }

  function checkNavigation() {
    if (location.href !== lastUrl || (observedBody && observedBody !== document.body)) {
      if (bundleRequest && location.pathname.replace(/\/$/, '') !== '/games/' + bundleRequest.slug) {
        bundleRequest.controller.abort();
        bundleRequest = null;
      }
      choiceRequest?.abort();
      choiceRequest = null;
      waitingForLineup = false;
      nextChoiceProducts = null;
      lastUrl = location.href;
      reloadLibrary();
    }
  }

  // Watch the document so navigation still works when Humble replaces the body.
  new MutationObserver(checkNavigation).observe(document, { subtree: true, childList: true });
  window.addEventListener('popstate', checkNavigation);
  window.addEventListener('resize', scheduleTagging);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.hasOwn(changes, 'ownedGamesCache')) reloadLibrary();
  });

  init();
})();
