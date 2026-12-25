import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { session } from "../../lib/store";
import { addOpen, type AddRequest } from "./open";

const forget = vi.fn(async () => true);
const request = (shared?: true): AddRequest =>
  ({ kind: "purchase", draft: { name: "ICA", service: null, category: null, amount: 2500, date: "2026-12-05", shared } });

beforeEach(() => {
  vi.stubGlobal("caches", { delete: forget });
  forget.mockClear();
  session.value = "in";
});
afterEach(() => vi.unstubAllGlobals());

test("shared text is forgotten when its form is closed or saved", () => {
  addOpen.value = request(true);
  expect(forget).not.toHaveBeenCalled();
  addOpen.value = null;
  expect(forget).toHaveBeenCalledOnce();
  addOpen.value = request();
  addOpen.value = null;
  expect(forget).toHaveBeenCalledOnce();
});

test("shared text stays when the sign-in has ended", () => {
  addOpen.value = request(true);
  session.value = "out";
  expect(addOpen.value).toBeNull();
  expect(forget).not.toHaveBeenCalled();
});
