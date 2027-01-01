// Keeps visited places available without a connection. Only the app's own files are stored.
const CACHE = 'afterthought-v4';

const PLACES = ['morning-beach', 'sunset-beach', 'forest-trail', 'starry-hill', 'rainy-night', 'flower-garden'];

// The page, its code and the small pictures, so the app opens without a connection from the first visit on.
// Each place itself (several MB) is kept once it has been visited.
async function shell() {
  const c = await caches.open(CACHE);
  await c.add('/');
  const found = new Set();
  const scan = async (path) => {
    const text = await (await c.match(path)).text();
    for (const [, dir, name] of text.matchAll(/(\.\/|assets\/(?:fonts\/)?)([\w-]+\.(?:js|css|woff2))/g)) {
      const url = '/' + (dir === './' ? 'assets/' : dir) + name;
      if (found.has(url)) continue;
      found.add(url);
      const ok = await c.add(url).then(() => true, () => false);
      if (ok && !name.endsWith('.woff2')) await scan(url);
    }
  };
  await scan('/');
  await Promise.allSettled([...PLACES.map((p) => `/assets/real/cards/${p}.webp`), '/assets/real/backdrop-day.webp', '/assets/real/backdrop-night.webp', '/icons/icon-192.png', '/manifest.webmanifest'].map((u) => c.add(u)));
}

self.addEventListener('install', (e) => {
  e.waitUntil(shell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('afterthought-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Film is streamed in pieces; leave that to the browser
  if (url.pathname.startsWith('/assets/ride/') || request.headers.has('range')) return;

  const store = (key, res) => {
    if (res.ok && res.status === 200) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(key, copy)).catch(() => undefined));
    }
    return res;
  };

  if (request.mode === 'navigate') {
    // Newest version when online, the stored one when not
    e.respondWith(fetch(request).then((r) => store('/', r)).catch(() => caches.match('/')));
    return;
  }
  e.respondWith(
    caches.match(request).then((hit) => {
      const fresh = fetch(request).then((r) => store(request, r));
      if (!hit) return fresh;
      e.waitUntil(fresh.catch(() => undefined));
      return hit;
    })
  );
});
