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
  return { open: async (name: string) => open(name), match: async (key: string, { cacheName }: { cacheName: string }) => open(cacheName).match(key) };
}

const TYPES: Record<string, string> = { js: "text/javascript", css: "text/css", woff2: "font/woff2", "/": "text/html" };
const version = (n: number) => ({
  "/": `<script src="/assets/index-${n}.js"></script><link href="/assets/index-${n}.css">`,
  [`/assets/index-${n}.js`]: `["assets/Home-${n}.js","assets/services-${n}.js"]`,
  [`/assets/Home-${n}.js`]: "",
  [`/assets/services-${n}.js`]: "",
  [`/assets/index-${n}.css`]: `url(/assets/archivo-latin-wdth-normal-a.woff2) url(/assets/archivo-vietnamese-wdth-normal-a.woff2)`,
  "/assets/archivo-latin-wdth-normal-a.woff2": "font",
  "/assets/archivo-vietnamese-wdth-normal-a.woff2": "font",
});

let server: Record<string, string>;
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

beforeEach(async () => {
  // The project has no Node types, so the import is hidden from TypeScript.
  const { readFileSync } = (await import("node:fs" as string)) as { readFileSync(path: URL, encoding: string): string };
  const code = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
  server = version(1);
  caches = fakeCaches();
  worker = {};
  const self = {
    addEventListener: (type: string, handler: (event: object) => void) => { worker[type] = handler; },
    skipWaiting: async () => {},
    location: { origin: "https://kolla.test" },
  };
  const fetch = async (what: string | { url: string }) => {
    const path = typeof what === "string" ? what : "/";
    if (server[path] === undefined) throw new TypeError("offline");
    return new Response(server[path], { headers: { "content-type": TYPES[path.split(".")[1] ?? "/"]! } });
  };
  new Function("self", "caches", "fetch", code)(self, caches, fetch);
});

test("the first visit saves the app and its font, but not the catalogue or fonts for other languages", async () => {
  await send("install");
  expect(await saved("kolla-assets-v1")).toEqual([
    "/assets/Home-1.js", "/assets/archivo-latin-wdth-normal-a.woff2", "/assets/index-1.css", "/assets/index-1.js",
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
