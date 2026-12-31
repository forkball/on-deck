// Authenticated HTML pages are never cached here: holding them in a shared
// cache would leak private data across sign-outs or serve stale session state.
// Navigations go straight to the network and fall back to the precached offline
// page when the connection drops; only public static assets are cached.

const CACHE_NAME = 'on-deck-v1'
const OFFLINE_URL = '/offline.html'
const PRECACHE_URLS = [OFFLINE_URL, '/icons/icon-192.png']

const STATIC_PREFIXES = ['/vendor/', '/icons/']
const STATIC_FILES = new Set(['/favicon.svg', '/hero-grain.webp'])

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const offline = await caches.match(OFFLINE_URL)
        return offline ?? new Response('Offline', { status: 503, statusText: 'Offline' })
      }),
    )
    return
  }

  // Fingerprinted production bundles carry `immutable`; dev assets do not, so
  // checking the header caches production bundles without holding stale dev code.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirstImmutable(request))
    return
  }

  if (STATIC_FILES.has(url.pathname) || STATIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    event.respondWith(staleWhileRevalidate(request))
  }
})

async function cacheFirstImmutable(request) {
  const cached = await caches.match(request)
  if (cached) return cached

  const response = await fetch(request)
  if (response.ok && response.headers.get('Cache-Control')?.includes('immutable')) {
    const cache = await caches.open(CACHE_NAME)
    await cache.put(request, response.clone())
  }
  return response
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME)
  const cached = await cache.match(request)
  const network = fetch(request).then(async (response) => {
    if (response.ok) {
      await cache.put(request, response.clone())
    }
    return response
  })

  if (cached) {
    // Keep the background refresh from surfacing an unhandled rejection offline.
    network.catch(() => undefined)
    return cached
  }
  return network
}
