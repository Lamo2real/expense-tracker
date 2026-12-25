// Makes Kolla open fast and offline. Only the app itself is cached here, never anyone's data, apart from text just shared to it.
const SHELL = "kolla-shell-v2";
const ASSETS = "kolla-assets-v1";
const SHARED = "kolla-share-v1"; // the same name as in src/lib/share.ts
const MAX_ASSETS = 150;
const TIMEOUT_MS = 400; // then the saved copy opens, and the fresh one is there next time

// Taking over at once is safe: asset names contain a content hash, so versions never mix.
self.addEventListener("install", (event) => {
  event.waitUntil(fetch("/", { cache: "no-cache" }).then(saveApp).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(removeOldCaches().then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method === "POST" && origin === self.location.origin && pathname === "/share") return event.respondWith(share(request));
  if (request.method !== "GET" || origin !== self.location.origin) return;
  if (/^\/(api|downloads)(\/|$)|\.shortcut$/.test(pathname)) return;

  if (request.mode === "navigate") event.respondWith(page(event));
  else if (pathname.startsWith("/assets/")) event.respondWith(asset(event));
});

async function removeOldCaches() {
  const names = await caches.keys();
  const old = names.filter((name) => name.startsWith("kolla-") && ![SHELL, ASSETS, SHARED].includes(name));
  await Promise.all(old.map((name) => caches.delete(name)));
}

/** Another Android app shares text. The page cannot read a POST, so it is kept until the app takes it. */
async function share(request) {
  try {
    const form = await request.formData();
    const [title, text] = ["title", "text"].map((field) => String(form.get(field) ?? ""));
    const cache = await caches.open(SHARED);
    await cache.put("/share", new Response(JSON.stringify({ title, text, at: Date.now() })));
  } catch {
    // Kolla opens as usual.
  }
  return Response.redirect("/", 303);
}

// The main script names the files of every page. Of the fonts, only the one for Swedish and English is worth saving.
const FILES = /assets\/(?:[\w.-]+\.(?:js|css)|archivo-latin-wdth[\w.-]+\.woff2)\b/g;
// Large and of no use offline, where nothing can be added. It is kept from when a page first asks for it.
const CATALOGUE = /\/catalogue-[\w-]+\.js$/;

/** Keeps index.html for offline use, but only after every file it needs: a saved page without its files would open empty. */
async function saveApp(response) {
  if (!response.ok || response.redirected || !isHtml(response)) return;
  const shells = await caches.open(SHELL);
  const page = response.clone();
  const html = await response.text();
  if (html === (await (await shells.match("/"))?.text())) return;

  const cache = await caches.open(ASSETS);
  const seen = new Set();
  const save = async (text) => {
    const paths = [...text.matchAll(FILES)].map(([path]) => `/${path}`);
    await Promise.all(paths.map(async (path) => {
      if (seen.has(path)) return;
      seen.add(path);
      const kept = await cache.match(path);
      if (!kept && CATALOGUE.test(path)) return;
      const file = kept ?? (await fetch(path));
      if (!file.ok || isHtml(file)) throw new Error(path);
      await cache.put(path, file.clone()); // also when it was there, so that it counts as new
      if (!path.endsWith(".woff2")) await save(await file.text());
    }));
  };
  await save(html);
  await shells.put("/", page);
}

/** Every route is the same index.html, so one copy under "/" serves them all. */
async function page(event) {
  const network = fetch(event.request);
  event.waitUntil(network.then((response) => saveApp(response.clone())).catch(() => {}));

  const timeout = new Promise((resolve) => setTimeout(resolve, TIMEOUT_MS));
  const fresh = await Promise.race([network, timeout]).catch(() => undefined);
  if (fresh && fresh.status < 500) return fresh;
  return (await caches.match("/", { cacheName: SHELL })) ?? network;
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
