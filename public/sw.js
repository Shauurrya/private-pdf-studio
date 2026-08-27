/**
 * Private PDF Studio service worker.
 *
 * Hand-written rather than generated. Workbox and next-pwa both add a build step
 * and a sizeable dependency tree to produce roughly the hundred lines below, and
 * next-pwa in particular has not kept up with the App Router. For a shell this
 * small, owning the code is cheaper than owning the integration.
 *
 * PRIVACY: no document content is ever cached here. PDFs are read straight from
 * disk with the File API and live in memory (plus IndexedDB, if the user turns
 * on crash recovery); they never become a Request, so they can never enter a
 * Cache. Everything below is application shell - HTML, JS, CSS, icons and the
 * pdf.js worker - and nothing else.
 *
 * Bump BUILD whenever the precache list or the caching strategy changes.
 */

const BUILD = 'v1';
const CACHE_PREFIX = 'pps-';
const SHELL_CACHE = CACHE_PREFIX + 'shell-' + BUILD;
const RUNTIME_CACHE = CACHE_PREFIX + 'runtime-' + BUILD;
const CURRENT_CACHES = [SHELL_CACHE, RUNTIME_CACHE];

const OFFLINE_URL = '/offline';

/**
 * How long a navigation waits for the network before the cached shell is served
 * instead. Short enough that a dead captive portal does not feel like a hang,
 * long enough that a slow mobile connection still gets the fresh page.
 */
const NAVIGATION_TIMEOUT_MS = 3000;

/**
 * The pdf.js cmaps and standard_fonts directories are deliberately absent: they
 * are several megabytes of CJK encoding tables that most documents never touch.
 * They are cached on demand instead, by the /pdfjs/ rule in handleStatic.
 */
const PRECACHE_URLS = [
  '/',
  '/editor',
  OFFLINE_URL,
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/maskable.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/pdfjs/pdf.worker.min.mjs',
  '/pdfjs/version.json',
];

const STATIC_PREFIXES = ['/_next/static/', '/icons/', '/pdfjs/'];

/** Set by a SKIP_WAITING message; see the message listener for why. */
let claimOnActivate = false;

self.addEventListener('install', (event) => {
  event.waitUntil(precache());
});

async function precache() {
  const cache = await caches.open(SHELL_CACHE);
  // One entry at a time: `cache.addAll` is atomic, so a single 404 (a route that
  // does not exist in a given build, say) would fail the whole installation.
  await Promise.all(
    PRECACHE_URLS.map(async (url) => {
      try {
        // `reload` bypasses the HTTP cache so a new build never precaches the
        // previous build's bytes.
        const response = await fetch(new Request(url, { cache: 'reload' }));
        if (response.ok) await cache.put(url, response);
      } catch (error) {
        console.warn('[sw] precache skipped', url, error);
      }
    })
  );
}

self.addEventListener('activate', (event) => {
  event.waitUntil(activate());
});

async function activate() {
  const names = await caches.keys();
  await Promise.all(
    names
      .filter((name) => name.startsWith(CACHE_PREFIX) && CURRENT_CACHES.indexOf(name) === -1)
      .map((name) => caches.delete(name))
  );
  // Taking over open pages is only ever done with the user's consent, so this
  // happens exclusively on the SKIP_WAITING path.
  if (claimOnActivate) await self.clients.claim();
}

/**
 * The update handshake.
 *
 * A new worker parks in `waiting` until the page asks for it. Swapping the shell
 * under a live editor would reload the tab and discard whatever annotations are
 * still in memory, so the choice belongs to the user, not to the deploy.
 */
self.addEventListener('message', (event) => {
  const data = event.data;
  if (data && typeof data === 'object' && data.type === 'SKIP_WAITING') {
    claimOnActivate = true;
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;

  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Anything not our own http(s) origin is none of this worker's business:
  // chrome-extension:, blob:, data: and any third-party URL pass straight
  // through to the network exactly as the browser would handle them.
  if (url.origin !== self.location.origin) return;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Range requests (media seeking, and pdf.js' own partial fetches) must reach
  // the network intact; the Cache API cannot satisfy a 206.
  if (request.headers.has('range')) return;

  // DevTools issues `only-if-cached` requests with mode 'no-cors', which throw
  // if a service worker responds to them.
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigate(request));
    return;
  }

  if (isStaticAsset(url.pathname)) {
    event.respondWith(handleStatic(event, request, url));
  }
});

function isStaticAsset(pathname) {
  return STATIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Navigations: network-first with a timeout, then the cached shell, then the
 * offline page. Fresh HTML matters here because it carries the hashed asset
 * names for the current build.
 */
async function handleNavigate(request) {
  const network = fetch(request).then((response) => {
    if (response.ok && response.type === 'basic') {
      const copy = response.clone();
      caches
        .open(SHELL_CACHE)
        .then((cache) => cache.put(request.url, copy))
        .catch(() => undefined);
    }
    return response;
  });

  const raced = await Promise.race([network.catch(() => null), sleep(NAVIGATION_TIMEOUT_MS)]);
  if (raced) return raced;

  const cached = await matchShell(request.url);
  if (cached) return cached;

  // Nothing cached for this route, so a slow network is still the best hope.
  const late = await network.catch(() => null);
  if (late) return late;

  const offline = await matchShell(OFFLINE_URL);
  return (
    offline ||
    new Response('Offline, and this page is not cached.', {
      status: 503,
      statusText: 'Offline',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    })
  );
}

/**
 * Looks a route up in the caches, tolerating the trailing-slash difference
 * between the server build and the static export (`trailingSlash: true`), which
 * would otherwise make the precached shell unreachable on Android.
 */
async function matchShell(rawUrl) {
  const url = new URL(rawUrl, self.location.origin);
  const path = url.pathname;
  const alternate = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path + '/';
  const options = { ignoreSearch: true, ignoreVary: true };

  for (const candidate of [path, alternate]) {
    const hit = await caches.match(candidate, options);
    if (hit) return hit;
  }
  return undefined;
}

/**
 * Static assets: cache-first, with a background revalidation. Every one of these
 * is either content-hashed (/_next/static) or versioned by the pdf.js release,
 * so a stale hit is a correct hit and the refresh is only there to pick up files
 * a redeploy changed in place.
 */
async function handleStatic(event, request, url) {
  const cacheName = PRECACHE_URLS.indexOf(url.pathname) === -1 ? RUNTIME_CACHE : SHELL_CACHE;

  const revalidate = fetch(request)
    .then(async (response) => {
      if (response.ok && response.type === 'basic') {
        const cache = await caches.open(cacheName);
        await cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => null);

  const cached = await caches.match(request, { ignoreVary: true });
  if (cached) {
    // Keeps the worker alive until the refresh lands, without delaying the response.
    event.waitUntil(revalidate);
    return cached;
  }

  const fresh = await revalidate;
  return (
    fresh ||
    new Response('', { status: 504, statusText: 'Offline' })
  );
}

/** Resolves to null after `ms`, so it can lose a Promise.race harmlessly. */
function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(() => resolve(null), ms);
  });
}
