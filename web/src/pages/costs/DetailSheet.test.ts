import { beforeEach, expect, test, vi } from "vitest";
import { api, ApiFail } from "../../lib/api";
import type { Loan, Purchase } from "../../lib/types";
import { toast, toastFail } from "../../ui";
import { toastRemoved } from "./DetailSheet";

const session = vi.hoisted(() => ({ value: "in" }));
vi.mock("../../lib/store", async () => {
  const { signal } = await import("@preact/signals");
  return { mutate: (change: () => Promise<unknown>) => change(), session, state: signal(null) };
});
vi.mock("../../ui", () => ({ toast: vi.fn(), toastFail: vi.fn() }));

const cake: Purchase = { id: "00112233aabbccdd", name: "Cake", category: "food", service: null, date: "2026-12-20", amount: 4500 };
const undo = (message: typeof toast) => vi.mocked(message).mock.calls[0]![1]!.undo!();

beforeEach(() => {
  vi.clearAllMocks();
  session.value = "in";
  vi.spyOn(api, "post").mockReset().mockResolvedValue(undefined as never);
});

test("undo can be tried again when a purchase could not be put back, and saves the same one", async () => {
  vi.mocked(api.post).mockRejectedValueOnce(new ApiFail("offline", 0));
  toastRemoved({ kind: "purchase", item: cake });
  undo(toast);
  await vi.waitFor(() => expect(toastFail).toHaveBeenCalledOnce());
  undo(toastFail);
  expect(vi.mocked(api.post).mock.calls).toEqual([["/api/purchases", cake], ["/api/purchases", cake]]);
});

test("a failed undo says nothing to someone who has signed out", async () => {
  vi.mocked(api.post).mockRejectedValueOnce(new ApiFail("unauthorized", 401));
  toastRemoved({ kind: "purchase", item: cake });
  session.value = "out";
  undo(toast);
  await new Promise((resolve) => setTimeout(resolve));
  expect(toastFail).not.toHaveBeenCalled();
});

test("only a purchase has an undo", () => {
  toastRemoved({ kind: "loan", item: { id: "b2", name: "Car" } as Loan });
  expect(vi.mocked(toast).mock.calls[0]).toHaveLength(1);
});
