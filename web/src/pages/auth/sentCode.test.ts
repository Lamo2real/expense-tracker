import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { forgetSentCode, loadSentCode, saveSentCode } from "./sentCode";

const sent = { email: "sam@example.com", name: "Sam", joining: true, at: Date.parse("2026-12-25T10:00:00Z") };
let saved: Map<string, string>;

beforeEach(() => {
  saved = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  });
  vi.useFakeTimers({ now: sent.at });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("the code step comes back for as long as the code works, and then the address is removed", () => {
  saveSentCode(sent);
  vi.setSystemTime(sent.at + 10 * 60_000 - 1);
  expect(loadSentCode()).toEqual(sent);
  vi.setSystemTime(sent.at + 10 * 60_000);
  expect(loadSentCode()).toBeNull();
  expect(saved.size).toBe(0);
});

test("a clock that was set back does not keep the address longer", () => {
  saveSentCode(sent);
  vi.setSystemTime(sent.at - 60_000);
  expect(loadSentCode()).toBeNull();
  expect(saved.size).toBe(0);
});

test("nothing is left after signing in or changing the email", () => {
  saveSentCode(sent);
  forgetSentCode();
  expect(saved.size).toBe(0);
  expect(loadSentCode()).toBeNull();
});

test("damaged or blocked storage starts from the beginning", () => {
  saved.set("code-sent", "{");
  expect(loadSentCode()).toBeNull();
  const blocked = () => {
    throw new DOMException("", "SecurityError");
  };
  vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked, removeItem: blocked });
  expect(() => saveSentCode(sent)).not.toThrow();
  expect(loadSentCode()).toBeNull();
});
