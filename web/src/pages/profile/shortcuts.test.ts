import { expect, test, vi } from "vitest";
import { canTurnOn, forEveryone, linkTo, shortcuts } from "./shortcuts";

test("payments from the phone are offered on an iPhone, and only to the owner while they are tried", () => {
  expect(canTurnOn("owner", "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X)")).toBe(true);
  expect(canTurnOn("user", "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X)")).toBe(forEveryone);
  expect(canTurnOn("owner", "Mozilla/5.0 (Linux; Android 16)")).toBe(false);
});

test("both shortcuts are among the files of the site", () => {
  expect(Object.keys(import.meta.glob("/public/*.shortcut")).sort()).toEqual(Object.values(shortcuts).map((path) => `/public${path}`).sort());
});

test("from the home screen the shortcut is downloaded in Safari", () => {
  vi.stubGlobal("location", { origin: "https://kolla.test" });
  expect(linkTo(shortcuts.tap, true)).toBe("x-safari-https://kolla.test/Kolla.shortcut");
  expect(linkTo(shortcuts.tap, false)).toBe("/Kolla.shortcut");
  vi.unstubAllGlobals();
});
