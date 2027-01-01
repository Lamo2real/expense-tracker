import { expect, test, vi } from "vitest";
import { readPayment } from "../../lib/payment";
import type { Purchase, Recurring, Waiting } from "../../lib/types";
import { sortAll } from "./all";
import { alreadyThere } from "./logic";

vi.mock("../../lib/store", async () => {
  const { signal } = await import("@preact/signals");
  return { state: signal(null), session: signal("in") };
});

let n = 0;
const row = (title: string, text: string, more: Partial<Waiting> = {}): Waiting =>
  ({ id: `ba4c${String(++n).padStart(12, "0")}`, from: "account", title, text, date: "2026-12-20", at: 1, ...more });
const own = (amount: number, date: string, id = "0123456789abcdef"): Purchase => ({ id, name: "ICA", category: "food", service: "ica", amount, date });
const netflix = {
  id: "n", name: "Netflix", category: "subscriptions", service: "netflix", start: "2026-01-20", end: null, pauses: [], every: 1,
  prices: [{ from: "2026-01", amount: 12900, every: 1 }],
} as unknown as Recurring;

test("a row from the bank is read like a payment from the phone", () => {
  expect(readPayment(row("ICA NÄRA KORSEN 412 STOCKHOLM", "1234,50 kr"))).toMatchObject({ amount: 123450, name: "ICA NÄRA KORSEN", skip: null });
  expect(readPayment(row("CAFE DE PARIS", "12,00 EUR"))).toMatchObject({ amount: null, foreign: "12,00 EUR" });
});

test("what is clear is ready, what is counted is set aside, and the rest waits for the person", async () => {
  const ica = row("ICA MAXI", "325,69 kr");
  const unknownShop = row("XQZ AB", "50,00 kr", { category: "health" });
  const film = row("Netflix.com", "129,00 kr");
  const nobodyKnows = row("QWX HB", "70,00 kr");
  const abroad = row("CAFE DE PARIS", "12,00 EUR");
  const { ready, counted } = await sortAll([ica, unknownShop, film, nobodyKnows, abroad], [], [netflix]);
  expect(ready.map(({ item, purchase }) => [item, purchase.category, purchase.amount])).toEqual([[ica, "food", 32569], [unknownShop, "health", 5000]]);
  expect(counted).toEqual([film]);
});

test("a sum in the title is never the amount", () => {
  for (const title of ["HOTELL ROMA 50,00 EUR KURS 11,45 SEK", "Lunch 120 kr"]) expect(readPayment(row(title, "572,50 kr")).amount).toBe(57250);
});

test("a bill with another sum than the saved one waits for the person", async () => {
  const { ready, counted } = await sortAll([row("Netflix.com", "149,00 kr")], [], [netflix]);
  expect([ready, counted]).toEqual([[], []]);
});

test("one without a name is called what it is", async () => {
  const { ready } = await sortAll([row("PAYPAL *", "99,00 kr", { category: "fun" })], [], []);
  expect(ready[0]?.purchase.name).toBe("Fun");
});

test("a purchase that the phone or the person added first is not ready", async () => {
  const { ready } = await sortAll([row("ICA MAXI", "50,00 kr")], [own(5000, "2026-12-17")], []);
  expect(ready).toEqual([]);
  const tap: Waiting = { id: "1", from: "tap", title: "ICA", text: "50 kr", date: "2026-12-19", at: 1 };
  expect((await sortAll([row("ICA MAXI", "50,00 kr"), tap], [], [])).ready).toEqual([]);
});

test("the same coffee every day is not one coffee", () => {
  const coffee = row("Espresso House", "39,00 kr");
  expect(alreadyThere(coffee, 3900, [own(3900, "2026-12-19", "ba4c000000000999")], [row("Espresso House", "39,00 kr")])).toBe(false);
  expect(alreadyThere(coffee, 3900, [own(3900, "2026-12-14"), own(3900, "2026-12-21")], [])).toBe(false);
});
