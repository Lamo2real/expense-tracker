import { beforeEach, expect, test } from "vitest";

/** Just enough of the browser's caches: one Map per cache, by path. */
function fakeCaches() {
  const all = new Map<string, Map<string, Response>>();
  const open = (name: string) => {
    const files = all.get(name) ?? new Map<string, Response>();
    all.set(name, files);
    const pathOf = (key: string | Request) => (typeof key === "string" ? key : new URL(key.url).pathname);
    return {
      match: async (key: string | Request) => files.get(pathOf(key))?.clone(),
      put: async (key: string | Request, file: Response) => void files.set(pathOf(key), file),
      keys: async () => [...files.keys()],
      delete: async (key: string) => files.delete(key),
    };
  };
  return { open: async (name: string) => open(name), keys: async () => [...all.keys()], delete: async (name: string) => all.delete(name), match: async (key: string, { cacheName }: { cacheName: string }) => open(cacheName).match(key) };
}

const TYPES: Record<string, string> = { js: "text/javascript", css: "text/css", woff2: "font/woff2", "/": "text/html" };
const version = (n: number) => ({
  "/": `<script src="/assets/index-${n}.js"></script><link href="/assets/index-${n}.css">`,
  [`/assets/index-${n}.js`]: `["assets/Home-${n}.js","assets/services-${n}.js","assets/catalogue-${n}.js"]`,
  [`/assets/Home-${n}.js`]: "",
  [`/assets/services-${n}.js`]: "",
  [`/assets/catalogue-${n}.js`]: "",
  [`/assets/index-${n}.css`]: `url(/assets/archivo-latin-wdth-normal-a.woff2) url(/assets/archivo-vietnamese-wdth-normal-a.woff2)`,
  "/assets/archivo-latin-wdth-normal-a.woff2": "font",
  "/assets/archivo-vietnamese-wdth-normal-a.woff2": "font",
});

let server: Record<string, string>;
let delay = 0;
let caches: ReturnType<typeof fakeCaches>;
let worker: Record<string, (event: object) => void>;
const saved = async (name: string) => (await (await caches.open(name)).keys()).sort();
const shell = async () => (await caches.match("/", { cacheName: "kolla-shell-v2" }))?.text();

/** Sends the worker an event and waits for all the work it starts. */
async function send(type: string, event: object = {}) {
  const work: Promise<unknown>[] = [];
  let answer: Promise<Response> | undefined;
  worker[type]!({ ...event, waitUntil: (p: Promise<unknown>) => work.push(p), respondWith: (p: Promise<Response>) => { answer = p; } });
  await Promise.allSettled([answer, ...work]);
  return answer;
}
const open = () => send("fetch", { request: { method: "GET", mode: "navigate", url: "https://kolla.test/costs" } });
const load = (path: string) => send("fetch", { request: { method: "GET", url: `https://kolla.test${path}` } });

beforeEach(async () => {
  // The project has no Node types, so the import is hidden from TypeScript.
  const { readFileSync } = (await import("node:fs" as string)) as { readFileSync(path: URL, encoding: string): string };
  const code = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
  server = version(1);
  delay = 0;
  caches = fakeCaches();
  worker = {};
  const self = {
    addEventListener: (type: string, handler: (event: object) => void) => { worker[type] = handler; },
    skipWaiting: async () => {},
    location: { origin: "https://kolla.test" },
    clients: { claim: async () => {} },
  };
  const fetch = async (what: string | { url: string }) => {
    const pathname = typeof what === "string" ? what : new URL(what.url).pathname;
    const path = pathname.startsWith("/assets/") ? pathname : "/";
    if (delay && path === "/") await new Promise((resolve) => setTimeout(resolve, delay));
    if (server[path] === undefined) throw new TypeError("offline");
    return new Response(server[path], { headers: { "content-type": TYPES[path.split(".")[1] ?? "/"]! } });
  };
  // The real one only takes whole addresses here, while a browser adds the site's own.
  const answer = Object.assign(function (body: BodyInit) { return new Response(body); }, {
    redirect: (path: string, status: number) => Response.redirect(new URL(path, self.location.origin), status),
  });
  new Function("self", "caches", "fetch", "Response", code)(self, caches, fetch, answer);
});

test("the first visit saves the app and its font, but not the catalogue or fonts for other languages", async () => {
  await send("install");
  expect(await saved("kolla-assets-v1")).toEqual([
    "/assets/Home-1.js", "/assets/archivo-latin-wdth-normal-a.woff2", "/assets/index-1.css", "/assets/index-1.js", "/assets/services-1.js",
  ]);
  expect(await shell()).toBe(version(1)["/"]);
});

test("a new version replaces the saved page only when all its files are saved too", async () => {
  await send("install");
  const next: Record<string, string> = version(2);
  server = { ...next };
  delete server["/assets/Home-2.js"]; // the connection is lost on the way
  await open();
  expect(await shell()).toBe(version(1)["/"]);

  server = next;
  await open();
  expect(await shell()).toBe(next["/"]);
  expect(await saved("kolla-assets-v1")).toEqual(expect.arrayContaining(["/assets/Home-2.js", "/assets/index-2.css", "/assets/index-2.js"]));

  server = {};
  expect(await (await open())!.text()).toBe(next["/"]);
});

test("after a slow opening with an old version, whose files are gone, a reload opens the live one", async () => {
  await send("install");
  server = version(2);
  await open();
  server = version(4);
  delay = 500; // longer than the worker waits
  expect(await (await open())!.text()).toBe(version(2)["/"]);
  await expect(load("/assets/catalogue-2.js")).rejects.toThrow();
  expect(await (await open())!.text()).toBe(version(4)["/"]);
  expect((await load("/assets/catalogue-4.js"))!.status).toBe(200);
});

test("a catalogue that is saved counts as new in every version that still has it, so it is not the first to go", async () => {
  await send("install");
  await load("/assets/catalogue-1.js");
  server = { ...version(2), "/assets/index-2.js": `["assets/Home-2.js","assets/catalogue-1.js"]` };
  await open();
  const names = await (await caches.open("kolla-assets-v1")).keys();
  expect(names.indexOf("/assets/catalogue-1.js")).toBeGreaterThan(names.indexOf("/assets/Home-1.js"));
  expect(names.at(0)).toBe("/assets/index-1.js");
});

const post = (path: string, body = new FormData()) =>
  send("fetch", { request: new Request(`https://kolla.test${path}`, { method: "POST", body }) });

test("text shared from another app is kept for Kolla, which then opens", async () => {
  const form = new FormData();
  form.set("title", "Swedbank");
  form.set("text", "Kortköp 25 kr hos Pressbyrån");
  const answer = (await post("/share", form))!;
  expect([answer.status, answer.headers.get("location")]).toEqual([303, "https://kolla.test/"]);
  const shared = await (await caches.open("kolla-share-v1")).match("/share");
  expect(await shared!.json()).toEqual({ title: "Swedbank", text: "Kortköp 25 kr hos Pressbyrån", at: expect.any(Number) });

  await caches.open("kolla-shell-v1");
  await send("activate"); // a new version takes over
  expect(await caches.keys()).toEqual(["kolla-share-v1"]);
});

test("every other POST goes to the server untouched", async () => {
  expect(await post("/api/purchases")).toBeUndefined();
  expect(await post("/")).toBeUndefined();
  expect(await caches.keys()).toEqual([]);
});

test("the iPhone shortcuts come from the server, never the saved page", async () => {
  const request = { method: "GET", mode: "navigate", url: "https://kolla.test/Kolla.shortcut" };
  expect(await send("fetch", { request })).toBeUndefined();
});
