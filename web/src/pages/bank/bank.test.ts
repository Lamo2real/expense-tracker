import { expect, test, vi } from "vitest";
import { forgetAnswer, hasEnded, keepAnswer, readAnswer } from "../../lib/bank";
import { sortBanks } from "./Choices";

vi.mock("../../ui", () => ({}));
vi.mock("../../lib/store", async () => {
  const { signal } = await import("@preact/signals");
  return { state: signal(null), session: signal("in"), refresh: vi.fn() };
});

test("the bank's answer is kept until it has been used", () => {
  const kept = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    setItem: (key: string, value: string) => kept.set(key, value), getItem: (key: string) => kept.get(key) ?? null, removeItem: (key: string) => kept.delete(key),
  });
  keepAnswer(new URL("https://kolla.test/costs?code=x"));
  expect(readAnswer()).toBeNull();
  keepAnswer(new URL("https://kolla.test/bank?code=a%2Bb&state=s"));
  for (let i = 0; i < 2; i++) expect(readAnswer()).toEqual({ code: "a+b", state: "s", error: null });
  forgetAnswer();
  expect(readAnswer()).toBeNull();
  keepAnswer(new URL("https://kolla.test/bank?error=access_denied&state=s"));
  expect(readAnswer()).toMatchObject({ code: null, error: "access_denied" });
  vi.unstubAllGlobals();
});

test("the big banks come first, and a search finds the small ones", () => {
  const banks = ["Ålems Sparbank", "SEB", "Dalslands Sparbank", "Swedbank"];
  expect(sortBanks(banks, "")).toEqual(["Swedbank", "SEB", "Dalslands Sparbank", "Ålems Sparbank"]);
  expect(sortBanks(banks, "alem")).toEqual(["Ålems Sparbank"]);
});

test("an approval that the bank has ended has ended", () => {
  expect(hasEnded(0)).toBe(true);
  expect(hasEnded(Date.now() / 1000 + 60)).toBe(false);
});
