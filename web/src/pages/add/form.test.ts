import { beforeEach, expect, test, vi } from "vitest";
import { api, ApiFail } from "../../lib/api";
import type { Waiting } from "../../lib/types";
import { toast, toastFail } from "../../ui";
import { removed, setRemoved } from "../waiting/removed";
import { t } from "./copy";
import { toastAdded, useSave } from "./form";
import { addOpen, type AddRequest } from "./open";

const { session, refresh, forgetShared, setState } = vi.hoisted(() => ({
  session: { value: "in", peek: () => "in" }, refresh: vi.fn(async () => {}), forgetShared: vi.fn(async () => {}), setState: vi.fn(),
}));
vi.mock("../../lib/store", () => ({
  mutate: async (change: () => Promise<unknown>) => { const result = await change(); await refresh(); return result; }, session,
}));
vi.mock("../../lib/share", () => ({ forgetShared }));
// The hook runs without a component: it keeps its first state, and `setState` hears what it would show.
vi.mock("preact/hooks", async (real) => ({
  ...(await real<object>()), useState: (first: unknown) => [typeof first === "function" ? first() : first, setState],
}));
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
  vi.spyOn(api, "post").mockImplementation(async (path) => { calls.push(`POST ${path}`); return { id: "c3" } as never; });
  setRemoved("a1", true);
  session.value = "in";
  addOpen.value = null;
  forgetShared.mockClear();
  setState.mockClear();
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

const purchase = { path: "/api/purchases", body: {}, name: "Mat" } as const;

test("shared text is forgotten as soon as it is saved, also when the refresh never ends", async () => {
  addOpen.value = { kind: "purchase", draft: { shared: true } } as AddRequest;
  refresh.mockReturnValueOnce(new Promise(() => {}));
  void useSave().save(purchase);
  await vi.waitFor(() => expect(forgetShared).toHaveBeenCalledOnce());
  expect(addOpen.value).not.toBeNull(); // the form still waits
});

test("a failed save is shown in the form, or in a message when the form was closed", async () => {
  vi.mocked(api.post).mockRejectedValue(new ApiFail("offline", 0));
  addOpen.value = { kind: "purchase" };
  await useSave().save(purchase);
  expect(setState).toHaveBeenCalledWith("offline");
  expect(toastFail).not.toHaveBeenCalled();

  setState.mockClear();
  const saving = useSave().save(purchase);
  addOpen.value = null;
  await saving;
  expect(setState).not.toHaveBeenCalledWith("offline");
  expect(toastFail).toHaveBeenCalledExactlyOnceWith(t("notSaved", { name: "Mat", reason: t("offline") }));
});

test("a failed save says nothing to someone who has signed out", async () => {
  vi.mocked(api.post).mockRejectedValue(new ApiFail("unauthorized", 401));
  addOpen.value = { kind: "purchase" };
  const saving = useSave().save(purchase);
  addOpen.value = null;
  session.value = "out";
  await saving;
  expect(toastFail).not.toHaveBeenCalled();
});

test("saving without a change sends nothing, and closes the sheet after the refresh", async () => {
  addOpen.value = { edit: { id: "b2" } } as AddRequest;
  const saving = useSave().save({ path: "/api/recurring", id: "b2", body: {}, name: "Telia" });
  expect(addOpen.value).not.toBeNull(); // at once, a double tap would press what is behind the sheet
  await saving;
  expect(addOpen.value).toBeNull();
  expect(calls).toEqual([]);
  expect(toast).toHaveBeenCalledExactlyOnceWith(t("saved", { name: "Telia" }));
});
