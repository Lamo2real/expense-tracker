// Makes Kolla open fast and offline. Only the app itself is cached here, never anyone's data.
const SHELL = "kolla-shell-v1";
const ASSETS = "kolla-assets-v1";
const MAX_ASSETS = 150;
const TIMEOUT_MS = 400; // then the saved copy opens, and the fresh one is there next time

// Taking over at once is safe: asset names contain a content hash, so versions never mix.
self.addEventListener("install", (event) => {
  event.waitUntil(saveApp().catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(removeOldCaches().then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== "GET" || origin !== self.location.origin) return;
  if (/^\/(api|downloads)(\/|$)/.test(pathname)) return;

  if (request.mode === "navigate") event.respondWith(page(event));
  else if (pathname.startsWith("/assets/")) event.respondWith(asset(event));
});

async function removeOldCaches() {
  const names = await caches.keys();
  const old = names.filter((name) => name.startsWith("kolla-") && name !== SHELL && name !== ASSETS);
  await Promise.all(old.map((name) => caches.delete(name)));
}

/** The first visit loads before this worker runs, so the page and its files are saved here. */
async function saveApp() {
  const response = await fetch("/", { cache: "no-cache" });
  if (!response.ok) return;
  const cache = await caches.open(ASSETS);
  const saved = new Set();
  const save = async (text) => {
    // The main script names the files of every page, so those are found too.
    const paths = [...text.matchAll(/assets\/[\w.-]+\.(?:js|css)\b/g)].map(([path]) => `/${path}`);
    await Promise.all(paths.map(async (path) => {
      if (saved.has(path)) return;
      saved.add(path);
      const file = await fetch(path);
      if (!file.ok || isHtml(file)) throw new Error(path);
      await cache.put(path, file.clone());
      if (path.endsWith(".js")) await save(await file.text());
    }));
  };
  const shell = response.clone();
  await save(await response.text());
  await saveShell(shell); // last: a saved page without its files would open empty
}

/** Every route is the same index.html, so one copy under "/" serves them all. */
async function page(event) {
  const network = fetch(event.request);
  event.waitUntil(network.then(saveShell).catch(() => {}));

  const timeout = new Promise((resolve) => setTimeout(resolve, TIMEOUT_MS));
  const fresh = await Promise.race([network, timeout]).catch(() => undefined);
  if (fresh && fresh.status < 500) return fresh;
  return (await caches.match("/", { cacheName: SHELL })) ?? network;
}

async function saveShell(response) {
  if (!response.ok || response.redirected || !isHtml(response)) return;
  const copy = response.clone();
  await (await caches.open(SHELL)).put("/", copy);
}

async function asset(event) {
  const cached = await caches.match(event.request, { cacheName: ASSETS });
  if (cached) return cached;
  const response = await fetch(event.request);
  // A missing file may be answered with index.html; that must never be stored as an asset.
  if (response.status === 200 && !isHtml(response)) {
    event.waitUntil(saveAsset(event.request, response.clone()).catch(() => {}));
  }
  return response;
}

async function saveAsset(request, response) {
  const cache = await caches.open(ASSETS);
  await cache.put(request, response);
  const keys = await cache.keys(); // oldest first
  await Promise.all(keys.slice(0, -MAX_ASSETS).map((key) => cache.delete(key)));
}

function isHtml(response) {
  return (response.headers.get("content-type") ?? "").includes("text/html");
}
