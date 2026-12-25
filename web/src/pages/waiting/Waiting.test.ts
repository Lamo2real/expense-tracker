import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, ApiFail } from "../../lib/api";
import type { Waiting } from "../../lib/types";
import { toast, toastFail } from "../../ui";
import { removed, setRemoved } from "./removed";
import { cardChanged } from "./logic";
import { add, remove } from "./Waiting";

vi.mock("../../lib/store", async () => {
  const { signal } = await import("@preact/signals");
  return { mutate: (change: () => Promise<unknown>) => change(), session: signal("in"), state: signal(null) };
});
vi.mock("../../ui", () => ({ toast: vi.fn(), toastFail: vi.fn() }));

const item: Waiting = { id: "a1", from: "tap", title: "ICA", text: "25 kr", date: "2026-12-05", at: 100 };
const purchase = { name: "ICA", service: "ica", category: "food", amount: 2500 } as const;
const undo = () => vi.mocked(toast).mock.calls[0]![1]!.undo!();
let now = 1_000_000;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(Date, "now").mockReturnValue(now += 10_000); // later than the guard against double taps
  vi.spyOn(api, "put").mockResolvedValue(undefined as never);
  vi.spyOn(api, "del").mockResolvedValue(undefined as never);
  vi.spyOn(api, "post").mockResolvedValue(undefined as never);
  setRemoved("a1", false);
});
afterEach(() => vi.restoreAllMocks());

test("a payment that is not mine is removed at once, and undo waits for that before it puts it back", async () => {
  let answer = () => {};
  vi.mocked(api.del).mockReturnValue(new Promise<never>((resolve) => { answer = resolve as () => void; }));
  remove(item);
  expect(api.del).toHaveBeenCalledWith("/api/waiting/a1");
  expect(removed.value.has("a1")).toBe(true);
  undo();
  await new Promise((resolve) => setTimeout(resolve));
  expect(api.put).not.toHaveBeenCalled();
  answer();
  await vi.waitFor(() => expect(removed.value.has("a1")).toBe(false));
  expect(api.put).toHaveBeenCalledOnce();
});

test("the card comes back when it could not be removed", async () => {
  vi.mocked(api.del).mockRejectedValue(new ApiFail("offline", 0));
  remove(item);
  await vi.waitFor(() => expect(toastFail).toHaveBeenCalledOnce());
  expect(removed.value.has("a1")).toBe(false);
});

test("undo can be tried again when the payment could not be put back", async () => {
  vi.mocked(api.put).mockRejectedValueOnce(new ApiFail("offline", 0));
  remove(item);
  undo();
  await vi.waitFor(() => expect(toastFail).toHaveBeenCalledOnce());
  expect(removed.value.has("a1")).toBe(true);
  vi.mocked(toastFail).mock.calls[0]![1]!.undo!();
  await vi.waitFor(() => expect(removed.value.has("a1")).toBe(false));
});

test("a double tap removes one payment", () => {
  remove(item);
  remove({ ...item, id: "b2" });
  expect(api.del).toHaveBeenCalledOnce();
});

test("a double tap on Add adds one payment, however long the first takes", async () => {
  let answer = () => {};
  vi.mocked(api.post).mockReturnValueOnce(new Promise<never>((resolve) => { answer = resolve as () => void; }));
  const first = add(item, purchase);
  vi.mocked(Date.now).mockReturnValue(now += 5000);
  answer();
  await first;
  await add({ ...item, id: "b2" }, purchase);
  expect(api.post).toHaveBeenCalledOnce();
  vi.mocked(Date.now).mockReturnValue(now += 600);
  await add({ ...item, id: "b2" }, purchase);
  expect(api.post).toHaveBeenCalledTimes(2);
});

test("a double tap on Remove does not add the next payment", async () => {
  remove(item);
  await add({ ...item, id: "b2" }, purchase);
  expect(api.post).not.toHaveBeenCalled();
});

test("a double tap on It is a payment does not remove it", () => {
  cardChanged(); // what that button does
  remove(item);
  expect(api.del).not.toHaveBeenCalled();
});
