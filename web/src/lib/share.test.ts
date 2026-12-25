import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { forgetShared, readShared } from "./share";

let saved: object | null;
beforeEach(() => {
  vi.stubGlobal("caches", {
    open: async () => ({ match: async () => (saved ? new Response(JSON.stringify(saved)) : undefined) }),
    delete: async () => { saved = null; },
  });
});
afterEach(() => vi.unstubAllGlobals());

test("shared text stays until it is forgotten", async () => {
  saved = { title: "Swedbank", text: "Kortköp 25 kr", at: Date.now() };
  expect(await readShared()).toEqual({ title: "Swedbank", text: "Kortköp 25 kr" });
  expect(await readShared()).not.toBeNull();
  await forgetShared();
  expect(await readShared()).toBeNull();
});

test("shared text older than 10 minutes is thrown away", async () => {
  saved = { title: "", text: "Kortköp 25 kr", at: Date.now() - 11 * 60_000 };
  expect(await readShared()).toBeNull();
  expect(saved).toBeNull();
});

test("a browser without this storage has nothing shared", async () => {
  vi.stubGlobal("caches", undefined);
  expect(await readShared()).toBeNull();
});
