const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const ORIGIN = 'https://cyclopon.test';
const swSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');

function createSwHarness({ fetchImpl, initialCaches = {} } = {}) {
  const stores = new Map();
  for (const [name, entries] of Object.entries(initialCaches)) {
    const map = new Map();
    for (const [url, body] of Object.entries(entries)) {
      map.set(new URL(url, ORIGIN).href, new Response(body));
    }
    stores.set(name, map);
  }
  const keyOf = (req) => typeof req === 'string' ? new URL(req, ORIGIN).href : req.url;
  const openCache = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const map = stores.get(name);
    return {
      async match(req) {
        const hit = map.get(keyOf(req));
        return hit ? hit.clone() : undefined;
      },
      async put(req, res) {
        map.set(keyOf(req), res.clone());
      },
      async add(url) {
        map.set(keyOf(url), new Response('precached'));
      },
      async delete(req) {
        return map.delete(keyOf(req));
      }
    };
  };
  const caches = {
    open: openCache,
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async match(req) {
      const key = keyOf(req);
      for (const map of stores.values()) {
        const hit = map.get(key);
        if (hit) return hit.clone();
      }
      return undefined;
    }
  };
  const listeners = {};
  const self = {
    location: { origin: ORIGIN, hostname: 'cyclopon.test', protocol: 'https:' },
    addEventListener(type, fn) { listeners[type] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {}, matchAll: async () => [], openWindow: async () => {} },
    registration: { showNotification: async () => {} }
  };
  const context = {
    self,
    caches,
    fetch: fetchImpl || (async () => new Response('network')),
    URL,
    Request,
    Response,
    console
  };
  vm.runInNewContext(swSource, context);
  return { listeners, stores, caches, self };
}

async function dispatchLifecycle(listener, event) {
  let promise;
  listener({ waitUntil(p) { promise = p; } });
  await promise;
}

async function dispatchFetch(listeners, request) {
  let responded = false;
  let responsePromise;
  listeners.fetch({
    request,
    respondWith(p) {
      responded = true;
      responsePromise = Promise.resolve(p);
    }
  });
  if (!responded) return { intercepted: false };
  return { intercepted: true, response: await responsePromise };
}

test('Service Worker precaches only minimal shell and cleans old caches', async () => {
  const sw = createSwHarness({ initialCaches: { 'cyclopon-v1-old': { '/old.js': 'old' } } });
  await dispatchLifecycle(sw.listeners.install, {});
  const installedKeys = [...sw.stores.values()].flatMap(map => [...map.keys()]);
  const currentCacheKey = [...sw.stores.keys()].find(k => k !== 'cyclopon-v1-old');
  assert.ok(currentCacheKey, 'install must open current cache');
  assert.ok(installedKeys.some(k => k.endsWith('/index.html')));
  assert.ok(installedKeys.some(k => k.endsWith('/manifest.json')));
  assert.equal(installedKeys.some(k => k.includes('admin-event.js')), false);
  assert.equal(installedKeys.some(k => k.includes('html2canvas.min.js')), false);
  assert.equal(installedKeys.some(k => k.includes('jsqr.min.js')), false);

  await dispatchLifecycle(sw.listeners.activate, {});
  assert.equal(sw.stores.has('cyclopon-v1-old'), false);
  assert.equal(sw.stores.has(currentCacheKey), true);
});

test('Service Worker ignores cross-origin requests including map tiles and fonts', async () => {
  const sw = createSwHarness();
  for (const url of [
    'https://tile.openstreetmap.org/12/3276/2117.png',
    'https://fonts.gstatic.com/s/plusjakartasans/v8/font.woff2',
    'https://www.googletagmanager.com/gtag/js?id=G-TEST'
  ]) {
    const result = await dispatchFetch(sw.listeners, new Request(url));
    assert.equal(result.intercepted, false, `must not intercept ${url}`);
  }
});

test('Service Worker caches versioned local assets first', async () => {
  let networkCalls = 0;
  let body = 'version-1';
  const sw = createSwHarness({
    fetchImpl: async () => {
      networkCalls++;
      return new Response(body, { status: 200 });
    }
  });
  const url = `${ORIGIN}/js/pages/live-map.js?v=128`;
  const first = await dispatchFetch(sw.listeners, new Request(url));
  assert.equal(first.intercepted, true);
  assert.equal(await first.response.text(), 'version-1');
  assert.equal(networkCalls, 1);

  body = 'version-2';
  const second = await dispatchFetch(sw.listeners, new Request(url));
  assert.equal(await second.response.text(), 'version-1');
  assert.equal(networkCalls, 1, 'second request must be served from cache');
});

test('Service Worker keeps API network-only and navigation network-first with offline fallback', async () => {
  let apiCalls = 0;
  const sw = createSwHarness({
    initialCaches: { current: { '/index.html': '<html>offline</html>' } },
    fetchImpl: async (req) => {
      if (req.url.includes('/api/')) {
        apiCalls++;
        return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      throw new Error('offline');
    }
  });
  const api = await dispatchFetch(sw.listeners, new Request(`${ORIGIN}/api/events/1`));
  assert.equal(api.intercepted, true);
  assert.equal(apiCalls, 1);
  assert.equal(await api.response.text(), '{"ok":true}');
  const apiAgain = await dispatchFetch(sw.listeners, new Request(`${ORIGIN}/api/events/1`));
  assert.equal(apiCalls, 2, 'API responses must not be served from cache');
  assert.equal(apiAgain.response.status, 200);

  const nav = await dispatchFetch(sw.listeners, {
    url: `${ORIGIN}/watch/808`,
    method: 'GET',
    mode: 'navigate'
  });
  assert.equal(nav.intercepted, true);
  assert.equal(await nav.response.text(), '<html>offline</html>');
});
