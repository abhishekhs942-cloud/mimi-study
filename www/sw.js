const CACHE_NAME = 'studyduo-v16';
const OTA_CACHE = 'studyduo-ota-v1';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './sd-v2.css',
  './sd-v2.js',
  './practice.json',
  './vendor/tailwind.js',
  './vendor/lucide.min.js',
  './vendor/confetti.js',
  './vendor/peerjs.min.js',
  './vendor/pdf.min.js',
  './vendor/pdf.worker.min.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((c) =>
      Promise.allSettled(ASSETS.map((u) => c.add(u)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== OTA_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

const PENDING = './__sd2_pending';

// A new update gets one launch to report a healthy boot; otherwise it is removed.
async function checkBoot() {
  const ota = await caches.open(OTA_CACHE);
  const mark = await ota.match(PENDING);
  if (!mark) return;
  if ((await mark.text()) === 'tried') await caches.delete(OTA_CACHE);
  else await ota.put(PENDING, new Response('tried'));
}

async function respond(req) {
  const nav = req.mode === 'navigate';
  if (nav) await checkBoot().catch(() => {});
  const ota = await caches.open(OTA_CACHE);
  const path = new URL(req.url).pathname;
  const key = nav && (path === '/' || path.endsWith('/index.html')) ? './index.html' : req;
  const hit = await ota.match(key, { ignoreSearch: true });
  if (hit) return hit;
  const cached = await caches.match(req);
  if (cached) return cached;
  try {
    const resp = await fetch(req);
    if (resp && (resp.status === 200 || resp.type === 'opaque')) {
      const copy = resp.clone();
      caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
    }
    return resp;
  } catch (_) {
    return caches.match('./index.html');
  }
}

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SD2_BOOT_OK') {
    e.waitUntil(caches.open(OTA_CACHE).then((c) => c.delete(PENDING)));
  }
  if (e.data && e.data.type === 'SD2_OTA_ROLLBACK') {
    e.waitUntil(caches.delete(OTA_CACHE).catch(() => {}));
  }
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = e.request.url || '';
  if (
    url.includes('peerjs') ||
    url.includes('0.peerjs.com') ||
    url.includes('workers.dev') ||
    url.includes('api.github.com') ||
    url.includes('raw.githubusercontent.com')
  ) {
    return;
  }
  e.respondWith(respond(e.request));
});
