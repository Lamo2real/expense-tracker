import { afterEach, beforeEach, expect, test, vi } from "vitest";

/** As much of a browser's history as the router uses. Moves happen a moment later, as in a browser. */
function browser(entries: { url: string; state: unknown }[]) {
  let at = entries.length - 1;
  let popped = () => {};
  const move = (by: number) => setTimeout(() => {
    if (!entries[at + by]) return;
    at += by;
    popped();
  });
  vi.stubGlobal("location", { get pathname() { return entries[at].url; } });
  vi.stubGlobal("history", {
    get state() { return entries[at].state; },
    pushState: (state: unknown, _: string, url = entries[at].url) => entries.splice(++at, Infinity, { url, state }),
    replaceState: (state: unknown, _: string, url: string) => { entries[at] = { url, state }; },
    back: () => move(-1),
    forward: () => move(1),
  });
  vi.stubGlobal("addEventListener", (_: string, handler: () => void) => (popped = handler));
  vi.stubGlobal("scrollY", 0);
  vi.stubGlobal("document", { activeElement: null });
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => run());
  return {
    urls: () => entries.map(({ url }) => url),
    back: async () => {
      history.back();
      await vi.runAllTimersAsync();
    },
  };
}

const page = (url: string) => ({ url, state: null });
const open = async (...args: Parameters<typeof browser>) => {
  const tab = browser(...args);
  vi.resetModules();
  return { ...tab, ...(await import("./router")) };
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("the page someone is on already gets no second history entry", async () => {
  const { go, urls } = await open([page("/")]);
  go("/");
  expect(urls()).toEqual(["/"]);
  expect(scrollTo).toHaveBeenCalledWith(0, 0);
  go("/costs");
  expect(urls()).toEqual(["/", "/costs"]);
});

test("Back closes the open sheet, and the next Back leaves the page", async () => {
  const { sheetOpened, path, back } = await open([page("/"), page("/costs")]);
  const closed = sheetOpened(() => closed());
  await back();
  expect(path.value).toBe("/costs");
  await back();
  expect(path.value).toBe("/");
});

test("sheets closed in another way cost no extra Back, however many there were", async () => {
  const { sheetOpened, path, back, urls } = await open([page("/"), page("/costs")]);
  for (let i = 0; i < 5; i++) sheetOpened(() => {})();
  expect(urls()).toEqual(["/", "/costs", "/costs"]);
  await back();
  expect(path.value).toBe("/");
});

test("Back closes a question first, then the sheet under it", async () => {
  const { sheetOpened, path, back, urls } = await open([page("/"), page("/costs")]);
  const heard: string[] = [];
  let asked = () => {};
  const closed = sheetOpened(() => {
    heard.push("sheet");
    if (heard.length > 1) closed();
    else asked = sheetOpened(() => { heard.push("question"); asked(); });
  });
  await back();
  await back();
  expect(heard).toEqual(["sheet", "question"]);
  expect(urls()).toEqual(["/", "/costs", "/costs"]);
  await back();
  expect(heard).toEqual(["sheet", "question", "sheet"]);
  expect(path.value).toBe("/costs");
  await back();
  expect(path.value).toBe("/");
});

test("a page opened from a sheet takes the place of the sheet", async () => {
  const { sheetOpened, go, path, back, urls } = await open([page("/costs")]);
  const closed = sheetOpened(() => {});
  go("/stats");
  closed();
  expect(urls()).toEqual(["/costs", "/stats"]);
  await back();
  expect(path.value).toBe("/costs");
});

test("after a reload with an open sheet, one Back leaves the page", async () => {
  const { path, back } = await open([page("/"), page("/costs"), { url: "/costs", state: "sheet" }]);
  await back();
  expect(path.value).toBe("/");
});

test("Back leaves the field someone is typing in while its page is still there", async () => {
  const { path, back } = await open([page("/"), page("/profile")]);
  const blur = vi.fn(() => expect(path.value).toBe("/profile"));
  vi.stubGlobal("document", { activeElement: { blur } });
  await back();
  expect(blur).toHaveBeenCalledOnce();
  expect(path.value).toBe("/");
});
