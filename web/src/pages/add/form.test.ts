import { beforeEach, expect, test, vi } from "vitest";
import { api, ApiFail } from "../../lib/api";
import type { Waiting } from "../../lib/types";
import { toast, toastFail } from "../../ui";
import { removed, setRemoved } from "../waiting/removed";
import { toastAdded } from "./form";

vi.mock("../../lib/store", () => ({ mutate: (change: () => Promise<unknown>) => change(), session: { value: "in" } }));
vi.mock("../../ui", () => ({ toast: vi.fn(), toastFail: vi.fn() }));

const waiting: Waiting = { id: "a1", from: "tap", title: "ICA", text: "25 kr", date: "2026-12-05", at: 100 };
const calls: string[] = [];
const undo = () => vi.mocked(toast).mock.calls[0]![1]!.undo!();

beforeEach(() => {
  calls.length = 0;
  vi.mocked(toast).mockClear();
  vi.mocked(toastFail).mockClear();
  vi.spyOn(api, "put").mockImplementation(async (path, body) => { calls.push(`PUT ${path} ${JSON.stringify(body)}`); return undefined as never; });
  vi.spyOn(api, "del").mockImplementation(async (path) => { calls.push(`DELETE ${path}`); return undefined as never; });
  setRemoved("a1", true);
});

test("undo puts a payment from the phone back before the purchase is deleted", async () => {
  toastAdded({ path: "/api/purchases", id: "a1", name: "ICA", waiting });
  undo();
  await vi.waitFor(() => expect(toast).toHaveBeenCalledTimes(2));
  expect(calls).toEqual([
    'PUT /api/waiting/a1 {"from":"tap","title":"ICA","text":"25 kr","date":"2026-12-05","at":100}',
    "DELETE /api/purchases/a1",
  ]);
  expect(removed.value.has("a1")).toBe(false);
});

test("the purchase stays when the payment cannot be put back", async () => {
  vi.mocked(api.put).mockRejectedValue(new ApiFail("offline", 0));
  toastAdded({ path: "/api/purchases", id: "a1", name: "ICA", waiting });
  undo();
  await vi.waitFor(() => expect(toastFail).toHaveBeenCalledOnce());
  expect(calls).toEqual([]);
  expect(removed.value.has("a1")).toBe(true);
});

test("undo of anything else only deletes it", async () => {
  toastAdded({ path: "/api/loans", id: "b2", name: "Lån" });
  undo();
  await vi.waitFor(() => expect(toast).toHaveBeenCalledTimes(2));
  expect(calls).toEqual(["DELETE /api/loans/b2"]);
});
