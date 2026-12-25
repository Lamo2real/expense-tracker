import { expect, test, vi } from "vitest";
import type { Purchase, Recurring, Waiting } from "../../lib/types";
import { alreadyCounted, alreadyThere } from "./logic";
import { sharedRequest } from "./shared";

const coffee: Waiting = { id: "a", from: "tap", title: "Espresso House", text: "25,00 kr", date: "2026-12-05", at: 100_000 };
const bought = (amount: number, date: string): Purchase => ({ id: "b", name: "Kaffe", category: "food", service: null, amount, date });

test("a purchase with the same sum on the same day may be the same one", () => {
  expect(alreadyThere(coffee, 2500, [bought(2500, "2026-12-05")], [])).toBe(true);
  expect(alreadyThere(coffee, 2500, [bought(2500, "2026-12-04"), bought(2600, "2026-12-05")], [])).toBe(false);
});

test("so may another payment with the same sum within 10 minutes", () => {
  const notice = (seconds: number, sum = "25") =>
    ({ ...coffee, id: "c", from: "bank", title: "Swedbank", text: `Kortköp ${sum} kr hos Espresso House`, at: coffee.at + seconds }) as Waiting;
  expect(alreadyThere(coffee, 2500, [], [notice(-600)])).toBe(true);
  expect(alreadyThere(coffee, 2500, [], [notice(601), notice(5, "30")])).toBe(false);
});

test("shared text fills in the add form, and says so when it cannot be read", async () => {
  expect(await sharedRequest({ title: "Swedbank", text: "Kortköp 25 kr hos Espresso House" })).toMatchObject({
    kind: "purchase", draft: { name: "Espresso House", service: "espressohouse", category: "food", amount: 2500, note: undefined },
  });
  expect((await sharedRequest({ title: "CAFE CENTRAL", text: "12.50 EUR with Visa" })).draft).toMatchObject({ amount: null, note: expect.stringContaining("12.50 EUR") });
  for (const text of ["Hej, vi ses klockan fem", "Återbetalning 25 kr"]) {
    expect((await sharedRequest({ title: "", text })).draft).toMatchObject({ name: "", amount: null, note: expect.any(String) });
  }
});

test("shared text opens the form also when the companies cannot be loaded", async () => {
  vi.doMock("./match", () => { throw new Error("offline"); });
  expect((await sharedRequest({ title: "Swedbank", text: "Kortköp 25 kr hos Espresso House" })).draft).toMatchObject({
    name: "Espresso House", service: null, category: null, amount: 2500, shared: true,
  });
  vi.doUnmock("./match");
});

test("the payment of a subscription or bill that is saved already is counted already", () => {
  const netflix = {
    id: "r", name: "Netflix", category: "subscriptions", service: "netflix", every: 1, start: "2026-01-12", end: null, pauses: [],
    prices: [{ from: "2026-01", amount: 14900, every: 1 }],
  } as unknown as Recurring;
  const paid = { name: "Netflix", service: "netflix" };
  expect(alreadyCounted(paid, 14900, "2026-12-14", [netflix])).toBe(true);
  expect(alreadyCounted({ name: "NETFLIX", service: null }, 14900, "2026-12-14", [netflix])).toBe(true);
  expect(alreadyCounted(paid, 9900, "2026-12-14", [netflix])).toBe(false); // a gift card, for example
  expect(alreadyCounted({ name: "Spotify", service: "spotify" }, 14900, "2026-12-14", [netflix])).toBe(false);
  expect(alreadyCounted(paid, 14900, "2026-12-14", [{ ...netflix, end: "2026-11" }])).toBe(false);
});
