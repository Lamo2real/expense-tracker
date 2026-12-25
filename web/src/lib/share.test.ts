import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { takeShared } from "./share";

let saved: object | null;
beforeEach(() => {
  vi.stubGlobal("caches", {
    open: async () => ({ match: async () => (saved ? new Response(JSON.stringify(saved)) : undefined) }),
    delete: async () => { saved = null; },
  });
});
afterEach(() => vi.unstubAllGlobals());

test("shared text is given once", async () => {
  saved = { title: "Swedbank", text: "Kortköp 25 kr", at: Date.now() };
  expect(await takeShared()).toEqual({ title: "Swedbank", text: "Kortköp 25 kr" });
  expect(await takeShared()).toBeNull();
});

test("shared text older than 10 minutes is thrown away", async () => {
  saved = { title: "", text: "Kortköp 25 kr", at: Date.now() - 11 * 60_000 };
  expect(await takeShared()).toBeNull();
  expect(saved).toBeNull();
});

test("a browser without this storage has nothing shared", async () => {
  vi.stubGlobal("caches", undefined);
  expect(await takeShared()).toBeNull();
});
